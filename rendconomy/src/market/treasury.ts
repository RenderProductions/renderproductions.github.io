// Company treasuries. Every company, house or player, has one (`company:<TICKER>`): it's what pays dividends.
// A house company's treasury fills from players buying its shares, its daily revenue and its goals, and from its
// CEO investing; it drains through dividends, buying shares back when players sell, and its CEO cashing out.
// The engine decides the revenue and CEO moves (it can't move Polygons); the bot makes them here after each tick.
import { repayFromRevenue } from '../core/bank';
import type { Db } from '../core/db';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import type { Cents } from '../core/money';
import { treasuryId } from '../companies/companies';
import type { MarketData } from './engine';

/** A house company's treasury account (made the first time it's needed). */
export function houseTreasury(db: Db, ticker: string): string {
  const id = treasuryId(ticker);
  ensureAccount(db, id, 'company');
  return id;
}

/** What it starts with, once (from the Reserve): about 20 days of its normal revenue. */
export const SEED: Readonly<Record<string, number>> = { RRM: 400_000, NACH: 300_000, BLU: 240_000, BNW: 200_000, BSTG: 160_000 };

/** Gives each house company its starting treasury from the Reserve (a one-time fix; safe to run again). */
export function seedTreasuries(db: Db, now = Date.now()): void {
  for (const [ticker, polys] of Object.entries(SEED)) {
    const t = houseTreasury(db, ticker);
    const cents = Math.min(polys * 100, balance(db, RESERVE));
    if (balance(db, t) === 0 && cents > 0) transfer(db, { from: RESERVE, to: t, cents, reason: 'treasury.seed', now, note: { ticker } });
  }
}

/** Each house company's treasury and the shares players hold in it, for the engine. */
export function treasuryView(db: Db, m: MarketData | null): { treasuries: Record<string, number>; held: Record<string, number> } {
  const treasuries: Record<string, number> = {}, held: Record<string, number> = {};
  for (const c of m?.companies ?? []) {
    // shares in a company that has gone bankrupt since a holder last looked are already gone
    const live = db.get<{ n: number; owed: number }>(`SELECT COALESCE(SUM(shares), 0) AS n,
        COALESCE(SUM(div_owed + MAX(0, ? - div_index) * shares), 0) AS owed FROM holdings WHERE ticker = ? AND wipes_seen >= ?`,
      Number(m?.dividends?.[c.id] ?? 0) || 0, c.id, c.wipes ?? 0);
    held[c.id] = live?.n ?? 0;
    // what's free: the treasury minus dividends already earned but not collected yet
    treasuries[c.id] = balance(db, treasuryId(c.id)) / 100 - (live?.owed ?? 0);
  }
  return { treasuries, held };
}

/** Money the engine decided to move: revenue and CEO investments come in from the Reserve; cash-outs go back to it. */
export interface TreasuryMove { id: string; kind: 'revenue' | 'invest' | 'withdraw'; polys: number }
export function applyMoves(db: Db, moves: TreasuryMove[] | undefined, now = Date.now()): void {
  for (const mv of moves ?? []) {
    const t = houseTreasury(db, mv.id), want = Math.round(mv.polys * 100);
    if (want <= 0) continue;
    if (mv.kind === 'withdraw') {
      const cents = Math.min(want, balance(db, t));
      if (cents > 0) transfer(db, { from: t, to: RESERVE, cents, reason: 'treasury.withdraw', now, note: { ticker: mv.id } });
    } else {
      const cents = Math.min(want, balance(db, RESERVE));
      if (cents > 0) transfer(db, { from: RESERVE, to: t, cents, reason: mv.kind === 'invest' ? 'treasury.invest' : 'treasury.revenue', now, note: { ticker: mv.id } });
      // half of revenue pays down what the company owes the Bank of Render Vision
      if (cents > 0 && mv.kind === 'revenue') repayFromRevenue(db, mv.id, t, cents, now);
    }
  }
}

// When the Reserve has to cover a sale the treasury couldn't, the next tick makes it news.
const STRAPPED = 'market.strapped';
export function markStrapped(db: Db, ticker: string): void {
  const list = new Set<string>(JSON.parse(db.meta(STRAPPED) ?? '[]') as string[]);
  list.add(ticker);
  db.setMeta(STRAPPED, JSON.stringify([...list]));
}
export function takeStrapped(db: Db): string[] {
  const list = JSON.parse(db.meta(STRAPPED) ?? '[]') as string[];
  if (list.length) db.setMeta(STRAPPED, '[]');
  return list;
}

/**
 * Pays what each company owes a holder, from that company's treasury. Whatever a treasury can't cover yet stays
 * owed (a fraction of a cent always does). Returns cents paid per company.
 */
export function payOwed(db: Db, guildId: string, userId: string, rows: { table: 'holdings' | 'company_holdings'; ticker: string; owed: number }[], now = Date.now()): Record<string, Cents> {
  const paid: Record<string, Cents> = {};
  for (const r of rows) {
    const t = r.table === 'holdings' ? houseTreasury(db, r.ticker) : treasuryId(r.ticker);
    const cents = Math.min(Math.floor(r.owed * 100 + 1e-9), balance(db, t));
    if (cents <= 0) continue;
    transfer(db, { from: t, to: wallet(guildId, userId), cents, reason: 'dividends', guildId, actorId: userId, now, note: { ticker: r.ticker } });
    db.run(`UPDATE ${r.table} SET div_owed = MAX(0, div_owed - ?) WHERE guild_id = ? AND user_id = ? AND ticker = ?`, cents / 100, guildId, userId, r.ticker);
    paid[r.ticker] = cents;
  }
  return paid;
}
