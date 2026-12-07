import { isEvent } from '../events/world';
import { styleFor } from '../companies/companies';
import { setReminder } from '../reminders/reminders';
import { emoji } from '../discord/emoji';
import { GameError } from '../core/errors';
import { format } from '../core/money';
import * as sessions from '../core/sessions';
import { cooldown, discordTime, takeCooldown } from '../core/time';
import { embed } from '../discord/style';
import { load as loadMarket, quote } from '../market/market';
import { COMPANIES, JOB_RULES, RANK_PAY, clampRank, rankName, shiftPay } from '../work/jobs';
import { KIND, careerOf, layOff, payFor, startTask } from '../work/shift';
import { guildOf, me } from './shared';
import { takeItem } from '../shop/inventory';
import { awardHere } from '../achievements/achievements';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { RESERVE, balance, wallet } from '../core/ledger';
import { FLAVORS, alive, employees, getCompany, type Company } from '../companies/companies';
import { CAREER, PERKS, eotwCount, perkOf, shiftStreak, streakBonus, weekLeader, weekShifts } from '../work/career';
import { KINDS, isRight, makeTask, type Task } from '../work/tasks';
import { emit } from '../core/events';
import type { Button, Command, Ctx, ReplyObject, SessionReply } from './types';

const tickers = () => Object.keys(COMPANIES).join(', ');
const subject = (ctx: Ctx) => `${ctx.guildId}:${ctx.user.id}`;

function midTask(ctx: Ctx): void {
  if (sessions.active(ctx.db, KIND, ctx.guildId, ctx.user.id, ctx.now)) {
    throw new GameError('work.busy', 'A task is already in progress. Answer it first.');
  }
}

export const work: Command = {
  name: 'work', aliases: ['w'],
  description: 'Work a shift at your job (every 15 minutes)',
  system: 'work',
  guildOnly: true,
  run(ctx) {
    const { player, guildId } = me(ctx);
    const p = player;
    if (!p.job) throw new GameError('work.nojob', `You do not have a job. Apply with \`${ctx.config.prefix}apply <ticker>\` (${tickers()}), or take a \`${ctx.config.prefix}gig\`.`);
    midTask(ctx);
    if (isEvent(ctx.db, 'snow_day', undefined, ctx.now)) throw new GameError('work.snow', `❄️ **Snow Day!** The office is closed. Chat pay is doubled instead, and there's always \`${ctx.config.prefix}gig\`.`);
    const m = loadMarket(ctx.db);
    if (m?.statuses?.[p.job] === 'bankrupt') { const out = layOff(ctx, guildId, p.job); if (out) return out; }
    if (!takeCooldown(ctx.db, 'work', subject(ctx), JOB_RULES.workCooldownMs, ctx.now)) {
      const cd = cooldown(ctx.db, 'work', subject(ctx), ctx.now);
      throw new GameError('work.cooldown', `Your next shift is available ${discordTime(cd.until)}.`);
    }
    const career = careerOf(ctx, guildId, p.job);
    if (!COMPANIES[p.job] && !alive(getCompany(ctx.db, p.job))) {
      ctx.db.run('UPDATE players SET job = NULL WHERE guild_id = ? AND user_id = ?', guildId, ctx.user.id);
      throw new GameError('work.closed', 'Your company has closed. Apply somewhere else.');
    }
    const style = COMPANIES[p.job] ? p.job : styleFor(getCompany(ctx.db, p.job)!, (xs) => ctx.rng.pick(xs));   // a player company: the owner's pick
    // Strikes: when the Bank of Render Vision is low, the union may walk out. Join them, or cross the line.
    if (COMPANIES[p.job] && balance(ctx.db, RESERVE) < economy.reserveStart * 0.25 && ctx.rng.chance(0.3)) {
      const s = sessions.create(ctx.db, { kind: 'strike', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { job: p.job, tier: career.rank }, ttlMs: JOB_RULES.abandonMs, now: ctx.now });
      return { embeds: [embed('work', `Strike at ${COMPANIES[p.job]!.name}`, ['The Bank of Render Vision is running low and the union is walking out.', '', '**Join the strike** for strike pay (25%), or **cross the picket line** and work (-10%, and the stock takes a hit).'])],
        buttons: [[{ label: 'Join the strike', id: sessions.buttonId(s.id, 'strike'), style: 'success' }, { label: 'Cross the line', id: sessions.buttonId(s.id, 'cross'), style: 'danger' }]], session: s.id };
    }
    return startTask(ctx, { mode: 'work', ticker: p.job, style, tier: career.rank });
  }
};

