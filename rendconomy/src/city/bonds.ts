// City bonds (An Update Sized Update, December 2026): the mayor (or the treasurer) raises money for the city by
// selling bonds. Players buy ⬡100 units during a two-day sale; the money goes into the city treasury; at
// maturity the city pays every holder back with interest out of the treasury. If the treasury can't cover it,
// holders get what's there, shared out evenly, and the city's record shows a default. The Reserve doesn't step in.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { balance, transfer, wallet } from '../core/ledger';
import { format, polygons, type Cents } from '../core/money';
import { DAY } from '../core/time';
import { addInbox } from '../social/inbox';
import { authorize, ensureCity } from './city';
import { cityAccount, cityLog } from './state';

export const BOND = { unit: polygons(100), terms: { 7: 400, 14: 900 } as Record<number, number>, maxUnits: 500, minUnits: 10, saleMs: 2 * DAY, perPlayer: 100 };
export interface Bond { id: number; guild_id: string; issued_by: string; units: number; sold: number; rate_bp: number; created_at: number; sale_until: number; matures_at: number; status: string; purpose: string | null }

/** What one unit pays back at maturity. */
export const payback = (b: Pick<Bond, 'rate_bp'>): Cents => Math.round(BOND.unit * (1 + b.rate_bp / 10_000));
export const bondsOf = (db: Db, g: string): Bond[] => db.all<Bond>('SELECT * FROM bonds WHERE guild_id = ? ORDER BY id DESC LIMIT 10', g);
export const onSale = (db: Db, g: string, now: number): Bond | null => db.get<Bond>("SELECT * FROM bonds WHERE guild_id = ? AND status = 'selling' AND sale_until > ? ORDER BY id DESC LIMIT 1", g, now) ?? null;
export const heldOf = (db: Db, g: string, u: string) =>
  db.all<{ bond_id: number; units: number; status: string; rate_bp: number; matures_at: number }>("SELECT h.bond_id, h.units, b.status, b.rate_bp, b.matures_at FROM bond_holdings h JOIN bonds b ON b.id = h.bond_id WHERE h.guild_id = ? AND h.user_id = ? AND b.status IN ('selling', 'active')", g, u);

