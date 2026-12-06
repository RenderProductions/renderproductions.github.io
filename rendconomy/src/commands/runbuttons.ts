// Buttons that run a command line for whoever presses them, so nothing extra has to be typed: "Close it" on
// r!closecompany runs `closecompany confirm`, "Accept" on a trade offer runs `trade accept 12`. The command does
// all its own checks (only the buyer can accept), so a button can never do more than typing the line would.
import { errandOfCommand, errandProgress } from '../social/errands';
import * as sessions from '../core/sessions';
import type { Button, Ctx, ReplyObject, SessionReply } from './types';

export interface RunButton { label: string; line: string; style?: Button['style']; emoji?: string }
interface RunState { lines: string[]; anyone: boolean }
export const RUN_KIND = 'run';

/**
 * Adds a row of run buttons to a reply. `anyone`: anybody may press them (offers to someone else); otherwise only
 * the player who got the reply. A reply that already has its own buttons session keeps it (the row is left off).
 */
export function withRunButtons(ctx: Ctx, reply: ReplyObject, btns: RunButton[] | RunButton[][], opts: { anyone?: boolean; ttlMs?: number } = {}): ReplyObject {
  const rows = (Array.isArray(btns[0]) ? btns as RunButton[][] : [btns as RunButton[]]).filter((r) => r.length).slice(0, 5 - (reply.buttons?.length ?? 0));
  if (!rows.length || reply.session) return reply;
  const lines = rows.flat().map((b) => b.line);
  const s = sessions.create<RunState>(ctx.db, { kind: RUN_KIND, guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { lines, anyone: !!opts.anyone }, ttlMs: opts.ttlMs ?? 15 * 60_000, now: ctx.now });
  let i = 0;
  const out: Button[][] = rows.map((r) => r.slice(0, 5).map((b) => ({ label: b.label, id: sessions.buttonId(s.id, String(i++)), style: b.style ?? 'secondary', ...(b.emoji ? { emoji: b.emoji } : {}) })));
  return { ...reply, buttons: [...(reply.buttons ?? []), ...out], session: s.id };
}

/** Runs a command line for the player, as if they'd typed it (null if it can't run from a button). Errors throw. */
export function runLine(ctx: Ctx, line: string): ReplyObject | null {
  const P = ctx.config.prefix;
  // loaded here, not at the top: the router loads the commands that use these buttons
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { parsePrefix } = require('../discord/router') as typeof import('../discord/router');
  const parsed = parsePrefix(`${P}${line}`, P);
  if (!parsed || 'unknown' in parsed) return null;
  const out = parsed.cmd.run(ctx, parsed.args);
  if (out instanceof Promise) return null;
  const errand = errandOfCommand(parsed.cmd.name);
  if (errand && ctx.guildId) errandProgress(ctx.db, ctx.guildId, ctx.user.id, errand, 1, ctx.now);
  return typeof out === 'string' ? { content: out } : out;
}

export function onRunButton(ctx: Ctx, s: sessions.Session<RunState>, value: string): SessionReply {
  if (!s.state.anyone && ctx.user.id !== s.user_id) return { notice: 'These buttons belong to another player.' };
  const line = s.state.lines[Number(value)];
  if (line === undefined) return {};
  const P = ctx.config.prefix;
  const r = runLine(ctx, line);
  if (!r) return { notice: `Type \`${P}${line}\` instead.` };
  if (r.ephemeral && !r.buttons?.length) return { notice: r.content ?? r.embeds?.[0]?.description ?? 'Done.' };
  sessions.end(ctx.db, s.id);
  return { update: { content: r.content ?? '', embeds: r.embeds ?? [], buttons: r.buttons ?? [], ...(r.session ? { session: r.session } : {}) } };
}
