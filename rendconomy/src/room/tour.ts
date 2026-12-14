// The Tour (Read the Room): a new player's first week as seven steps on one card (r!start). Each step is counted
// from a game event, the same way errands count, so buttons and the site count too; steps a player already did
// before the Tour existed are counted from what they own and have done. New players (joined this server after
// the update) get a little from the Bank for each step and a bonus at the end. As with City Hall, that money is
// only for accounts at least 7 days old here: until then it is held, and paid on their first command after.
import { award, getProgress, has } from '../achievements/achievements';
import { economy } from '../config';
import type { Db } from '../core/db';
import { payFromReserve } from '../core/economy';
import { on } from '../core/events';
import { wallet } from '../core/ledger';
import { format, polygons } from '../core/money';
import { currentRequest } from '../core/request';
import { DAY, dayKey } from '../core/time';
import { hasPinned } from './goal';
import { room, setRoom } from './state';

export const TOUR = { stepPay: polygons(100), finishPay: polygons(300), accountAgeMs: 7 * DAY };

export interface Step { id: string; title: string; how: string; emoji: string }
export const STEPS: Step[] = [
  { id: 'daily', emoji: '🗓️', title: 'Claim your daily', how: 'Use `r!daily`. It pays once a day, and claiming on back-to-back days builds a streak that pays more.' },
  { id: 'shift', emoji: '💼', title: 'Work one shift', how: 'Apply at a company with `r!apply RRM` (or NACH, BLU, BNW, BSTG), then use `r!work`. Pay follows the company\'s share price.' },
  { id: 'share', emoji: '📈', title: 'Buy one share', how: 'Look at the five companies with `r!market`, then buy with `r!buy NACH 1`. Shares pay dividends while you hold them.' },
  { id: 'fish', emoji: '🎣', title: 'Cast a line at the Lake', how: 'Use `r!fish`, then reel in when the line goes tight. Sell your catch with `r!fish sell`.' },
  { id: 'shop', emoji: '🛍️', title: 'Buy anything from Marquez', how: 'Marquez: "Welcome, friend. Have a look around." Open his shop with `r!shop`, then buy with `r!shop buy <item>`.' },
  { id: 'errands', emoji: '📋', title: 'Finish today\'s errands', how: 'Open the Job Board with `r!board`. Finishing all three errands pays a bonus and starts an errand streak.' },
  { id: 'goal', emoji: '🏆', title: 'Pin a Next Goal', how: 'Use `r!goal` to see the three achievements you are closest to, then `r!goal pin 1`. It shows on your profile.' }
];

/** Set when a player opens r!start. */
export const openedKey = (g: string, u: string): string => `tour.opened:${g}:${u}`;
export const tourSince = (db: Db): number => Number(db.meta('room.since') ?? 0);
/** Whether the Tour pays this player: they joined this server after the update. */
export function newPlayer(db: Db, g: string, u: string): boolean {
  const p = db.get<{ joined_at: number }>('SELECT joined_at FROM players WHERE guild_id = ? AND user_id = ?', g, u);
  return !!p && p.joined_at >= tourSince(db);
}
const joinedAt = (db: Db, g: string, u: string): number => db.get<{ joined_at: number }>('SELECT joined_at FROM players WHERE guild_id = ? AND user_id = ?', g, u)?.joined_at ?? Infinity;

const done = (db: Db, g: string, u: string): Record<string, number> => JSON.parse(room(db, g, u).tour || '{}') as Record<string, number>;

/** What the player had already done before the Tour started counting (or did some other way). */
function evidence(db: Db, g: string, u: string, id: string): boolean {
  switch (id) {
    case 'daily': return !!db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ? AND daily_day IS NOT NULL', g, u);
    case 'shift': return has(db, u, 'first_paycheck');
    case 'share': return has(db, u, 'shareholder');
    case 'fish': return getProgress(db, u, 'fish_caught') > 0;
    case 'shop': return !!db.get('SELECT 1 FROM ledger WHERE from_id = ? AND reason = \'shop\' LIMIT 1', wallet(g, u));
    case 'errands': return !!db.get('SELECT 1 FROM errand_streaks WHERE guild_id = ? AND user_id = ? AND last_day IS NOT NULL', g, u);
    case 'goal': return hasPinned(db, u);
    default: return false;
  }
}

/** The Tour as it stands: each step's state, counting earlier evidence (saved, without paying for it). */
export function tourOf(db: Db, g: string, u: string, now = Date.now()): { steps: (Step & { done: boolean })[]; count: number; finished: boolean; paid: boolean } {
  const d = done(db, g, u);
  let changed = false;
  for (const s of STEPS) if (!d[s.id] && evidence(db, g, u, s.id)) { d[s.id] = -now; changed = true; }   // negative: counted, not earned here
  if (changed) setRoom(db, g, u, { tour: JSON.stringify(d) });
  const steps = STEPS.map((s) => ({ ...s, done: !!d[s.id] }));
  const count = steps.filter((s) => s.done).length;
  return { steps, count, finished: count === STEPS.length, paid: newPlayer(db, g, u) };
}

