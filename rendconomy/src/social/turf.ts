// Promises Fulfilled!: crews' turf. The city map is four districts; a crew can claim one nobody holds, and it pays
// the crew bank every day (a little for every finished building in it, from the Reserve). Another crew can start a
// turf war over it: for 48 hours, every clean heist pulled by a whole crew together scores a point. The attackers
// take the district only if they outscore the holders. A district can't be attacked again for 3 days after a war.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, transfer } from '../core/ledger';
import { payFromReserve } from '../core/economy';
import { polygons, type Cents } from '../core/money';
import { DAY, HOUR, dayKey } from '../core/time';
import { economy } from '../config';
import { addInbox } from './inbox';
import { award } from '../achievements/achievements';
import { bankId, crewBank, crewOf, membersOf, type Crew } from './crews';

export const TURF = { claim: polygons(5_000), war: polygons(5_000), warMs: 48 * HOUR, restMs: 3 * DAY, perBuilding: polygons(50), maxDay: polygons(1_000) };
export const DISTRICTS = {
  oldtown: { name: 'Old Town', cols: [0, 3], rows: [0, 3] },
  docks: { name: 'The Docks', cols: [4, 7], rows: [0, 3] },
  midtown: { name: 'Midtown', cols: [0, 3], rows: [4, 7] },
  yards: { name: 'The Yards', cols: [4, 7], rows: [4, 7] }
} as const;
export type District = keyof typeof DISTRICTS;

/** Which district a tile (1-64) is in. */
export function districtOf(tile: number): District {
  const col = (tile - 1) % 8, row = Math.floor((tile - 1) / 8);
  return (Object.keys(DISTRICTS) as District[]).find((d) => col >= DISTRICTS[d].cols[0] && col <= DISTRICTS[d].cols[1] && row >= DISTRICTS[d].rows[0] && row <= DISTRICTS[d].rows[1])!;
}
export function parseDistrict(raw: string): District | null {
  const t = raw.toLowerCase().replace(/[^a-z]/g, '');
  return (Object.keys(DISTRICTS) as District[]).find((d) => d === t || DISTRICTS[d].name.toLowerCase().replace(/[^a-z]/g, '') === t || DISTRICTS[d].name.toLowerCase().replace(/^the\s*/, '').replace(/[^a-z]/g, '') === t) ?? null;
}

export interface TurfRow { district: District; crew_id: number; since: number }
export interface War { id: number; guild_id: string; district: District; attacker: number; defender: number; started_at: number; ends_at: number; a_pts: number; d_pts: number; done: number }
export const turfOf = (db: Db, g: string): TurfRow[] => db.all<TurfRow>('SELECT district, crew_id, since FROM turf WHERE guild_id = ?', g);
export const warsOf = (db: Db, g: string): War[] => db.all<War>('SELECT * FROM turf_wars WHERE guild_id = ? AND done = 0', g);
const crewById = (db: Db, id: number): Crew | undefined => db.get<Crew>('SELECT * FROM crews WHERE id = ?', id);

function leaderCrew(db: Db, g: string, u: string): Crew {
  const c = crewOf(db, g, u);
  if (!c) throw new GameError('crew.none', 'You\'re not in a crew.');
  if (c.leader_id !== u) throw new GameError('crew.leader', 'Only the crew\'s leader can do that.');
  return c;
}
function pay(db: Db, g: string, c: Crew, cents: Cents, reason: string, now: number): void {
  if (crewBank(db, c) < cents) throw new GameError('funds.short', `That takes ${(cents / 100).toLocaleString('en-US')} Polygons from the crew bank.`);
  transfer(db, { from: bankId(c.id), to: RESERVE, cents, reason, guildId: g, now });
}

export function claim(db: Db, g: string, u: string, d: District, now = Date.now()): Crew {
  const c = leaderCrew(db, g, u);
  if (turfOf(db, g).some((t) => t.district === d)) throw new GameError('turf.held', `${DISTRICTS[d].name} is already someone's turf. Take it with a turf war.`);
  pay(db, g, c, TURF.claim, 'turf.claim', now);
  db.run('INSERT INTO turf (guild_id, district, crew_id, since) VALUES (?, ?, ?, ?)', g, d, c.id, now);
  for (const m of membersOf(db, c.id)) award(db, g, m.user_id, 'on_the_map', now);
  return c;
}

