// Chat pay and TODD drop-ins: the bot pays people for hanging out in the server.
//   Chat pay: a few Polygons for a real message (not a command, not the same thing twice), at most once a
//   minute, up to ⬡300 a day per server, only for players who have used the bot. Paid from the Reserve.
//   Drop-ins: every so often, while a channel is busy, TODD barges in with a question; the first right
//   answer wins the pot. Mods can switch them off or pin them to one channel (/dropin).
import { petBuff } from './pets';
import { partyDid, partyOf } from '../birthday/birthday';
import { awardHere, bump } from '../achievements/achievements';
import type { Ctx } from '../commands/types';
import { economy } from '../config';
import type { Db } from '../core/db';
import { payFromReserve } from '../core/economy';
import { wallet } from '../core/ledger';
import { createHash } from 'node:crypto';

/** A one-way fingerprint of a message: enough to spot the same message twice, not enough to read it. */
export const fingerprint = (text: string): string => createHash('sha256').update(text).digest('base64').slice(0, 16);
import { format, polygons, type Cents } from '../core/money';
import type { Rng } from '../core/rng';
import { dayKey, MINUTE } from '../core/time';
import type { MarketData } from '../market/engine';

export const CHATTER = {
  chat: { min: polygons(5), max: polygons(15), cooldownMs: MINUTE, perDay: polygons(300), minLength: 4 },
  drop: { chance: 0.03, gapMs: 45 * MINUTE, answerMs: MINUTE, potMin: 300, potMax: 800 }
};

/** World events can multiply chat pay (Gossip Hour: double pay, double cap). */
let chatMult: (db: Db) => number = () => 1;
export const setChatMultiplier = (fn: (db: Db) => number): void => { chatMult = fn; };
/** Per-server boosts on top (a Mansion's Ballroom party doubles it). They multiply. */
const boosts: ((db: Db, guildId: string, now: number) => number)[] = [];
export const addChatBoost = (fn: (db: Db, guildId: string, now: number) => number): void => { boosts.push(fn); };

const norm = (s: string) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.]/g, '');

/** Pays for one message if it counts. Returns the cents paid (0 if it didn't). */
/** `text` is null when the bot can't read messages (no Message Content): then only the cooldown and the daily cap
 *  guard it, which is what stops spam anyway. */
export function chatPay(ctx: Ctx, text: string | null): Cents {
  const R = CHATTER.chat, g = ctx.guildId!;
  const clean = text === null ? null : text.trim();
  if (clean !== null && clean.length < R.minLength) return 0;
  const p = ctx.db.get<{ frozen: number }>('SELECT frozen FROM players WHERE guild_id = ? AND user_id = ?', g, ctx.user.id);
  if (!p || p.frozen) return 0;
  const today = dayKey(ctx.now);
  const row = ctx.db.get<{ day: string; paid: number; last_at: number; last_text: string | null }>('SELECT day, paid, last_at, last_text FROM chat_pay WHERE guild_id = ? AND user_id = ?', g, ctx.user.id);
  const paidToday = row && row.day === today ? row.paid : 0;
  const x = boosts.reduce((m, fn) => m * fn(ctx.db, g, ctx.now), chatMult(ctx.db));
  if (row && ctx.now - row.last_at < R.cooldownMs) return 0;
  // only a fingerprint of the last paid message is kept (to refuse repeats), never its text
  const print = clean === null ? null : fingerprint(clean.toLowerCase());
  if (print && row && row.last_text === print) return 0;
  const room = R.perDay * x - paidToday;
  if (room <= 0) return 0;
  const want = Math.min(room, Math.round(ctx.rng.int(R.min, R.max) * x * (1 + petBuff(ctx.db, g, ctx.user.id, 'chat', ctx.now))));   // Loose Ends: a pet pays more per message (not a higher cap)
  const paid = payFromReserve(ctx.db, economy.reserveStart, { to: wallet(g, ctx.user.id), cents: want, reason: 'chat', guildId: g, actorId: ctx.user.id, now: ctx.now });
  ctx.db.run(`INSERT INTO chat_pay (guild_id, user_id, day, paid, last_at, last_text) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET day = excluded.day, paid = excluded.paid, last_at = excluded.last_at, last_text = excluded.last_text`,
    g, ctx.user.id, today, paidToday + paid, ctx.now, print);
  if (paid > 0 && bump(ctx.db, ctx.user.id, 'chat_pay', paid) >= polygons(2500)) awardHere('chatterbox');
  return paid;
}