export const gig: Command = {
  name: 'gig',
  aliases: ['sidehustle', 'freelance', 'hustle'],
  description: 'A quick paid task, no job needed (every 10 minutes)',
  system: 'work',
  guildOnly: true,
  run(ctx) {
    me(ctx);
    midTask(ctx);
    if (!takeCooldown(ctx.db, 'gig', subject(ctx), JOB_RULES.gigCooldownMs, ctx.now)) {
      const cd = cooldown(ctx.db, 'gig', subject(ctx), ctx.now);
      throw new GameError('gig.cooldown', `Your next gig is available ${discordTime(cd.until)}.`);
    }
    return startTask(ctx, { mode: 'gig', ticker: null, style: ctx.rng.pick(Object.keys(COMPANIES)), tier: 0, intro: '**Gig.**' });
  }
};

export const apply: Command = {
  name: 'apply', aliases: ['hire'],
  description: 'Apply for a job at a company',
  system: 'work',
  guildOnly: true,
  options: [{ name: 'ticker', type: 'string', description: 'Company to work for, e.g. NACH', required: true }],
  run(ctx, args) {
    const { player, guildId } = me(ctx);
    const p = player;
    const t = String(args.ticker ?? '').trim().toUpperCase();
    const pc = COMPANIES[t] ? null : getCompany(ctx.db, t);
    if (pc && alive(pc) && pc.owner_id === ctx.user.id) throw new GameError('apply.own', 'You run that company; you cannot also be an employee.');
    const c = COMPANIES[t] ?? (pc && alive(pc) ? { ticker: t, name: pc.name, role: 'the payroll', ranks: ['Intern', 'Employee', 'Manager', 'Executive'] as const } : undefined);
    if (!c) throw new GameError('apply.unknown', `Choose a company: ${tickers()}, or an open player company.`);
    if (p.job === t) throw new GameError('apply.same', `You already work at ${c.name}.`);
    if (p.job) throw new GameError('apply.employed', `You already work at ${COMPANIES[p.job]?.name ?? p.job}. Use \`${ctx.config.prefix}quit\` first.`);
    const m = loadMarket(ctx.db);
    if (m?.statuses?.[t] === 'bankrupt') throw new GameError('apply.bankrupt', `${c.name} is bankrupt and is not hiring.`);
    const crash = m?.crash as { phase?: string } | null | undefined;
    if (crash && (crash.phase === 'crash' || crash.phase === 'tremor')) throw new GameError('apply.freeze', 'Hiring is frozen while the market crashes. Gigs remain available.');
    ctx.db.run('UPDATE players SET job = ?, hired_at = ? WHERE guild_id = ? AND user_id = ?', t, ctx.now, guildId, ctx.user.id);
    const career = careerOf(ctx, guildId, t);
    const rank = rankName(t, career.rank);
    return {
      embeds: [embed('work', career.shifts ? `Rehired: ${c.name}` : `Hired: ${c.name}`, [
        career.shifts ? `You return as **${rank}**, with ${career.shifts} shifts on record.` : `You start as **${rank}** on ${c.role}.`,
        `Work a shift with \`${ctx.config.prefix}work\`. ${COMPANIES[t] || pc?.status === 'public' ? `Pay follows the ${t} share price.` : `Pay follows its level, and its share price once it goes public.`}`,
        `A performance review every ${JOB_RULES.review.every} shifts decides promotions.`
      ])]
    };
  }
};

