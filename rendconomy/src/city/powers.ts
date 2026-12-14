// The mayor's new powers (December 2nd, 2026 Patch): pardons, crackdowns, bounties, the Key to the City, stimulus,
// a City Holiday, price relief and zoning. Like everything at City Hall: paid from the city treasury, on the public
// record, and never for the mayor's own benefit. The game reads them through small hooks (state.ts style): meta
// keys checked by the underground, the shop, the city map, fishing and heists.
import { award } from '../achievements/achievements';
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import { addMoment } from '../core/moments';
import { format, polygons, type Cents } from '../core/money';
import { DAY, dayKey, nextReset } from '../core/time';
import { addInbox } from '../social/inbox';
import { authorize, cityBalance, ensureCity, mayor, needReason, used } from './city';
import { activePlayers, cityLog } from './state';
import { KINDS, tileName, type Kind } from '../estate/estate';

export const POWERS = {
  pardon: { perTerm: 2 },
  crackdown: { perTerm: 1, ms: DAY },
  bounty: { open: 3, min: polygons(100), max: polygons(10_000), ms: 7 * DAY },
  key: { perTerm: 1, titleMax: 40 },
  stimulus: { perTerm: 1, min: polygons(1) },
  holiday: { perTerm: 1, perPlayer: polygons(150) },
  relief: { open: 1, off: [0.1, 0.5] as [number, number], ms: DAY },
  zone: { perTerm: 4 }
};
const termUse = (db: Db, g: string, action: string, termStart: number, max: number, what: string): void => {
  if (used(db, g, action, termStart) >= max) throw new GameError('city.limit', `City Hall has used its ${max} ${what} this term.`);
};
const notSelf = (u: string, target: string, what: string): void => {
  if (u === target) throw new GameError('city.self', `The mayor can't ${what} themselves.`);
};

// ================================================================ pardons

/** Lifts one player's TODD casino ban, or clears their Heat (and lockout). */
export function pardon(db: Db, g: string, u: string, target: string, what: 'ban' | 'heat', reason: string, now = Date.now()): void {
  const { term } = authorize(db, g, u, 'pardon', now);
  notSelf(u, target, 'pardon');
  termUse(db, g, 'pardon', term.starts_at, POWERS.pardon.perTerm, 'pardons');
  const why = needReason(reason);
  if (what === 'ban') {
    const r = db.get<{ ban_until: number }>('SELECT ban_until FROM casino WHERE guild_id = ? AND user_id = ?', g, target);
    if (!r || r.ban_until <= now) throw new GameError('city.pardon', `<@${target}> isn't banned from the Rend-Sino.`);
    db.run('UPDATE casino SET ban_until = 0, win_streak = 0 WHERE guild_id = ? AND user_id = ?', g, target);
  } else {
    const r = db.get<{ heat: number }>('SELECT heat FROM underground WHERE guild_id = ? AND user_id = ?', g, target);
    if (!r || (r.heat <= 0)) throw new GameError('city.pardon', `<@${target}> has no Heat to clear.`);
    db.run('UPDATE underground SET heat = 0, heat_at = ?, locked_until = 0 WHERE guild_id = ? AND user_id = ?', now, g, target);
  }
  addInbox(db, target, g, 'Pardoned', `City Hall pardoned you: ${what === 'ban' ? 'your Rend-Sino ban is lifted' : 'your Heat is cleared'}. Reason: ${why}`, now);
  cityLog(db, g, u, 'pardon', `Pardoned <@${target}> (${what === 'ban' ? 'casino ban lifted' : 'Heat cleared'}): ${why}`, 0, now);
}

// ================================================================ crackdowns

/** For a day: the Connector doesn't open, and raids are twice as likely. */
export function crackdown(db: Db, g: string, u: string, reason: string, now = Date.now()): number {
  const { term } = authorize(db, g, u, 'crackdown', now);
  termUse(db, g, 'crackdown', term.starts_at, POWERS.crackdown.perTerm, POWERS.crackdown.perTerm === 1 ? 'crackdown' : 'crackdowns');
  const why = needReason(reason);
  const until = now + POWERS.crackdown.ms;
  db.setMeta(`city.crackdown:${g}`, String(until));
  addMoment('🚔 City Hall ordered a crackdown', now);
  cityLog(db, g, u, 'crackdown', `Crackdown for 24 hours: ${why}`, 0, now);
  return until;
}
export const crackdownOn = (db: Db, g: string, now = Date.now()): boolean => Number(db.meta(`city.crackdown:${g}`) ?? 0) > now;

