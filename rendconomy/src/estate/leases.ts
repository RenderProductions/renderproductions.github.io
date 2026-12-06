// Tenants (An Update Sized Update, December 2026): an owner can lease out a building, and another player rents it
// by the day. While the lease runs, the building's perk is the tenant's (a Lighthouse's rarer fish, a Barn's extra
// plots, a Bank Branch's interest...) and the owner keeps its normal rent on top of the lease. Rent is paid up
// front, a few days at a time, so nobody ever ends up owing anybody: when the paid days run out, the lease ends.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { balance, transfer, wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import { DAY } from '../core/time';
import { addInbox } from '../social/inbox';
import { KINDS, building, lotsOf, lotAt, rentAt, tileName, type Kind, type Lot } from './estate';

/** Buildings whose perk works for whoever holds it. */
export const LEASABLE: Kind[] = ['shack', 'mansion', 'lighthouse', 'station', 'barn', 'bank', 'warehouse'];
export const LEASE = { maxDays: 7, priceMax: 3 };   // up to 3× the building's own daily rent
export interface Lease { guild_id: string; lot: number; owner_id: string; price: Cents; tenant_id: string | null; until: number }

const leaseAt = (db: Db, g: string, t: number): Lease | null => db.get<Lease>('SELECT * FROM leases WHERE guild_id = ? AND lot = ?', g, t) ?? null;
export const activeLease = (l: Lease | null, lot: Lot | undefined, now: number): boolean => !!l && !!lot && lot.owner_id === l.owner_id && lot.status === 'owned' && !!l.tenant_id && l.until > now;
const maxPrice = (lot: Lot): Cents => Math.max(rentAt(lot.kind, lot.level), Math.round(KINDS[lot.kind].upkeep * 2)) * LEASE.priceMax;

export function listLease(db: Db, g: string, u: string, t: number, price: Cents | null, now: number): Lease | null {
  const lot = lotAt(lotsOf(db, g, now), t);
  if (!lot || lot.owner_id !== u || lot.status !== 'owned') throw new GameError('lease.own', `You don't own a building on ${tileName(t)}.`);
  if (!LEASABLE.includes(lot.kind)) throw new GameError('lease.kind', `A ${KINDS[lot.kind].name} can't be leased: its perk doesn't travel. Leasable: ${LEASABLE.map((k) => KINDS[k].plural).join(', ')}.`);
  if (building(lot, now)) throw new GameError('lease.building', 'Finish building it first.');
  const cur = leaseAt(db, g, t);
  if (activeLease(cur, lot, now)) throw new GameError('lease.taken', `It's rented until ${new Date(cur!.until).toUTCString().slice(0, 16)}. You can change it after that.`);
  if (price === null) { db.run('DELETE FROM leases WHERE guild_id = ? AND lot = ?', g, t); return null; }
  if (price < 1 || price > maxPrice(lot)) throw new GameError('lease.price', `Ask between ⬡0.01 and ${format(maxPrice(lot))} a day for it.`);
  db.run('INSERT INTO leases (guild_id, lot, owner_id, price, tenant_id, until) VALUES (?, ?, ?, ?, NULL, 0) ON CONFLICT(guild_id, lot) DO UPDATE SET owner_id = excluded.owner_id, price = excluded.price, tenant_id = NULL, until = 0', g, t, u, price);
  return leaseAt(db, g, t);
}

export function rent(db: Db, g: string, u: string, t: number, days: number, now: number): { lease: Lease; cost: Cents; lot: Lot } {
  const lot = lotAt(lotsOf(db, g, now), t);
  const l = leaseAt(db, g, t);
  if (!lot || !l || lot.owner_id !== l.owner_id || lot.status !== 'owned') throw new GameError('lease.none', `Nothing on ${tileName(t)} is up for lease.`);
  if (l.owner_id === u) throw new GameError('lease.self', 'That\'s your own building.');
  if (activeLease(l, lot, now) && l.tenant_id !== u) throw new GameError('lease.taken', 'Someone else is renting it.');
  if (!Number.isInteger(days) || days < 1 || days > LEASE.maxDays) throw new GameError('lease.days', `Rent it for 1 to ${LEASE.maxDays} days at a time.`);
  const cost = l.price * days, start = activeLease(l, lot, now) ? l.until : now;
  if (start + days * DAY > now + LEASE.maxDays * DAY) throw new GameError('lease.ahead', `You can pay at most ${LEASE.maxDays} days ahead.`);
  if (balance(db, wallet(g, u)) < cost) throw new GameError('funds.short', `${days} ${days === 1 ? 'day' : 'days'} cost ${format(cost)}.`);
  return db.tx(() => {
    transfer(db, { from: wallet(g, u), to: wallet(g, l.owner_id), cents: cost, reason: 'lease.rent', guildId: g, actorId: u, now, note: { lot: t } });
    db.run('UPDATE leases SET tenant_id = ?, until = ? WHERE guild_id = ? AND lot = ?', u, start + days * DAY, g, t);
    addInbox(db, l.owner_id, g, `🔑 Rent for ${tileName(t)}`, `Your ${KINDS[lot.kind].name} on ${tileName(t)} was rented for ${days} ${days === 1 ? 'day' : 'days'}: ${format(cost)}.`, now);
    return { lease: leaseAt(db, g, t)!, cost, lot };
  });
}

/** Everything up for lease on a server, and who's renting what. */
export function leasesOf(db: Db, g: string, now: number): { lease: Lease; lot: Lot; active: boolean }[] {
  const lots = lotsOf(db, g, now);
  return db.all<Lease>('SELECT * FROM leases WHERE guild_id = ? ORDER BY lot', g)
    .map((l) => ({ lease: l, lot: lotAt(lots, l.lot)! }))
    .filter((x) => x.lot && x.lot.owner_id === x.lease.owner_id && x.lot.status === 'owned')
    .map((x) => ({ ...x, active: activeLease(x.lease, x.lot, now) }));
}
