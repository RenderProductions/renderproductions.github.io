// Read the Room, around every command: Out of Office ends (on schedule, or early when the player earns), the
// Catch-Up card is worked out before the command and shown on its reply, held Tour money is paid once the account
// is old enough, and new players get one footer line a day pointing at r!start.
import type { APIEmbed } from 'discord.js';
import type { Db } from '../core/db';
import { AWAY, EARNING, closeAway, isAway, openAway } from './away';
import { CATCHUP, catchUpOf, type CatchUp } from './catchup';
import { setRoom } from './state';
import { payOwed, tourNudge } from './tour';
import { format } from '../core/money';

export interface Before { catchUp: CatchUp | null }

const longDate = (at: number): string => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(at));
const plays = (db: Db, g: string, u: string): boolean => !!db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', g, u);

/** Before the command runs. Adds its own lines to `notes`. */
export function roomBefore(db: Db, g: string | null, u: string, cmd: string, now: number, notes: string[]): Before {
  if (!g || !plays(db, g, u)) return { catchUp: null };
  const a = openAway(db, g, u);
  if (a && a.until_at <= now) {
    closeAway(db, a, a.until_at);
    notes.push(`🕶️ **Out of Office ended on ${longDate(a.until_at)}.** Welcome back. Your streaks carry on from where you left them.`);
  } else if (a && isAway(db, g, u, now) && EARNING.includes(cmd)) {
    const r = closeAway(db, a, now);
    notes.push(`🕶️ **Out of Office has ended**, because \`r!${cmd}\` earns.${r.refund ? ` ${r.refund} unused ${r.refund === 1 ? 'day' : 'days'} went back in your bank (up to ${AWAY.max}).` : ''} Your streaks carry on from where you left them.`);
  }
  let catchUp: CatchUp | null = null;
  try { catchUp = catchUpOf(db, g, u, now, cmd); } catch { /* never break a command over this */ }
  return { catchUp };
}

/** After the command worked. */
export function roomAfter(db: Db, g: string | null, u: string, cmd: string, now: number, notes: string[]): void {
  if (!g || !plays(db, g, u)) return;
  setRoom(db, g, u, { seen_at: now });
  const paid = payOwed(db, g, u, now);
  if (paid) notes.push(`🌱 **Your Tour reward is paid: ${format(paid)}.** Your account here is now 7 days old.`);
  const nudge = tourNudge(db, g, u, cmd, now);
  if (nudge) notes.push(nudge);
}

/** The Catch-Up card: the first five lines, and how many more Show all holds. */
export function catchUpEmbed(c: CatchUp): APIEmbed {
  const more = c.lines.length - CATCHUP.shown;
  return {
    color: 0x5865f2, title: '📰 While you were away',
    description: [...c.lines.slice(0, CATCHUP.shown), `-# Since <t:${Math.floor(c.since / 1000)}:f>${more > 0 ? ` · ${more} more under Show all` : ''}`].join('\n').slice(0, 4096)
  };
}