export function declareWar(db: Db, g: string, u: string, d: District, now = Date.now()): War {
  const c = leaderCrew(db, g, u);
  const held = turfOf(db, g).find((t) => t.district === d);
  if (!held) throw new GameError('turf.open', `Nobody holds ${DISTRICTS[d].name}. Claim it instead.`);
  if (held.crew_id === c.id) throw new GameError('turf.own', `${DISTRICTS[d].name} is already yours.`);
  if (warsOf(db, g).some((w) => w.district === d)) throw new GameError('turf.war', `There's already a war over ${DISTRICTS[d].name}.`);
  const last = db.get<{ ends_at: number }>('SELECT ends_at FROM turf_wars WHERE guild_id = ? AND district = ? AND done = 1 ORDER BY ends_at DESC LIMIT 1', g, d)?.ends_at ?? 0;
  if (now < last + TURF.restMs) throw new GameError('turf.rest', `${DISTRICTS[d].name} just had a war. It can be fought over again in ${Math.ceil((last + TURF.restMs - now) / HOUR)} hours.`);
  pay(db, g, c, TURF.war, 'turf.war', now);
  const id = Number(db.run('INSERT INTO turf_wars (guild_id, district, attacker, defender, started_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)', g, d, c.id, held.crew_id, now, now + TURF.warMs).lastInsertRowid);
  const def = crewById(db, held.crew_id);
  for (const m of def ? membersOf(db, def.id) : []) addInbox(db, m.user_id, g, '🗡️ Turf war!', `**${c.name}** started a turf war over **${DISTRICTS[d].name}**. For 48 hours, every clean heist your whole crew pulls together scores a point. Outscore them to keep it.`, now);
  return db.get<War>('SELECT * FROM turf_wars WHERE id = ?', id)!;
}

/** A clean heist by a whole crew: a point in every war it's fighting. */
export function warPoint(db: Db, g: string, crewId: number, now: number): void {
  db.run('UPDATE turf_wars SET a_pts = a_pts + 1 WHERE guild_id = ? AND done = 0 AND attacker = ? AND ends_at > ?', g, crewId, now);
  db.run('UPDATE turf_wars SET d_pts = d_pts + 1 WHERE guild_id = ? AND done = 0 AND defender = ? AND ends_at > ?', g, crewId, now);
}

/** Runs on the market tick: wars that are over, and each held district's daily pay. */
export function settleTurf(db: Db, now = Date.now()): void {
  for (const w of db.all<War>('SELECT * FROM turf_wars WHERE done = 0 AND ends_at <= ?', now)) {
    db.tx(() => {
      db.run('UPDATE turf_wars SET done = 1 WHERE id = ?', w.id);
      const a = crewById(db, w.attacker), d = crewById(db, w.defender), name = DISTRICTS[w.district as District].name;
      const won = !!a && (w.a_pts > w.d_pts || !d);
      if (won) db.run('INSERT INTO turf (guild_id, district, crew_id, since) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, district) DO UPDATE SET crew_id = excluded.crew_id, since = excluded.since', w.guild_id, w.district, a!.id, now);
      const line = `The turf war over **${name}** is over: ${a?.name ?? 'the attackers'} ${w.a_pts}, ${d?.name ?? 'the holders'} ${w.d_pts}. **${won ? a!.name : d?.name ?? 'Nobody'}** holds it.`;
      for (const c of [a, d]) for (const m of c ? membersOf(db, c.id) : []) {
        addInbox(db, m.user_id, w.guild_id, '🗡️ Turf war over', line, now);
        if (c && ((c === a && won) || (c === d && !won))) award(db, w.guild_id, m.user_id, 'turf_war', now);
      }
    });
  }
  // a day's pay for every held district (once per Eastern day)
  const today = dayKey(now);
  for (const t of db.all<{ guild_id: string; district: District; crew_id: number }>('SELECT guild_id, district, crew_id FROM turf')) {
    const key = `turf.paid:${t.guild_id}:${t.district}`;
    if (db.meta(key) === today) continue;
    const c = crewById(db, t.crew_id);
    if (!c) { db.run('DELETE FROM turf WHERE guild_id = ? AND district = ?', t.guild_id, t.district); continue; }
    db.setMeta(key, today);
    const buildings = db.all<{ lot: number }>("SELECT lot FROM estates WHERE guild_id = ? AND status = 'owned' AND build_until <= ?", t.guild_id, now).filter((l) => districtOf(l.lot) === t.district).length;
    const cents = Math.min(TURF.maxDay, buildings * TURF.perBuilding);
    if (cents > 0) payFromReserve(db, economy.reserveStart, { to: bankId(c.id), cents, reason: 'turf.pay', guildId: t.guild_id, now });
  }
}

/** A crew that closes gives up its turf (and its wars). */
export function dropTurf(db: Db, crewId: number): void {
  db.run('DELETE FROM turf WHERE crew_id = ?', crewId);
  db.run('UPDATE turf_wars SET done = 1 WHERE done = 0 AND (attacker = ? OR defender = ?)', crewId, crewId);
}
