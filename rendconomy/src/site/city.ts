// Promises Fulfilled!: each server's City Hall for the site (/rend-conomy/map/): who's mayor, the treasury, taxes,
// public works and decrees in effect, the race, city bonds, bounties, the public record and the landmarks' donors.
// Everything here is already public in Discord (r!mayor, r!mayor log); names, never ids, except owners already shown.
import { CITY, candidatesOf, cityBalance, recentLog } from '../city/city';
import { bounties, bountyText, holidayNow, reliefOn } from '../city/powers';
import { closesAt, decreeOn, mayorTerm, phaseOf, policyOf, worksNow, type Decree } from '../city/state';
import type { Db } from '../core/db';
import { ITEMS } from '../shop/items';
import { LANDMARKS, donors, finished } from '../estate/landmarks';

const nameOf = (db: Db, g: string, u: string | null): string | null => (u ? db.get<{ name: string }>('SELECT name FROM players WHERE guild_id = ? AND user_id = ?', g, u)?.name ?? 'someone' : null);
/** Turns <@id> mentions in the public record into names. */
const named = (db: Db, g: string, s: string): string => s.replace(/<@!?(\d+)>/g, (_m, id: string) => `@${nameOf(db, g, id)}`);

export function citySnapshot(db: Db, guilds: string[], now = Date.now()) {
  const out: Record<string, unknown> = {};
  for (const g of guilds) {
    const term = mayorTerm(db, g, now), p = policyOf(db, g, now), { week, phase } = phaseOf(now);
    const relief = reliefOn(db, g, now), hol = holidayNow(db, g, now);
    out[g] = {
      mayor: term ? { name: nameOf(db, g, term.user_id), until: term.ends_at } : null,
      treasurer: nameOf(db, g, p.treasurer), chief: nameOf(db, g, p.chief),
      treasury: cityBalance(db, g) / 100,
      taxes: { shop: p.shop, property: p.property, casino: p.casino },
      works: worksNow(db, g, now).map((w) => { const d = CITY.works[w.effect]; return { name: w.name, effect: d.label, size: w.size, unit: d.unit, until: w.ends_at }; }),
      decrees: (Object.keys(CITY.decrees) as Decree[]).filter((d) => decreeOn(db, g, d, now)).map((d) => ({ label: CITY.decrees[d].label, until: Number(db.meta(`city.decree:${g}:${d}`) ?? 0) })),
      holiday: hol, relief: relief ? { item: ITEMS[relief.item]?.name ?? relief.item, off: relief.off, until: relief.until } : null,
      race: { phase, closes: closesAt(week), candidates: candidatesOf(db, g, week).map((c) => ({ name: nameOf(db, g, c.user_id), slogan: c.slogan, votes: phase === 'voting' ? c.votes : null })) },
      bonds: db.all<{ units: number; sold: number; rate_bp: number; status: string; sale_until: number; matures_at: number; purpose: string | null }>("SELECT units, sold, rate_bp, status, sale_until, matures_at, purpose FROM bonds WHERE guild_id = ? AND status IN ('selling', 'active') ORDER BY id DESC LIMIT 5", g)
        .map((b) => ({ units: b.units, sold: b.sold, rate: b.rate_bp / 100, status: b.status, saleUntil: b.sale_until, matures: b.matures_at, purpose: b.purpose })),
      bounties: bounties(db, g, now).map((b) => ({ text: named(db, g, bountyText(b)), cents: b.cents / 100, until: b.until })),
      log: recentLog(db, g, 8).map((r) => ({ at: r.at, who: nameOf(db, g, r.actor_id), action: r.action, detail: named(db, g, r.detail), cents: r.cents / 100 }))
    };
  }
  return out;
}

/** Promises Fulfilled!: the donor plaque under the skyline: each landmark's top five donors, by name. */
export function plaqueOf(db: Db, g: string): { idx: number; name: string; emoji: string; done: boolean; donors: { name: string; cents: number }[] }[] {
  const built = finished(db, g).length;
  return LANDMARKS.map((l, idx) => ({ idx, name: l.name, emoji: l.emoji, done: idx < built,
    donors: donors(db, g, idx).map((d) => ({ name: nameOf(db, g, d.user_id) ?? 'someone', cents: d.cents })) })).filter((p) => p.donors.length);
}
