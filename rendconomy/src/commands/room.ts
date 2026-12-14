// Read the Room's commands: r!start (the Tour), r!board (the Job Board), r!goal (Next Goal) and r!away
// (Out of Office), plus the Catch-Up card's buttons.
import { format, polygons } from '../core/money';
import * as sessions from '../core/sessions';
import { GameError } from '../core/errors';
import { on } from '../core/events';
import { currentRequest } from '../core/request';
import { cooldown, dayKey, discordTime } from '../core/time';
import { embed } from '../discord/style';
import { onTick } from '../market/market';
import { getProgress } from '../achievements/achievements';
import { ERRAND, errandPay, errandStreak, todays } from '../social/errands';
import { COMPANIES, JOB_RULES } from '../work/jobs';
import { ODDJOBS } from './connections';
import { BEG } from './beg';
import { settleServer } from './property';
import { AWAY, awayBank, closeAway, finishDue, isAway, startAway } from '../room/away';
import { CATCHUP, setCatchUpSettler, type CatchUp } from '../room/catchup';
import { catchUpEmbed } from '../room/hooks';
import { goalLine, goalProgress, goalsFor, pinGoal, pinnedGoal, unpinGoal } from '../room/goal';
import { notifyPlayer } from '../room/notify';
import { room, setRoom } from '../room/state';
import { STEPS, TOUR, installTour, openedKey, tourOf } from '../room/tour';
import { runLine, withRunButtons, type RunButton } from './runbuttons';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

const longDate = (at: number): string => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(at));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- r!start: the Tour

/** The command line each step's button runs (none for a step that needs a choice first). */
const STEP_LINE: Record<string, (ctx: Ctx, job: string | null) => string | null> = {
  daily: () => 'daily', shift: (_c, job) => (job ? 'work' : null), share: () => 'market', fish: () => 'fish', shop: () => 'shop', errands: () => 'board', goal: () => 'goal'
};

