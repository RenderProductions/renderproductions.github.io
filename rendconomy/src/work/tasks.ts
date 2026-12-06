// Work tasks: three kinds per company, harder at higher ranks. A task is plain data (no functions),
// so it can be stored in a session and graded after a restart.
import { emoji } from '../discord/emoji';
import type { Rng } from '../core/rng';
import { JOB_RULES } from './jobs';

export type Grade =
  | { type: 'exact'; value: string }
  | { type: 'oneOf'; values: string[] }
  | { type: 'near'; value: number; tolerance: number };

export interface Choice { label: string; value: string; style?: 'primary' | 'secondary' | 'success' | 'danger'; emoji?: string }

export interface Task {
  kind: string;
  prompt: string;
  /** Shown instead of the prompt after hideMs (memory tasks). */
  hidden?: string;
  hideMs?: number;
  limitSec: number;
  /** How the right answer is shown when someone gets it wrong. */
  shown: string;
  grade: Grade;
  choices?: Choice[];
  perRow?: number;
  /** Press several buttons in order; steps is the right order. */
  steps?: string[];
  /** Press every one of these, in any order (a wrong press ends it). */
  pickAll?: string[];
}

export const normalize = (s: string): string => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function isRight(task: Task, answer: string): boolean {
  const a = normalize(answer);
  const g = task.grade;
  if (g.type === 'exact') return a === g.value;
  if (g.type === 'oneOf') return g.values.includes(a);
  const v = Number(a.replace(/[%\s+]/g, ''));
  return Number.isFinite(v) && Math.abs(v - g.value) <= g.tolerance;
}

// ---------------------------------------------------------------- content

const RRM_POSTS = {
  ban: ['FREE NITRO click my link now', 'you are all trash and should leave', 'spamspamspamspamspamspamspam',
    'DM me for cheap Polygons for real money', 'selling accounts, cheap, dm', '@everyone @everyone @everyone JOIN MY SERVER'],
  warn: ['ugh this channel is so dead lol jk... unless?', 'stop being so dumb about the market', 'whos selling RRM rn im gonna find you',
    'posting this meme in every channel brb', 'ALL CAPS BECAUSE IM EXCITED ABOUT NACHOS'],
  ok: ['anyone want to play later?', 'whats the RRM price today', 'just made Line Cook at De Nacho lets go', 'gm everyone',
    'is the market open yet?', 'TODD said hi to me once', 'bought the dip, wish me luck']
};
const RRM_LINKS = {
  safe: ['renderproductions.github.io', 'discord.gg/D2v4EsuZBU', 'renderproductions.github.io/rend-conomy'],
  fake: ['renderproductions.github.io.free-nitro.ru', 'rendrproductions.github.io', 'renderproductions-github.io.xyz',
    'discord-gift.com/render', 'dlscord.gg/D2v4EsuZBU', 'free-polygons.store/render', 'render-room.giveaway.click']
};
const RRM_RULES: [string, string[]][] = [
  ['Spam', ['spamspamspamspamspamspam', 'posting the same meme in every channel', '@everyone @everyone @everyone']],
  ['Be respectful', ['you are all trash and should leave', 'nobody likes you, quit', 'imagine being this bad at the market']],
  ['No scams', ['DM me for cheap Polygons for real money', 'FREE NITRO click my link now', 'send me 500 Polygons, I will send back 1000']],
  ['Stay on topic', ['anyway here is my 40 paragraph fanfic in #market', 'who wants to talk about taxes in #nacho-pics', 'posting my grocery list in #announcements']]
];
const NACH_ITEMS: [string, string][] = [['cheese', '🧀'], ['jalapeno', '🌶️'], ['salsa', '🍅'], ['guac', '🥑'], ['beans', '🫘'], ['sour cream', '🥛'], ['chips', '🌽']];
const BLU_ORDERS: [string, string][] = [
  ['roof walls foundation', 'foundation walls roof'], ['walls roof foundation', 'foundation walls roof'],
  ['paint drywall frame', 'frame drywall paint'], ['drywall paint frame', 'frame drywall paint']
];
const BLU_ORDERS_4 = ['survey dig pour frame', 'frame wire drywall paint', 'plan dig foundation walls', 'walls roof windows paint'];
const BLU_TOOLS: [string, string][] = [['hammering in nails', 'hammer'], ['cutting a plank', 'saw'], ['tightening a bolt', 'wrench'],
  ['making a hole for a screw', 'drill'], ['checking a shelf is straight', 'level'], ['spreading mortar', 'trowel']];