// ================================================================ bounties

export type BountyKind = 'fish' | 'heist' | 'fishdex';
export interface Bounty { id: number; kind: BountyKind; target: string; cents: Cents; reason: string; until: number; by: string }
const bountyAcct = (g: string) => `escrow:bounty:${g}`;
export function bounties(db: Db, g: string, now = Date.now()): Bounty[] {
  const all = JSON.parse(db.meta(`city.bounties:${g}`) || '[]') as Bounty[];
  return all.filter((b) => b.until > now);
}
const saveBounties = (db: Db, g: string, list: Bounty[]) => db.setMeta(`city.bounties:${g}`, JSON.stringify(list));

/** Posts a bounty: the money leaves the treasury now and waits in escrow. */
export function postBounty(db: Db, g: string, u: string, kind: BountyKind, target: string, cents: Cents, reason: string, now = Date.now()): Bounty {
  authorize(db, g, u, 'bounty', now);
  expireBounties(db, g, now);
  const open = bounties(db, g, now);
  if (open.length >= POWERS.bounty.open) throw new GameError('city.limit', `${POWERS.bounty.open} bounties are already posted. Wait for one to be claimed or run out.`);
  if (cents < POWERS.bounty.min || cents > POWERS.bounty.max) throw new GameError('city.bounty', `A bounty is ${format(POWERS.bounty.min)} to ${format(POWERS.bounty.max)}.`);
  const why = needReason(reason);
  const city = ensureCity(db, g, now);
  if (balance(db, city) < cents) throw new GameError('city.broke', `The city treasury has ${format(balance(db, city))}.`);
  ensureAccount(db, bountyAcct(g), 'escrow', g, null, now);
  transfer(db, { from: city, to: bountyAcct(g), cents, reason: 'city.bounty', guildId: g, actorId: u, now, note: { kind, target } });
  const b: Bounty = { id: now, kind, target, cents, reason: why, until: now + POWERS.bounty.ms, by: u };
  saveBounties(db, g, [...open, b]);
  cityLog(db, g, u, 'bounty', `Posted a ${format(cents)} bounty: ${bountyText(b)} (${why})`, cents, now);
  return b;
}
export function bountyText(b: Pick<Bounty, 'kind' | 'target'>): string {
  return b.kind === 'fish' ? `catch a ${b.target}` : b.kind === 'heist' ? 'pull off a heist' : `finish the ${b.target} page of the Fishdex`;
}
/** Unclaimed bounties past their week go back to the treasury. */
export function expireBounties(db: Db, g: string, now = Date.now()): void {
  const all = JSON.parse(db.meta(`city.bounties:${g}`) || '[]') as Bounty[];
  const gone = all.filter((b) => b.until <= now);
  if (!gone.length) return;
  for (const b of gone) {
    const have = balance(db, bountyAcct(g));
    if (have > 0) transfer(db, { from: bountyAcct(g), to: ensureCity(db, g, now), cents: Math.min(have, b.cents), reason: 'city.bounty.expired', guildId: g, now });
    cityLog(db, g, null, 'bounty.expired', `Nobody claimed the bounty to ${bountyText(b)}; ${format(b.cents)} went back to the treasury`, b.cents, now);
  }
  saveBounties(db, g, all.filter((b) => b.until > now));
}
/**
 * Something happened that a bounty might want: pays the first match to this player (or splits it across a heist
 * crew). The mayor can't claim their own city's bounties. Returns lines for the reply.
 */
