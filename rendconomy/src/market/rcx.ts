// RCX, the Render Composite Index (An Update Sized Update, December 2026): one ticker that holds a slice of all
// five house companies. Its price is their average; buying puts a fifth of the money in each company's treasury,
// selling takes a fifth back from each (the Reserve covers a treasury that's short, as with any house stock).
// No dividends: it's the calm way to own the market.
import { lendToCompany } from '../core/bank';
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, transfer, wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import type { MarketData } from './engine';
import { closedReason, quote, TICKERS } from './market';
import { houseTreasury, markStrapped } from './treasury';
import { addWorthPart } from '../social/worth';

export const RCX = { id: 'RCX', name: 'Render Composite Index' };
export const isRcx = (t: string): boolean => String(t ?? '').trim().toUpperCase() === RCX.id;

/** The index: the average share price of the five house companies (a bankrupt one counts as 0). */
export function rcxPrice(m: MarketData): Cents {
  return Math.max(1, Math.round(TICKERS.reduce((s, t) => s + (quote(m, t)?.priceCents ?? 0), 0) / TICKERS.length));
}
/** The index a day ago, from the same 24 hours of history the market keeps. */
export function rcxChange(m: MarketData): number {
  const first = TICKERS.reduce((s, t) => s + (m.companies.find((c) => c.id === t)?.history?.[0] ?? 0), 0) / TICKERS.length;
  const now = rcxPrice(m) / 100;
  return first > 0 ? ((now - first) / first) * 100 : 0;
}

export const rcxOf = (db: Db, g: string, u: string): { units: number; cost: Cents } =>
  db.get<{ units: number; cost: number }>('SELECT units, cost FROM rcx WHERE guild_id = ? AND user_id = ?', g, u) ?? { units: 0, cost: 0 };

export function buyRcx(db: Db, m: MarketData, g: string, u: string, units: number, now: number): { units: number; price: Cents; cost: Cents; held: number } {
  const closed = closedReason(m);
  if (closed) throw new GameError('market.closed', closed);
  if (!Number.isInteger(units) || units < 1) throw new GameError('rcx.qty', 'Buy at least 1 unit of RCX.');
  const price = rcxPrice(m), cost = price * units;
  if (balance(db, wallet(g, u)) < cost) throw new GameError('funds.short', `${units} RCX cost ${format(cost)}. The balance is ${format(balance(db, wallet(g, u)))}.`);
  return db.tx(() => {
    let left = cost;
    TICKERS.forEach((t, i) => {   // a fifth to each company (the last one takes the rounding)
      const part = i === TICKERS.length - 1 ? left : Math.floor(cost / TICKERS.length);
      left -= part;
      if (part > 0) transfer(db, { from: wallet(g, u), to: houseTreasury(db, t), cents: part, reason: 'rcx.buy', guildId: g, actorId: u, now });
    });
    db.run('INSERT INTO rcx (guild_id, user_id, units, cost) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET units = units + excluded.units, cost = cost + excluded.cost', g, u, units, cost);
    return { units, price, cost, held: rcxOf(db, g, u).units };
  });
}

export function sellRcx(db: Db, m: MarketData, g: string, u: string, units: number, now: number): { units: number; price: Cents; proceeds: Cents; held: number; gain: Cents } {
  const closed = closedReason(m);
  if (closed) throw new GameError('market.closed', closed);
  const mine = rcxOf(db, g, u);
  if (!Number.isInteger(units) || units < 1) throw new GameError('rcx.qty', 'Sell at least 1 unit of RCX.');
  if (units > mine.units) throw new GameError('rcx.short', `You hold ${mine.units} RCX.`);
  const price = rcxPrice(m), proceeds = price * units;
  return db.tx(() => {
    let left = proceeds;
    TICKERS.forEach((t, i) => {
      const part = i === TICKERS.length - 1 ? left : Math.floor(proceeds / TICKERS.length);
      left -= part;
      if (part <= 0) return;
      const tr = houseTreasury(db, t), from = Math.min(part, balance(db, tr));
      if (from > 0) transfer(db, { from: tr, to: wallet(g, u), cents: from, reason: 'rcx.sell', guildId: g, actorId: u, now });
      if (part - from > 0) { transfer(db, { from: RESERVE, to: wallet(g, u), cents: part - from, reason: 'rcx.sell', guildId: g, actorId: u, now, note: { covered: true } }); markStrapped(db, t); lendToCompany(db, t, part - from, now); }
    });
    const costPart = Math.round((mine.cost * units) / mine.units);
    db.run('UPDATE rcx SET units = units - ?, cost = cost - ? WHERE guild_id = ? AND user_id = ?', units, costPart, g, u);
    return { units, price, proceeds, held: mine.units - units, gain: proceeds - costPart };
  });
}

let installed = false;
/** RCX counts toward net worth at today's index. */
export function installRcx(): void {
  if (installed) return;
  installed = true;
  addWorthPart((db, m, g, u) => { const r = rcxOf(db, g, u); return r.units && m ? [{ label: 'RCX index fund', emoji: 'stonks', cents: r.units * rcxPrice(m), note: `${r.units} units` }] : []; });
}
