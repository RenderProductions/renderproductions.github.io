// Time rules. The bot's day runs on Eastern time: every daily resets at 12 AM Eastern for everyone,
// and a streak continues if the last claim was "yesterday" (the previous Eastern date).
import type { Db } from './db';

export const ZONE = 'America/New_York';
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The Eastern calendar date of an instant, as YYYY-MM-DD. */
export function dayKey(at: number = Date.now()): string {
  return fmt.format(new Date(at));
}

const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', hourCycle: 'h23' });
/** The Eastern hour (0–23) of an instant. */
export const easternHour = (at: number = Date.now()): number => Number(hourFmt.format(new Date(at))) % 24;

/** The instant a YYYY-MM-DD Eastern date reaches a given hour (handles daylight saving). */
export function easternAt(key: string, hour: number): number {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  for (const off of [4, 5]) {
    const t = Date.UTC(y, m - 1, d, hour + off);
    if (dayKey(t) === key && easternHour(t) === hour) return t;
  }
  return Date.UTC(y, m - 1, d, hour + 5);
}

// Read the Room: a few things (the Underground's hours) can follow a server's own time zone.
const zoneFmts = new Map<string, Intl.DateTimeFormat>();
const zoneFmt = (zone: string): Intl.DateTimeFormat => {
  let f = zoneFmts.get(zone);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); zoneFmts.set(zone, f); }
  return f;
};
const zoneParts = (at: number, zone: string): { key: string; hour: number; minute: number } => {
  const p = Object.fromEntries(zoneFmt(zone).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { key: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute) };
};
/** The calendar date of an instant in a time zone, as YYYY-MM-DD. */
export const zonedDay = (at: number, zone: string): string => (zone === ZONE ? dayKey(at) : zoneParts(at, zone).key);
/** The hour (0–23) of an instant in a time zone. */
export const zonedHour = (at: number, zone: string): number => (zone === ZONE ? easternHour(at) : zoneParts(at, zone).hour);
/** The instant a YYYY-MM-DD date in a time zone reaches a given hour (handles daylight saving). */
export function zonedAt(key: string, hour: number, zone: string): number {
  if (zone === ZONE) return easternAt(key, hour);
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const want = Date.UTC(y, m - 1, d, hour);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const q = zoneParts(t, zone);
    const [qy, qm, qd] = q.key.split('-').map(Number) as [number, number, number];
    t += want - Date.UTC(qy, qm - 1, qd, q.hour, q.minute);
  }
  return t;
}
/** True if a name is a time zone this runtime knows. */
export const isZone = (zone: string): boolean => { try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; } };

/** The date before a YYYY-MM-DD date. */
export function previousDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** The Monday (Eastern) that starts the week an instant is in, as YYYY-MM-DD. */
export function weekKey(at: number = Date.now()): string {
  let k = dayKey(at);
  for (let i = 0; i < 6 && new Date(k + 'T12:00:00Z').getUTCDay() !== 1; i++) k = previousDay(k);
  return k;
}

/** The date after a YYYY-MM-DD date. */
export function nextDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** The instant of the next 12 AM Eastern after `at`. Handles daylight saving (04:00 or 05:00 UTC). */
export function nextReset(at: number = Date.now()): number {
  const tomorrow = nextDay(dayKey(at));
  const [y, m, d] = tomorrow.split('-').map(Number) as [number, number, number];
  // Midnight Eastern is 04:00 UTC in summer (EDT) and 05:00 UTC in winter (EST).
  for (const hour of [4, 5]) {
    const t = Date.UTC(y, m - 1, d, hour);
    if (dayKey(t) === tomorrow && dayKey(t - 1) !== tomorrow) return t;
  }
  throw new Error(`Could not find midnight Eastern for ${tomorrow}`);
}

/** "3h 12m", "45s": how long until something, for cooldown messages. */
export function duration(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / SECOND));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const parts = d ? [`${d}d`, `${h}h`] : h ? [`${h}h`, `${m}m`] : m ? [`${m}m`, sec ? `${sec}s` : ''] : [`${sec}s`];
  return parts.filter(Boolean).join(' ');
}