export const quit: Command = {
  name: 'quit', aliases: ['resign'],
  description: 'Leave your job (24 hours after being hired; your rank is kept)',
  system: 'work',
  guildOnly: true,
  run(ctx) {
    const { player, guildId } = me(ctx);
    const p = player;
    if (!p.job) throw new GameError('quit.nojob', 'You do not have a job.');
    const free = (p.hired_at ?? 0) + JOB_RULES.quitLockMs;
    if (ctx.now < free && !takeItem(ctx.db, guildId, ctx.user.id, 'resume')) {
      throw new GameError('quit.locked', `You were hired recently. You may quit ${discordTime(free)}, or sooner with a Resume from Marquez.`);
    }
    const career = careerOf(ctx, guildId, p.job);
    const s = sessions.create(ctx.db, { kind: 'quit', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { job: p.job }, ttlMs: 2 * 60_000, now: ctx.now });
    return {
      embeds: [embed('work', `Resign from ${COMPANIES[p.job]?.name ?? getCompany(ctx.db, p.job)?.name ?? p.job}?`, [`You are **${rankName(p.job, career.rank)}** with ${career.shifts} shifts. Your rank is kept if you return.`])],
      buttons: [[
        { label: 'Resign', id: sessions.buttonId(s.id, 'yes'), style: 'danger' },
        { label: 'Stay', id: sessions.buttonId(s.id, 'no'), style: 'secondary' }
      ]],
      session: s.id
    };
  }
};

export function onQuitButton(ctx: Ctx, s: sessions.Session<{ job: string }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'This decision belongs to another player.' };
  if (!sessions.end(ctx.db, s.id)) return { update: { buttons: [] } };
  if (value !== 'yes') return { update: { embeds: [embed('work', 'Resignation cancelled', ['Back to work.'])], buttons: [] } };
  ctx.db.run('UPDATE players SET job = NULL, quit_at = ? WHERE guild_id = ? AND user_id = ? AND job = ?', ctx.now, s.guild_id, ctx.user.id, s.state.job);
  return { update: { embeds: [embed('work', 'Resigned', [`You have resigned from **${COMPANIES[s.state.job]?.name ?? s.state.job}**. Your rank there is kept.`])], buttons: [] } };
}

export const job: Command = {
  name: 'job',
  aliases: ['career'],
  description: 'Your job: rank, next review, accuracy, earnings and next shift (or "remind on|off")',
  system: 'work',
  guildOnly: true,
  options: [{ name: 'remind', type: 'string', description: '"remind on" or "remind off": a DM when your next shift is ready' }],
  run(ctx, args) {
    const r = /^(?:remind\s+)?(on|off)$/i.exec(String(args.remind ?? '').trim());
    if (r) {
      // the Shift timer of Global Reminders (r!remind has the rest)
      const on = r[1]!.toLowerCase() === 'on';
      setReminder(ctx.db, me(ctx).guildId, ctx.user.id, ['work'], on, ctx.now);
      return { content: on
        ? `${emoji('work')} Shift reminders are **on**. You'll get a DM when your next shift is ready. More reminders: \`${ctx.config.prefix}remind\`.`
        : `${emoji('work')} Shift reminders are **off**. Turn them back on with \`${ctx.config.prefix}remind work on\`.`, ephemeral: true };
    }
    const { player } = me(ctx);
    const guildId = guildOf(ctx);
    const p = player;
    const past = ctx.db.all<{ ticker: string; rank: number; shifts: number }>(
      'SELECT ticker, rank, shifts FROM careers WHERE guild_id = ? AND user_id = ? AND shifts > 0 ORDER BY shifts DESC', guildId, ctx.user.id
    ).filter((c) => c.ticker !== p.job);
    const pastLines = past.length ? ['', '**Previous positions** (ranks kept)', ...past.map((c) => `${c.ticker} · ${rankName(c.ticker, c.rank)} · ${c.shifts} shifts`)] : [];

    if (!p.job) {
      const g = cooldown(ctx.db, 'gig', `${guildId}:${ctx.user.id}`, ctx.now);
      return { embeds: [embed('work', `Career: ${ctx.user.name}`, [
        `No current job. Apply with \`${ctx.config.prefix}apply <ticker>\` (${tickers()}).`,
        g.ready ? 'A gig is available.' : `Next gig: ${discordTime(g.until)}`,
        ...pastLines
      ])] };
    }
    return jobCard(ctx, guildId, p.job, pastLines);
  }
};

// ---------------------------------------------------------------- the job card (An Update Sized Update)

const RANKS4 = ['Intern', 'Employee', 'Manager', 'Executive'];
const bar = (n: number, of: number, w = 10) => '▰'.repeat(Math.round((Math.min(n, of) / of) * w)) + '▱'.repeat(w - Math.round((Math.min(n, of) / of) * w));