const BSTG_BUGS: [string, string][] = [['🟩', '👾'], ['🟩', '🟥'], ['🟦', '🟪'], ['⬜', '⬛'], ['🟩', '🟢'], ['🟦', '🔵']]; // later ones are sneakier
const ARROWS: [string, string][] = [['up', '⬆️'], ['down', '⬇️'], ['left', '⬅️'], ['right', '➡️']];

// Raid Alert: real members and the bots that came with the raid
const RRM_MEMBERS = ['NachoFan22', 'quietkoi', 'BuilderBen', 'MarketMaya', 'pixelpaws', 'Juniper.exe', 'tacoTuesday', 'SlowRiver', 'gremlin_gwen', 'LateNightLeo', 'mossy', 'DividendDan'];
const RRM_BOTS = ['xX_FreeNitro_Xx', 'nitro-gift-4821', 'Crypto_Giveaway_2026', 'user83920174', 'polygon.seller.bot', 'claim-your-prize', 'h0t_singles_bot', 'airdrop_official_77', 'Steam Gift Card', 'dm_me_for_robux'];
// Appeal Review: what they were banned for, what they wrote, and whether they get another chance
const RRM_APPEALS: [string, string, 'unban' | 'keep'][] = [
  ['Spam (posted a meme in every channel)', 'Sorry, that was dumb of me. I didn\'t know it went to every channel. Won\'t happen again.', 'unban'],
  ['Spam (@everyone ping)', 'my little brother grabbed my phone, I changed my password. really sorry about the ping', 'unban'],
  ['Off topic (long rant in #announcements)', 'I posted in the wrong channel, my bad. I\'ll keep it in #general.', 'unban'],
  ['Scam (selling Polygons for real money)', 'it wasnt a scam i was just selling them cheap, unban me or ill make an alt', 'keep'],
  ['Scam (fake Nitro link)', 'Not my fault, someone hacked me. Anyway can I get my stuff back? Also check out my new server', 'keep'],
  ['Harassment (insulting another member)', 'they started it and they deserved it honestly', 'keep'],
  ['Be respectful (rude to a mod)', 'I was having a really bad day and took it out on the mod. I apologized to them in DMs. Sorry.', 'unban'],
  ['Raid (joined with 20 bot accounts)', 'lol it was a joke, relax. unban', 'keep']
];
// Plate It: a ticket written out the way the line cook reads it
const PLATE_WORDS = ['Start with', 'then', 'then', 'then', 'and finish with'];
// Spot the Fraud: vendors on the BNW books
const BNW_VENDORS = ['De Nacho Catering', 'BLU Supply Co.', 'Marquez\'s Shop', 'Render Room Hosting', 'Bastardly Glory Licenses', 'Chuck\'s Docks', 'Office Paper Plus', 'City Water'];
// Patch-Note Check: what changed, in Bastardly Glory's patch notes
const BSTG_STATS = ['sword damage', 'jump height', 'reload time', 'dragon health', 'shield block', 'potion heal', 'sprint speed', 'arrow damage'];
const BSTG_LEVELS = ['Tutorial', 'Sewers', 'Castle', 'Lava Pits', 'Sky Bridge', 'Final Boss'];

export const KINDS: Record<string, string[]> = {
  RRM: ['queue', 'links', 'rule', 'raid', 'appeal'], NACH: ['order', 'memory', 'count', 'plate', 'rushhour'], BLU: ['steps', 'bricks', 'tool', 'measure'],
  BNW: ['math', 'sheet', 'percent', 'fraud', 'books'], BSTG: ['tile', 'grid', 'repro', 'patchcheck', 'split']
};
const MEMORY_KINDS = ['memory', 'repro'];