/** Discord's live timestamp: shows "in 3 hours" in each reader's own time zone. */
export const discordTime = (at: number, style: 'R' | 't' | 'f' = 'R'): string => `<t:${Math.floor(at / 1000)}:${style}>`;

// ---------------------------------------------------------------- daily claims

export interface DailyCheck {
  /** True if the player can claim now. */
  ready: boolean;
  /** The streak they'd have after claiming now (or have now, if not ready). */
  streak: number;
  /** When the next daily opens (the next 12 AM Eastern). */
  resetsAt: number;
  /** Read the Room: the missed day that this claim spends as the week's rest day, if it does. */
  rested?: string;
}

/** Read the Room: one missed daily every 7 days keeps the streak (that day pays nothing). */
export const REST_EVERY_DAYS = 7;

/** Days from one day key to another ('2026-12-01' to '2026-12-08' is 7). */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/**
 * Works out a daily claim from the last claimed date and streak. Pure: doesn't touch the database.
 * `lastRest` is the last day spent as a rest day; pass it (null if never) to let one missed day keep the streak.
 */
export function checkDaily(lastDay: string | null, streak: number, now: number = Date.now(), lastRest?: string | null): DailyCheck {
  const today = dayKey(now);
  const resetsAt = nextReset(now);
  if (lastDay === today) return { ready: false, streak, resetsAt };
  const yesterday = previousDay(today);
  if (lastDay !== null && lastDay === yesterday) return { ready: true, streak: streak + 1, resetsAt };
  const restOk = lastRest !== undefined && lastDay !== null && streak > 0 && lastDay === previousDay(yesterday)
    && (lastRest === null || daysBetween(lastRest, yesterday) >= REST_EVERY_DAYS);
  return restOk ? { ready: true, streak: streak + 1, resetsAt, rested: yesterday } : { ready: true, streak: 1, resetsAt };
}

/** When a player's next rest day is free, as a day key (or null if it is free now). */
export const restFreeFrom = (lastRest: string | null, today: string): string | null => {
  if (lastRest === null || daysBetween(lastRest, today) >= REST_EVERY_DAYS) return null;
  let d = lastRest; for (let i = 0; i < REST_EVERY_DAYS; i++) d = nextDay(d);
  return d;
};

// ---------------------------------------------------------------- cooldowns

export interface CooldownState { ready: boolean; remaining: number; until: number }

export function cooldown(db: Db, name: string, subject: string, now = Date.now()): CooldownState {
  const until = db.get<{ until: number }>('SELECT until FROM cooldowns WHERE name = ? AND subject = ?', name, subject)?.until ?? 0;
  return { ready: until <= now, remaining: Math.max(0, until - now), until };
}

/** Starts (or restarts) a cooldown. */
export function startCooldown(db: Db, name: string, subject: string, ms: number, now = Date.now()): number {
  const until = now + ms;
  db.run('INSERT INTO cooldowns (name, subject, until) VALUES (?, ?, ?) ON CONFLICT(name, subject) DO UPDATE SET until = excluded.until', name, subject, until);
  return until;
}

/**
 * Starts a cooldown only if it isn't already running, in one statement, so two clicks at once
 * can't both get through. Returns true if this call started it.
 */
export function takeCooldown(db: Db, name: string, subject: string, ms: number, now = Date.now()): boolean {
  const r = db.run(
    `INSERT INTO cooldowns (name, subject, until) VALUES (?, ?, ?)
     ON CONFLICT(name, subject) DO UPDATE SET until = excluded.until WHERE cooldowns.until <= ?`,
    name, subject, now + ms, now
  );
  return r.changes === 1;
}

export function clearCooldown(db: Db, name: string, subject: string): void {
  db.run('DELETE FROM cooldowns WHERE name = ? AND subject = ?', name, subject);
}

/** Drops cooldowns that have finished. Run now and then; they're harmless either way. */
export function pruneCooldowns(db: Db, now = Date.now()): number {
  return db.run('DELETE FROM cooldowns WHERE until <= ?', now).changes;
}
