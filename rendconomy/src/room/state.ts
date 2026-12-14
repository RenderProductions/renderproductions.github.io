// Read the Room: one row per player per server for the Tour, the Catch-Up and Out of Office (migration v37).
import type { Db } from '../core/db';

export interface Room {
  guild_id: string; user_id: string;
  /** when the player last used a command here (the Catch-Up looks at what happened since) */
  seen_at: number;
  /** Tour steps done, as JSON: { daily: <ms>, shift: <ms>, ... } */
  tour: string;
  /** Tour pay earned but held until the account is old enough (cents) */
  tour_owed: number;
  tour_done: number; tour_hidden: number;
  /** the day (YYYY-MM-DD) the last "try r!start" footer line went out */
  tour_nudged: string | null;
  /** Out of Office days banked, how many weeks of play were counted toward them, and when the last one started */
  away_banked: number; away_counted: number; away_last: number;
}

export function room(db: Db, g: string, u: string): Room {
  db.run('INSERT OR IGNORE INTO room (guild_id, user_id) VALUES (?, ?)', g, u);
  return db.get<Room>('SELECT * FROM room WHERE guild_id = ? AND user_id = ?', g, u)!;
}

export function setRoom(db: Db, g: string, u: string, patch: Partial<Omit<Room, 'guild_id' | 'user_id'>>): void {
  room(db, g, u);
  const keys = Object.keys(patch);
  if (!keys.length) return;
  db.run(`UPDATE room SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE guild_id = ? AND user_id = ?`, ...(keys.map((k) => (patch as Record<string, unknown>)[k]) as never[]), g, u);
}
