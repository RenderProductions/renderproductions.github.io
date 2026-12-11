// Render's File Tycoon on the site (games/rft): cashing out what you earned in the game into your RendConomy
// wallet, and the game's achievements. The game runs in the browser, so the bot can't watch it. Since the logic recode
// (Dec 9, 2026) a cash-out sends the player's real board, and the bot runs that board with the game's own engine
// (games/rft/js/engine.js, the same file the page runs) to see what it earns a second. What's paid can't be more than
// that rate times the time since the last cash-out, and the board has to be one the player could have paid for out
// of earnings the bot already believed. What's been credited is remembered per player, so nothing pays twice.
import { economy } from '../config';
import { award, getProgress, setProgress } from '../achievements/achievements';
import { BY_ID } from '../achievements/list';
import type { Db } from '../core/db';
import { payFromReserve, siteCut } from '../core/economy';
import { wallet } from '../core/ledger';
import { format, polygons } from '../core/money';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const RFT = {
  /** ⬡0.50 to your wallet for every ⬡1,000 earned in the game (December 8th, 2026: was ⬡5). */
  perThousand: polygons(0.5),
  /** No honest game gets near this. */
  maxEarned: 1e15,
  /** The first checked cash-out counts the time since the last cash-out before the check (or this long, for someone
   *  who never cashed out), so earnings saved up before it aren't lost. */
  firstWindowMs: 14 * 86_400_000,
  /** The longest stretch one cash-out counts (a month), however long since the last one. */
  maxWindowMs: 30 * 86_400_000,
  /** Headroom on top of what the board earns at the best market prices, so an honest game is never short-changed. */
  slack: 1.25,
  /** Polygons a game can get without earning them (the starting money, the backstage bonus, terminal codes). */
  giftAllowance: 25_000,
  achievements: ['rft_first_byte', 'rft_six_figures', 'rft_gregulator', 'rft_fresh_install', 'rft_contractor', 'rft_backdoor']
};

// ---------------------------------------------------------------- the game's own engine and numbers
const GAME = path.join(__dirname, '..', '..', '..', '..', 'games', 'rft');
export const RFT_DATA_FILE = path.join(GAME, 'data', 'rft.json');
export const RFT_ENGINE_FILE = path.join(GAME, 'js', 'engine.js');
interface World { totalEarned: number; nodes: Record<string, unknown> }
interface Engine {
  prepare(raw: unknown): Prepared;
  unpack(D: Prepared, s: string): World | null;
  pack(D: Prepared, W: World): string;
  cost(D: Prepared, W: World): number;
  rate(D: Prepared, W: World, opts?: { market?: () => number }): number;
}
interface Prepared { pace: { startMoney: number }; market: { max: number } }
let engine: Engine | null = null, prepared: Prepared | null = null;
const load = (): { E: Engine; D: Prepared } => {
  engine ??= createRequire(__filename)(RFT_ENGINE_FILE) as Engine;
  prepared ??= engine.prepare(JSON.parse(fs.readFileSync(RFT_DATA_FILE, 'utf8')));
  return { E: engine, D: prepared };
};
/** A packed board as the engine's world, or null if the game couldn't have made it. */
export function rftBoard(packed: string): World | null { const { E, D } = load(); return E.unpack(D, packed); }
/** What a board cost to build, in game ⬡ (hardware included). */
export function rftCost(W: World): number { const { E, D } = load(); return E.cost(D, W); }
/** What a board earns a second at the best market prices, in game ⬡ (the engine runs it from empty). Recent answers
 *  are kept, since players cash out the same board again and again. */
const rates = new Map<string, number>();
export function rftRate(W: World): number {
  const { E, D } = load(), key = E.pack(D, W);
  let r = rates.get(key);
  if (r === undefined) {
    r = E.rate(D, W, { market: () => D.market.max });
    rates.set(key, r);
    if (rates.size > 200) rates.delete(rates.keys().next().value!);
  }
  return r;
}

/** Game ⬡ from the player's current save that has already been turned into wallet Polygons. */
const credited = (db: Db, u: string) => getProgress(db, u, 'rft_credited');
/** Game ⬡ cashed out from saves the player has since started over from (a new board, another browser). */
const banked = (db: Db, u: string) => getProgress(db, u, 'rft_banked');