// ---------------------------------------------------------------- drop-ins

const WORDS = ['polygon', 'dividend', 'reserve', 'broker', 'marquez', 'bailout', 'shareholder', 'conglomerate', 'jackpot', 'lottery', 'bankrupt',
  'blackjack', 'minesweeper', 'rocket', 'derby', 'paycheck', 'overtime', 'promotion', 'savings', 'interest', 'portfolio', 'collectible', 'achievement', 'leaderboard'];
const PHRASES = ['todd is always watching', 'buy high sell low', 'the house always wins', 'i love my job', 'polygons please', 'stonks only go up', 'diamond hands', 'to the moon', 'marquez has the goods', 'pay me back'];
// [question, typed answers that count, the answer shown, wrong answers for the buttons]
type Trivia = [string, string[], string, string[]];
const TRIVIA: Trivia[] = [
  ['Who runs the shop?', ['marquez'], 'Marquez', ['Chuck', 'TODD', 'The Mayor']],
  ['How many Polygons does a daily give?', [String(economy.dailyAmount / 100)], String(economy.dailyAmount / 100), [economy.dailyAmount / 200, economy.dailyAmount / 50, economy.dailyAmount / 100 + 50].map(String)],
  ['How many shares of one company can a broker manage at most?', ['25'], '25', ['10', '50', '100']],
  ['What happens to the market when the Bank of Render Vision hits zero?', ['crash', 'acrash'], 'A crash', ['A boom', 'Nothing', 'A holiday']],
  ['What is the fee on a gift, in percent?', ['5'], '5', ['0', '2', '10']],
  ['Which Rend-Sino game has you guess red or black, then higher or lower, then inside or outside, then the suit?', ['ridethebus', 'bus'], 'Ride the Bus', ['Blackjack', 'Roulette', 'Higher or Lower']]
];

/** Birthday drop-ins: about the bot itself on its birthday, about birthdays on Render Vision's. */
const BOT_TRIVIA: Trivia[] = [
  ['Happy birthday, RendConomy! What day in November did it first come to The Render Room?', ['9', '9th', 'ninth'], '9', ['1', '11', '19']],
  ['What is the money in RendConomy called?', ['polygons', 'polygon'], 'Polygons', ['Rends', 'Coins', 'Hexes']],
  ['Who keeps the bait shop down at the docks?', ['chuck', 'chuckalfrey'], 'Chuck', ['Marquez', 'TODD', 'Mr. Glaz']],
  ['What does the 🎂 replace on the Slots reels during Birthday Week?', ['cherry', 'cherries', 'thecherry'], 'The cherry', ['The bell', 'The diamond', 'The lemon']],
  ['Who drops in to quiz everyone, just like now?', ['todd'], 'TODD', ['Marquez', 'Chuck', 'The Mayor']],
  ['What do you call the hidden market that only opens at night?', ['theunderground', 'underground', 'blackmarket', 'theblackmarket'], 'The Underground', ['The Rend-Sino', 'Main Street', 'The Docks']],
  ['How old is RendConomy turning?', [], '', []]
];
const PARTY_TRIVIA: Trivia[] = [
  ['What do you blow out on a birthday cake?', ['candles', 'candle', 'thecandles'], 'Candles', ['Balloons', 'Streamers', 'The lights']],
  ['What do you make before you blow out the candles?', ['awish', 'wish'], 'A wish', ['A speech', 'A cake', 'A promise']],
  ['Unscramble this: **YARPT**', ['party'], 'party', ['pyrat', 'tarpy', 'parity']],
  ['How many candles go on the cake for someone turning 10?', ['10', 'ten'], '10', ['1', '9', '11']],
  ['What month is the developer\'s birthday in?', ['august', 'aug'], 'August', ['November', 'December', 'June']],
  ['Quick! What goes on your head at a party?', ['partyhat', 'apartyhat'], 'A party hat', ['A crown', 'A bucket', 'Cake']]
];

