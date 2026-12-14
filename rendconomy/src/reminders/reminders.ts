// Global Reminders (December 1st, 2026 Patch; NachoBellGrande1065's idea): every cooldown can DM you when it's
// ready. Each timer says when it's next ready for a player; the background loop watches the ones a player switched
// on and sends one DM per server when any come back. Only a timer seen counting down is ever reported, so turning a
// reminder on never sends a DM about something that was already ready.
import { getProgress } from '../achievements/achievements';
import { freeSpinsLeft, vipOf } from '../casino/core';
import type { Db } from '../core/db';
import { cooldown, dayKey, nextDay, nextReset, zonedDay } from '../core/time';
import { lastShipment, perkLevel } from '../estate/estate';
import { ESTATE } from '../estate/estate';
import { playerCooldown } from '../heists/heists';
import { openedDoors } from '../holidays/holidays';
import { nightKey, nightOpens, ugZone } from '../underground/underground';

export interface Timer {
  id: string;
  name: string;
  /** Emoji key for emojiOr (rc_<icon>), and the plain fallback. */
  icon: string; fallback: string;
  /** The command that uses it, without the prefix. */
  cmd: string;
  /** GameError codes that mean "this is on cooldown": they get a Remind me button. */
  codes: string[];
  /** When it's next ready for this player: a time (now or earlier = ready), or null when it doesn't apply to them. */
  readyAt(db: Db, g: string, u: string, now: number): number | null;
}

const cd = (name: string) => (db: Db, g: string, u: string, now: number) => cooldown(db, name, `${g}:${u}`, now).until || now;
const tomorrowIf = (used: boolean, now: number) => (used ? nextReset(now) : now);

export const TIMERS: Timer[] = [
  { id: 'daily', name: 'Daily allowance', icon: 'daily', fallback: '🌅', cmd: 'daily', codes: ['daily.claimed'],
    readyAt: (db, g, u, now) => { const p = db.get<{ daily_day: string | null }>('SELECT daily_day FROM players WHERE guild_id = ? AND user_id = ?', g, u); return p ? tomorrowIf(p.daily_day === dayKey(now), now) : null; } },
  { id: 'work', name: 'Shift', icon: 'work', fallback: '💼', cmd: 'work', codes: ['work.cooldown'],
    readyAt: (db, g, u, now) => (db.get<{ job: string | null }>('SELECT job FROM players WHERE guild_id = ? AND user_id = ?', g, u)?.job ? cd('work')(db, g, u, now) : null) },
  { id: 'gig', name: 'Gig', icon: 'gig', fallback: '🧰', cmd: 'gig', codes: ['gig.cooldown'], readyAt: cd('gig') },
  { id: 'oddjob', name: 'Odd jobs', icon: 'toolbox', fallback: '🧰', cmd: 'oddjob', codes: ['oddjob.cap'],
    readyAt: (db, _g, u, now) => tomorrowIf(getProgress(db, u, 'oddjobs_day') === Number(dayKey(now).replace(/-/g, '')) && getProgress(db, u, 'oddjobs_today') >= 10, now) },
  { id: 'beg', name: 'Begging', icon: 'face_plead', fallback: '🥺', cmd: 'beg', codes: ['beg.cooldown'], readyAt: cd('beg') },
  { id: 'fish', name: 'Fishing', icon: 'fishing', fallback: '🎣', cmd: 'fish', codes: ['fish.cooldown'], readyAt: cd('fish') },
  { id: 'heist', name: 'Heists', icon: 'heist', fallback: '🦹', cmd: 'heist', codes: ['heist.cooldown'],
    readyAt: (db, g, u, now) => playerCooldown(db, g, u, now) || now },
  { id: 'vip', name: 'VIP free spin', icon: 'vip', fallback: '🥂', cmd: 'vip spin', codes: ['vip.used'],
    readyAt: (db, g, u, now) => (vipOf(db, g, u).level < 0 ? null : tomorrowIf(freeSpinsLeft(db, g, u, now) <= 0, now)) },
  { id: 'casino', name: "TODD's casino ban", icon: 'slots', fallback: '🎰', cmd: 'slots', codes: ['casino.banned'],
    readyAt: (db, g, u, now) => { const b = db.get<{ ban_until: number }>('SELECT ban_until FROM casino WHERE guild_id = ? AND user_id = ?', g, u)?.ban_until ?? 0; return b > 0 ? Math.max(b, 0) : null; } },
  { id: 'freight', name: 'Freight train', icon: 'freight', fallback: '🚂', cmd: 'property freight', codes: ['estate.freightwait'],
    readyAt: (db, g, u, now) => (perkLevel(db, g, u, 'station', now) ? Math.max(now, lastShipment(db, g, u) + ESTATE.freightGapMs) : null) },
  { id: 'party', name: 'Mansion party', icon: 'prop_mansion', fallback: '🎉', cmd: 'property party', codes: ['estate.partied'],
    readyAt: (db, g, u, now) => (perkLevel(db, g, u, 'mansion', now) ? tomorrowIf(db.meta(`estate.partyday:${g}:${u}`) === dayKey(now), now) : null) },
  { id: 'smuggle', name: 'Smuggling run', icon: 'smuggle', fallback: '⛵', cmd: 'underground smuggle', codes: ['ug.smuggle.tonight'],
    readyAt: (db, g, u, now) => {
      const last = db.get<{ smuggle_night: string | null }>('SELECT smuggle_night FROM underground WHERE guild_id = ? AND user_id = ?', g, u)?.smuggle_night;
      if (!last) return null;   // only for players who've run one
      const zone = ugZone(db, g);
      const open = nightKey(now, zone);
      if (open) return last === open ? nightOpens(nextDay(open), zone) : now;
      return nightOpens(zonedDay(now, zone), zone);   // daytime: tonight at 10 PM
    } },
  { id: 'advent', name: 'Advent door', icon: 'advent_open', fallback: '🌟', cmd: 'advent', codes: ['advent.opened'],
    readyAt: (db, g, u, now) => {
      const k = dayKey(now), day = Number(k.slice(8, 10));
      if (k.slice(5, 7) !== '12' || day > 25) return null;
      const opened = openedDoors(db, g, u, Number(k.slice(0, 4))).includes(day);
      return opened && day === 25 ? null : tomorrowIf(opened, now);
    } }
];
export const TIMER: Record<string, Timer> = Object.fromEntries(TIMERS.map((t) => [t.id, t]));
/** Which timer a cooldown error belongs to. */
export const timerForCode = (code: string): Timer | undefined => TIMERS.find((t) => t.codes.includes(code));