export function rftStatus(db: Db, userId: string, _now = Date.now()) {
  return {
    credited: credited(db, userId), perThousand: RFT.perThousand / 100,
    achievements: RFT.achievements.filter((id) => db.get('SELECT 1 FROM achievements WHERE user_id = ? AND id = ?', userId, id))
  };
}

/** Pays for game ⬡ earned since the last cash-out, as far as the player's real board could have earned it. */
export function rftCashout(db: Db, guildId: string, userId: string, raw: string, now = Date.now()): string {
  let r: { e?: unknown; p?: unknown };
  try { r = JSON.parse(raw) as typeof r; } catch { return 'That cash-out could not be read.'; }
  if (!r || typeof r !== 'object') return 'That cash-out could not be read.';
  if (typeof r.p !== 'string') return 'File Tycoon was updated. Refresh the game\'s page, then cash out again.';
  let earned = Number(r.e);
  const no = 'RendConomy looked at those numbers and didn\'t believe them. Nothing paid.';
  if (!Number.isFinite(earned) || earned < 0 || earned > RFT.maxEarned) return no;
  earned = Math.floor(earned);
  const board = rftBoard(r.p);
  if (!board) return no;
  // A game's total never goes down, so a lower one is a new save: what the old save cashed out is banked and the new
  // save counts from zero (December 11th, 2026: before this, a fresh board never had anything to cash out until it
  // passed everything the old one had). Paying twice is still impossible: a cash-out is capped by what the board
  // could earn since the last cash-out, whichever save it comes from.
  if (earned < credited(db, userId)) {
    setProgress(db, userId, 'rft_banked', banked(db, userId) + credited(db, userId));
    setProgress(db, userId, 'rft_credited', 0);
  }
  const fresh = earned - credited(db, userId);
  if (fresh < 1000) return `Nothing new to cash out yet: every ⬡1,000 you earn in the game is worth ${format(RFT.perThousand)}.`;
  // the time this cash-out counts: since the last one (the first time: since the last cash-out before the check, or
  // two weeks for someone who never cashed out); never more than a month
  const at = getProgress(db, userId, 'rft_since') || getProgress(db, userId, 'rft_at') || now - RFT.firstWindowMs;
  const window = Math.min(RFT.maxWindowMs, Math.max(0, now - at));
  // the board has to be one the player could have bought: out of what the bot already paid for, plus what the last
  // board it believed could have earned since (the very first time, out of what the game says it earned)
  const known = getProgress(db, userId, 'rft_rate');   // ⬡ a second × 1000, of the last board it believed
  const before = known / 1000;
  const budget = RFT.giftAllowance + banked(db, userId) + credited(db, userId) + (known ? before * RFT.slack * window / 1000 : fresh);
  const fits = rftCost(board) <= budget;
  if (!fits && !known) return no;
  const boardRate = fits ? rftRate(board) : 0;
  const rate = Math.max(before, boardRate);
  const plausible = Math.floor(rate * RFT.slack * window / 1000);
  const counted = Math.min(fresh, plausible);
  const thousands = Math.floor(counted / 1000);
  if (fits) setProgress(db, userId, 'rft_rate', Math.ceil(boardRate * 1000));
  if (thousands < 1) return `That's more than your board could have earned since your last cash-out. Keep playing and try again.`;
  const gross = thousands * RFT.perThousand, cut = siteCut(db, userId, gross, now);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(guildId, userId), cents: gross, reason: 'rft', guildId, actorId: userId, now, note: { slice: cut } }, { slice: cut });
  const used = thousands * 1000;
  setProgress(db, userId, 'rft_credited', credited(db, userId) + used);
  setProgress(db, userId, 'rft_since', now);
  const left = fresh - used;
  const why = !fits ? ' Your board is bigger than what you\'ve cashed out so far could have paid for, so this used your last board: cash out more often as it grows.'
    : left >= 1000 && fresh > plausible ? ' The rest is more than your board could have earned in that time, so it waits: cash out again later.' : '';
  return `RendConomy paid ${format(paid)} into your wallet (${format(cut)} went to the Bank of Render Vision).${why}`;
}

/** The game says you earned one of its achievements. */
export function rftAchieve(db: Db, guildId: string, userId: string, id: string, now = Date.now()): string {
  if (!RFT.achievements.includes(id) || !BY_ID[id]) return 'Unknown achievement.';
  const line = award(db, guildId, userId, id, now);
  return line || 'Already unlocked.';
}