export function issueBond(db: Db, g: string, u: string, units: number, days: number, purpose: string, now: number): Bond {
  authorize(db, g, u, 'bonds', now);
  if (!BOND.terms[days]) throw new GameError('bond.term', `Bonds run ${Object.keys(BOND.terms).join(' or ')} days.`);
  if (!Number.isInteger(units) || units < BOND.minUnits || units > BOND.maxUnits) throw new GameError('bond.units', `Issue between ${BOND.minUnits} and ${BOND.maxUnits} units (⬡100 each).`);
  if (db.get("SELECT 1 FROM bonds WHERE guild_id = ? AND status IN ('selling', 'active')", g)) throw new GameError('bond.open', 'The city already has bonds out. They have to be repaid before it can issue more.');
  const clean = String(purpose ?? '').replace(/@everyone|@here|<@[!&]?\d+>/g, '').trim().slice(0, 100) || null;
  const r = db.run('INSERT INTO bonds (guild_id, issued_by, units, rate_bp, created_at, sale_until, matures_at, purpose) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    g, u, units, BOND.terms[days]!, now, now + BOND.saleMs, now + BOND.saleMs + days * DAY, clean);
  const b = db.get<Bond>('SELECT * FROM bonds WHERE id = ?', Number(r.lastInsertRowid))!;
  cityLog(db, g, u, 'bonds', `issued ${units} bonds at ${b.rate_bp / 100}% for ${days} days${clean ? `: ${clean}` : ''}`, units * BOND.unit, now);
  return b;
}

export function buyBonds(db: Db, g: string, u: string, units: number, now: number): { bond: Bond; cost: Cents } {
  const b = onSale(db, g, now);
  if (!b) throw new GameError('bond.none', 'There are no city bonds on sale right now.');
  if (!Number.isInteger(units) || units < 1) throw new GameError('bond.units', 'Buy at least 1 unit.');
  const mine = db.get<{ units: number }>('SELECT units FROM bond_holdings WHERE bond_id = ? AND user_id = ?', b.id, u)?.units ?? 0;
  if (units > b.units - b.sold) throw new GameError('bond.left', `Only ${b.units - b.sold} units are left.`);
  if (mine + units > BOND.perPlayer) throw new GameError('bond.cap', `One player can hold up to ${BOND.perPlayer} units of an issue (you have ${mine}).`);
  const cost = units * BOND.unit;
  if (balance(db, wallet(g, u)) < cost) throw new GameError('funds.short', `${units} units cost ${format(cost)}.`);
  return db.tx(() => {
    transfer(db, { from: wallet(g, u), to: ensureCity(db, g, now), cents: cost, reason: 'bond.buy', guildId: g, actorId: u, now, note: { bond: b.id } });
    db.run('INSERT INTO bond_holdings (bond_id, guild_id, user_id, units) VALUES (?, ?, ?, ?) ON CONFLICT(bond_id, user_id) DO UPDATE SET units = units + excluded.units', b.id, g, u, units);
    db.run('UPDATE bonds SET sold = sold + ? WHERE id = ?', units, b.id);
    return { bond: { ...b, sold: b.sold + units }, cost };
  });
}

/** Closes sales that are over and repays bonds that are due. Returns what happened, for the news. */
export function settleBonds(db: Db, g: string, now: number): string[] {
  const news: string[] = [];
  for (const b of db.all<Bond>("SELECT * FROM bonds WHERE guild_id = ? AND status IN ('selling', 'active')", g)) {
    if (b.status === 'selling' && b.sale_until <= now) {
      db.run('UPDATE bonds SET status = ? WHERE id = ?', b.sold ? 'active' : 'closed', b.id);
      if (b.sold) cityLog(db, g, null, 'bonds', `sold ${b.sold} of ${b.units} bonds (${format(b.sold * BOND.unit)} raised)`, b.sold * BOND.unit, now);
      continue;
    }
    if (b.status !== 'active' || b.matures_at > now) continue;
    db.tx(() => {
      const owed = b.sold * payback(b), have = balance(db, cityAccount(g));
      const share = owed > 0 ? Math.min(1, have / owed) : 1;
      for (const h of db.all<{ user_id: string; units: number }>('SELECT user_id, units FROM bond_holdings WHERE bond_id = ?', b.id)) {
        const pay = Math.floor(h.units * payback(b) * share);
        if (pay > 0) transfer(db, { from: cityAccount(g), to: wallet(g, h.user_id), cents: pay, reason: 'bond.repay', guildId: g, now, note: { bond: b.id } });
        addInbox(db, h.user_id, g, share >= 1 ? '🏛️ City bonds repaid' : '🏛️ The city defaulted on its bonds',
          share >= 1 ? `Your ${h.units} bonds matured: ${format(pay)} with interest.` : `The city could only pay ${Math.round(share * 100)}% of what it owed: ${format(pay)} for your ${h.units} bonds.`, now);
      }
      db.run('UPDATE bonds SET status = ? WHERE id = ?', share >= 1 ? 'repaid' : 'defaulted', b.id);
      cityLog(db, g, null, 'bonds', share >= 1 ? `repaid ${b.sold} bonds in full (${format(owed)})` : `defaulted: paid ${Math.round(share * 100)}% of ${format(owed)}`, Math.round(owed * share), now);
      news.push(share >= 1 ? `The city repaid its bonds in full.` : `The city defaulted on its bonds, paying ${Math.round(share * 100)}%.`);
    });
  }
  return news;
}
export const bondsWorth = (db: Db, g: string, u: string): Cents => heldOf(db, g, u).reduce((s, h) => s + h.units * BOND.unit, 0);