export interface Question { q: string; answers: string[]; shown: string; /** the buttons: the right one is `shown` */ choices: string[] }

/** Four buttons: the right answer and three wrong ones, shuffled. */
const pick4 = (rng: Rng, right: string, wrong: string[]): string[] => {
  const set = new Set([right]);
  for (const w of rng.shuffle(wrong)) if (set.size < 4 && w && norm(w) !== norm(right)) set.add(w);
  return rng.shuffle([...set]);
};
const typo = (rng: Rng, w: string): string => { const i = rng.int(0, w.length - 2); return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2); };

export function question(m: MarketData | null, rng: Rng): Question {
  const party = partyOf();
  if (party && rng.chance(0.5)) {
    const pool = (party.kind === 'bot' ? BOT_TRIVIA : PARTY_TRIVIA).map(([q, a, s, w]): Trivia =>
      (a.length ? [q, a, s, w] : [q, [String(party.age), `${party.age}th`, `${party.age}st`, `${party.age}nd`, `${party.age}rd`], String(party.age), [party.age - 1, party.age + 1, party.age + 2].filter((x) => x > 0).map(String)]));
    const [q, answers, shown, wrong] = rng.pick(pool);
    return { q: `${party.emoji} ${q}`, answers: answers.map(norm), shown, choices: pick4(rng, shown, wrong) };
  }
  const kinds = ['math', 'scramble', 'type', 'trivia', ...(m?.companies.length ? ['ticker', 'top'] : [])];
  const kind = rng.pick(kinds);
  if (kind === 'math') {
    const a = rng.int(3, 12), b = rng.int(3, 12), c = rng.int(1, 50), n = a * b + c;
    return { q: `Quick maths: **${a} × ${b} + ${c}**`, answers: [String(n)], shown: String(n), choices: pick4(rng, String(n), [n + 1, n - 1, n + 10, n - 10, n + a, n - b].map(String)) };
  }
  if (kind === 'scramble') {
    const w = rng.pick(WORDS);
    let s = w;
    for (let i = 0; i < 10 && s === w; i++) s = rng.shuffle(w.split('')).join('');
    if (s === w) s = w.split('').reverse().join('');
    return { q: `Unscramble this: **${s.toUpperCase()}**`, answers: [w], shown: w, choices: pick4(rng, w, [...WORDS.filter((x) => x !== w && Math.abs(x.length - w.length) <= 2), typo(rng, w)]) };
  }
  if (kind === 'type') {
    const p = rng.pick(PHRASES), slips = Array.from({ length: 6 }, () => typo(rng, p)).filter((x) => x !== p);
    return { q: `Which one is spelled right? Quick!`, answers: [norm(p)], shown: p, choices: pick4(rng, p, slips) };
  }
  if (kind === 'ticker') { const c = rng.pick(m!.companies); return { q: `What is the ticker for **${c.name}**?`, answers: [norm(c.id)], shown: c.id, choices: pick4(rng, c.id, m!.companies.map((x) => x.id)) }; }
  if (kind === 'top') {
    const top = [...m!.companies].sort((x, y) => Number(m!.prices[y.id]) - Number(m!.prices[x.id]))[0]!;
    return { q: 'Which main company\'s stock is the **most expensive** right now?', answers: [norm(top.id), norm(top.name)], shown: top.id, choices: pick4(rng, top.id, m!.companies.map((x) => x.id)) };
  }
  const [q, answers, shown, wrong] = rng.pick(TRIVIA);
  return { q, answers: answers.map(norm), shown, choices: pick4(rng, shown, wrong) };
}

