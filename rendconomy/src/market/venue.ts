// One way to quote and trade any ticker, whether it's a house company on the market or a player company on
// the Exchange. Schemes (orders, brokers, shorts) go through here so they work on both.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { balance, wallet } from '../core/ledger';
import type { Cents } from '../core/money';
import { CO, buyShares, getCompany, holding, sellShares, type Company } from '../companies/companies';
import type { MarketData } from './engine';
import { quote, type Quote } from './market';
import { buy, sell, sharesOf } from './trading';

export interface AnyQuote extends Quote { player: boolean; owner?: string }

/** A player company that went under (share price hit 0, or missed upkeep) settles shorts at 0; one that was
 *  closed, merged or sold off settles at its last price. */
const wentUnder = (c: Company): boolean => /hit 0|upkeep/i.test(c.note ?? '');

function playerQuote(c: Company): AnyQuote {
  const last = c.status === 'dead' ? (c.history.at(-1) ?? 0) : c.price;
  const first = c.history[0];
  return {
    id: c.ticker, name: c.name, player: true, owner: c.owner_id,
    priceCents: c.status === 'dead' && wentUnder(c) ? 0 : Math.round(last * 100),
    change: first ? ((c.price - first) / Math.abs(first)) * 100 : 0,
    status: c.status === 'public' ? 'ok' : c.status === 'dead' ? (wentUnder(c) ? 'bankrupt' : 'gone') : 'private',
    statusText: '', spark: '',
    wipes: c.created_at   // tells this company apart from a later one that reuses the ticker
  };
}

/** Any ticker: house companies first, then the Exchange. */
export function quoteAny(db: Db, m: MarketData, ticker: string): AnyQuote | null {
  const q = quote(m, ticker);
  if (q) return { ...q, player: false };
  const c = getCompany(db, ticker);
  return c && c.status !== 'pending' && c.status !== 'rejected' ? playerQuote(c) : null;
}

/** Like quoteAny, but only something that can be traded right now. */
export function tradableAny(db: Db, m: MarketData, ticker: string): AnyQuote {
  const q = quoteAny(db, m, ticker);
  const t = String(ticker ?? '').trim().toUpperCase();
  if (!q) throw new GameError('stock.unknown', `There is no company with the ticker ${t || '(none)'}. Market: ${m.companies.map((c) => c.id).join(', ')}. Player companies are listed with \`r!exchange\`.`);
  if (q.player && q.status === 'private') throw new GameError('co.notpublic', `${q.id} is not publicly traded.`);
  if (q.status === 'bankrupt' || q.status === 'gone') throw new GameError('stock.bankrupt', `${q.name} (${q.id}) has closed. Its shares cannot be traded.`);
  if (q.priceCents <= 0) throw new GameError('stock.worthless', `${q.id} has no value at present. Trading is paused.`);
  return q;
}

/** What buying (or selling) n shares would actually cost each: player companies move with the order. */
export function fillPrice(db: Db, q: AnyQuote, side: 'buy' | 'sell', n: number): Cents {
  if (!q.player) return q.priceCents;
  const c = getCompany(db, q.id)!;
  if (side === 'buy') return Math.ceil(((c.price + c.price * (1 + CO.impact * n / CO.float)) / 2) * 100);
  return Math.floor(((c.price + Math.max(0.01, c.price * (1 - CO.impact * n / CO.float))) / 2) * 100);
}

export interface Fill { qty: number; priceCents: Cents; totalCents: Cents; shares: number; cash: Cents }

export function buyAny(db: Db, m: MarketData, g: string, u: string, q: AnyQuote, qty: number, now: number): Fill {
  if (!q.player) { const r = buy(db, m, { guildId: g, userId: u, ticker: q.id, qty, now }); return { qty: r.qty, priceCents: r.priceCents, totalCents: r.totalCents, shares: r.shares, cash: r.cash }; }
  const r = buyShares(db, g, u, getCompany(db, q.id)!, qty, now);
  return { qty, priceCents: r.priceCents, totalCents: r.cost, shares: r.held, cash: balance(db, wallet(g, u)) };
}

export function sellAny(db: Db, m: MarketData, g: string, u: string, q: AnyQuote, qty: number, now: number): Fill {
  if (!q.player) { const r = sell(db, m, { guildId: g, userId: u, ticker: q.id, qty, now }); return { qty: r.qty, priceCents: r.priceCents, totalCents: r.totalCents, shares: r.shares, cash: r.cash }; }
  const r = sellShares(db, g, u, getCompany(db, q.id)!, qty, now);
  return { qty, priceCents: r.priceCents, totalCents: r.proceeds, shares: r.held, cash: balance(db, wallet(g, u)) };
}

export const heldAny = (db: Db, m: MarketData, g: string, u: string, q: AnyQuote): number =>
  q.player ? holding(db, g, u, q.id) : sharesOf(db, m, g, u, q.id);
