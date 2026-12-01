// Global Reminders (December 1st, 2026 Patch; NachoBellGrande1065's idea): r!remind shows every timer that
// applies to you, when it's next ready, and whether you get a DM. Pick one to switch it, or All on / All off.
// Typed: r!remind fish on, r!remind all off. See src/reminders/reminders.ts.
import * as sessions from '../core/sessions';
import { GameError } from '../core/errors';
import { discordTime } from '../core/time';
import { emojiOr } from '../discord/emoji';
import { embed } from '../discord/style';
import { TIMER, TIMERS, setReminder, subscriptions, type Timer } from '../reminders/reminders';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

export const timerE = (t: Timer) => emojiOr(t.icon, t.fallback);
const WORDS: Record<string, string> = { shift: 'work', job: 'work', jobs: 'work', gigs: 'gig', odd: 'oddjob', oddjobs: 'oddjob', fishing: 'fish', cast: 'fish', heists: 'heist',
  spin: 'vip', freespin: 'vip', ban: 'casino', train: 'freight', ballroom: 'party', smuggling: 'smuggle', door: 'advent', calendar: 'advent', allowance: 'daily' };

/** The timers worth showing this player: ones that apply to them, plus any they've switched on. */
function shown(ctx: Ctx, g: string): { t: Timer; at: number | null; on: boolean }[] {
  const subs = new Set(subscriptions(ctx.db, g, ctx.user.id));
  return TIMERS.map((t) => ({ t, at: t.readyAt(ctx.db, g, ctx.user.id, ctx.now), on: subs.has(t.id) })).filter((x) => x.at !== null || x.on);
}

function view(ctx: Ctx, g: string, sid: string, note?: string): ReplyObject {
  const P = ctx.config.prefix;
  const list = shown(ctx, g);
  const lines = list.map(({ t, at, on }) => `${on ? '🔔' : '🔕'} ${timerE(t)} **${t.name}**: ${at === null ? 'not for you right now' : at <= ctx.now ? 'ready now' : `ready ${discordTime(at)}`}`);
  return {
    embeds: [embed('general', '🔔 Reminders', [
      note ?? null,
      'Switch on the ones you want, and I\'ll DM you when they\'re ready again.', '',
      ...lines,
      '', `-# Reminders are per server and come by DM, so keep DMs from this server open. Typed: \`${P}remind fish on\`, \`${P}remind all off\`.`
    ].filter((x) => x !== null))],
    buttons: [
      [{ label: 'Switch one…', id: sessions.buttonId(sid, 't'), placeholder: 'Switch a reminder on or off…',
        options: list.slice(0, 25).map(({ t, on }) => ({ label: `${t.name}: turn ${on ? 'off' : 'on'}`, value: t.id, emoji: timerE(t) })) }],
      [{ label: 'All on', emoji: '🔔', id: sessions.buttonId(sid, 'all:on'), style: 'success' }, { label: 'All off', emoji: '🔕', id: sessions.buttonId(sid, 'all:off'), style: 'secondary' }]
    ]
  };
}

export const remind: Command = {
  name: 'remind', aliases: ['reminders', 'reminder', 'remindme'], description: 'DMs when your cooldowns are ready: daily, shifts, fishing, heists and more', system: 'general', guildOnly: true,
  options: [{ name: 'which', type: 'string', description: 'Blank for the list, or a timer and on/off: "fish on", "all off"' }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const all = String(args.which ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const quiet = all.includes('quiet');   // from a Remind me button: just confirm
    const words = all.filter((w) => w !== 'quiet');
    let note: string | undefined;
    if (words.length) {
      const sw = words.find((w) => w === 'on' || w === 'off');
      const name = words.filter((w) => w !== 'on' && w !== 'off').join(' ');
      const id = name === 'all' ? 'all' : WORDS[name] ?? (TIMER[name] ? name : TIMERS.find((t) => t.name.toLowerCase() === name || t.cmd === name)?.id);
      if (!id) throw new GameError('remind.which', `There's no "${name}" reminder. \`${ctx.config.prefix}remind\` lists them.`);
      const ids = id === 'all' ? shown(ctx, g).map((x) => x.t.id) : [id];
      const on = sw ? sw === 'on' : !subscriptions(ctx.db, g, ctx.user.id).includes(id);
      setReminder(ctx.db, g, ctx.user.id, ids, on, ctx.now);
      const what = id === 'all' ? 'All your reminders are' : `${timerE(TIMER[id]!)} ${TIMER[id]!.name} reminders are`;
      note = `${what} **${on ? 'on' : 'off'}**.${on ? ' You\'ll get a DM when it\'s ready again.' : ''}`;
      if (quiet) return { content: `🔔 ${note}`, ephemeral: true };
    }
    const s = sessions.create(ctx.db, { kind: 'remind', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
    return { ...view(ctx, g, s.id, note), session: s.id, ephemeral: true };
  }
};

export function onRemindButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'These are someone else\'s reminders. Use `remind` for yours.' };
  const g = s.guild_id!;
  if (value.startsWith('all:')) {
    const on = value === 'all:on';
    setReminder(ctx.db, g, ctx.user.id, shown(ctx, g).map((x) => x.t.id), on, ctx.now);
    return { update: view(ctx, g, s.id, on ? '🔔 Every reminder here is **on**.' : '🔕 Every reminder is **off**.') };
  }
  const id = value.split(':')[1];
  if (!id || !TIMER[id]) return {};
  const on = !subscriptions(ctx.db, g, ctx.user.id).includes(id);
  setReminder(ctx.db, g, ctx.user.id, [id], on, ctx.now);
  return { update: view(ctx, g, s.id, `${timerE(TIMER[id]!)} ${TIMER[id]!.name}: **${on ? 'on' : 'off'}**.`) };
}