/** Pays any Tour money held for a player whose account is now old enough. Returns what was paid. */
export function payOwed(db: Db, g: string, u: string, now = Date.now()): number {
  const r = room(db, g, u);
  if (r.tour_owed <= 0 || now - joinedAt(db, g, u) < TOUR.accountAgeMs) return 0;
  return db.tx(() => {
    setRoom(db, g, u, { tour_owed: 0 });
    return payFromReserve(db, economy.reserveStart, { to: wallet(g, u), cents: r.tour_owed, reason: 'tour', guildId: g, actorId: u, now }, { slice: 0 });
  });
}

/** Counts a step (from its game event). New players earn for it; the seventh step finishes the Tour. */
export function markStep(db: Db, g: string, u: string, id: string, now = Date.now()): void {
  const r = room(db, g, u);
  const d = JSON.parse(r.tour || '{}') as Record<string, number>;
  if (d[id] || !STEPS.some((s) => s.id === id)) return;
  d[id] = now;
  const count = STEPS.filter((s) => d[s.id]).length;
  const pays = newPlayer(db, g, u);
  const finished = count === STEPS.length && !r.tour_done;
  const earned = pays ? TOUR.stepPay + (finished ? TOUR.finishPay : 0) : 0;
  setRoom(db, g, u, { tour: JSON.stringify(d), tour_owed: r.tour_owed + earned, ...(finished ? { tour_done: 1 } : {}) });
  const step = STEPS.find((s) => s.id === id)!;
  const req = currentRequest();
  const paid = payOwed(db, g, u, now);
  const notes: string[] = [];
  if (finished) {
    notes.push(`🌱 **Tour complete: ${step.title}.** All ${STEPS.length} steps are done.${pays ? ` ${paid ? `**${format(paid)}** paid` : `**${format(TOUR.stepPay + TOUR.finishPay)}** is waiting for you, paid once your account here is 7 days old`}.` : ''}`);
  } else {
    const next = STEPS.find((s) => !d[s.id]);
    notes.push(`🌱 **Tour step ${count} of ${STEPS.length} done: ${step.title}.**${pays ? paid ? ` **${format(paid)}** paid.` : ` **${format(TOUR.stepPay)}** added to your Tour reward, paid once your account here is 7 days old.` : ''}${next ? ` The next step is to ${next.title.charAt(0).toLowerCase()}${next.title.slice(1)} (\`r!start\`).` : ''}`);
  }
  // a line on the reply for new players, and for anyone who has opened the Tour (veterans aren't told about steps they never asked about)
  if (req && req.userId === u && req.guildId === g && (pays || db.meta(openedKey(g, u)))) req.notes.push(...notes);
  if (finished) award(db, g, u, 'learned_the_ropes', now);   // announces itself on the player's reply
}

/** The one footer line that points a new player at r!start: on their first command each day, until the Tour is done or hidden. */
export function tourNudge(db: Db, g: string, u: string, cmd: string, now = Date.now()): string | null {
  if (cmd === 'start') return null;
  const r = room(db, g, u);
  const today = dayKey(now);
  if (r.tour_done || r.tour_hidden || r.tour_nudged === today || !newPlayer(db, g, u)) return null;
  setRoom(db, g, u, { tour_nudged: today });
  const t = tourOf(db, g, u, now);
  if (t.finished) return null;
  return `-# 🌱 New here? The Tour shows you around in ${STEPS.length} steps: \`r!start\` (${t.count} of ${STEPS.length} done). Hide this with \`r!start hide\`.`;
}

/** At startup: Learned the Ropes for anyone who already did every step before the Tour existed. */
export function backfillTour(db: Db, now = Date.now()): { userId: string; guildId: string; line: string }[] {
  const out: { userId: string; guildId: string; line: string }[] = [];
  if (db.meta('room.backfilled')) return out;
  for (const p of db.all<{ guild_id: string; user_id: string }>('SELECT guild_id, user_id FROM players')) {
    if (has(db, p.user_id, 'learned_the_ropes')) continue;
    const first6 = STEPS.slice(0, 6).every((s) => evidence(db, p.guild_id, p.user_id, s.id));
    if (!first6) continue;
    const line = award(db, p.guild_id, p.user_id, 'learned_the_ropes', now);
    if (line) out.push({ userId: p.user_id, guildId: p.guild_id, line });
  }
  db.setMeta('room.backfilled', '1');
  return out;
}

/** Counts Tour steps from the game's events. */
export function installTour(): void {
  const step = (id: string) => (e: { guildId: string | null; userId: string }) => {
    const req = currentRequest();
    if (req && e.guildId) markStep(req.db, e.guildId, e.userId, id, req.now);
  };
  on('daily.claimed', step('daily'));
  on('work.shift', (e) => { if (e.result === 'pass' || e.cents > 0) step('shift')(e); });
  on('stock.bought', step('share'));
  on('fish.cast', step('fish'));
  on('shop.bought', step('shop'));
  on('errands.done', step('errands'));
  on('goal.pinned', step('goal'));
}
