// Company contracts (An Update Sized Update, December 2026): a player company posts an order for crops or fish,
// with the money set aside from its treasury. Farmers and fishers fill it for pay, and the company resells what
// comes in at the farmers' market (10% over the going rate) into its treasury. Unfilled money goes back.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import { DAY } from '../core/time';
import { CROPS, MARKET, parseCropItem } from '../farming/farming';
import { SPECIES, bagOf, takeFromBag } from '../fishing/fishing';
import { items as invItems, takeItem } from '../shop/inventory';
import { treasuryId, type Company } from './companies';

export const CONTRACT = { maxOpen: 3, maxQty: 200, days: 3, priceRange: [0.5, 2] as [number, number] };
export interface Contract { id: number; guild_id: string; ticker: string; good: string; qty: number; filled: number; price: Cents; created_at: number; ends_at: number; status: string }

/** "tomato" → crop:tomato, "salmon" → fish:salmon. */
export function goodOf(raw: string): string | null {
  const k = String(raw ?? '').trim().toLowerCase().replace(/s$/, '').replace(/\s+/g, '');
  const crop = Object.values(CROPS).find((c) => c.id === k || c.name.toLowerCase().replace(/\s+/g, '') === k || c.plural.toLowerCase().replace(/\s+/g, '').replace(/s$/, '') === k);
  if (crop) return `crop:${crop.id}`;
  const fish = Object.values(SPECIES).find((f) => f.size > 0 && (f.id === k || f.name.toLowerCase().replace(/\s+/g, '') === k));
  return fish ? `fish:${fish.id}` : null;
}
export function goodInfo(good: string): { name: string; plural: string; emoji: string; base: Cents } {
  const [k, id] = good.split(':') as [string, string];
  if (k === 'crop') { const c = CROPS[id]!; return { name: c.name, plural: c.plural, emoji: c.emoji, base: c.value }; }
  const f = SPECIES[id]!;
  return { name: f.name, plural: f.name, emoji: f.emoji, base: Math.round(f.value * 100) };
}
const account = (id: number) => `contract:${id}`;

export const openContracts = (db: Db, g: string): Contract[] => db.all<Contract>("SELECT * FROM contracts WHERE guild_id = ? AND status = 'open' ORDER BY ends_at", g);

export function postContract(db: Db, g: string, c: Company, good: string, qty: number, price: Cents, now: number): Contract {
  const info = goodInfo(good);
  if (!Number.isInteger(qty) || qty < 1 || qty > CONTRACT.maxQty) throw new GameError('contract.qty', `Order between 1 and ${CONTRACT.maxQty}.`);
  const [lo, hi] = CONTRACT.priceRange.map((x) => Math.round(info.base * x)) as [number, number];
  if (price < lo || price > hi) throw new GameError('contract.price', `${info.name} goes for about ${format(info.base)}. Offer between ${format(lo)} and ${format(hi)} each.`);
  if ((db.get<{ n: number }>("SELECT COUNT(*) n FROM contracts WHERE ticker = ? AND status = 'open'", c.ticker)?.n ?? 0) >= CONTRACT.maxOpen) throw new GameError('contract.max', `A company can have ${CONTRACT.maxOpen} open contracts at once.`);
  const total = price * qty;
  if (balance(db, treasuryId(c.ticker)) < total) throw new GameError('contract.funds', `That's ${format(total)} to set aside, and the treasury has ${format(balance(db, treasuryId(c.ticker)))}.`);
  return db.tx(() => {
    const r = db.run('INSERT INTO contracts (guild_id, ticker, good, qty, price, created_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)', g, c.ticker, good, qty, price, now, now + CONTRACT.days * DAY);
    const id = Number(r.lastInsertRowid);
    ensureAccount(db, account(id), 'escrow', g, null, now);
    transfer(db, { from: treasuryId(c.ticker), to: account(id), cents: total, reason: 'contract.post', guildId: g, now });
    return db.get<Contract>('SELECT * FROM contracts WHERE id = ?', id)!;
  });
}

/** How many of a good someone could deliver: crops from the basket (any grade), fish from the bag. */
export function haveOf(db: Db, g: string, u: string, good: string): number {
  const [k, id] = good.split(':');
  if (k === 'crop') return invItems(db, g, u).filter((r) => parseCropItem(r.item)?.crop.id === id).reduce((s, r) => s + r.qty, 0);
  return bagOf(db, g, u).filter((f) => f.species === id).length;
}

export function deliver(db: Db, g: string, u: string, id: number, now: number): { n: number; paid: Cents; c: Contract; info: ReturnType<typeof goodInfo> } {
  return db.tx(() => {
    const c = db.get<Contract>("SELECT * FROM contracts WHERE id = ? AND guild_id = ? AND status = 'open'", id, g);
    if (!c || c.ends_at <= now) throw new GameError('contract.gone', 'That contract is closed.');
    const owner = db.get<{ owner_id: string }>('SELECT owner_id FROM companies WHERE ticker = ?', c.ticker);
    if (owner?.owner_id === u) throw new GameError('contract.own', 'You can\'t fill your own company\'s contract.');
    const info = goodInfo(c.good);
    const want = c.qty - c.filled, have = haveOf(db, g, u, c.good), n = Math.min(want, have);
    if (n <= 0) throw new GameError('contract.none', `You don't have any ${info.plural.toLowerCase()} to deliver.`);
    const [k, gid] = c.good.split(':');
    let left = n;
    if (k === 'crop') {   // the plainest ones go first: the contract pays the same for any of them
      const rows = invItems(db, g, u).filter((r) => parseCropItem(r.item)?.crop.id === gid).sort((a, b) => parseCropItem(a.item)!.value - parseCropItem(b.item)!.value);
      for (const r of rows) { if (!left) break; const t = Math.min(left, r.qty); takeItem(db, g, u, r.item, t); left -= t; }
    } else {
      for (const f of bagOf(db, g, u).filter((x) => x.species === gid).sort((a, b) => a.value - b.value)) { if (!left) break; takeFromBag(db, f.id); left--; }
    }
    const paid = n * c.price;
    transfer(db, { from: account(c.id), to: wallet(g, u), cents: paid, reason: 'contract.fill', guildId: g, actorId: u, now, note: { contract: c.id } });
    // the company resells it at the farmers' market
    const resale = Math.round(n * info.base * MARKET.farmersMarket);
    if (resale > 0 && balance(db, RESERVE) >= resale) transfer(db, { from: RESERVE, to: treasuryId(c.ticker), cents: resale, reason: 'contract.resale', guildId: g, now });
    const filled = c.filled + n;
    db.run('UPDATE contracts SET filled = ?, status = ? WHERE id = ?', filled, filled >= c.qty ? 'done' : 'open', c.id);
    return { n, paid, c: { ...c, filled }, info };
  });
}

/** Ends a contract (expired, or cancelled by its owner): what's left goes back to the treasury. */
export function closeContract(db: Db, c: Contract, status: 'expired' | 'cancelled', now: number): Cents {
  return db.tx(() => {
    const left = balance(db, account(c.id));
    if (left > 0) transfer(db, { from: account(c.id), to: treasuryId(c.ticker), cents: left, reason: `contract.${status}`, guildId: c.guild_id, now });
    db.run('UPDATE contracts SET status = ? WHERE id = ?', status, c.id);
    return left;
  });
}
export function expireContracts(db: Db, now: number): number {
  const due = db.all<Contract>("SELECT * FROM contracts WHERE status = 'open' AND ends_at <= ?", now);
  for (const c of due) closeContract(db, c, 'expired', now);
  return due.length;
}