export const start: Command = {
  name: 'start', aliases: ['tour'], description: 'The Tour: seven things to try in your first week, with a reward for new players', system: 'general', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank for the Tour, or: hide (stop the reminder line), show' }],
  run(ctx, args) {
    const { guildId, player } = me(ctx);
    const P = ctx.config.prefix;
    const action = String(args.action ?? '').trim().toLowerCase();
    if (action === 'hide') { setRoom(ctx.db, guildId, ctx.user.id, { tour_hidden: 1 }); return `The Tour's reminder line is hidden. \`${P}start\` still opens the Tour.`; }
    if (action === 'show') { setRoom(ctx.db, guildId, ctx.user.id, { tour_hidden: 0 }); return 'The Tour\'s reminder line is back on, once a day until the Tour is done.'; }
    if (action) throw new GameError('start.action', `Use \`${P}start\` for the Tour, or \`${P}start hide\` to stop its reminder line.`);
    ctx.db.setMeta(openedKey(guildId, ctx.user.id), '1');
    const t = tourOf(ctx.db, guildId, ctx.user.id, ctx.now);
    const r = room(ctx.db, guildId, ctx.user.id);
    const next = t.steps.findIndex((s) => !s.done);
    const total = TOUR.stepPay * STEPS.length + TOUR.finishPay;
    const head = t.finished ? `**All ${STEPS.length} steps are done.** You know your way around now.` : `Seven things to try once in your first week. **${t.count} of ${STEPS.length} done.**`;
    const pay = t.paid
      ? `Each step pays **${format(TOUR.stepPay)}** from the Bank, and finishing pays **${format(TOUR.finishPay)}** more (${format(total)} in all), plus the **Learned the Ropes** achievement.`
      : 'Finishing earns the **Learned the Ropes** achievement. (The Tour\'s Polygons are for players who joined this server after it opened.)';
    const held = r.tour_owed > 0 ? `-# ${format(r.tour_owed)} is held for you until your account here is 7 days old, ${discordTime(player.joined_at + TOUR.accountAgeMs)}.` : null;
    const list = t.steps.map((s, i) => ({
      text: s.done ? `✅ ~~Step ${i + 1}: ${s.title}~~`
        : i === next ? `${s.emoji} **Step ${i + 1} of ${STEPS.length}: ${s.title}.** ${s.how.replace(/`r!/g, `\`${P}`)}`
          : `▫️ Step ${i + 1}: ${s.title}`
    }));
    const reply: ReplyObject = { card: true, embeds: [embed('general', '🌱 The Tour', [head, pay, held, t.finished || r.tour_hidden ? null : `-# Not for you? \`${P}start hide\` stops the daily reminder line.`])], list };
    const line = next >= 0 ? STEP_LINE[t.steps[next]!.id]?.(ctx, player.job) : null;
    return line ? withRunButtons(ctx, reply, [{ label: `Do step ${next + 1}`, line, style: 'primary' }]) : reply;
  }
};

// ---------------------------------------------------------------- r!board: the Job Board

const bar = (n: number, of: number) => '▰'.repeat(Math.min(n, of)) + '▱'.repeat(Math.max(0, of - n));

export const board: Command = {
  name: 'board', aliases: ['smalljobs', 'sidejobs'], description: 'The Job Board: errands, odd jobs, gigs and begging on one card', system: 'work', guildOnly: true,
  options: [
    { name: 'action', type: 'string', description: 'Blank for the board, or: gig, errands, oddjob, beg' },
    { name: 'details', type: 'string', description: 'What follows it (an odd job\'s answer)' }
  ],
  run(ctx) {
    const { guildId, player } = me(ctx);
    const P = ctx.config.prefix;
    const subject = `${guildId}:${ctx.user.id}`;
    const t = todays(ctx.db, guildId, ctx.user.id, ctx.now);
    const streak = errandStreak(ctx.db, guildId, ctx.user.id, ctx.now);
    const doneCount = t.list.filter((e) => (t.progress[e.id] ?? 0) >= e.n).length;
    const nextStreak = t.done ? streak : streak + 1;
    const today = Number(dayKey(ctx.now).replace(/-/g, ''));
    const odd = getProgress(ctx.db, ctx.user.id, 'oddjobs_day') === today ? getProgress(ctx.db, ctx.user.id, 'oddjobs_today') : 0;
    const gig = cooldown(ctx.db, 'gig', subject, ctx.now), beg = cooldown(ctx.db, 'beg', subject, ctx.now);
    const job = player.job ? COMPANIES[player.job]?.name ?? player.job : null;
    const lines = [
      t.done ? `📝 **Errands:** all three done today. ${streak > 1 ? `🔥 ${streak}-day streak.` : ''} New errands at midnight Eastern.`
        : `📝 **Errands:** ${doneCount} of 3 done. Finish all three for **${format(errandPay(nextStreak))}**${nextStreak >= 2 ? ` (a ${nextStreak}-day streak)` : ''}.`,
      ...t.list.map((e) => { const n = t.progress[e.id] ?? 0; return `-# ${n >= e.n ? '✅' : e.emoji} ${n >= e.n ? `~~${e.text}~~` : e.text}${e.n > 1 ? `  ${bar(n, e.n)} ${Math.min(n, e.n)}/${e.n}` : ''}`; }),
      `🧰 **Odd jobs:** ${odd >= ODDJOBS.perDay ? `all ${ODDJOBS.perDay} done today.` : `${ODDJOBS.perDay - odd} of ${ODDJOBS.perDay} left today. Each pays ${format(polygons(ODDJOBS.minPay))} to ${format(polygons(ODDJOBS.maxPay))}.`}`,
      `⚡ **Gig:** ${gig.ready ? 'ready now.' : `next one ${discordTime(gig.until)}.`} No job needed, every ${JOB_RULES.gigCooldownMs / 60_000} minutes.`,
      `🙏 **Beg:** ${beg.ready ? 'ready now.' : `next try ${discordTime(beg.until)}.`} Once every ${BEG.cooldownMs / 3_600_000 === 1 ? 'hour' : `${BEG.cooldownMs / 3_600_000} hours`}; getting caught while rich costs you.`,
      job ? `💼 **Your job:** ${job}. \`${P}work\` every ${JOB_RULES.workCooldownMs / 60_000} minutes pays more than anything here.`
        : `💼 **A steady job pays more:** \`${P}apply RRM\` (or NACH, BLU, BNW, BSTG), then \`${P}work\`.`,
      `-# 🔥 Errand streaks add ${Math.round(ERRAND.streakStep * 100)}% a day, up to +${ERRAND.streakMax * 100}%, and a Mystery box every 7 days.`
    ];
    const btns: RunButton[] = [];
    if (odd < ODDJOBS.perDay) btns.push({ label: 'Odd job', line: 'oddjob', emoji: '🧰' });
    if (job) btns.push({ label: 'Work', line: 'work', emoji: '💼', style: 'primary' });
    else btns.push({ label: 'Gig', line: 'gig', emoji: '⚡', style: gig.ready ? 'primary' : 'secondary' });
    btns.push({ label: 'Beg', line: 'beg', emoji: '🙏' }, { label: 'Errands', line: 'errands', emoji: '📋' });
    return withRunButtons(ctx, { embeds: [embed('work', '📋 Job Board', lines)] }, btns);
  }
};

// ---------------------------------------------------------------- r!goal: Next Goal

export const goal: Command = {
  name: 'goal', aliases: ['goals', 'nextgoal'], description: 'Next Goal: the three achievements you are closest to, and the one you pin', system: 'general',
  options: [{ name: 'action', type: 'string', description: 'Blank to see them, or: pin <1-3 or a name>, unpin' }],
  run(ctx, args) {
    const P = ctx.config.prefix;
    const [verb = '', ...rest] = String(args.action ?? '').trim().split(/\s+/);
    if (ctx.guildId) me(ctx);
    if (verb.toLowerCase() === 'pin') {
      const a = pinGoal(ctx.db, ctx.guildId, ctx.user.id, rest.join(' ') || '1');
      return `⭐ **Next goal pinned: ${a.name}.** ${a.desc}. It shows on \`${P}profile\` and under \`${P}bal\`.`;
    }
    if (verb.toLowerCase() === 'unpin') { unpinGoal(ctx.db, ctx.user.id); return 'Next goal unpinned.'; }
    if (verb) throw new GameError('goal.action', `Use \`${P}goal\`, \`${P}goal pin 1\` or \`${P}goal unpin\`.`);
    const pinned = pinnedGoal(ctx.db, ctx.user.id);
    const list = goalsFor(ctx.db, ctx.user.id);
    const lines = [
      pinned ? `⭐ **Pinned:** ${goalLine(pinned)} (${goalProgress(pinned)})` : 'The three achievements you are closest to. Pin one to keep it in view.',
      '',
      ...list.map((g, i) => `**${i + 1}. ${g.a.name}:** ${g.a.desc}. *${goalProgress(g)}*${pinned?.a.id === g.a.id ? ' ⭐' : ''}`),
      '',
      `-# Pin one with \`${P}goal pin 1\` (or \`${P}goal pin <name>\`). It shows on your profile and under \`${P}bal\`. Secret ones stay secret.`
    ];
    const reply: ReplyObject = { embeds: [embed('general', '🏆 Next Goal', lines)] };
    return list.length ? withRunButtons(ctx, reply, list.map((g, i) => ({ label: `Pin ${i + 1}`, line: `goal pin ${i + 1}`, emoji: '⭐' })).filter((_b, i) => list[i]!.a.id !== pinned?.a.id)) : reply;
  }
};

// ---------------------------------------------------------------- r!away: Out of Office

const PAUSED = 'Your pet, your streaks, your company\'s upkeep count and your buildings\' condition are paused. Loans, rent and the market continue.';

export const away: Command = {
  name: 'away', aliases: ['ooo', 'vacation', 'outofoffice'], description: 'Out of Office: step away for a few days without your pet, streaks or buildings running down', system: 'general', guildOnly: true,
  options: [{ name: 'days', type: 'string', description: 'How many days (1 to 14), or "end" to come back early' }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const P = ctx.config.prefix;
    const raw = String(args.days ?? '').trim().toLowerCase();
    const cur = isAway(ctx.db, guildId, ctx.user.id, ctx.now);
    if (raw === 'end' || raw === 'back' || raw === 'stop') {
      if (!cur) throw new GameError('away.none', 'You are not Out of Office.');
      const r = closeAway(ctx.db, cur, ctx.now);
      return `🕶️ **Out of Office has ended.**${r.refund ? ` ${plural(r.refund, 'unused day')} went back in your bank.` : ''} Your streaks carry on from where you left them.`;
    }
    if (raw) {
      const days = Number(raw.replace(/days?$/, ''));
      const a = startAway(ctx.db, guildId, ctx.user.id, days, ctx.now);
      return { embeds: [embed('general', '🕶️ Out of Office', [
        `Out of Office is set for ${plural(days, 'day')}, until ${longDate(a.until_at)}. ${PAUSED}`,
        `-# Using an earning command here (\`${P}work\`, \`${P}daily\`, \`${P}fish\` and the like) ends it early, and unused whole days go back in your bank. \`${P}away end\` does the same.`
      ])] };
    }
    const bank = awayBank(ctx.db, guildId, ctx.user.id, ctx.now);
    if (cur) return { embeds: [embed('general', '🕶️ Out of Office', [`You are Out of Office until ${longDate(cur.until_at)} (${discordTime(cur.until_at)}). ${PAUSED}`, `-# \`${P}away end\` to come back early; unused whole days go back in your bank.`])] };
    return { embeds: [embed('general', '🕶️ Out of Office', [
      `You have **${plural(bank.banked, 'away day')}** banked (up to ${AWAY.max}). You earn 1 for every ${AWAY.weekDays} days you play here${bank.banked < AWAY.max ? `; the next one in ${plural(bank.nextAt, 'more day')} of play` : ''}.`,
      bank.canStartAt > ctx.now ? `Out of Office can be used once every 30 days. Your next one is available ${discordTime(bank.canStartAt)}.` : bank.banked ? `Use them with \`${P}away ${Math.min(bank.banked, 5)}\`.` : null,
      '',
      `**What pauses:** pet hunger and mood, the daily, errand and shift streaks, a private company's missed-upkeep count, building wear and squatters.`,
      `**What keeps going:** the market, loans and their interest, rent, dividends, the Farmhand and brokers.`
    ])] };
  }
};

// ---------------------------------------------------------------- the Catch-Up card's buttons

interface CatchState { lines: string[]; repair: number }
export const CATCHUP_KIND = 'catchup';

/** Puts the Catch-Up card at the top of a reply, with Show all and Repair all buttons where there is room. */
export function withCatchUp(ctx: Ctx, reply: ReplyObject, c: CatchUp): ReplyObject {
  if (reply.silent) return reply;
  ctx.db.setMeta(`catchup:${ctx.guildId}:${ctx.user.id}`, JSON.stringify(c.lines));
  const out: ReplyObject = { ...reply, embeds: [catchUpEmbed(c), ...(reply.embeds ?? [])].slice(0, 10) };
  if (!reply.embeds?.length && reply.content) { out.embeds = [catchUpEmbed(c), { description: reply.content.slice(0, 4096) }]; out.content = ''; }
  const btns = [
    ...(c.lines.length > CATCHUP.shown ? [{ label: 'Show all', value: 'all', emoji: '📰' }] : []),
    ...(c.repair && c.repair.cost > 0 ? [{ label: `Repair all (${format(c.repair.cost)})`, value: 'repair', emoji: '🔧' }] : [])
  ];
  if (!btns.length || reply.session || (reply.buttons?.length ?? 0) >= 5 || reply.list?.some((r) => r.button)) return out;
  const s = sessions.create<CatchState>(ctx.db, { kind: CATCHUP_KIND, guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { lines: c.lines, repair: c.repair?.cost ?? 0 }, ttlMs: 60 * 60_000, now: ctx.now });
  return { ...out, buttons: [...(reply.buttons ?? []), btns.map((b) => ({ label: b.label, id: sessions.buttonId(s.id, b.value), style: 'secondary' as const, emoji: b.emoji }))], session: s.id };
}

export function onCatchupButton(ctx: Ctx, s: sessions.Session<CatchState>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'This is another player\'s catch-up.' };
  if (value === 'all') return { notice: s.state.lines.join('\n').slice(0, 1900) };
  if (value === 'repair') {
    const r = runLine(ctx, 'property repair all');
    return r ? { followUp: r } : { notice: `Type \`${ctx.config.prefix}property repair all\` instead.` };
  }
  return {};
}