export function claimBounties(db: Db, g: string, players: string[], kind: BountyKind, what: string, now = Date.now()): string[] {
  const open = bounties(db, g, now);
  const hit = open.find((b) => b.kind === kind && (kind === 'heist' || b.target.toLowerCase() === what.toLowerCase()));
  if (!hit) return [];
  const mayorId = mayor(db, g, now)?.user_id;
  const who = players.filter((p) => p !== mayorId);
  if (!who.length) return [];
  const each = Math.floor(Math.min(hit.cents, balance(db, bountyAcct(g))) / who.length);
  for (const p of who) if (each > 0) transfer(db, { from: bountyAcct(g), to: wallet(g, p), cents: each, reason: 'city.bounty.paid', guildId: g, actorId: p, now, note: { kind, target: hit.target } });
  saveBounties(db, g, open.filter((b) => b.id !== hit.id));
  cityLog(db, g, null, 'bounty.paid', `${who.map((p) => `<@${p}>`).join(', ')} claimed the bounty to ${bountyText(hit)}: ${format(each * who.length)}`, each * who.length, now);
  for (const p of who) award(db, g, p, 'bounty_hunter', now);
  return [`💰 **Bounty claimed!** City Hall pays ${who.length > 1 ? `each of you ${format(each)}` : format(each)} to ${bountyText(hit)}.`];
}

// ================================================================ the Key to the City