/** Your job at a glance: the rank ladder, the next review, your streak, this week, your perk, and buttons to act. */
function jobCard(ctx: Ctx, guildId: string, job: string, pastLines: string[] = [], line?: string): ReplyObject {
  const c = careerOf(ctx, guildId, job);
  const pc = COMPANIES[job] ? null : getCompany(ctx.db, job);
  const co = COMPANIES[job] ?? { name: pc?.name ?? job, ranks: RANKS4 };
  const m = loadMarket(ctx.db);
  const q = m ? quote(m, job) : null;
  const ladder = co.ranks.map((n, i) => (i < c.rank ? `~~${n}~~` : i === c.rank ? `**▸ ${n}**` : n)).join('  →  ');
  const w = cooldown(ctx.db, 'work', `${guildId}:${ctx.user.id}`, ctx.now);
  const interview = ctx.db.get<{ interview: number }>('SELECT interview FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', guildId, ctx.user.id, job)?.interview ?? 0;
  const streak = shiftStreak(ctx.db, guildId, ctx.user.id, ctx.now);
  const week = weekShifts(ctx.db, guildId, ctx.user.id, job, ctx.now), lead = weekLeader(ctx.db, guildId, job, ctx.now);
  const perk = perkOf(ctx.db, guildId, ctx.user.id), crowns = eotwCount(ctx.db, guildId, ctx.user.id);
  const left = JOB_RULES.review.every - c.rev_total;
  const coworkers = ctx.db.all<{ user_id: string }>('SELECT user_id FROM players WHERE guild_id = ? AND job = ? AND user_id <> ? LIMIT 8', guildId, job, ctx.user.id);
  const s = sessions.create(ctx.db, { kind: 'jobcard', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { job }, ttlMs: 10 * 60_000, now: ctx.now });
  const buttons = [[
    { label: w.ready ? 'Work a shift' : 'Next shift soon', emoji: emoji('work'), id: sessions.buttonId(s.id, 'work'), style: 'success' as const, disabled: !w.ready },
    ...(interview === 1 && c.rank < 3 ? [{ label: `Interview for ${co.ranks[c.rank + 1]}`, emoji: emoji('promoted'), id: sessions.buttonId(s.id, 'interview'), style: 'primary' as const }] : []),
    { label: 'Hiring board', id: sessions.buttonId(s.id, 'hiring'), style: 'secondary' as const },
    { label: 'Resign', id: sessions.buttonId(s.id, 'resign'), style: 'danger' as const }
  ]];
  return {
    card: true, session: s.id, buttons,
    embeds: [embed('work', `${emoji('work')} ${co.name} (${job})`, [
      line ?? null, line ? '' : null,
      ladder,
      `Pay ×${RANK_PAY[clampRank(c.rank)]}: a right answer pays about **${format(payFor(ctx.db, job, c.rank, q?.priceCents))}**.`,
      '',
      `**Next review** in ${left} ${left === 1 ? 'shift' : 'shifts'}  ${bar(c.rev_total, JOB_RULES.review.every)}  ${c.rev_right}/${c.rev_total} right`,
      interview === 1 ? `${emoji('promoted')} **You've earned an interview for ${co.ranks[c.rank + 1]}.** ${CAREER.interview.questions} of that rank's tasks; get ${CAREER.interview.pass} right.` : interview === 2 ? '-# The interview didn\'t go your way. Work one more shift and you can try again.' : null,
      `🔥 **Shift streak:** ${streak} ${streak === 1 ? 'day' : 'days'}${streak >= 2 ? ` (+${Math.round(streakBonus(streak) * 100)}% pay)` : ' · work tomorrow to start one'}`,
      `🏅 **This week:** ${week} ${week === 1 ? 'shift' : 'shifts'}${lead && lead.user_id !== ctx.user.id ? ` · the leader has ${lead.shifts}` : week ? ' · you\'re in the lead' : ''}${crowns ? ` · Employee of the Week ×${crowns}` : ''}`,
      perk ? `🎁 **Perk:** ${perk.perk.text}` : COMPANIES[job] ? `-# 🎁 Your first promotion unlocks a perk: ${PERKS[job]!.text.toLowerCase()}.` : null,
      '',
      `Shifts: ${c.shifts} · Accuracy: ${c.shifts ? Math.round((c.correct / c.shifts) * 100) : 0}% · Earned: ${format(c.earned)}`,
      coworkers.length ? `Coworkers here: ${coworkers.map((x) => `<@${x.user_id}>`).join(', ')}` : null,
      w.ready ? null : `-# Next shift ${discordTime(w.until)}`,
      m?.statuses?.[job] === 'bankrupt' ? '**The company is bankrupt.** Your next shift will be a layoff.' : null,
      ...pastLines
    ])]
  };
}