// Drop-ins last a minute, so they live in memory: a restart costs at most one drop-in.
interface Drop extends Question { pot: Cents; guildId: string; endsAt: number; /** pressed a wrong answer: out for this one */ out: Set<string> }
const active = new Map<string, Drop>();
const lastDrop = new Map<string, number>();

export const dropinsOff = (db: Db, g: string): boolean => db.meta(`dropins.off:${g}`) === '1';
export const dropinHome = (db: Db, g: string): string => db.meta(`dropins.channel:${g}`) ?? '';
export const setDropinsOff = (db: Db, g: string, off: boolean): void => db.setMeta(`dropins.off:${g}`, off ? '1' : '0');
export const setDropinHome = (db: Db, g: string, channelId: string): void => db.setMeta(`dropins.channel:${g}`, channelId);

/** Should TODD drop in here now? (rolls the chance, respects the gap, the switch and the home channel) */
export function shouldDrop(db: Db, g: string, channelId: string, now: number, rng: Rng): boolean {
  if (dropinsOff(db, g) || active.has(channelId)) return false;
  const home = dropinHome(db, g);
  if (home && home !== channelId) return false;
  if (now - (lastDrop.get(g) ?? 0) < CHATTER.drop.gapMs) return false;
  return rng.chance(CHATTER.drop.chance);
}

export function startDrop(m: MarketData | null, g: string, channelId: string, now: number, rng: Rng): Drop {
  const drop: Drop = { ...question(m, rng), pot: polygons(Math.round(rng.int(CHATTER.drop.potMin, CHATTER.drop.potMax) / 10) * 10), guildId: g, endsAt: now + CHATTER.drop.answerMs, out: new Set() };
  active.set(channelId, drop);
  lastDrop.set(g, now);
  return drop;
}

/** Ends an unanswered drop-in. Returns it, or null if it was already answered. */
export function expireDrop(channelId: string, drop: Drop): Drop | null {
  if (active.get(channelId) !== drop) return null;
  active.delete(channelId);
  return drop;
}

/** A press on one of a drop-in's buttons: the first right one wins; a wrong one sits that player out. */
export function pressDrop(ctx: Ctx, endsAt: number, index: number): { won: string } | { notice: string } {
  const drop = ctx.channelId ? active.get(ctx.channelId) : undefined;
  if (!drop || drop.endsAt !== endsAt || ctx.now > drop.endsAt) return { notice: 'Too late! This one is over.' };
  if (drop.out.has(ctx.user.id)) return { notice: 'You already guessed. Let someone else have a go.' };
  const pick = drop.choices[index];
  if (pick === undefined) return { notice: 'Too late! This one is over.' };
  if (norm(pick) !== norm(drop.shown) && !drop.answers.includes(norm(pick))) { drop.out.add(ctx.user.id); return { notice: `Not **${pick}**. You're out for this one.` }; }
  return { won: winDrop(ctx, drop) };
}
/** Checks a typed message against a drop-in in its channel (where the bot can read messages). Returns the win message, or null. */
export function answerDrop(ctx: Ctx, text: string): string | null {
  const drop = ctx.channelId ? active.get(ctx.channelId) : undefined;
  if (!drop || ctx.now > drop.endsAt || drop.out.has(ctx.user.id) || !drop.answers.includes(norm(text))) return null;
  return winDrop(ctx, drop);
}
function winDrop(ctx: Ctx, drop: Drop): string {
  active.delete(ctx.channelId!);
  const got = payFromReserve(ctx.db, economy.reserveStart, { to: wallet(ctx.guildId!, ctx.user.id), cents: drop.pot, reason: 'dropin', guildId: ctx.guildId, actorId: ctx.user.id, now: ctx.now });
  awardHere('quick_draw');
  bump(ctx.db, ctx.user.id, 'dropins_won');
  if (ctx.guildId) partyDid(ctx.db, ctx.guildId, ctx.user.id, 'dropin', ctx.now);
  return `**${ctx.user.name}** answered first. The answer was **${drop.shown}**. **+${format(got)}**`;
}