export interface Key { userId: string; title: string; at: number }
export const keysOf = (db: Db, g: string): Key[] => JSON.parse(db.meta(`city.keys:${g}`) || '[]') as Key[];
export const keyFor = (db: Db, g: string, u: string): Key | undefined => keysOf(db, g).filter((k) => k.userId === u).pop();
export function giveKey(db: Db, g: string, u: string, target: string, title: string, now = Date.now()): Key {
  const { term } = authorize(db, g, u, 'key', now);
  notSelf(u, target, 'give the Key to the City to');
  termUse(db, g, 'key', term.starts_at, POWERS.key.perTerm, 'Key to the City');
  const t = title.replace(/[`@<>*_~|]/g, '').trim().slice(0, POWERS.key.titleMax);
  if (t.length < 3) throw new GameError('city.key', 'Give the honor a title, like "Hero of the Docks".');
  const k: Key = { userId: target, title: t, at: now };
  db.setMeta(`city.keys:${g}`, JSON.stringify([...keysOf(db, g), k]));
  award(db, g, target, 'key_to_the_city', now);
  addInbox(db, target, g, 'The Key to the City', `The mayor gave you the Key to the City: **${t}**. It's on your profile for good.`, now);
  addMoment('🔑 Someone got the Key to the City', now);
  cityLog(db, g, u, 'key', `Gave <@${target}> the Key to the City: "${t}"`, 0, now);
  return k;
}

// ================================================================ stimulus

/** Splits an amount from the treasury evenly across everyone active this week (never the mayor). */
export function stimulus(db: Db, g: string, u: string, cents: Cents, reason: string, now = Date.now()): { each: Cents; players: number } {
  const { term } = authorize(db, g, u, 'stimulus', now);
  termUse(db, g, 'stimulus', term.starts_at, POWERS.stimulus.perTerm, 'stimulus');
  const why = needReason(reason);
  const city = ensureCity(db, g, now);
  if (balance(db, city) < cents) throw new GameError('city.broke', `The city treasury has ${format(balance(db, city))}.`);
  const players = db.all<{ user_id: string }>('SELECT DISTINCT user_id FROM activity WHERE guild_id = ? AND day > ?', g, dayKey(now - 7 * DAY))
    .map((r) => r.user_id).filter((p) => p !== term.user_id);
  if (!players.length) throw new GameError('city.stimulus', 'Nobody else has played this week.');
  const each = Math.floor(cents / players.length);
  if (each < POWERS.stimulus.min) throw new GameError('city.stimulus', `Split ${players.length} ways that's less than ${format(POWERS.stimulus.min)} each.`);
  for (const p of players) {
    transfer(db, { from: city, to: wallet(g, p), cents: each, reason: 'city.stimulus', guildId: g, actorId: u, now });
    addInbox(db, p, g, 'Stimulus', `City Hall sent everyone ${format(each)}. Reason: ${why}`, now);
  }
  addMoment('💸 City Hall sent out a stimulus', now);
  cityLog(db, g, u, 'stimulus', `Stimulus: ${format(each)} to each of ${players.length} players (${why})`, each * players.length, now);
  return { each, players: players.length };
}

// ================================================================ the City Holiday

/** Until midnight: double dailies and double chat pay, paid from the treasury (a price per active player). */
export function holiday(db: Db, g: string, u: string, name: string, now = Date.now()): { cost: Cents; until: number } {
  const { term } = authorize(db, g, u, 'holiday', now);
  termUse(db, g, 'holiday', term.starts_at, POWERS.holiday.perTerm, 'City Holiday');
  const title = name.replace(/[`@<>*_~|]/g, '').trim().slice(0, 60);
  if (title.length < 3) throw new GameError('city.holiday', 'Name the holiday, like "Founders\' Day".');
  const cost = POWERS.holiday.perPlayer * Math.max(5, activePlayers(db, g, now));
  const city = ensureCity(db, g, now);
  if (balance(db, city) < cost) throw new GameError('city.broke', `A City Holiday costs ${format(cost)} (${format(POWERS.holiday.perPlayer)} for each active player). The treasury has ${format(balance(db, city))}.`);
  transfer(db, { from: city, to: RESERVE, cents: cost, reason: 'city.holiday', guildId: g, actorId: u, now });
  const until = nextReset(now);
  db.setMeta(`city.decree:${g}:doubledaily`, String(until));
  db.setMeta(`city.holiday:${g}`, JSON.stringify({ name: title, until }));
  addMoment(`🎉 It's ${title}: a City Holiday`, now);
  cityLog(db, g, u, 'holiday', `Declared a City Holiday, "${title}": double dailies and chat pay until midnight`, cost, now);
  return { cost, until };
}
export function holidayNow(db: Db, g: string, now = Date.now()): { name: string; until: number } | null {
  try { const h = JSON.parse(db.meta(`city.holiday:${g}`) || 'null') as { name: string; until: number } | null; return h && h.until > now ? h : null; } catch { return null; }
}

// ================================================================ price relief

export interface Relief { item: string; off: number; until: number }
/** One of Marquez's items is cheaper for a day; the treasury pays him the difference on each sale. */
export function setRelief(db: Db, g: string, u: string, item: string, off: number, reason: string, now = Date.now()): Relief {
  authorize(db, g, u, 'relief', now);
  if (reliefOn(db, g, now)) throw new GameError('city.limit', 'Price relief is already on for something today.');
  const [lo, hi] = POWERS.relief.off;
  if (!(off >= lo && off <= hi)) throw new GameError('city.relief', `Relief is ${lo * 100}% to ${hi * 100}% off.`);
  if (cityBalance(db, g) <= 0) throw new GameError('city.broke', 'The city treasury is empty.');
  const why = needReason(reason);
  const r: Relief = { item, off, until: now + POWERS.relief.ms };
  db.setMeta(`city.relief:${g}`, JSON.stringify(r));
  cityLog(db, g, u, 'relief', `Price relief: ${Math.round(off * 100)}% off ${item} at Marquez's for 24 hours (${why})`, 0, now);
  return r;
}
export function reliefOn(db: Db, g: string, now = Date.now()): Relief | null {
  try { const r = JSON.parse(db.meta(`city.relief:${g}`) || 'null') as Relief | null; return r && r.until > now ? r : null; } catch { return null; }
}
export const endRelief = (db: Db, g: string): void => db.setMeta(`city.relief:${g}`, '');

// ================================================================ zoning

export interface Zone { tile: number; ban: string | 'park' }
export const zonesOf = (db: Db, g: string): Zone[] => JSON.parse(db.meta(`city.zones:${g}`) || '[]') as Zone[];
export const cityParks = (db: Db, g: string): number[] => zonesOf(db, g).filter((z) => z.ban === 'park').map((z) => z.tile);
/** Bans a building type on a tile (`any` bans everything), makes an empty tile a city park, or clears it. */
export function zone(db: Db, g: string, u: string, tile: number, ban: string | 'park' | null, taken: boolean, now = Date.now()): Zone | null {
  const { term } = authorize(db, g, u, 'zone', now);
  termUse(db, g, 'zone', term.starts_at, POWERS.zone.perTerm, 'zoning changes');
  if (ban === 'park' && taken) throw new GameError('city.zone', 'A city park needs an empty tile.');
  const rest = zonesOf(db, g).filter((z) => z.tile !== tile);
  const z = ban ? { tile, ban } : null;
  db.setMeta(`city.zones:${g}`, JSON.stringify(z ? [...rest, z] : rest));
  const name = KINDS[ban as Kind]?.plural ?? ban;
  cityLog(db, g, u, 'zone', !z ? `Cleared the zoning on ${tileName(tile)}` : ban === 'park' ? `Made ${tileName(tile)} a city park` : `Zoned ${tileName(tile)}: ${ban === 'any' ? 'no building' : `no ${name}`}`, 0, now);
  return z;
}