export function onJobCardButton(ctx: Ctx, s: sessions.Session<{ job: string }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Open your own with \`${ctx.config.prefix}job\`.` };
  const g = s.guild_id!;
  if (value === 'work') return { update: { buttons: [] }, followUp: work.run(ctx, {}) as ReplyObject };
  if (value === 'resign') return { followUp: quit.run(ctx, {}) as ReplyObject };
  if (value === 'hiring') return { followUp: hiringBoard(ctx, g) };
  if (value === 'interview') return { update: { buttons: [] }, followUp: startInterview(ctx, g, s.state.job) };
  return {};
}

// ---------------------------------------------------------------- promotion interviews

interface InterviewState { job: string; style: string; tier: number; q: Task; n: number; right: number; log: string[] }
/** A question from the next rank's tasks that works as one press (no memory, no ordering, no multi-press). */
function interviewTask(ctx: Ctx, style: string, tier: number): Task {
  for (let i = 0; i < 30; i++) {
    const t = makeTask(style, ctx.rng, { tier });
    if (!t.steps && !t.pickAll && !t.hideMs && t.choices?.length) return t;
  }
  return makeTask(style, ctx.rng, { tier, kind: KINDS[style]![0] });
}
function startInterview(ctx: Ctx, g: string, job: string): ReplyObject {
  const c = careerOf(ctx, g, job);
  const style = COMPANIES[job] ? job : styleFor(getCompany(ctx.db, job)!, (xs) => ctx.rng.pick(xs));
  const st: InterviewState = { job, style, tier: Math.min(3, c.rank + 1), q: interviewTask(ctx, style, Math.min(3, c.rank + 1)), n: 1, right: 0, log: [] };
  const s = sessions.create(ctx.db, { kind: 'interview', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: st, ttlMs: 5 * 60_000, now: ctx.now });
  return interviewView(ctx, s.id, st);
}
function interviewView(ctx: Ctx, sid: string, st: InterviewState): ReplyObject {
  const ranks = COMPANIES[st.job]?.ranks ?? RANKS4;
  return { card: true, session: sid,
    embeds: [embed('work', `${emoji('promoted')} Interview for ${ranks[st.tier]} · question ${st.n} of ${CAREER.interview.questions}`, [
      st.log.length ? st.log.map((l) => `-# ${l}`).join('\n') : `-# No clock. Get ${CAREER.interview.pass} of ${CAREER.interview.questions} right.`, '',
      st.q.prompt
    ])],
    buttons: (() => { const per = st.q.perRow ?? 5, rows: Button[][] = []; st.q.choices!.forEach((ch, i) => { if (i % per === 0) rows.push([]); rows[rows.length - 1]!.push({ label: ch.label, emoji: ch.emoji, id: sessions.buttonId(sid, ch.value), style: ch.style ?? 'secondary' }); }); return rows.slice(0, 5); })() };
}
export function onInterviewButton(ctx: Ctx, s: sessions.Session<InterviewState>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'This is someone else\'s interview.' };
  const st = s.state, g = s.guild_id!;
  const ok = isRight(st.q, value);
  if (ok) st.right++;
  st.log.push(ok ? `${emoji('yes')} Question ${st.n}: right.` : `${emoji('no')} Question ${st.n}: the answer was ${st.q.shown}.`);
  if (st.n < CAREER.interview.questions) {
    st.n++; st.q = interviewTask(ctx, st.style, st.tier);
    sessions.save(ctx.db, s.id, st);
    return { update: interviewView(ctx, s.id, st) };
  }
  sessions.end(ctx.db, s.id);
  const ranks = COMPANIES[st.job]?.ranks ?? RANKS4;
  const passed = st.right >= CAREER.interview.pass;
  if (passed) {
    ctx.db.run('UPDATE careers SET rank = MIN(3, rank + 1), interview = 0 WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, ctx.user.id, st.job);
    emit('work.review', { guildId: g, userId: ctx.user.id, ticker: st.job, score: 10, outcome: 'promoted', rank: st.tier });
  } else ctx.db.run('UPDATE careers SET interview = 2 WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, ctx.user.id, st.job);
  return { update: { card: true, buttons: [], embeds: [embed('work', passed ? `${emoji('promoted')} Promoted to ${ranks[st.tier]}!` : 'Not this time', [
    st.log.join('\n'), '',
    passed ? `${st.right} of ${CAREER.interview.questions}. Welcome aboard, **${ranks[st.tier]}**. Pay multiplier: ${RANK_PAY[clampRank(st.tier)]}×. Tasks will be more demanding.${COMPANIES[st.job] && st.tier === CAREER.perkRank ? `\n🎁 Perk unlocked: ${PERKS[st.job]!.text.toLowerCase()}.` : ''}`
      : `${st.right} of ${CAREER.interview.questions}. Work one more shift and you can interview again from \`${ctx.config.prefix}job\`.`
  ])] } };
}

// ---------------------------------------------------------------- the hiring board

/** Player companies taking staff: what the shifts are like, what they pay, and an Apply button beside each. */
export function hiringBoard(ctx: Ctx, g: string): ReplyObject {
  const open = ctx.db.all<Company>("SELECT * FROM companies WHERE status IN ('private', 'public') ORDER BY level DESC, price DESC LIMIT 8").map((c) => getCompany(ctx.db, c.ticker)!).filter(alive);
  const s = sessions.create(ctx.db, { kind: 'hiring', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
  const mine = ctx.db.get<{ job: string | null }>('SELECT job FROM players WHERE guild_id = ? AND user_id = ?', g, ctx.user.id)?.job ?? null;
  return { card: true, session: s.id,
    embeds: [embed('work', '📋 Hiring board', [
      open.length ? 'Player companies taking staff. Their owners earn from every shift you work.' : 'No player companies are hiring right now.',
      `-# The big five are always hiring too: ${tickers()} (\`${ctx.config.prefix}apply <ticker>\`).`
    ])],
    list: open.map((c) => {
      const f = c.flavor && FLAVORS[c.flavor] ? FLAVORS[c.flavor]!.name : 'Not picked';
      return { text: `**${c.name}** (${c.ticker}) · ${c.status === 'public' ? 'public' : 'private'}, level ${c.level}\n-# Shifts: ${f} · ${employees(ctx.db, c.ticker)} on staff · a first shift pays about ${format(payFor(ctx.db, c.ticker, 0, Math.round(c.price * 100)))}`,
        button: { label: mine === c.ticker ? 'Your job' : 'Apply', id: sessions.buttonId(s.id, `apply:${c.ticker}`), style: 'success' as const, disabled: mine === c.ticker || c.owner_id === ctx.user.id } };
    }) };
}
export function onHiringButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  const [k, t] = value.split(':');
  if (k !== 'apply' || !t) return {};
  return { followUp: apply.run(ctx, { ticker: t }) as ReplyObject };
}

export const hiring: Command = {
  name: 'hiring', aliases: ['hiringboard', 'openings', 'jobboard'],
  description: 'The hiring board: player companies taking staff, with an Apply button for each',
  system: 'work', guildOnly: true,
  run(ctx) { const { guildId } = me(ctx); return hiringBoard(ctx, guildId); }
};

export function onStrikeButton(ctx: Ctx, s: sessions.Session<{ job: string; tier: number }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'This decision belongs to another player.' };
  if (!sessions.end(ctx.db, s.id)) return { update: { buttons: [] } };
  const g = s.guild_id!;
  if (value === 'strike') {
    const m = loadMarket(ctx.db);
    const pay = payFromReserve(ctx.db, economy.reserveStart, { to: wallet(g, ctx.user.id), cents: Math.round(payFor(ctx.db, s.state.job, s.state.tier, m ? quote(m, s.state.job)?.priceCents : undefined) * 0.25), reason: 'work.strike', guildId: g, actorId: ctx.user.id, now: ctx.now });
    awardHere('solidarity');
    return { update: { embeds: [embed('work', 'Solidarity', [`You hold the line with the union. Strike pay: **+${format(pay)}**.`, '-# Strikes do not count toward your review.'])], buttons: [] } };
  }
  awardHere('scab');
  return { update: { buttons: [] }, followUp: startTask(ctx, { mode: 'work', ticker: s.state.job, style: s.state.job, tier: s.state.tier, scab: true, intro: 'You cross the picket line.' }) };
}
