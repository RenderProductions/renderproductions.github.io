// A shift (or a gig): hand out a task, wait for the answer (buttons or typing), grade it, pay.
// The task waits in a stored session, so a restart mid-task doesn't break its buttons, and exactly
// one answer is ever graded (sessions.end only succeeds once).
import { payLift, standingNote, standingOf } from '../room/standing';
import { petBuff } from '../social/pets';
import { museumPay } from '../museum/museum';
import { CAREER, bumpShiftStreak, countWeekShift, settleWeeks, streakBonus } from './career';
import { emoji } from '../discord/emoji';
import { line } from '../discord/flavor';
import { hint } from '../core/hints';
import type { Button, Ctx, ReplyObject, SessionReply } from '../commands/types';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { emit } from '../core/events';
import { balance, wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import * as sessions from '../core/sessions';
import { load as loadMarket, nudge, quote } from '../market/market';
import { COMPANIES, JOB_RULES, RANK_PAY, clampRank, rankName, shiftPay, type Career } from './jobs';
import { isRight, makeTask, type Task } from './tasks';
import { takeItem, useEffect } from '../shop/inventory';
import { CO, addRevenue, getCompany, levelOf, payFactor } from '../companies/companies';
import { SNOW_DAY_PAY, isEvent, shiftMultiplier } from '../events/world';
import { diffBlock, type DiffRow } from '../discord/diff';
import { workBonus } from '../city/state';
import { embed } from '../discord/style';
import { breakdownButton, payMoodLine, shortSlip, slipMode } from '../room/payslip';

export const KIND = 'work';
const FORM = '__form', TYPED = '__typed';

/** A full shift's pay before bonuses, for a house company (follows its stock) or a player company (its level,
 *  and its share price once it's public). */
export function payFor(db: Ctx['db'], ticker: string, rank: number, priceCents?: Cents): Cents {
  const pc = COMPANIES[ticker] ? null : getCompany(db, ticker);
  return pc ? Math.round(JOB_RULES.basePay * RANK_PAY[clampRank(rank)] * levelOf(pc).payMult * payFactor(db, pc)) : shiftPay(ticker, priceCents, rank);
}

export interface WorkState {
  mode: 'work' | 'gig';
  ticker: string | null;
  style: string;
  rush: number;
  tier: number;
  task: Task;
  /** When the clock started (after any hidden-prompt delay). */
  startedAt: number;
  pressed: string[];
  /** Crossed a picket line: 10% less pay, and the stock takes a small hit. */
  scab?: boolean;
  /** Stayed late: one more task right after a shift, 1.5× pay if right, nothing if not. */
  late?: boolean;
}

/** Forces a task kind (tests only). */
export const TUNING: { kind?: string } = {};

// Coworkers who worked recently in each channel, for team bonuses. In memory on purpose: losing it on a
// restart costs at most one team bonus.
const recent = new Map<string, Map<string, { at: number; name: string }>>();

export function careerOf(ctx: Ctx, guildId: string, ticker: string): Career {
  return ctx.db.get<Career>('SELECT rank, shifts, correct, rev_total, rev_right, earned FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', guildId, ctx.user.id, ticker)
    ?? { rank: 0, shifts: 0, correct: 0, rev_total: 0, rev_right: 0, earned: 0 };
}

function saveCareer(ctx: Ctx, guildId: string, ticker: string, c: Career): void {
  ctx.db.run(
    `INSERT INTO careers (guild_id, user_id, ticker, rank, shifts, correct, rev_total, rev_right, earned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, user_id, ticker) DO UPDATE SET rank = excluded.rank, shifts = excluded.shifts, correct = excluded.correct,
       rev_total = excluded.rev_total, rev_right = excluded.rev_right, earned = excluded.earned`,
    guildId, ctx.user.id, ticker, c.rank, c.shifts, c.correct, c.rev_total, c.rev_right, c.earned
  );
}

function buttonsFor(sessionId: string, task: Task, pressed: string[] = []): Button[][] {
  if (!task.choices?.length) return [];
  const per = task.perRow ?? 5;
  const rows: Button[][] = [];
  task.choices.forEach((c, i) => {
    if (i % per === 0) rows.push([]);
    const done = pressed.includes(c.value);   // already picked (Raid Alert): shown, pressed down
    rows[rows.length - 1]!.push({ label: c.label, id: sessions.buttonId(sessionId, c.value), style: done ? 'danger' : c.style ?? 'secondary', emoji: c.emoji, disabled: done });
  });
  return rows.slice(0, 5);
}

/** Hands out a task and stores it. Returns the message to send (with its buttons). */
export function startTask(ctx: Ctx, o: { mode: 'work' | 'gig'; ticker: string | null; style: string; rush?: number; tier?: number; intro?: string; scab?: boolean; late?: boolean }): ReplyObject {
  const rush = o.rush ?? 0;
  const m = loadMarket(ctx.db);
  const c = m?.companies.find((x) => x.id === o.ticker && x.history?.length > 13);
  const priceHistory = c ? { ticker: c.id, hourAgo: c.history[c.history.length - 13]!, now: c.history[c.history.length - 1]! } : undefined;
  const task = makeTask(o.style, ctx.rng, { rush: rush > 0, tier: o.tier ?? 0, priceHistory, kind: TUNING.kind });
  // A Stopwatch charge: 10 extra seconds on a regular shift
  let intro = o.intro ? o.intro + '\n' : '';
  if (o.mode === 'work' && rush === 0 && ctx.guildId && useEffect(ctx.db, ctx.guildId, ctx.user.id, 'stopwatch')) {
    task.limitSec += 10;
    intro += '-# Stopwatch: 10 extra seconds.\n';
  }
  const hide = task.hideMs ?? 0;
  const state: WorkState = { mode: o.mode, ticker: o.ticker, style: o.style, rush, tier: o.tier ?? 0, task, startedAt: ctx.now + hide, pressed: [], scab: o.scab, late: o.late };
  const s = sessions.create(ctx.db, { kind: KIND, guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state, ttlMs: JOB_RULES.abandonMs + hide, now: ctx.now });
  const timer = `-# ${emoji('time')} ${task.limitSec} seconds${task.steps ? ' · press them in order' : ''}`;
  // a typed answer: a button that opens a box to type it in (typing it in the channel still works)
  const buttons = task.choices?.length ? buttonsFor(s.id, task) : [[{ label: 'Type your answer', id: sessions.buttonId(s.id, FORM), style: 'primary' as const }]];
  // the task in a card: who you're working for, then the task, then the clock
  const title = o.late ? `🌙 Staying late · ${companyName(ctx, o.ticker!)}` : rush ? `⚡ Rush order #${rush}` : o.mode === 'gig' ? `${emoji('gig')} Gig` : `${emoji('work')} ${companyName(ctx, o.ticker!)} · ${rankName(o.ticker!, o.tier ?? 0)}`;
  const card = (body: string, clock: boolean) => [embed('work', title, [intro.trim() || null, intro.trim() ? '' : null, body, clock ? `\n${timer}` : null])];
  if (hide) return { embeds: card(task.prompt, false), buttons: [], card: true, session: s.id, later: { ms: hide, edit: { embeds: card(task.hidden!, true), buttons } } };
  return { embeds: card(task.prompt, true), buttons, card: true, session: s.id };
}

const companyName = (ctx: Ctx, ticker: string): string => COMPANIES[ticker]?.name ?? getCompany(ctx.db, ticker)?.name ?? ticker;

type Result = 'pass' | 'wrong' | 'slow';

/** Grades an answer to a stored task and pays. Returns null if it was already graded. */
export function grade(ctx: Ctx, s: sessions.Session<WorkState>, answer: string): ReplyObject | null {
  if (!sessions.end(ctx.db, s.id)) return null;
  const st = s.state;
  const elapsed = Math.max(0, (ctx.now - st.startedAt) / 1000);
  const result: Result = elapsed > st.task.limitSec ? 'slow' : isRight(st.task, answer) ? 'pass' : 'wrong';
  const speed = result === 'pass' ? JOB_RULES.tipMax * Math.max(0, 1 - elapsed / st.task.limitSec) : 0;
  const guildId = s.guild_id!;
  const w = wallet(guildId, ctx.user.id);
  const quick = elapsed < st.task.limitSec * 0.4;
  const verdict = result === 'pass' ? `${emoji('yes')} Correct, in ${elapsed.toFixed(1)} seconds. ${line(ctx.rng, quick ? 'workFast' : 'workOk')}`
    : result === 'slow' ? `${emoji('time')} Time expired. ${line(ctx.rng, 'workSlow')}`
    : `${emoji('no')} Incorrect. The answer was \`${st.task.shown}\`. ${line(ctx.rng, 'workWrong')}`;
  const shortfall = '';

  // ---------------- gigs ----------------
  if (st.mode === 'gig') {
    const pay = Math.round(JOB_RULES.basePay * JOB_RULES.gigShare * (result === 'pass' ? 1 : JOB_RULES.missShare) * shiftMultiplier(ctx.db, null, ctx.now) * standingOf(ctx.db, guildId, ctx.user.id, ctx.now).board);   // Read the Room: Job Board pay grows with standing
    const tip = Math.round(pay * speed);
    const paid = payFromReserve(ctx.db, economy.reserveStart, { to: w, cents: pay + tip, reason: 'work.gig', guildId, actorId: ctx.user.id, now: ctx.now });
    emit('work.gig', { guildId, userId: ctx.user.id, result, cents: paid });
    const cash = balance(ctx.db, w), mood = payMoodLine(ctx.db, ctx.now);
    const full = slip(verdict, [['Gig pay', pay], ['Speed bonus', tip]], paid, cash) + (mood ? `\n-# ${mood}` : '');
    const tail = `-# For steady pay, apply for a job with \`${ctx.config.prefix}apply <ticker>\`.`;
    if (slipMode(ctx.db, guildId, ctx.user.id) === 'full') return { embeds: [embed('work', `${emoji('gig')} Gig complete`, [full + shortfall, tail])] };
    return { embeds: [embed('work', `${emoji('gig')} Gig complete`, [`${verdict}\n${shortSlip('Gig', paid, Math.min(tip, paid), cash)}${mood ? `\n-# ${mood}` : ''}`, tail])],
      buttons: [[breakdownButton(ctx, guildId, s.channel_id, full)]] };
  }

  // ---------------- shifts ----------------
  const ticker = st.ticker!;
  settleWeeks(ctx.db, guildId, ctx.now);   // last week's Employees of the Week, if nobody has crowned them yet
  const m = loadMarket(ctx.db);
  const q = m ? quote(m, ticker) : null;
  const career = careerOf(ctx, guildId, ticker);
  const pc = COMPANIES[ticker] ? null : getCompany(ctx.db, ticker);
  let pay = payFor(ctx.db, ticker, career.rank, q?.priceCents);
  const extras: string[] = [];
  const tier = standingOf(ctx.db, guildId, ctx.user.id, ctx.now);   // Read the Room: base pay grows with standing
  if (payLift(tier) > 1) { pay = Math.round(pay * payLift(tier)); extras.push(standingNote(tier, payLift(tier))); }
  let tip = 0, team = 0;

  if (st.rush > 0) {
    pay = result === 'pass' ? Math.round(pay * JOB_RULES.rushShare) : 0;
  } else {
    if (st.late) { pay = result === 'pass' ? Math.round(pay * CAREER.late.mult) : 0; extras.push(result === 'pass' ? `Stayed late: ${CAREER.late.mult}×` : 'Stayed late: nothing for a miss'); }
    else if (result !== 'pass') pay = Math.round(pay * JOB_RULES.missShare);
    if (useEffect(ctx.db, guildId, ctx.user.id, 'overtime')) { pay *= 2; extras.push('Overtime: pay doubled'); }
    if (st.scab) { pay = Math.round(pay * 0.9); extras.push('Crossed the picket line: -10%'); }
    if (isEvent(ctx.db, 'snow_day', undefined, ctx.now)) { pay = Math.round(pay * SNOW_DAY_PAY); extras.push('❄️ Snow Day, worked from home: half pay'); }   // Read the Room
    const world = shiftMultiplier(ctx.db, ticker, ctx.now);
    if (world > 1) { pay = Math.round(pay * world); extras.push(`World event: pay ${world}x`); }
    const civic = workBonus(ctx.db, guildId, 'shifts', ctx.now);   // Under New Management: a public work
    if (civic > 0) { pay = Math.round(pay * (1 + civic)); extras.push(`City public works: +${Math.round(civic * 100)}%`); }
    const museum = museumPay(ctx.db, guildId);   // the museum: +0.5% per kind of collectible on display
    if (museum > 1 && pay > 0) { pay = Math.round(pay * museum); extras.push(`The museum: +${(Math.round((museum - 1) * 1000) / 10)}%`); }
    const petted = petBuff(ctx.db, guildId, ctx.user.id, 'shift', ctx.now);   // Loose Ends: a pet
    if (petted > 0 && pay > 0) { pay = Math.round(pay * (1 + petted)); extras.push(`Your pet: +${Math.round(petted * 1000) / 10}%`); }
    const boost = m?.boost as { tickers?: string[] } | null | undefined;
    if (boost && (!boost.tickers?.length || boost.tickers.includes(ticker))) { pay *= 2; extras.push('Market boom: pay doubled'); }
    tip = Math.round(pay * speed);
    const key = `${guildId}:${s.channel_id}:${ticker}`;
    const crew = recent.get(key) ?? new Map<string, { at: number; name: string }>();
    for (const [u, x] of crew) if (ctx.now - x.at > JOB_RULES.team.windowMs) crew.delete(u);
    const mates = [...crew.entries()].filter(([u]) => u !== ctx.user.id).slice(0, JOB_RULES.team.max);
    if (mates.length) {
      team = Math.round(pay * JOB_RULES.team.each * mates.length);
      extras.push(`Team shift with ${mates.map(([, x]) => x.name).join(', ')}: +${Math.round(JOB_RULES.team.each * mates.length * 100)}%`);
    }
    crew.set(ctx.user.id, { at: ctx.now, name: ctx.user.name });
    recent.set(key, crew);
  }
  // working on back-to-back days builds a streak: +2% a day, up to +20%
  let streak = 0, streakPay = 0;
  if (st.rush === 0) {
    streak = bumpShiftStreak(ctx.db, guildId, ctx.user.id, ctx.now);
    streakPay = Math.round(pay * streakBonus(streak));
    if (streak >= 2) extras.push(`🔥 ${streak}-day shift streak: +${Math.round(streakBonus(streak) * 100)}%`);
  }

  let review = '';
  let reviewBonus = 0;
  let breakdown = null as Button | null;   // short payslips: the full one, a press away
  const reply = ctx.db.tx(() => {
    const raw = pay + tip + team + streakPay;
    const paid = raw > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: w, cents: raw, reason: st.rush ? 'work.rush' : 'work.shift', guildId, actorId: ctx.user.id, now: ctx.now, note: { ticker, result } }) : 0;
    const next: Career = { ...career, earned: career.earned + paid };
    if (st.rush === 0) {
      countWeekShift(ctx.db, guildId, ctx.user.id, ticker, ctx.now);
      if (interviewOf(ctx, guildId, ticker) === 2) setInterview(ctx, guildId, ticker, 1);   // failed an interview: one more shift and it's open again
      next.shifts++; next.rev_total++;
      if (result === 'pass') { next.correct++; next.rev_right++; }
      if (next.rev_total >= JOB_RULES.review.every) {
        const score = next.rev_right;
        next.rev_total = 0; next.rev_right = 0;
        let outcome: 'promoted' | 'bonus' | 'kept' | 'demoted' = 'kept';
        if (score >= JOB_RULES.review.promote && career.rank < 3) {
          // a promotion takes an interview now: a few of the next rank's tasks, from the job card
          setInterview(ctx, guildId, ticker, 1); outcome = 'kept';
          review = `${emoji('promoted')} **Performance review: ${score}/10.** You've earned an interview for **${rankName(ticker, career.rank + 1)}**! Open \`${ctx.config.prefix}job\` and press **Interview** when you're ready.`;
        } else if (score >= JOB_RULES.review.promote) {
          reviewBonus = payFromReserve(ctx.db, economy.reserveStart, { to: w, cents: Math.round(JOB_RULES.basePay * RANK_PAY[3] * JOB_RULES.review.topBonusShifts), reason: 'work.review', guildId, actorId: ctx.user.id, now: ctx.now });
          next.earned += reviewBonus; outcome = 'bonus';
          review = `🌟 **Performance review: ${score}/10.** Outstanding. A bonus of ${format(reviewBonus)} has been paid.`;
        } else if (score <= JOB_RULES.review.demote && career.rank > 0 && takeItem(ctx.db, guildId, ctx.user.id, 'reference')) {
          review = `📜 **Performance review: ${score}/10.** A demotion was due, but your Reference Letter prevented it. You remain ${rankName(ticker, career.rank)}.`;
        } else if (score <= JOB_RULES.review.demote && career.rank > 0) {
          next.rank = career.rank - 1; outcome = 'demoted';
          review = `${emoji('crash')} **Performance review: ${score}/10.** Demoted to ${rankName(ticker, next.rank)}. Pay multiplier: ${RANK_PAY[clampRank(next.rank)]}×.`;
        } else {
          review = `📋 **Performance review: ${score}/10.** No change in rank. ${JOB_RULES.review.promote}/10 is required for ${career.rank < 3 ? 'a promotion' : 'a bonus'}.`;
        }
        emit('work.review', { guildId, userId: ctx.user.id, ticker, score, outcome, rank: next.rank });
      }
    }
    saveCareer(ctx, guildId, ticker, next);
    if (result === 'pass' && st.rush === 0 && !pc) nudge(ctx.db, ticker, st.scab ? -0.002 : JOB_RULES.stockNudge);
    if (pc && paid > 0) addRevenue(ctx.db, ticker, Math.round(paid * CO.revenueShare), ctx.now); // employees earn for their company
    emit('work.shift', { guildId, userId: ctx.user.id, ticker, result, cents: paid, rush: st.rush, team: team > 0 });
    if (st.rush === 0) hint(ctx, 'work');

    const cash = balance(ctx.db, w);
    const mood = paid > 0 ? payMoodLine(ctx.db, ctx.now) : null;
    let content: string, title: string;
    if (st.rush > 0) {
      title = result === 'pass' ? '⚡ Rush order cleared!' : '⚡ Rush order missed';
      content = result === 'pass' ? `${verdict}\nBonus: **+${format(paid)}**\n-# Balance: ${format(cash)}` : `${verdict}\nNo bonus is paid.`;
    } else {
      title = `${emoji('work')} Shift complete · ${companyName(ctx, ticker)}`;
      let full = slip(verdict, [['Shift pay', pay], ['Speed bonus', tip], ['Team bonus', team], ['Streak bonus', streakPay], ['Review bonus', reviewBonus]], paid + reviewBonus, cash);
      if (extras.length) full += `\n-# ${extras.join(' · ')}`;
      if (mood) full += `\n-# ${mood}`;
      if (slipMode(ctx.db, guildId, ctx.user.id) === 'full') content = full;
      else {
        const bonuses = Math.min(tip + team + streakPay + reviewBonus, paid + reviewBonus);
        content = `${verdict}\n${shortSlip(`${st.late ? 'Late shift' : 'Shift'} at ${companyName(ctx, ticker)}`, paid + reviewBonus, bonuses, cash)}${mood ? `\n-# ${mood}` : ''}`;
        breakdown = breakdownButton(ctx, guildId, s.channel_id, `**${title}**\n${full}`);
      }
    }
    if (review) content += `\n\n${review}`;
    return embed('work', title, [content + shortfall]);
  });

  // After a correct answer, sometimes another task comes in right away
  if (result === 'pass' && st.rush < JOB_RULES.maxRush && ctx.rng.chance(JOB_RULES.rushChance)) {
    const n = st.rush + 1;
    const nextTask = startTask(ctx, { mode: 'work', ticker, style: st.style, rush: n, tier: st.tier,
      intro: `**Rush order #${n}.** Another task has arrived. Bonus pay applies if it is completed correctly.` });
    const withSlip = (rows: Button[][] | undefined): Button[][] | undefined => breakdown && rows && rows.length < 5 ? [...rows, [breakdown]] : rows;
    return { ...nextTask, buttons: withSlip(nextTask.buttons), embeds: [reply, ...(nextTask.embeds ?? [])],
      later: nextTask.later && { ...nextTask.later, edit: { ...nextTask.later.edit, buttons: withSlip(nextTask.later.edit.buttons), embeds: [reply, ...(nextTask.later.edit.embeds ?? [])] } } };
  }
  // Sometimes, after a right answer, you can stay late for one more task at 1.5× pay
  if (result === 'pass' && st.rush === 0 && !st.late && ctx.rng.chance(CAREER.late.chance)) {
    const late = sessions.create(ctx.db, { kind: LATE_KIND, guildId, channelId: s.channel_id, userId: ctx.user.id, state: { ticker, style: st.style, tier: st.tier, slip: breakdown?.id }, ttlMs: CAREER.late.offerMs, now: ctx.now });
    return { embeds: [reply], card: true, session: late.id, buttons: [[{ label: `Stay late (${CAREER.late.mult}× pay)`, emoji: '🌙', id: sessions.buttonId(late.id, 'go'), style: 'primary' }, { label: 'Clock out', id: sessions.buttonId(late.id, 'no'), style: 'secondary' }, ...(breakdown ? [breakdown] : [])]] };
  }
  return { embeds: [reply], card: true, ...(breakdown ? { buttons: [[breakdown]] } : {}) };
}

export const LATE_KIND = 'late';
/** "Stay late?" after a shift: one more task now, or clock out. */
export function onLateButton(ctx: Ctx, s: sessions.Session<{ ticker: string; style: string; tier: number; slip?: string }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'That offer is for someone else.' };
  sessions.end(ctx.db, s.id);
  // the payslip's Breakdown button stays when the offer goes
  const left: Button[][] = s.state.slip ? [[{ label: 'Breakdown', emoji: '🧾', id: s.state.slip, style: 'secondary' }]] : [];
  if (value !== 'go') return { update: { buttons: left } };
  if (sessions.active(ctx.db, KIND, s.guild_id!, ctx.user.id, ctx.now)) return { update: { buttons: left }, notice: 'Finish the task you have first.' };
  return { update: { buttons: left }, followUp: startTask(ctx, { mode: 'work', ticker: s.state.ticker, style: s.state.style, tier: s.state.tier, late: true, intro: 'You stay late. One more task, and it pays 1.5× if you get it right.' }) };
}

const interviewOf = (ctx: Ctx, g: string, ticker: string): number =>
  ctx.db.get<{ interview: number }>('SELECT interview FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, ctx.user.id, ticker)?.interview ?? 0;
function setInterview(ctx: Ctx, g: string, ticker: string, v: number): void {
  ctx.db.run(`INSERT INTO careers (guild_id, user_id, ticker, interview) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id, ticker) DO UPDATE SET interview = excluded.interview`, g, ctx.user.id, ticker, v);
}

/** The payslip: each part on its own line, then the total. */
function slip(head: string, parts: [string, Cents][], total: Cents, cash: Cents): string {
  const rows: DiffRow[] = parts.filter(([, c]) => c > 0).map(([label, c]) => ['+', format(c), label]);
  const gross = parts.reduce((a, [, c]) => a + Math.max(0, c), 0);
  if (gross > total) rows.push(['-', format(gross - total), 'Bank of Render Vision']);   // its slice
  if (rows.length !== 1) rows.push(['+', format(total), 'Total']);
  return `${head}\n${diffBlock(rows)}\n-# Balance: ${format(cash)}`;   // -# only works at the start of a line
}

// ---------------------------------------------------------------- answers

/** A button press on a task. */
export function onButton(ctx: Ctx, s: sessions.Session<WorkState>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `This task belongs to another player. Start your own with \`${ctx.config.prefix}work\`.` };
  const st = s.state;
  if (value === FORM) return { modal: { id: sessions.buttonId(s.id, TYPED), title: 'Your answer', fields: [{ id: 'answer', label: 'Answer', placeholder: 'Type it here', max: 100 }] } };
  if (value === TYPED) {   // the box was sent: grade what's in it
    const out = grade(ctx, s, ctx.form?.answer ?? '');
    return out ? { update: { buttons: [] }, followUp: out } : { update: { buttons: [] } };
  }
  if (st.task.pickAll) {   // press every right one, any order; a wrong one ends it
    if (st.pressed.includes(value)) return {};
    st.pressed.push(value);
    const wrong = !st.task.pickAll.includes(value);
    if (!wrong && st.pressed.length < st.task.pickAll.length) {
      sessions.save(ctx.db, s.id, st);
      return { update: { buttons: buttonsFor(s.id, st.task, st.pressed) } };
    }
    const out = grade(ctx, s, wrong ? `wrong:${value}` : [...st.pressed].sort().join(' '));
    return out ? { update: { buttons: [] }, followUp: out } : { update: { buttons: [] } };
  }
  if (st.task.steps) {
    st.pressed.push(value);
    const soFar = st.pressed.every((v, i) => v === st.task.steps![i]);
    if (soFar && st.pressed.length < st.task.steps.length) {
      sessions.save(ctx.db, s.id, st);
      // no repeats in this order (Plate It, Rush Hour): what's been pressed stays pressed down
      return ['plate', 'rushhour'].includes(st.task.kind) ? { update: { buttons: buttonsFor(s.id, st.task, st.pressed) } } : {};
    }
    const out = grade(ctx, s, st.pressed.join(' '));
    return out ? { update: { buttons: [] }, followUp: out } : { update: { buttons: [] } };
  }
  const out = grade(ctx, s, value);
  return out ? { update: { buttons: [] }, followUp: out } : { update: { buttons: [] } };
}

/** A typed answer in the task's channel. */
export function onText(ctx: Ctx, s: sessions.Session<WorkState>, text: string): ReplyObject | null {
  return grade(ctx, s, text);
}

// ---------------------------------------------------------------- layoffs

/** A bankrupt company lays its staff off with severance. Returns the message. */
export function layOff(ctx: Ctx, guildId: string, ticker: string): string | null {
  if (takeItem(ctx.db, guildId, ctx.user.id, 'hardhat')) {
    ctx.notes.push(`${COMPANIES[ticker]?.name ?? ticker} is bankrupt and laying staff off. Your Hard Hat kept you on the payroll.`);
    return null;
  }
  const career = careerOf(ctx, guildId, ticker);
  const cents = Math.round(JOB_RULES.basePay * RANK_PAY[clampRank(career.rank)] * JOB_RULES.severanceShifts);
  const paid = ctx.db.tx(() => {
    ctx.db.run('UPDATE players SET job = NULL WHERE guild_id = ? AND user_id = ?', guildId, ctx.user.id);
    const p = payFromReserve(ctx.db, economy.reserveStart, { to: wallet(guildId, ctx.user.id), cents, reason: 'work.severance', guildId, actorId: ctx.user.id, now: ctx.now });
    emit('work.laidoff', { guildId, userId: ctx.user.id, ticker, cents: p });
    return p;
  });
  return `**Laid off.** ${COMPANIES[ticker]?.name ?? ticker} is bankrupt and cannot make payroll. Severance of ${format(paid)} has been paid.\n` +
    `Your rank is kept if you return. Until then, use \`${ctx.config.prefix}gig\` or apply elsewhere.`;
}

