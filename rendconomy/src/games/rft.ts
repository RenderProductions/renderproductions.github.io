// Render's File Tycoon on the site (games/rft): cashing out what you earned in the game into your RendConomy
// wallet, and the game's achievements. The game runs in the browser, so the bot can't watch it: the rate is low,
// and since the recode (Dec 2026) there's no cap, but every cash-out is checked against the most the player's board
// could have earned in the time since the last one. What's been credited is remembered per player, so the same
// earnings never pay twice.
import { economy } from '../config';
import { award, getProgress, setProgress } from '../achievements/achievements';
import { BY_ID } from '../achievements/list';
import type { Db } from '../core/db';
import { payFromReserve, siteCut } from '../core/economy';
import { wallet } from '../core/ledger';
import { format, polygons } from '../core/money';
import fs from 'node:fs';
import path from 'node:path';

export const RFT = {
  /** ⬡5 to your wallet for every ⬡1,000 earned in the game (the user, Nov 24). */
  perThousand: polygons(0.5),   // December 8th, 2026: was ⬡5
  /** No honest game gets near this. */
  maxEarned: 1e15,
  /** The first checked cash-out counts the time since the last cash-out before the recode (or this long, for someone
   *  who never cashed out), so earnings saved up before the check aren't lost. */
  firstWindowMs: 14 * 86_400_000,
  /** The longest stretch one cash-out counts (a month), however long since the last one. */
  maxWindowMs: 30 * 86_400_000,
  /** Headroom on top of the most a board could earn, so an honest game is never short-changed. */
  slack: 1.5,
  achievements: ['rft_first_byte', 'rft_six_figures', 'rft_gregulator', 'rft_fresh_install', 'rft_contractor', 'rft_backdoor']
};

// ---------------------------------------------------------------- the earnings check (the recode, Dec 2026)
// There's no cash-out cap any more. Instead the game sends its hardware and how many of each module are on the
// board, and the bot works out the most that board could earn a second, from the game's own numbers
// (games/rft/data/rft.json, the file the game loads too): every seller selling the most valuable file there is,
// through every value bonus on the board, at the best market price, as fast as its best upgrade allows; every
// Seeder full; every Honeypot busy. What's paid can't be more than that rate times the time since the last
// cash-out. An honest game earns far less than that ceiling, so it never gets in the way; a made-up number does.
export const RFT_DATA_FILE = path.join(__dirname, '..', '..', '..', '..', 'games', 'rft', 'data', 'rft.json');
interface Upg { stat: string; base: number; levels: number[] }
interface Mod { id: string; cost?: number; isSeller?: boolean; isHoneypot?: boolean; procType?: string; sellMult?: number; sellDelay?: number; valBonus?: number; upgrades?: Upg[] }
interface RftData { pace: { sell: number }; hardware: Record<string, { tiers: { cost: number; maxBwMBs?: number }[] }>; files: Record<string, { baseVal: number }>; modules: Mod[] }
let data: RftData | null = null;
export const rftData = (): RftData => (data ??= JSON.parse(fs.readFileSync(RFT_DATA_FILE, 'utf8')) as RftData);
const HW_KEYS = ['cpu', 'ram', 'storage', 'nic', 'cooler'];
const best = (m: Mod, stat: string, low: boolean, fallback: number): number => {
  const u = m.upgrades?.find((x) => x.stat === stat);
  const all = u ? [u.base, ...u.levels] : [fallback];
  return low ? Math.min(...all) : Math.max(...all);
};
/** The most a board could earn a second, in game ⬡. */
export function maxRate(board: Record<string, number>, hw: number[]): number {
  const D = rftData();
  const nicTier = D.hardware.nic!.tiers[Math.max(0, Math.min(D.hardware.nic!.tiers.length - 1, hw[3] ?? 0))]!;
  const net = Math.max(1, Math.sqrt((nicTier.maxBwMBs ?? 62) / 62));
  const mods = Object.entries(board).map(([id, n]) => ({ m: D.modules.find((x) => x.id === id), n: Math.max(0, Math.floor(n)) })).filter((x) => x.m && x.n > 0) as { m: Mod; n: number }[];
  const topFile = Math.max(...Object.values(D.files).map((f) => f.baseVal)) * 1.15;   // a file rolls 85% to 115% of its base worth
  // each kind of processing counts once per file
  const kinds = new Map<string, number>();
  for (const { m } of mods) if (m.procType && ['scanner', 'metadata', 'decoder', 'encryptor'].includes(m.procType)) kinds.set(m.procType, Math.max(kinds.get(m.procType) ?? 0, best(m, 'valBonus', false, m.valBonus ?? 0)));
  const value = topFile * [...kinds.values()].reduce((x, b) => x * (1 + b / 100), 1) * 1.75;   // 1.75: the best market price
  let rate = 0;
  for (const { m, n } of mods) {
    if (m.isSeller) rate += n * value * best(m, 'sellMult', false, m.sellMult ?? 1) / (best(m, 'sellDelay', true, m.sellDelay ?? 0.5) * D.pace.sell / net);
    if (m.id === 'seeder') rate += n * value * best(m, 'seedSlots', false, 10) * best(m, 'seedRate', false, 1) / 100 * net;
    if (m.isHoneypot) rate += n * value * best(m, 'bounty', false, 0.4) / best(m, 'trapTime', true, 0.5);
  }
  return rate * RFT.slack;
}
/** Hardware you couldn't have afforded with what you've earned. */
export function hardwareFits(hw: number[], earned: number): boolean {
  const D = rftData();
  let cost = 0;
  for (let i = 0; i < HW_KEYS.length; i++) {
    const tiers = D.hardware[HW_KEYS[i]!]!.tiers, t = hw[i] ?? 0;
    if (!Number.isInteger(t) || t < 0 || t >= tiers.length) return false;
    cost += tiers[t]!.cost;
  }
  return cost <= earned + 1000;
}

