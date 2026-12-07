// Crews (An Update Sized Update, December 2026): heist crews that last. A crew has a name, a leader, up to
// 8 members and a shared crew bank. Pull a heist with everyone from the same crew and the odds go up, and a
// clean job puts a bonus in the crew bank. Crews are per server, like balances.
import { dropTurf, warPoint } from './turf';
import type { Db } from '../core/db';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import { format, polygons, type Cents } from '../core/money';
import { addInbox } from './inbox';

export const CREW = { cost: polygons(1000), maxMembers: 8, odds: 0.05, bankBonus: 0.1, nameMin: 3, nameMax: 24 };
export interface Crew { id: number; guild_id: string; name: string; leader_id: string; created_at: number; jobs: number; won: number }
export const bankId = (id: number): string => `crew:${id}`;

export const crewOf = (db: Db, g: string, u: string): Crew | null =>
  db.get<Crew>('SELECT c.* FROM crews c JOIN crew_members m ON m.crew_id = c.id WHERE m.guild_id = ? AND m.user_id = ?', g, u) ?? null;
export const membersOf = (db: Db, crewId: number): { user_id: string; joined_at: number }[] =>
  db.all('SELECT user_id, joined_at FROM crew_members WHERE crew_id = ? ORDER BY joined_at', crewId);
export const crewBank = (db: Db, c: Crew): Cents => balance(db, bankId(c.id));
export const invitesOf = (db: Db, g: string, u: string): Crew[] =>
  db.all<Crew>('SELECT c.* FROM crews c JOIN crew_invites i ON i.crew_id = c.id WHERE c.guild_id = ? AND i.user_id = ?', g, u);

