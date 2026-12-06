// Careers grow up (An Update Sized Update, December 2026): shift streaks, Employee of the Week,
// promotion interviews and the small perks that come with a rank.
import type { Db } from '../core/db';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import { dayKey, previousDay, weekKey } from '../core/time';
import { addInbox } from '../social/inbox';
import { JOB_RULES, RANK_PAY } from './jobs';

export const CAREER = {
  /** Working on back-to-back days: +2% shift pay per day in a row, up to +20%. */
  streak: { perDay: 0.02, max: 0.2 },
  /** Stay late: after a right answer, sometimes one more task right away for 1.5× pay (a wrong one pays nothing). */
  late: { chance: 0.4, mult: 1.5, offerMs: 60_000 },
  /** Employee of the Week: the most shifts at a company (at least this many) wins this many shifts' worth of top pay. */
  eotw: { minShifts: 5, bonusShifts: 10 },
  /** A promotion interview: this many questions from the next rank's tasks, this many right to pass. */
  interview: { questions: 3, pass: 2 },
  /** Rank perks start at this rank (the first promotion). */
  perkRank: 1
};

// ---------------------------------------------------------------- shift streaks

/** Counts today's shift toward the streak (once a day). Returns the streak after today. */
export function bumpShiftStreak(db: Db, g: string, u: string, now: number): number {
  const p = db.get<{ shift_day: string | null; shift_streak: number }>('SELECT shift_day, shift_streak FROM players WHERE guild_id = ? AND user_id = ?', g, u);
  if (!p) return 0;
  const today = dayKey(now);
  if (p.shift_day === today) return p.shift_streak;
  const streak = p.shift_day === previousDay(today) ? p.shift_streak + 1 : 1;
  db.run('UPDATE players SET shift_day = ?, shift_streak = ? WHERE guild_id = ? AND user_id = ?', today, streak, g, u);
  return streak;
}
/** The streak as it stands (0 once a day has been missed). */
export function shiftStreak(db: Db, g: string, u: string, now: number): number {
  const p = db.get<{ shift_day: string | null; shift_streak: number }>('SELECT shift_day, shift_streak FROM players WHERE guild_id = ? AND user_id = ?', g, u);
  if (!p?.shift_day) return 0;
  const today = dayKey(now);
  return p.shift_day === today || p.shift_day === previousDay(today) ? p.shift_streak : 0;
}
export const streakBonus = (streak: number): number => Math.min(CAREER.streak.max, Math.max(0, streak - 1) * CAREER.streak.perDay);

// ---------------------------------------------------------------- Employee of the Week

export function countWeekShift(db: Db, g: string, u: string, ticker: string, now: number): void {
  db.run(`INSERT INTO work_week (guild_id, week, ticker, user_id, shifts) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT(guild_id, week, ticker, user_id) DO UPDATE SET shifts = shifts + 1`, g, weekKey(now), ticker, u);
}

/** Crowns last week's (and any older unsettled week's) Employees of the Week. Safe to call often. */
export function settleWeeks(db: Db, g: string, now: number): { ticker: string; user_id: string; paid: Cents }[] {
  const week = weekKey(now);
  const out: { ticker: string; user_id: string; paid: Cents }[] = [];
  const open = db.all<{ week: string; ticker: string }>(
    `SELECT DISTINCT w.week, w.ticker FROM work_week w WHERE w.guild_id = ? AND w.week < ?
       AND NOT EXISTS (SELECT 1 FROM eotw e WHERE e.guild_id = w.guild_id AND e.week = w.week AND e.ticker = w.ticker)`, g, week);
  for (const o of open) {
    const top = db.get<{ user_id: string; shifts: number }>(
      'SELECT user_id, shifts FROM work_week WHERE guild_id = ? AND week = ? AND ticker = ? ORDER BY shifts DESC, user_id LIMIT 1', g, o.week, o.ticker);
    if (!top || top.shifts < CAREER.eotw.minShifts) { db.run('INSERT OR IGNORE INTO eotw (guild_id, week, ticker, user_id, shifts, paid) VALUES (?, ?, ?, ?, ?, 0)', g, o.week, o.ticker, '', top?.shifts ?? 0); continue; }
    const paid = payFromReserve(db, economy.reserveStart, { to: wallet(g, top.user_id), cents: Math.round(JOB_RULES.basePay * RANK_PAY[3] * CAREER.eotw.bonusShifts), reason: 'work.eotw', guildId: g, actorId: top.user_id, now });
    db.run('INSERT OR IGNORE INTO eotw (guild_id, week, ticker, user_id, shifts, paid) VALUES (?, ?, ?, ?, ?, ?)', g, o.week, o.ticker, top.user_id, top.shifts, paid);
    addInbox(db, top.user_id, g, `🏅 Employee of the Week at ${o.ticker}`, `You worked the most shifts at ${o.ticker} the week of ${o.week} (${top.shifts}). Bonus: ${format(paid)}.`, now);
    out.push({ ticker: o.ticker, user_id: top.user_id, paid });
  }
  db.run('DELETE FROM work_week WHERE guild_id = ? AND week < ?', g, weekKey(now - 14 * 86_400_000));   // keep a couple of weeks, then let them go
  return out;
}
/** How many times someone has been Employee of the Week (any company, this server). */
export const eotwCount = (db: Db, g: string, u: string): number => db.get<{ n: number }>('SELECT COUNT(*) n FROM eotw WHERE guild_id = ? AND user_id = ?', g, u)?.n ?? 0;
/** This week's leader at a company so far. */
export const weekLeader = (db: Db, g: string, ticker: string, now: number) =>
  db.get<{ user_id: string; shifts: number }>('SELECT user_id, shifts FROM work_week WHERE guild_id = ? AND week = ? AND ticker = ? ORDER BY shifts DESC, user_id LIMIT 1', g, weekKey(now), ticker) ?? null;
export const weekShifts = (db: Db, g: string, u: string, ticker: string, now: number): number =>
  db.get<{ shifts: number }>('SELECT shifts FROM work_week WHERE guild_id = ? AND week = ? AND ticker = ? AND user_id = ?', g, weekKey(now), ticker, u)?.shifts ?? 0;

// ---------------------------------------------------------------- rank perks

export const PERKS: Record<string, { text: string; shelf?: string; off?: number }> = {
  RRM: { text: 'Half the fee when you send a gift' },
  NACH: { text: '10% off the Work shelf at Marquez\'s (coffee and friends)', shelf: 'work', off: 0.1 },
  BLU: { text: '10% off the garden shelf at Marquez\'s', shelf: 'garden', off: 0.1 },
  BNW: { text: 'An analyst\'s take on every r!chart' },
  BSTG: { text: '10% off the fun shelf at Marquez\'s', shelf: 'fun', off: 0.1 }
};
/** The perk someone has from their job, if they've been promoted at least once (house companies only). */
export function perkOf(db: Db, g: string, u: string): { ticker: string; perk: (typeof PERKS)[string] } | null {
  const row = db.get<{ job: string | null }>('SELECT job FROM players WHERE guild_id = ? AND user_id = ?', g, u);
  if (!row?.job || !PERKS[row.job]) return null;
  const rank = db.get<{ rank: number }>('SELECT rank FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, u, row.job)?.rank ?? 0;
  return rank >= CAREER.perkRank ? { ticker: row.job, perk: PERKS[row.job]! } : null;
}
export const hasPerk = (db: Db, g: string, u: string, ticker: string): boolean => perkOf(db, g, u)?.ticker === ticker;