export interface TaskOptions {
  rush?: boolean;
  /** The worker's rank, 0-3: higher ranks get harder versions. */
  tier?: number;
  /** For BNW's percent task: a real price from about an hour ago, if available. */
  priceHistory?: { ticker: string; hourAgo: number; now: number };
  /** Force a kind (tests). */
  kind?: string;
}

/** Buttons for a number answer: the right one and three close ones (the usual slips), shuffled. */
export function numberChoices(rng: Rng, ans: number, slips: number[]): Choice[] {
  const set = new Set<number>([ans]);
  for (const d of rng.shuffle(slips)) { if (set.size >= 4) break; if (ans + d >= 0) set.add(ans + d); }
  for (let d = 2; set.size < 4; d++) set.add(ans + d);
  return rng.shuffle([...set]).map((n) => ({ label: String(n), value: String(n) }));
}

export function makeTask(style: string, rng: Rng, opts: TaskOptions = {}): Task {
  const { rush = false, tier: t = 0 } = opts;
  const tier = Math.max(0, Math.min(3, t));
  const kinds = KINDS[style] ?? KINDS.RRM!;
  const usable = rush ? kinds.filter((k) => !MEMORY_KINDS.includes(k)) : kinds;
  const kind = opts.kind && kinds.includes(opts.kind) ? opts.kind : rng.pick(usable);
  const head = (s: string) => (rush ? '' : s + ' ');
  const limitSec = rush ? JOB_RULES.limits.rush : JOB_RULES.limits.task;
  const exact = (v: string): Grade => ({ type: 'exact', value: normalize(v) });

  switch (kind) {
    // ---------------- Render Room ----------------
    case 'queue': {
      const options = tier >= 1 ? ['ban', 'warn', 'ok'] as const : ['ban', 'ok'] as const;
      const right = rng.pick(options);
      return { kind, limitSec, grade: exact(right), shown: right === 'ok' ? 'OK' : right,
        prompt: `🛡️ ${head('**Render Room mod queue.**')}A member posted:\n> ${rng.pick(RRM_POSTS[right])}\n${tier >= 1 ? 'Ban, warn, or OK?' : 'Ban them, or OK?'}`,
        choices: options.map((o) => ({ label: o === 'ok' ? 'OK' : o[0]!.toUpperCase() + o.slice(1), value: o, style: o === 'ban' ? 'danger' : o === 'ok' ? 'success' : 'primary' })) };
    }
    case 'links': {
      const safe = rng.pick(RRM_LINKS.safe);
      const list = rng.shuffle([safe, ...rng.shuffle(RRM_LINKS.fake).slice(0, 2 + tier)]);
      const n = String(list.indexOf(safe) + 1);
      return { kind, limitSec, grade: { type: 'oneOf', values: [n, normalize(safe)] }, shown: `${n}. ${safe}`,
        prompt: `🛡️ ${head('**Render Room:**')}someone asks which link is safe. Which one is the **real** one?\n${list.map((l, i) => `**${i + 1}.** \`${l}\``).join('\n')}`,
        choices: list.map((_, i) => ({ label: String(i + 1), value: String(i + 1) })) };
    }
    case 'rule': {
      const rules = rng.shuffle(RRM_RULES).slice(0, tier >= 2 ? 4 : 3);
      const [right, posts] = rng.pick(rules);
      return { kind, limitSec, grade: exact(right), shown: right,
        prompt: `🛡️ ${head('**Render Room:**')}which rule does this break?\n> ${rng.pick(posts)}`,
        choices: rules.map(([r]) => ({ label: r, value: normalize(r) })) };
    }
    // ---------------- De Nacho ----------------
    case 'order': {
      const parts = [`${rng.int(1, 5)} cheese`, `${rng.int(1, 4)} jalapeno`, rng.pick(['salsa', 'guac', 'beans', 'sour cream'])];
      if (tier >= 2) parts.push(rng.pick(['extra chips', 'no onions', 'light salt', 'double guac']));
      if (tier >= 3) parts.splice(1, 0, `${rng.int(2, 6)} beans`);
      const ans = parts.join(' ');
      // the tickets on the rail: the right one and some that are off by one thing
      const tickets = new Set([ans]);
      for (let tries = 0; tickets.size < 4 && tries < 40; tries++) {
        const q = [...parts], i = rng.int(0, q.length - 1), m = /^(\d+) (.+)$/.exec(q[i]!);
        if (m) q[i] = `${Math.max(1, Number(m[1]) + rng.pick([-1, 1, 2]))} ${m[2]}`;
        else q[i] = rng.pick(['salsa', 'guac', 'beans', 'sour cream', 'extra chips', 'no onions', 'light salt', 'double guac'].filter((x) => x !== q[i]));
        tickets.add(q.join(' '));
      }
      const list = rng.shuffle([...tickets]);
      return { kind, limitSec, grade: { type: 'oneOf', values: [normalize(ans), String(list.indexOf(ans) + 1)] }, shown: ans,
        prompt: `🧀 ${head('**De Nacho, order up!**')}The customer wants:\n\`${ans}\`\nWhich ticket matches it **exactly**?\n${list.map((t, i) => `**${i + 1}.** \`${t}\``).join('\n')}`,
        choices: list.map((_, i) => ({ label: String(i + 1), value: String(i + 1) })) };
    }
    case 'memory': {
      const order = Array.from({ length: 3 + Math.min(tier, 2) }, () => rng.pick(NACH_ITEMS));
      const steps = order.map(([w]) => w);
      const hideMs = tier >= 3 ? 3000 : 4000;
      return { kind, limitSec: JOB_RULES.limits.memory, grade: exact(steps.join(' ')), shown: steps.join(', '), steps, hideMs,
        prompt: `🧠 **De Nacho, memory order!** Remember it; it disappears in ${hideMs / 1000} seconds:\n## ${order.map(([, e]) => e).join(' ')}\n-# ${steps.join(', ')}`,
        hidden: `🧠 **De Nacho, memory order!** Build it from memory: press the ingredients **in order**.\n## ${order.map(() => '❔').join(' ')}`,
        choices: NACH_ITEMS.map(([w, e]) => ({ label: w, value: w, emoji: e })) };
    }
    case 'count': {
      const item = rng.pick(['cheese', 'jalapeno', 'salsa']);
      const orders = Array.from({ length: 3 + Math.min(tier, 2) }, () => {
        const a = rng.int(0, 3 + tier), b = rng.int(0, 3);
        const side = `${b || 1} ${rng.pick(['guac', 'beans', 'chips'])}`;
        return [a, a ? `${a} ${item} ${side}` : side] as const;
      });
      const n = orders.reduce((s, [a]) => s + a, 0), total = String(n);
      return { kind, limitSec, grade: exact(total), shown: total,
        prompt: `🧀 ${head('**De Nacho inventory check.**')}How many **${item}** are in these orders, in total?\n${orders.map(([, o]) => `• \`${o}\``).join('\n')}`,
        choices: numberChoices(rng, n, [-1, 1, -2, 2, 3]) };
    }
    // ---------------- Builder's League United ----------------
    case 'steps': {
      let shown: string, right: string;
      if (tier >= 2) { right = rng.pick(BLU_ORDERS_4); shown = rng.shuffle(right.split(' ')).join(' '); if (shown === right) shown = right.split(' ').reverse().join(' '); }
      else [shown, right] = rng.pick(BLU_ORDERS);
      const perms = new Set([right]);
      while (perms.size < 3) perms.add(rng.shuffle(right.split(' ')).join(' '));
      const opts = rng.shuffle([...perms]);
      return { kind, limitSec, grade: { type: 'oneOf', values: [normalize(right), String(opts.indexOf(right) + 1)] }, shown: right,
        prompt: `🏗️ ${head('**BLU build crew:**')}put these steps in the right order:\n\`${shown}\``,
        choices: opts.map((x, i) => ({ label: x, value: String(i + 1) })) };
    }
    case 'bricks': {
      const per = rng.int(4, 8 + tier * 4), rows = rng.int(3, 6 + tier * 3), extra = tier >= 2 ? rng.int(2, 9) : 0;
      const n = per * rows + extra, ans = String(n);
      return { kind, limitSec, grade: exact(ans), shown: ans,
        prompt: `🧱 ${head('**BLU supply run.**')}A wall is **${rows}** rows of **${per}** bricks${extra ? `, plus **${extra}** spares` : ''}. How many bricks do you order?`,
        choices: numberChoices(rng, n, [per, -per, rows, -rows, ...(extra ? [-extra] : [1, -1])]) };
    }
    case 'tool': {
      const opts = rng.shuffle(BLU_TOOLS).slice(0, 3 + tier);
      const [what, tool] = rng.pick(opts);
      return { kind, limitSec, grade: exact(tool), shown: tool,
        prompt: `🔧 ${head('**BLU build crew:**')}which tool do you grab for **${what}**?`,
        choices: rng.shuffle(opts).map(([, x]) => ({ label: x, value: x })) };
    }
    // ---------------- Business Numbers Working ----------------
    case 'math': {
      const op = rush ? 'plus' : rng.pick(tier >= 1 ? ['plus', 'minus', 'times'] : ['plus', 'minus']);
      const big = 1 + tier;
      let x: number, y: number, ans: number, sign: string;
      if (op === 'plus') { x = rng.int(12, 50 * big); y = rng.int(12, 40 * big); ans = x + y; sign = '+'; }
      else if (op === 'minus') { x = rng.int(50, 60 * big); y = rng.int(11, 49); ans = x - y; sign = '−'; }
      else { x = rng.int(12, 15 + 10 * tier); y = rng.int(3, 6 + 2 * tier); ans = x * y; sign = '×'; }
      if (tier >= 3 && !rush) {
        const z = rng.int(5, 30);
        return { kind, limitSec, grade: exact(String(ans + z)), shown: String(ans + z), prompt: `📊 **BNW needs these numbers, fast:** what is **${x} ${sign} ${y} + ${z}**?`,
          choices: numberChoices(rng, ans + z, [-1, 1, 10, -10, -z, 2]) };
      }
      return { kind, limitSec, grade: exact(String(ans)), shown: String(ans), prompt: `📊 ${head('**BNW needs these numbers, fast:**')}what is **${x} ${sign} ${y}**?`,
        choices: numberChoices(rng, ans, op === 'times' ? [x, -x, y, -y, 10] : [-1, 1, 10, -10, 2]) };
    }
    case 'sheet': {
      const n = tier >= 3 ? 5 : 4;
      const bad = rng.int(1, n);
      const lines = Array.from({ length: n }, (_, i) => {
        const a = rng.int(10, 60 + tier * 40), b = rng.int(10, 60 + tier * 40);
        const off = tier >= 2 ? rng.pick([1, -1, 10, -10]) : rng.pick([7, -6, 9, -11]);
        return `Row ${i + 1}  ${a} + ${b} = ${a + b + (i + 1 === bad ? off : 0)}`;
      });
      return { kind, limitSec, grade: { type: 'oneOf', values: [String(bad), `row ${bad}`, `row${bad}`] }, shown: `Row ${bad}`,
        prompt: `📊 ${head('**BNW audit.**')}One row of this spreadsheet is wrong. Which one?\n\`\`\`\n${lines.join('\n')}\n\`\`\``,
        choices: Array.from({ length: n }, (_, i) => ({ label: `Row ${i + 1}`, value: String(i + 1) })) };
    }
    case 'percent': {
      let from: number, to: number, who: string;
      const h = opts.priceHistory;
      if (h && h.hourAgo > 1 && Math.abs(h.now / h.hourAgo - 1) >= 0.005) {
        from = h.hourAgo; to = h.now;
        who = `**${h.ticker}** was ⬡${from.toFixed(2)} an hour ago and is ⬡${to.toFixed(2)} now`;
      } else {
        from = rng.int(10, 90); to = Math.round(from * (1 + rng.int(-40, 60) / 100) * 100) / 100;
        if (to === from) to = from + 1;
        who = `A stock went from ⬡${from.toFixed(2)} to ⬡${to.toFixed(2)}`;
      }
      const pct = (to / from - 1) * 100, r = Math.round(pct);
      const picks = new Set([r]);
      if (Math.abs(r) >= 2) picks.add(-r);   // the classic slip: the right size, the wrong direction
      for (const d of rng.shuffle([3, -3, 5, -5, 8, -8])) if (picks.size < 4) picks.add(r + d);
      return { kind, limitSec, grade: { type: 'near', value: pct, tolerance: tier >= 2 ? 0.5 : 1 }, shown: `about ${r}%`,
        prompt: `${emoji('stonks')} ${head('**BNW analyst desk.**')}${who}. By about what **percent** did it change?`,
        choices: rng.shuffle([...picks]).map((n) => ({ label: `${n > 0 ? '+' : ''}${n}%`, value: String(n) })) };
    }
    // ---------------- Bastardly Glory ----------------
    case 'tile': {
      const g = rng.int(1, 8);
      const [ok, bug] = BSTG_BUGS[Math.min(BSTG_BUGS.length - 1, rng.int(0, 1) + tier)]!;
      return { kind, limitSec, grade: exact(String(g)), shown: String(g),
        prompt: `🎮 ${head('**Bastardly Glory playtest.** The build ships soon.')}Which tile is glitched? (1-8, left to right):\n${Array.from({ length: 8 }, (_, i) => (i + 1 === g ? bug : ok)).join('')}`,
        choices: Array.from({ length: 8 }, (_, i) => ({ label: String(i + 1), value: String(i + 1) })), perRow: 4 };
    }
    case 'grid': {
      const size = tier >= 2 ? 4 : 3;
      const [ok, bug] = BSTG_BUGS[Math.min(BSTG_BUGS.length - 1, rng.int(0, 1) + tier)]!;
      const cell = rng.int(0, size * size - 1);
      const name = (i: number) => 'ABCD'[Math.floor(i / size)]! + ((i % size) + 1);
      const grid = Array.from({ length: size }, (_, r) => `\`${'ABCD'[r]}\` ` + Array.from({ length: size }, (_, c) => (r * size + c === cell ? bug : ok)).join('')).join('\n');
      return { kind, limitSec, grade: exact(name(cell)), shown: name(cell),
        prompt: `🎮 ${head('**Bastardly Glory playtest.**')}Find the glitched tile (rows ${'ABCD'.slice(0, size).split('').join(', ')}, columns 1-${size}):\n${grid}`,
        choices: Array.from({ length: size * size }, (_, i) => ({ label: name(i), value: name(i).toLowerCase() })), perRow: size };
    }
    case 'repro': {
      const seq = Array.from({ length: 3 + tier }, () => rng.pick(ARROWS));
      const steps = seq.map(([w]) => w);
      const hideMs = tier >= 3 ? 3000 : 4000;
      return { kind, limitSec: JOB_RULES.limits.memory, grade: exact(steps.join(' ')), shown: steps.join(', '), steps, hideMs,
        prompt: `🎮 **Bastardly Glory bug report:** the game crashes after this combo. Remember it; it disappears in ${hideMs / 1000} seconds:\n## ${seq.map(([, e]) => e).join(' ')}`,
        hidden: `🎮 **Reproduce the bug.** Press the combo **in order**.\n## ${seq.map(() => '❔').join(' ')}`,
        choices: ARROWS.map(([w, e]) => ({ label: w, value: w, emoji: e })) };
    }
    // ---------------- December 5th, 2026: An Update Sized Update ----------------
    case 'raid': {
      const nBots = Math.min(4, 2 + Math.floor(tier / 2) + rng.int(0, 1)), nPeople = 5 - nBots + Math.min(tier, 2);
      const bots = rng.shuffle(RRM_BOTS).slice(0, nBots), people = rng.shuffle(RRM_MEMBERS).slice(0, nPeople);
      const joined = rng.shuffle([...bots, ...people]);
      return { kind, limitSec, grade: exact([...bots].map(normalize).sort().join(' ')), shown: bots.join(', '), pickAll: bots.map(normalize),
        prompt: `🚨 ${head('**Render Room raid alert!**')}${joined.length} accounts joined in the same second. Press **every bot** (and only the bots).`,
        choices: joined.map((n) => ({ label: n, value: normalize(n) })), perRow: 4 };
    }
    case 'appeal': {
      const [why, text, verdict] = rng.pick(RRM_APPEALS);
      return { kind, limitSec, grade: exact(verdict), shown: verdict === 'unban' ? 'Unban' : 'Keep banned',
        prompt: `🛡️ ${head('**Render Room ban appeal.**')}Banned for: **${why}**\nTheir appeal:\n> ${text}\nOwning up to it gets a second chance; scams, raids and excuses don't.`,
        choices: [{ label: 'Unban', value: 'unban', style: 'success' }, { label: 'Keep banned', value: 'keep', style: 'danger' }] };
    }
    case 'plate': {
      const n = 3 + Math.min(tier, 2);
      const order = rng.shuffle(NACH_ITEMS).slice(0, n);
      const steps = order.map(([w]) => w);
      const words = order.map(([w], i) => `${i === 0 ? PLATE_WORDS[0] : i === n - 1 ? PLATE_WORDS[4] : PLATE_WORDS[i]} **${w}**`).join(', ');
      return { kind, limitSec, grade: exact(steps.join(' ')), shown: steps.join(', '), steps,
        prompt: `🧀 ${head('**De Nacho, plate it!**')}The ticket says: ${words}.\nPress the ingredients **in that order**.`,
        choices: NACH_ITEMS.map(([w, e]) => ({ label: w, value: w, emoji: e })) };
    }
    case 'rushhour': {
      const n = 3 + Math.min(tier, 2);
      const start = rng.int(11 * 60, 13 * 60);
      const nums = rng.shuffle(Array.from({ length: n }, (_, i) => 20 + i * rng.int(1, 3) + rng.int(0, 40)));
      let at = start;
      const tickets = Array.from(new Set(nums)).slice(0, n).map((num, i) => ({ num: String(num), at: i ? (at += rng.int(1, 5)) : at }));   // a few minutes apart, never at the same minute
      const shuffled = rng.shuffle(tickets);
      const clock = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}`;
      const steps = [...tickets].sort((a, b) => a.at - b.at).map((x) => x.num);
      return { kind, limitSec, grade: exact(steps.join(' ')), shown: steps.map((x) => `#${x}`).join(', '), steps,
        prompt: `🔥 ${head('**De Nacho rush hour!**')}Tickets are piling up. Send them out **oldest first**:\n${shuffled.map((x) => `• Ticket **#${x.num}** · in at ${clock(x.at)}`).join('\n')}`,
        choices: shuffled.map((x) => ({ label: `#${x.num}`, value: x.num })) };
    }
    case 'measure': {
      if (tier < 2 || rng.chance(0.5)) {
        const ft = rng.int(6, 12 + tier * 6), gap = tier >= 1 && rng.chance(0.5) ? 24 : 16;
        const n = Math.floor((ft * 12) / gap) + 1;
        return { kind, limitSec, grade: exact(String(n)), shown: String(n),
          prompt: `🏗️ ${head('**BLU, measure twice.**')}A **${ft} ft** wall needs a stud every **${gap} inches**, plus one at each end. How many studs?\n-# ${ft} ft = ${ft * 12} inches`,
          choices: numberChoices(rng, n, [-1, 1, 2, -2]) };
      }
      const board = rng.pick([8, 10, 12, 16]), cut = rng.pick([1.5, 2, 2.5, 3, 4].filter((c) => c < board));
      const n = Math.floor(board / cut);
      return { kind, limitSec, grade: exact(String(n)), shown: String(n),
        prompt: `🏗️ ${head('**BLU, measure twice.**')}You need **${cut} ft** pieces. How many whole pieces come out of a **${board} ft** board?`,
        choices: numberChoices(rng, n, [1, -1, 2]) };
    }
    case 'fraud': {
      const n = 4 + (tier >= 2 ? 1 : 0);
      const used = new Set<number>();
      const rows = Array.from({ length: n }, () => {
        let inv: number; do inv = rng.int(1000, 1999); while (used.has(inv)); used.add(inv);
        return { inv, vendor: rng.pick(BNW_VENDORS), day: rng.int(1, 4), amt: rng.int(40, 900) + rng.int(0, 99) / 100 };
      });
      let fake: number;
      if (tier >= 1 && rng.chance(0.6)) {   // billed twice: the second copy of an earlier receipt is the fake
        const a = rng.int(0, n - 2); fake = rng.int(a + 1, n - 1);
        rows[fake] = { ...rows[a]!, day: Math.min(4, rows[a]!.day + rng.int(0, 1)) };
      } else { fake = rng.int(0, n - 1); rows[fake]!.day = rng.int(9, 28); }   // dated after today
      const label = (i: number) => `Receipt ${String.fromCharCode(65 + i)}`;
      return { kind, limitSec, grade: { type: 'oneOf', values: [String(fake + 1), normalize(label(fake)), String.fromCharCode(97 + fake)] }, shown: label(fake),
        prompt: `🧾 ${head('**BNW, spot the fraud.**')}Today is December 5th. One of these receipts is fake: billed twice (the same invoice number again) or dated in the future.\n\`\`\`\n${rows.map((x, i) => `${String.fromCharCode(65 + i)}  #${x.inv}  Dec ${String(x.day).padStart(2, ' ')}  ${x.vendor.padEnd(24)} ⬡${x.amt.toFixed(2)}`).join('\n')}\n\`\`\``,
        choices: rows.map((_, i) => ({ label: label(i), value: String(i + 1) })) };
    }
    case 'books': {
      const open_ = rng.int(5, 20) * 10, sales = Array.from({ length: 2 + Math.min(tier, 2) }, () => rng.int(12, 60 + tier * 30));
      const refund = rng.int(5, 30), payout = tier >= 2 ? rng.int(10, 40) : 0;
      const n = open_ + sales.reduce((a, b) => a + b, 0) - refund - payout;
      return { kind, limitSec, grade: exact(String(n)), shown: String(n),
        prompt: `📊 ${head('**BNW, balance the books.**')}The register opened with **⬡${open_}**. Sales: ${sales.map((x) => `**+${x}**`).join(', ')}. A refund: **−${refund}**${payout ? `. Petty cash out: **−${payout}**` : ''}. What should be in the register now?`,
        choices: numberChoices(rng, n, [refund, -refund, 10, -10, 2 * refund]) };
    }
    case 'patchcheck': {
      const stat = rng.pick(BSTG_STATS), before = rng.int(6, 20) * 5;
      const up = rng.chance(0.5), by = rng.pick([5, 10, 15, 20, 25]);
      const after = up ? before + by : before - by;
      const fixed = rng.chance(0.5);
      const pct = tier >= 2 && rng.chance(0.5);
      const note = pct ? `${up ? 'Increased' : 'Reduced'} ${stat} by ${Math.round((by / before) * 100)}%` : `${up ? 'Increased' : 'Reduced'} ${stat} from ${before} to ${after}`;
      const seen = fixed ? after : rng.pick([before, up ? before - by : before + by, after + (up ? by : -by)]);
      return { kind, limitSec, grade: exact(fixed || seen === after ? 'fixed' : 'not'), shown: fixed || seen === after ? 'It shipped' : 'It did not ship',
        prompt: `📝 ${head('**Bastardly Glory patch-note check.**')}The patch note says:\n> ${note}${pct ? ` (it was ${before})` : ''}.\nIn the new build, ${stat} is **${seen}**. Did the change ship?`,
        choices: [{ label: 'It shipped', value: 'fixed', style: 'success' }, { label: 'It did not', value: 'not', style: 'danger' }] };
    }
    case 'split': {
      const n = 4 + Math.min(tier, 2);
      const levels = BSTG_LEVELS.slice(0, n);
      const secs = levels.map(() => rng.int(40, 120));
      const slow = rng.int(0, n - 1);
      secs[slow] = Math.max(...secs.filter((_, i) => i !== slow)) + rng.int(4 - Math.min(tier, 2), 20 - tier * 4);   // one clear winner, closer at higher ranks
      let run = 0;
      const t = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
      return { kind, limitSec, grade: exact(normalize(levels[slow]!)), shown: levels[slow]!,
        prompt: `⏱️ ${head('**Bastardly Glory speedrun.**')}The timer shows the **running total** at the end of each level. Which level took the longest?\n\`\`\`\n${levels.map((l, i) => `${l.padEnd(11)} ${t((run += secs[i]!))}`).join('\n')}\n\`\`\``,
        choices: levels.map((l) => ({ label: l, value: normalize(l) })), perRow: 3 };
    }
  }
  return makeTask('RRM', rng, { ...opts, kind: undefined });
}