/** Game ⬡ that has already been turned into wallet Polygons. */
const credited = (db: Db, u: string) => getProgress(db, u, 'rft_credited');

export function rftStatus(db: Db, userId: string, _now = Date.now()) {
  return {
    credited: credited(db, userId), perThousand: RFT.perThousand / 100,
    achievements: RFT.achievements.filter((id) => db.get('SELECT 1 FROM achievements WHERE user_id = ? AND id = ?', userId, id))
  };
}

/** Pays for game ⬡ earned since the last cash-out, as far as the board could have earned it. */
export function rftCashout(db: Db, guildId: string, userId: string, raw: string, now = Date.now()): string {
  let r: { earned?: unknown; hw?: unknown; board?: unknown; e?: unknown; h?: unknown; b?: unknown };
  try { r = JSON.parse(raw) as typeof r; } catch { return 'That cash-out could not be read.'; }
  // the site sends it compact: e = earned, h = the five hardware tiers as digits, b = "module index.count,..."
  if (r.e !== undefined) {
    const mods = rftData().modules;
    r = { earned: r.e, hw: String(r.h ?? '').split('').map(Number),
      board: Object.fromEntries(String(r.b ?? '').split(',').filter(Boolean).map((x) => x.split('.').map(Number)).filter(([i, n]) => mods[i!] && Number.isInteger(n)).map(([i, n]) => [mods[i!]!.id, n!])) };
  }
  let earned = Number(r.earned);
  const no = 'RendConomy looked at those numbers and didn\'t believe them. Nothing paid.';
  if (!Number.isFinite(earned) || earned < 0 || earned > RFT.maxEarned) return no;
  earned = Math.floor(earned);
  const hw = Array.isArray(r.hw) ? (r.hw as unknown[]).map(Number) : [];
  const board = r.board && typeof r.board === 'object' ? r.board as Record<string, number> : {};
  if (hw.length !== HW_KEYS.length || !hardwareFits(hw, earned)) return no;
  const fresh = earned - credited(db, userId);
  if (fresh < 1000) return `Nothing new to cash out yet: every ⬡1,000 you earn in the game is worth ${format(RFT.perThousand)}.`;
  // the time this cash-out counts: since the last checked one; the first time, since the last cash-out before the
  // recode (rft_at), or two weeks for someone who never cashed out; never more than a month
  const at = getProgress(db, userId, 'rft_since') || getProgress(db, userId, 'rft_at') || now - RFT.firstWindowMs;
  const window = Math.min(RFT.maxWindowMs, Math.max(0, now - at));
  const plausible = Math.floor(maxRate(board, hw) * window / 1000);
  const counted = Math.min(fresh, plausible);
  const thousands = Math.floor(counted / 1000);
  if (thousands < 1) return `That's more than your setup could have earned since your last cash-out. Keep playing and try again.`;
  const gross = thousands * RFT.perThousand, cut = siteCut(db, userId, gross, now);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(guildId, userId), cents: gross, reason: 'rft', guildId, actorId: userId, now, note: { slice: cut } }, { slice: cut });
  const used = thousands * 1000;
  setProgress(db, userId, 'rft_credited', credited(db, userId) + used);
  setProgress(db, userId, 'rft_since', now);
  const left = fresh - used;
  return `RendConomy paid ${format(paid)} into your wallet (${format(cut)} went to the Bank of Render Vision).${left >= 1000 && fresh > plausible ? ' The rest is more than your setup could have earned in that time, so it waits: cash out again later.' : ''}`;
}

/** The game says you earned one of its achievements. */
export function rftAchieve(db: Db, guildId: string, userId: string, id: string, now = Date.now()): string {
  if (!RFT.achievements.includes(id) || !BY_ID[id]) return 'Unknown achievement.';
  const line = award(db, guildId, userId, id, now);
  return line || 'Already unlocked.';
}