const cleanName = (s: string) => String(s ?? '').replace(/[`*_~|<>@#\n]/g, '').replace(/\s+/g, ' ').trim();

export function createCrew(db: Db, g: string, u: string, raw: string, now: number): Crew {
  const name = cleanName(raw);
  if (name.length < CREW.nameMin || name.length > CREW.nameMax) throw new GameError('crew.name', `A crew name is ${CREW.nameMin} to ${CREW.nameMax} characters.`);
  if (crewOf(db, g, u)) throw new GameError('crew.already', 'You\'re already in a crew. Leave it first.');
  if (db.get('SELECT 1 FROM crews WHERE guild_id = ? AND name = ? COLLATE NOCASE', g, name)) throw new GameError('crew.taken', `There's already a crew called ${name} here.`);
  if (balance(db, wallet(g, u)) < CREW.cost) throw new GameError('funds.short', `Starting a crew costs ${format(CREW.cost)}.`);
  return db.tx(() => {
    transfer(db, { from: wallet(g, u), to: RESERVE, cents: CREW.cost, reason: 'crew.create', guildId: g, actorId: u, now });
    const id = Number(db.run('INSERT INTO crews (guild_id, name, leader_id, created_at) VALUES (?, ?, ?, ?)', g, name, u, now).lastInsertRowid);
    ensureAccount(db, bankId(id), 'escrow', g, null, now);
    db.run('INSERT INTO crew_members (guild_id, user_id, crew_id, joined_at) VALUES (?, ?, ?, ?)', g, u, id, now);
    return db.get<Crew>('SELECT * FROM crews WHERE id = ?', id)!;
  });
}

const leaderOnly = (c: Crew | null, u: string): Crew => {
  if (!c) throw new GameError('crew.none', 'You\'re not in a crew.');
  if (c.leader_id !== u) throw new GameError('crew.leader', 'Only the crew\'s leader can do that.');
  return c;
};

export function invite(db: Db, g: string, u: string, target: string, now: number): Crew {
  const c = leaderOnly(crewOf(db, g, u), u);
  if (target === u) throw new GameError('crew.self', 'You\'re already in it.');
  if (membersOf(db, c.id).length >= CREW.maxMembers) throw new GameError('crew.full', `A crew holds ${CREW.maxMembers}.`);
  if (crewOf(db, g, target)) throw new GameError('crew.taken', 'They\'re already in a crew.');
  if (!db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', g, target)) throw new GameError('player.none', 'That player has no account here.');
  db.run('INSERT OR REPLACE INTO crew_invites (crew_id, user_id, at) VALUES (?, ?, ?)', c.id, target, now);
  addInbox(db, target, g, `🦹 An invite to ${c.name}`, `You've been invited to join the crew ${c.name}. Open \`r!crew\` to accept.`, now);
  return c;
}

export function join(db: Db, g: string, u: string, crewId: number, now: number): Crew {
  if (crewOf(db, g, u)) throw new GameError('crew.already', 'You\'re already in a crew.');
  const c = db.get<Crew>('SELECT * FROM crews WHERE id = ? AND guild_id = ?', crewId, g);
  if (!c || !db.get('SELECT 1 FROM crew_invites WHERE crew_id = ? AND user_id = ?', crewId, u)) throw new GameError('crew.noinvite', 'You need an invite to join that crew.');
  if (membersOf(db, c.id).length >= CREW.maxMembers) throw new GameError('crew.full', 'That crew is full.');
  db.run('DELETE FROM crew_invites WHERE user_id = ? AND crew_id IN (SELECT id FROM crews WHERE guild_id = ?)', u, g);
  db.run('INSERT INTO crew_members (guild_id, user_id, crew_id, joined_at) VALUES (?, ?, ?, ?)', g, u, c.id, now);
  return c;
}

/** Leaving: the leader passes the crew to its longest member; the last one out closes it and takes the bank. */
export function leave(db: Db, g: string, u: string, now: number): { crew: Crew; closed: boolean; bank: Cents } {
  const c = crewOf(db, g, u);
  if (!c) throw new GameError('crew.none', 'You\'re not in a crew.');
  return db.tx(() => {
    db.run('DELETE FROM crew_members WHERE guild_id = ? AND user_id = ?', g, u);
    const rest = membersOf(db, c.id);
    if (!rest.length) {
      const bank = crewBank(db, c);
      if (bank > 0) transfer(db, { from: bankId(c.id), to: wallet(g, u), cents: bank, reason: 'crew.close', guildId: g, actorId: u, now });
      db.run('DELETE FROM crew_invites WHERE crew_id = ?', c.id);
      dropTurf(db, c.id);
      db.run('DELETE FROM crews WHERE id = ?', c.id);
      return { crew: c, closed: true, bank };
    }
    if (c.leader_id === u) db.run('UPDATE crews SET leader_id = ? WHERE id = ?', rest[0]!.user_id, c.id);
    return { crew: c, closed: false, bank: 0 };
  });
}

export function kick(db: Db, g: string, u: string, target: string): Crew {
  const c = leaderOnly(crewOf(db, g, u), u);
  if (target === u) throw new GameError('crew.self', 'Use leave to step away yourself.');
  if (crewOf(db, g, target)?.id !== c.id) throw new GameError('crew.notmember', 'They\'re not in your crew.');
  db.run('DELETE FROM crew_members WHERE guild_id = ? AND user_id = ?', g, target);
  return c;
}

export function deposit(db: Db, g: string, u: string, cents: Cents, now: number): Crew {
  const c = crewOf(db, g, u);
  if (!c) throw new GameError('crew.none', 'You\'re not in a crew.');
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new GameError('amount.bad', 'Deposit at least ⬡0.01.');
  if (balance(db, wallet(g, u)) < cents) throw new GameError('funds.short', `You have ${format(balance(db, wallet(g, u)))}.`);
  transfer(db, { from: wallet(g, u), to: bankId(c.id), cents, reason: 'crew.deposit', guildId: g, actorId: u, now });
  return c;
}
export function withdraw(db: Db, g: string, u: string, cents: Cents, to: string, now: number): Crew {
  const c = leaderOnly(crewOf(db, g, u), u);
  if (crewOf(db, g, to)?.id !== c.id) throw new GameError('crew.notmember', 'The crew bank only pays out to members.');
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new GameError('amount.bad', 'Pay out at least ⬡0.01.');
  if (crewBank(db, c) < cents) throw new GameError('funds.short', `The crew bank has ${format(crewBank(db, c))}.`);
  transfer(db, { from: bankId(c.id), to: wallet(g, to), cents, reason: 'crew.withdraw', guildId: g, actorId: u, now });
  return c;
}

/** The crew every member of a heist shares, if there is one. */
export function sharedCrew(db: Db, g: string, ids: string[]): Crew | null {
  const first = ids.length ? crewOf(db, g, ids[0]!) : null;
  return first && ids.every((id) => crewOf(db, g, id)?.id === first.id) ? first : null;
}
/** After a heist by one crew: count the job, and a clean one puts a bonus (10% of the haul) in the crew bank. */
export function crewJob(db: Db, g: string, c: Crew, clean: boolean, haul: Cents, now: number): Cents {
  db.run('UPDATE crews SET jobs = jobs + 1, won = won + ? WHERE id = ?', clean ? 1 : 0, c.id);
  if (clean) warPoint(db, g, c.id, now);   // Promises Fulfilled!: a point in any turf war
  if (!clean || haul <= 0) return 0;
  return payFromReserve(db, economy.reserveStart, { to: bankId(c.id), cents: Math.round(haul * CREW.bankBonus), reason: 'crew.bonus', guildId: g, now });
}
export const topCrews = (db: Db, g: string): (Crew & { bank: Cents; size: number })[] =>
  db.all<Crew>('SELECT * FROM crews WHERE guild_id = ?', g).map((c) => ({ ...c, bank: crewBank(db, c), size: membersOf(db, c.id).length }))
    .sort((a, b) => b.won - a.won || b.bank - a.bank).slice(0, 10);
