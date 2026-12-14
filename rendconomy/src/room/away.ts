// Out of Office (Read the Room): a player banks away days by playing (1 for every 7 days they play here, up to 14)
// and spends them with r!away. While away, the things that run down are paused: pet hunger and mood, the daily,
// errand and shift streaks, a private company's missed-upkeep count, and building wear and squatters. Loans, rent,
// dividends, the market, the Farmhand and brokers carry on as usual. Any earning command here ends it early, and
// unused whole days go back in the bank.
// This module only reads and writes its own tables and the streak columns, so pets, estates and companies can ask
// it about away time without import loops.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { DAY, dayKey, previousDay } from '../core/time';
import { room, setRoom } from './state';

export const AWAY = { perWeek: 1, weekDays: 7, max: 14, minDays: 1, cooldownMs: 30 * DAY };

/** Commands that end Out of Office early: the ones that earn (a board press goes through the same names). */
export const EARNING = ['daily', 'work', 'gig', 'beg', 'oddjob', 'fish', 'farm'];

export interface AwayRow { id: number; guild_id: string; user_id: string; from_at: number; until_at: number; ended_at: number | null }

/** The current stretch, if one is running at `now` (one that ran past its end is still returned until it is closed). */
export function openAway(db: Db, g: string, u: string): AwayRow | null {
  return db.get<AwayRow>('SELECT * FROM away WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', g, u) ?? null;
}
export function isAway(db: Db, g: string, u: string, now = Date.now()): AwayRow | null {
  const a = openAway(db, g, u);
  return a && a.from_at <= now && now < a.until_at ? a : null;
}

/** How much of [from, to) this player spent Out of Office (ms). */
export function awayOverlap(db: Db, g: string, u: string, from: number, to: number): number {
  if (to <= from) return 0;
  let ms = 0;
  for (const a of db.all<AwayRow>('SELECT * FROM away WHERE guild_id = ? AND user_id = ? AND from_at < ? AND COALESCE(ended_at, until_at) > ?', g, u, to, from)) {
    ms += Math.max(0, Math.min(to, a.ended_at ?? a.until_at) - Math.max(from, a.from_at));
  }
  return ms;
}
/** Whether most of that day was spent away (used for a building's day of wear and a company's day of upkeep). */
export const awayFor = (db: Db, g: string, u: string, from: number, to: number): boolean => awayOverlap(db, g, u, from, to) * 2 >= to - from;

/** Days banked, counting any new weeks of play first. */
export function awayBank(db: Db, g: string, u: string, now = Date.now()): { banked: number; nextAt: number; canStartAt: number; played: number } {
  const r = room(db, g, u);
  const played = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM activity WHERE guild_id = ? AND user_id = ?', g, u)!.n;
  const weeks = Math.floor(played / AWAY.weekDays);
  let banked = r.away_banked;
  if (weeks > r.away_counted) {
    banked = Math.min(AWAY.max, banked + (weeks - r.away_counted) * AWAY.perWeek);
    setRoom(db, g, u, { away_banked: banked, away_counted: weeks });
  }
  return { banked, nextAt: AWAY.weekDays - (played % AWAY.weekDays), canStartAt: r.away_last ? r.away_last + AWAY.cooldownMs : 0, played };
}

export function startAway(db: Db, g: string, u: string, days: number, now = Date.now()): AwayRow {
  if (!Number.isInteger(days) || days < AWAY.minDays) throw new GameError('away.days', `Say how many days, from ${AWAY.minDays} to ${AWAY.max}: \`r!away 5\`.`);
  if (days > AWAY.max) throw new GameError('away.days', `Out of Office lasts at most ${AWAY.max} days at a time.`);
  if (isAway(db, g, u, now)) throw new GameError('away.already', 'You are already Out of Office. End it with `r!away end`.');
  const bank = awayBank(db, g, u, now);
  if (bank.canStartAt > now) throw new GameError('away.cooldown', `Out of Office can be used once every 30 days. Your next one is available <t:${Math.floor(bank.canStartAt / 1000)}:D>.`);
  if (bank.banked < days) throw new GameError('away.bank', bank.banked
    ? `You have **${bank.banked}** away ${bank.banked === 1 ? 'day' : 'days'} banked. Use \`r!away ${bank.banked}\`, or play more to earn days: 1 for every 7 days you play here.`
    : `You have no away days banked yet. You earn 1 for every 7 days you play here (${bank.nextAt} more to go).`);
  return db.tx(() => {
    setRoom(db, g, u, { away_banked: bank.banked - days, away_last: now });
    const id = db.run('INSERT INTO away (guild_id, user_id, from_at, until_at) VALUES (?, ?, ?, ?)', g, u, now, now + days * DAY).lastInsertRowid;
    return db.get<AwayRow>('SELECT * FROM away WHERE id = ?', id)!;
  });
}

/**
 * Closes a stretch: at its scheduled end, or early (now). Streaks that were alive when it began are carried over so
 * the next claim, shift or set of errands continues them. Early ends give back the unused whole days.
 */
export function closeAway(db: Db, a: AwayRow, at: number): { refund: number; early: boolean } {
  const early = at < a.until_at;
  const end = early ? at : a.until_at;
  const refund = early ? Math.floor((a.until_at - at) / DAY) : 0;
  db.tx(() => {
    db.run('UPDATE away SET ended_at = ? WHERE id = ?', end, a.id);
    if (refund) { const r = room(db, a.guild_id, a.user_id); setRoom(db, a.guild_id, a.user_id, { away_banked: Math.min(AWAY.max, r.away_banked + refund) }); }
    const alive = previousDay(dayKey(a.from_at)), carry = previousDay(dayKey(end));
    const keep = (last: string | null): boolean => !!last && last >= alive && last < carry;
    const p = db.get<{ daily_day: string | null; shift_day: string | null }>('SELECT daily_day, shift_day FROM players WHERE guild_id = ? AND user_id = ?', a.guild_id, a.user_id);
    if (p && keep(p.daily_day)) db.run('UPDATE players SET daily_day = ? WHERE guild_id = ? AND user_id = ?', carry, a.guild_id, a.user_id);
    if (p && keep(p.shift_day)) db.run('UPDATE players SET shift_day = ? WHERE guild_id = ? AND user_id = ?', carry, a.guild_id, a.user_id);
    const e = db.get<{ last_day: string | null }>('SELECT last_day FROM errand_streaks WHERE guild_id = ? AND user_id = ?', a.guild_id, a.user_id);
    if (e && keep(e.last_day)) db.run('UPDATE errand_streaks SET last_day = ? WHERE guild_id = ? AND user_id = ?', carry, a.guild_id, a.user_id);
  });
  return { refund, early };
}

/** Every stretch that reached its end and is still open: closed now (for the reminder DM). */
export function finishDue(db: Db, now = Date.now()): AwayRow[] {
  const due = db.all<AwayRow>('SELECT * FROM away WHERE ended_at IS NULL AND until_at <= ?', now);
  for (const a of due) closeAway(db, a, a.until_at);
  return due;
}
