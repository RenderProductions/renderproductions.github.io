// Read the Room: Standing. Five tiers set by net worth, so the everyday earners keep mattering as a player
// grows: the daily, base shift pay, Job Board pay, TODD's bailout, the savings cap and the broker limit all
// rise with the tier. Every payout still comes from the Bank and still follows its mood; streak and rank
// bonuses multiply on top as before.
import type { Db } from '../core/db';
import { polygons, type Cents } from '../core/money';
import { DAY } from '../core/time';
import { load as loadMarket } from '../market/market';
import { netWorth } from '../social/worth';

export interface Tier {
  id: string; name: string; n: number;
  /** Net worth from which this tier starts. */
  min: Cents;
  daily: Cents; basePay: Cents;
  /** Job Board pay (gigs, errands, odd jobs, begging), as a multiple. */
  board: number;
  todd: Cents; savingsCap: Cents; broker: number;
}
const t = (n: number, id: string, name: string, min: number, daily: number, basePay: number, board: number, todd: number, savingsCap: number, broker: number): Tier =>
  ({ n, id, name, min: polygons(min), daily: polygons(daily), basePay: polygons(basePay), board, todd: polygons(todd), savingsCap: polygons(savingsCap), broker });

export const STANDING: Tier[] = [
  t(1, 'newcomer', 'Newcomer', 0, 250, 35, 1, 500, 50_000, 25),
  t(2, 'regular', 'Regular', 10_000, 450, 60, 1.5, 1_000, 75_000, 50),
  t(3, 'established', 'Established', 100_000, 700, 85, 2, 2_000, 100_000, 100),
  t(4, 'well_off', 'Well Off', 1_000_000, 950, 115, 2.5, 3_500, 150_000, 175),
  t(5, 'tycoon', 'Tycoon', 10_000_000, 1_250, 150, 3, 5_000, 250_000, 250)
];

/** The tier for a net worth. */
export const tierFor = (worth: Cents): Tier => [...STANDING].reverse().find((x) => worth >= x.min) ?? STANDING[0]!;

/** Standing holds for a week after a player last reached it, so a bad day (or a broke one, at TODD's) doesn't drop it. */
export const HOLD_MS = 7 * DAY;

/** A player's standing in a server: the highest tier their net worth reached in the last 7 days. */
export function standingOf(db: Db, g: string, u: string, now = Date.now()): Tier {
  let worth = 0;
  try { worth = netWorth(db, loadMarket(db), g, u); } catch { worth = 0; }
  const cur = tierFor(worth);
  const key = `standing:${g}:${u}`;
  const [best, at] = (db.meta(key) ?? '1:0').split(':').map(Number) as [number, number];
  if (cur.n >= best || now - at > HOLD_MS) { db.setMeta(key, `${cur.n}:${now}`); return cur; }
  return STANDING[best - 1] ?? cur;
}

/** How much the tier lifts base shift pay (1 for Newcomers). */
export const payLift = (x: Tier): number => x.basePay / STANDING[0]!.basePay;

/** The line a payslip or a card shows when standing lifted a payout. */
export const standingNote = (x: Tier, mult: number): string => `Standing (${x.name}): ${Math.round(mult * 100) / 100}×`;

/** The next tier and how far away it is, for r!profile. */
export function nextTier(x: Tier): Tier | null { return STANDING[x.n] ?? null; }
