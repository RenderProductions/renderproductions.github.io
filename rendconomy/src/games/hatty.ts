// Hatty-Hunt on the site (games/hatty-hunt): a few Polygons for the rounds a Hunt clears.
// Like Iso-Chess, the bot can't watch the game: a run starts with a ticket, pays once, is capped per day,
// and a run that claims more rounds than could have been played since the ticket pays nothing.
// Deeper stages pay more: the Forest (rounds 1-3), the Town (4-6), the Catacombs (7-9), the Gates of Hell (10+).
import { economy } from '../config';
import { award, getProgress, setProgress } from '../achievements/achievements';
import { BY_ID } from '../achievements/list';
import type { Db } from '../core/db';
import { payFromReserve, siteCut } from '../core/economy';
import { wallet } from '../core/ledger';
import { format, polygons } from '../core/money';
import { dayKey } from '../core/time';

export const HATTY = {
  perRound: [polygons(15), polygons(20), polygons(25), polygons(30)],   // by stage
  dailyCap: polygons(250),
  /** the fastest a round can be cleared: 8 Hattians that drop in one by one, the banner, the "round clear" */
  minSecondsPerRound: 12,
  maxRounds: 40,
  ticketMs: 24 * 3_600_000
};
const today = (now: number) => Number(dayKey(now).replace(/-/g, ''));
function paidToday(db: Db, userId: string, now: number): number {
  return getProgress(db, userId, 'hatty_day') === today(now) ? getProgress(db, userId, 'hatty_paid') : 0;
}
/** The game's achievements (the user's), held on the Discord account like Render's File Tycoon's. */
export const HATTY_ACHIEVEMENTS = ['hatty_goliath', 'hatty_crusade', 'hatty_fockin', 'hatty_unbeatable', 'hatty_gate', 'hatty_repent'];
export function hattyStatus(db: Db, userId: string, now = Date.now()) {
  return {
    paid: paidToday(db, userId, now) / 100, cap: HATTY.dailyCap / 100,
    achievements: HATTY_ACHIEVEMENTS.filter((id) => db.get('SELECT 1 FROM achievements WHERE user_id = ? AND id = ?', userId, id))
  };
}
export function hattyAchieve(db: Db, guildId: string, userId: string, id: string, now = Date.now()): string {
  if (!HATTY_ACHIEVEMENTS.includes(id) || !BY_ID[id]) return 'Unknown achievement.';
  return award(db, guildId, userId, id, now) || 'Already unlocked.';
}
export function hattyStart(db: Db, guildId: string, userId: string, now = Date.now()): { ticket: string } {
  const ticket = 'h' + now.toString(36) + Math.floor(Math.random() * 1e9).toString(36);
  db.setMeta(`hatty.ticket:${ticket}`, JSON.stringify({ u: userId, g: guildId, at: now }));
  return { ticket };
}
/** What clearing `rounds` rounds is worth, before the cap. */
export function hattyEarned(rounds: number): number {
  let sum = 0;
  for (let r = 1; r <= rounds; r++) sum += HATTY.perRound[Math.min(3, Math.floor((r - 1) / 3))]!;
  return sum;
}
/** Pays for a finished Hunt. Returns what to tell the player. */
export function hattyFinish(db: Db, guildId: string, userId: string, raw: string, now = Date.now()): string {
  let r: { id?: unknown; r?: unknown };
  try { r = JSON.parse(raw); } catch { return 'That hunt report could not be read.'; }
  const id = String(r.id ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 40);
  const t = id ? db.meta(`hatty.ticket:${id}`) : null;
  if (!t) return 'This hunt didn\'t start with a ticket from RendConomy (log in before you start), so it can\'t be paid.';
  const ticket = JSON.parse(t) as { u: string; g: string; at: number; paid?: number };
  if (ticket.u !== userId) return 'That hunt belongs to someone else.';
  if (ticket.paid) return 'This hunt has already been paid for.';
  if (now - ticket.at > HATTY.ticketMs) return 'That hunt\'s ticket ran out. Nothing paid.';
  db.setMeta(`hatty.ticket:${id}`, JSON.stringify({ ...ticket, paid: now }));
  const rounds = Number(r.r);
  if (!Number.isInteger(rounds) || rounds < 0 || rounds > HATTY.maxRounds) return 'Render\'s Vision looked at this hunt and didn\'t believe it. Nothing paid.';
  if (rounds * HATTY.minSecondsPerRound * 1000 > now - ticket.at + 5_000) return 'Render\'s Vision looked at this hunt and didn\'t believe it. Nothing paid.';
  const earned = hattyEarned(rounds);
  if (!earned) return 'Hunt recorded. Clear a round next time to earn some Polygons.';
  const before = paidToday(db, userId, now), room = Math.max(0, HATTY.dailyCap - before);
  if (!room) return `Hunt recorded. You've already earned today's ${format(HATTY.dailyCap)} from Hatty-Hunt; come back tomorrow.`;
  const gross = Math.min(earned, room), cut = siteCut(db, userId, gross, now);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(guildId, userId), cents: gross, reason: 'hatty', guildId, actorId: userId, now, note: { slice: cut } }, { slice: cut });
  setProgress(db, userId, 'hatty_day', today(now));
  setProgress(db, userId, 'hatty_paid', before + gross);
  return `RendConomy paid you ${format(paid)} for ${rounds} round${rounds === 1 ? '' : 's'} (${format(cut)} went to the Bank of Render Vision)${gross < earned ? `. Today's cap is ${format(HATTY.dailyCap)}` : ''}.`;
}
