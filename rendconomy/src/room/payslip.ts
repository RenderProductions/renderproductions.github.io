// Read the Room: short payslips. A shift or a gig ends with one line (what was paid, how much of it was bonuses,
// the balance) and a Breakdown button for the full slip. `r!profile payslips full` brings the full slip back.
import type { Button, Ctx, SessionReply } from '../commands/types';
import type { Db } from '../core/db';
import { format, type Cents } from '../core/money';
import * as sessions from '../core/sessions';
import { moodNow } from '../core/bank';

export type SlipMode = 'short' | 'full';
export const PAYSLIP_KIND = 'payslip';
const key = (g: string, u: string): string => `payslip:${g}:${u}`;

export function slipMode(db: Db, g: string, u: string): SlipMode {
  return db.meta(key(g, u)) === 'full' ? 'full' : 'short';
}
export function setSlipMode(db: Db, g: string, u: string, mode: SlipMode): void {
  db.setMeta(key(g, u), mode);
}

/** The one-line payslip. */
export function shortSlip(what: string, paid: Cents, bonuses: Cents, cash: Cents): string {
  return `${what} complete: **${format(paid)}** paid${bonuses > 0 ? ` (${format(bonuses)} of it in bonuses)` : ''}.\n-# Balance: ${format(cash)}`;
}

/** A line saying how the Bank's mood changed this pay, or null when it changed nothing. */
export function payMoodLine(db: Db, now: number): string | null {
  const m = moodNow(db, now);
  if (m.pay === 1) return null;
  return `${m.emoji} The Bank is ${m.name}: payouts are ${Math.round(Math.abs(m.pay - 1) * 100)}% ${m.pay > 1 ? 'higher' : 'lower'} today.`;
}

/** Stores the full slip and returns the Breakdown button for it (only its owner can open it). */
export function breakdownButton(ctx: Ctx, g: string, channelId: string | null, full: string): Button {
  const s = sessions.create(ctx.db, { kind: PAYSLIP_KIND, guildId: g, channelId, userId: ctx.user.id, state: { full }, ttlMs: 24 * 3_600_000, now: ctx.now });
  return { label: 'Breakdown', emoji: '🧾', id: sessions.buttonId(s.id, 'show'), style: 'secondary' };
}

export function onPayslipButton(ctx: Ctx, s: sessions.Session<{ full: string }>, _value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'That payslip belongs to another player.' };
  return { notice: `${s.state.full}\n-# To see the full payslip every time: \`${ctx.config.prefix}profile payslips full\`.` };
}