/** r!catchup: the last Catch-Up card again, in full. */
export const catchup: Command = {
  name: 'catchup', aliases: ['whileaway'], description: 'The last "While you were away" card, in full', system: 'general', guildOnly: true, hidden: true,
  run(ctx) {
    const { guildId } = me(ctx);
    const lines = JSON.parse(ctx.db.meta(`catchup:${guildId}:${ctx.user.id}`) || '[]') as string[];
    if (!lines.length) return 'Nothing to catch up on. The card appears on your first command after a day or more away.';
    return { embeds: [{ color: 0x5865f2, title: '📰 While you were away', description: lines.join('\n').slice(0, 4096) }] };
  }
};

export const roomCommands = [start, board, goal, away, catchup];

// ---------------------------------------------------------------- wiring

let installed = false;
export function installRoom(): void {
  if (installed) return;
  installed = true;
  installTour();
  setCatchUpSettler((db, g, now) => settleServer(db, g, now, 'r!'));
  // earning from a button (a board press, "Cast again") ends Out of Office too
  const earned = (e: { guildId: string | null; userId: string }) => {
    const req = currentRequest();
    if (!req || !e.guildId) return;
    const a = isAway(req.db, e.guildId, e.userId, req.now);
    if (!a) return;
    const r = closeAway(req.db, a, req.now);
    if (req.userId === e.userId) req.notes.push(`🕶️ **Out of Office has ended**, because you earned.${r.refund ? ` ${plural(r.refund, 'unused day')} went back in your bank.` : ''}`);
  };
  on('work.shift', earned); on('work.gig', earned); on('fish.cast', earned); on('daily.claimed', earned);
  // the end of a stretch on schedule: a note (and a DM where the bot runs)
  onTick((db, _m, now) => {
    for (const a of finishDue(db, now)) {
      notifyPlayer(db, a.guild_id, a.user_id, `🕶️ **Out of Office has ended.** Welcome back. Your pet, your streaks and your buildings picked up where you left them.`, 'Out of Office', now);
    }
  });
}