// ---------------------------------------------------------------- who wants which

const SUBS = (g: string, u: string) => `rem:${g}:${u}`;
const WAIT = (id: string, g: string, u: string) => `rem.wait:${id}:${g}:${u}`;

export function subscriptions(db: Db, g: string, u: string): string[] {
  return (db.meta(SUBS(g, u)) ?? '').split(',').filter((id) => TIMER[id]);
}
export function setReminder(db: Db, g: string, u: string, ids: string[], on: boolean, now: number): string[] {
  const cur = new Set(subscriptions(db, g, u));
  for (const id of ids) {
    if (on) { cur.add(id); watch(db, id, g, u, now); } else { cur.delete(id); db.setMeta(WAIT(id, g, u), ''); }
  }
  db.setMeta(SUBS(g, u), [...cur].join(','));
  return [...cur];
}
/** If a timer is counting down right now, remember when it ends, so the loop knows to report it. */
function watch(db: Db, id: string, g: string, u: string, now: number): void {
  const t = TIMER[id]!.readyAt(db, g, u, now);
  db.setMeta(WAIT(id, g, u), t !== null && t > now ? String(t) : '');
}

/**
 * One pass of the reminder loop: for every player with reminders on, the timers that just came back. Records what
 * it reported (and starts watching timers that began counting down since the last pass).
 */
export function dueReminders(db: Db, now: number): { guildId: string; userId: string; timers: Timer[] }[] {
  const out: { guildId: string; userId: string; timers: Timer[] }[] = [];
  for (const r of db.all<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'rem:%' AND value != ''")) {
    const [, g, u] = r.key.split(':') as [string, string, string];
    const ready: Timer[] = [];
    for (const id of r.value.split(',')) {
      const t = TIMER[id];
      if (!t) continue;
      const at = t.readyAt(db, g, u, now);
      const waiting = Number(db.meta(WAIT(id, g, u)) || 0);
      if (at === null) { if (waiting) db.setMeta(WAIT(id, g, u), ''); continue; }
      if (at > now) { if (waiting !== at) db.setMeta(WAIT(id, g, u), String(at)); continue; }
      if (waiting && waiting <= now) { ready.push(t); db.setMeta(WAIT(id, g, u), ''); }
    }
    if (ready.length) out.push({ guildId: g, userId: u, timers: ready });
  }
  return out;
}

/** The old shift reminder (r!job remind on, for every server) becomes the Shift timer in each server with a job. */
export function migrateShiftReminders(db: Db, now: number): number {
  let n = 0;
  for (const r of db.all<{ key: string }>("SELECT key FROM meta WHERE key LIKE 'remind.on:%' AND value = '1'")) {
    const u = r.key.slice('remind.on:'.length);
    for (const p of db.all<{ guild_id: string }>('SELECT guild_id FROM players WHERE user_id = ? AND job IS NOT NULL', u)) { setReminder(db, p.guild_id, u, ['work'], true, now); n++; }
    db.setMeta(r.key, '0');
  }
  db.run("DELETE FROM meta WHERE key LIKE 'remind:%'");
  return n;
}
