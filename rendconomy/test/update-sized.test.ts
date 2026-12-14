// An Update Sized Update (December 2026): careers, forms and cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng, type Rng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { HOUR, weekKey } from '../src/core/time';
import { execute, press, typedAnswer } from '../src/discord/router';
import { tick } from '../src/market/market';
import { addItem, count } from '../src/shop/inventory';
import { quote } from '../src/shop/shop';
import { approve, found } from '../src/companies/companies';
import { CAREER, eotwCount, settleWeeks, streakBonus } from '../src/work/career';
import { JOB_RULES } from '../src/work/jobs';
import { KIND, TUNING, type WorkState } from '../src/work/shift';
import { setSuggestionPoster } from '../src/commands/suggestions';
import { STREAK } from '../src/commands/daily';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const noon = eastern('2026-11-13T12:00', -5);
const text = (r: ReplyObject | null | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noRush = { next: () => 0.99, int: (a: number) => a, chance: () => false, pick: <T>(l: readonly T[]) => l[0]!, pickWeighted: <T>(l: readonly (readonly [T, number])[]) => l[0]![0], shuffle: <T>(l: readonly T[]) => [...l] } as unknown as Rng;
const lucky = { ...noRush, chance: () => true } as Rng;
const answerOf = (s: WorkState) => (s.task.steps ? s.task.steps.join(' ') : s.task.grade.type === 'near' ? String(Math.round(s.task.grade.value)) : s.task.grade.type === 'exact' ? s.task.grade.value : s.task.grade.values[0]!);

function setup() {
  const db = freshDb();
  tick(db, seededRng(5), noon);
  let now = noon;
  const ctx = (user = A, rng: Rng = seededRng(7)): Ctx => ({ db, config: botConfig(), rng, now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A, rng?: Rng) => execute(find(name)!, ctx(user, rng), args);
  const rich = (user = A) => transfer(db, { from: RESERVE, to: wallet(G, user), cents: polygons(50_000), reason: 'mod.give' });
  const shift = async (rng: Rng = noRush, user = A) => {
    await run('work', {}, user);
    const s = sessions.active<WorkState>(db, KIND, G, user, now)!;
    return typedAnswer(ctx(user, rng), answerOf(s.state))!.reply;
  };
  return { db, ctx, run, rich, shift, later: (ms: number) => { now += ms; }, now: () => now };
}

test('shift streaks: back-to-back days add 2% a day to shift pay', async () => {
  const { run, shift: work, later, ctx } = setup();
  // Read the Room: the payslip is one line, the bonuses are behind Breakdown
  const shift = async (): Promise<ReplyObject> => {
    const r = await work();
    const b = r.buttons?.flat().find((x) => x.label === 'Breakdown');
    return { ...r, content: [r.content, b ? press(ctx(A), b.id).notice : ''].join('\n') };
  };
  await run('balance');
  await run('apply', { ticker: 'BNW' });
  TUNING.kind = 'math';
  assert.doesNotMatch(text(await shift()), /Streak bonus/);
  later(24 * HOUR);
  const day2 = text(await shift());
  assert.match(day2, /2-day shift streak: \+2%/);
  assert.match(day2, /Streak bonus/);
  later(48 * HOUR);   // a day missed
  assert.doesNotMatch(text(await shift()), /shift streak/);
  TUNING.kind = undefined;
  assert.equal(streakBonus(50), CAREER.streak.max);
});

test('stay late: after a right answer, one more task for 1.5x (nothing if wrong)', async () => {
  const { db, run, ctx, shift } = setup();
  await run('balance');
  await run('apply', { ticker: 'BNW' });
  TUNING.kind = 'math';
  const done = await shift({ ...lucky, chance: (p: number) => p === CAREER.late.chance } as Rng);
  const stay = done.buttons!.flat().find((b) => /Stay late/.test(b.label))!;
  assert.ok(stay, 'the offer comes with the payslip');
  const task = press(ctx(), stay.id).followUp!;
  assert.match(text(task), /Staying late/);
  const s = sessions.active<WorkState>(db, KIND, G, A, Date.now() * 0 + noon)!;
  assert.equal(s.state.late, true);
  const paid = typedAnswer(ctx(A, noRush), answerOf(s.state))!.reply;
  assert.match(text(paid), /Late shift at .* complete/);
  const breakdown = paid.buttons!.flat().find((b) => b.label === 'Breakdown')!;
  assert.match(press(ctx(A), breakdown.id).notice!, /Stayed late: 1\.5×/);
  assert.match(press(ctx(B), breakdown.id).notice!, /belongs to another player/);
  assert.ok(!paid.buttons?.flat().some((b) => /Stay late/.test(b.label)), 'no staying late twice');
  TUNING.kind = undefined;
  assert.ok(audit(db).ok);
});

test('Employee of the Week: the most shifts at a company last week wins a bonus', async () => {
  const { db, run } = setup();
  const last = weekKey(noon - 7 * 24 * HOUR);
  await run('balance'); await run('balance', {}, B);
  db.run("INSERT INTO work_week (guild_id, week, ticker, user_id, shifts) VALUES (?, ?, 'NACH', ?, 12), (?, ?, 'NACH', ?, 7), (?, ?, 'BLU', ?, 2)", G, last, A, G, last, B, G, last, B);
  const before = balance(db, wallet(G, A));
  const won = settleWeeks(db, G, noon);
  assert.deepEqual(won.map((w) => [w.ticker, w.user_id]), [['NACH', A]], 'BLU had too few shifts to crown anyone');
  assert.ok(balance(db, wallet(G, A)) > before);
  assert.equal(eotwCount(db, G, A), 1);
  assert.equal(settleWeeks(db, G, noon).length, 0, 'only once');
});

test('rank perks: a promoted De Nacho worker gets 10% off the Work shelf; the hiring board lists player companies', async () => {
  const { db, run, ctx, rich } = setup();
  await run('balance');
  await run('apply', { ticker: 'NACH' });
  const full = quote(db, G, 'coffee', A, noon).each;
  db.run("INSERT INTO careers (guild_id, user_id, ticker, rank) VALUES (?, ?, 'NACH', 1) ON CONFLICT(guild_id, user_id, ticker) DO UPDATE SET rank = 1", G, A);
  const q = quote(db, G, 'coffee', A, noon);
  assert.equal(q.each, Math.floor(full * 0.9));
  assert.ok(q.perk);
  assert.match(text(await run('job')), /Perk:\*\* 10% off the Work shelf/);
  await run('balance', {}, B); rich(B);
  found(db, G, B, 'Bo', 'MEOW', 'Cat Corp', ['RRM', 'NACH', 'BLU', 'BNW', 'BSTG'], noon); approve(db, 'MEOW', noon);
  db.run('UPDATE players SET job = NULL WHERE user_id = ?', A);   // between jobs
  const board = await run('hiring');
  assert.match(text(board), /\*\*Cat Corp\*\* \(MEOW\)/);
  const applyBtn = board.list!.find((x) => /MEOW/.test(x.text))!.button!;
  const applied = press(ctx(), applyBtn.id);
  assert.match(text(applied.followUp) + (applied.notice ?? ''), /Cat Corp/);
  assert.equal(db.get<{ job: string }>('SELECT job FROM players WHERE guild_id = ? AND user_id = ?', G, A)!.job, 'MEOW');
});

test('daily streaks: a bonus that grows, and gifts at 7 days', async () => {
  const { db, run, later } = setup();
  await run('balance');
  for (let d = 1; d <= 7; d++) {
    const r = text(await run('daily'));
    if (d === 1) assert.match(r, /come back tomorrow/);
    if (d === 2) assert.match(r, /streak bonus \*\*\+⬡/);
    if (d === 7) assert.match(r, /Day 7 gift:\*\* 1 × .* Mystery/);
    later(24 * HOUR);
  }
  assert.equal(count(db, G, A, 'mystery'), 1);
  assert.equal(STREAK.max, 0.5);
});

test('forms: an order from the chart, founding a company, a note with a gift, a suggestion', async () => {
  const { db, run, ctx, rich } = setup();
  await run('balance'); rich();
  // the chart's Set order… button
  const chart = await run('chart', { ticker: 'RRM' });
  const form = press(ctx(), chart.buttons!.flat().find((b) => /Set order/.test(b.label))!.id).modal!;
  assert.equal(form.fields.length, 3);
  const c = ctx(); c.form = { kind: 'buy', qty: '2', price: '1' };
  assert.match(text(press(c, form.id).followUp), /Order #\d+ placed/);
  // r!found with nothing typed: a form
  const found = await run('found');
  const ff = press(ctx(), found.buttons!.flat()[0]!.id).modal!;
  const f = ctx(); f.form = { ticker: 'MEOW', name: 'Cat Corp' };
  assert.match(text(press(f, ff.id).followUp), /Founded: Cat Corp \(MEOW\)/);
  // a gift without a note gets an Add a note button; the note goes to their inbox
  await run('balance', {}, B);
  const gift = await run('gift', { player: B, polygons: '10' });
  const nb = press(ctx(), gift.buttons!.flat().find((b) => /Add a note/.test(b.label))!.id).modal!;
  const n = ctx(); n.form = { note: 'Happy birthday!' };
  press(n, nb.id);
  assert.ok(db.get("SELECT 1 FROM inbox WHERE user_id = ? AND body LIKE '%Happy birthday!%'", B));
  // r!suggest: posted to the forum
  db.setMeta(`suggest.forum:${G}`, '123456789012345678');
  const posted: string[] = [];
  setSuggestionPoster((_g, forum, title, body) => posted.push(`${forum} ${title} ${body}`));
  const sg = await run('suggest');
  const sf = press(ctx(), sg.buttons!.flat()[0]!.id).modal!;
  const sc = ctx(); sc.form = { title: 'Friday fishing', idea: 'A tournament every Friday @everyone' };
  assert.match(text(press(sc, sf.id).update), /Suggestion sent/);
  assert.deepEqual(posted, ['123456789012345678 Friday fishing A tournament every Friday']);
});

test('cards: the help sections are a dropdown, the leaderboard has Profile buttons', async () => {
  const { run, ctx } = setup();
  await run('balance'); await run('balance', {}, B);
  const help = await run('help');
  assert.ok(help.buttons!.flat().some((b) => b.options?.length));
  const lb = await run('leaderboard');
  const who = lb.list!.find((x) => x.button)!.button!;
  const peek = press(ctx(), who.id).followUp!;
  assert.equal(peek.ephemeral, true);
  assert.match(text(peek), /Net worth/);
  void JOB_RULES;
});
