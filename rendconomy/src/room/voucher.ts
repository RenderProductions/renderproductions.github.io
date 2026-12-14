// Read the Room: the daily can be taken as a Marquez voucher (worth 20% more, spent at his counter) or a
// bundle of Lures and seeds instead of cash. A voucher is credit kept per player and server; it comes off
// purchases of Marquez's regular stock, the way a Coupon does, before sales tax.
import type { Db } from '../core/db';
import type { Cents } from '../core/money';

export const DAILY_CHOICE = { voucher: 1.2, seed: 'corn', seedsPerTier: 2 };

const key = (g: string, u: string): string => `voucher:${g}:${u}`;
export const voucherOf = (db: Db, g: string, u: string): Cents => Number(db.meta(key(g, u)) ?? 0) || 0;
export const addVoucher = (db: Db, g: string, u: string, cents: Cents): void => db.setMeta(key(g, u), String(voucherOf(db, g, u) + cents));
/** Spends up to `cents` of a player's voucher and returns how much was spent. */
export function spendVoucher(db: Db, g: string, u: string, cents: Cents): Cents {
  const used = Math.max(0, Math.min(voucherOf(db, g, u), cents));
  if (used) db.setMeta(key(g, u), String(voucherOf(db, g, u) - used));
  return used;
}
