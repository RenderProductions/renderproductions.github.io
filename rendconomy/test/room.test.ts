// Read the Room (December 2026): short payslips, the Bank explained, the Job Board, the Tour, Next Goal, the
// Catch-Up and Out of Office.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { BANK_MOODS, MOODS, clearBankCache, lendToCompany, moodChange, moodEffects, moodFooter, moodNews } from '../src/core/bank';
import { RESERVE, audit, balance, transfer, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng, type Rng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { DAY, HOUR } from '../src/core/time';
import { execute, press, typedAnswer } from '../src/discord/router';
import { tick } from '../src/market/market';
import { KIND, TUNING, type WorkState } from '../src/work/shift';
import { markStep } from '../src/room/tour';
import { setProgress } from '../src/achievements/achievements';
import { addInbox } from '../src/social/inbox';
import { petOf } from '../src/social/pets';

export const G = 'g1', A = '111111111111111111', B = '222222222222222222';
export const noon = eastern('2026-12-15T12:00', -5);
export const text = (r: ReplyObject | null | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noRush = { next: () => 0.99, int: (a: number) => a, chance: () => false, pick: <T>(l: readonly T[]) => l[0]!, pickWeighted: <T>(l: readonly (readonly [T, number])[]) => l[0]![0], shuffle: <T>(l: readonly T[]) => [...l] } as unknown as Rng;
const answerOf = (s: WorkState) => (s.task.steps ? s.task.steps.join(' ') : s.task.grade.type === 'near' ? String(Math.round(s.task.grade.value)) : s.task.grade.type === 'exact' ? s.task.grade.value : s.task.grade.values[0]!);
const buttonOf = (r: ReplyObject | undefined, label: RegExp) => r?.buttons?.flat().find((b) => label.test(b.label));

export function setup(start = noon) {
  const db = freshDb();
  tick(db, seededRng(5), start);
  let now = start;
  const ctx = (user = A, rng: Rng = seededRng(7)): Ctx => ({ db, config: botConfig(), rng, now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A, rng?: Rng) => execute(find(name)!, ctx(user, rng), args);
  const shift = async (user = A) => {
    await run('work', {}, user);
    const s = sessions.active<WorkState>(db, KIND, G, user, now)!;
    return typedAnswer(ctx(user, noRush), answerOf(s.state))!.reply;
  };
  return { db, ctx, run, shift, later: (ms: number) => { now += ms; }, now: () => now };
}

test('short payslips: one line and a Breakdown button only the worker can open; Full is one setting away', async () => {
  const { db, ctx, run, shift, later } = setup();
  await run('balance');
  await run('apply', { ticker: 'BNW' });
  TUNING.kind = 'math';
  const slip = await shift();
  assert.match(text(slip), /Shift at .+ complete: \*\*⬡[\d,.]+\*\* paid/);
  assert.match(text(slip), /Balance: ⬡/);
  assert.doesNotMatch(text(slip), /```diff/, 'no diff block');
  const b = buttonOf(slip, /Breakdown/)!;
  assert.match(press(ctx(A), b.id).notice!, /Shift pay[\s\S]*Total|Shift pay/);
  assert.match(press(ctx(B), b.id).notice!, /belongs to another player/);
  assert.match(text(await run('profile', { action: 'payslips full' })), /Payslips set to \*\*Full\*\*/);
  later(25 * HOUR);
  const full = await shift();
  assert.match(text(full), /```diff[\s\S]*Shift pay/);
  assert.ok(!buttonOf(full, /Breakdown/), 'no button when the full slip is already showing');
  assert.match(text(await run('profile', { action: 'payslips' })), /Your payslips are \*\*full\*\*/);
  TUNING.kind = undefined;
  assert.ok(audit(db).ok);
});

test('the Bank explained: r!bank says what the mood changes, footers say when it touched a payout, and changes are news', async () => {
  BANK_MOODS.on = true;
  try {
    const { db, run } = setup();
    await run('balance');
    // steady: nothing changes
    transfer(db, { from: RESERVE, to: wallet(G, A), cents: Math.round(balance(db, RESERVE) * 0.75), reason: 'mod.give' });
    clearBankCache(db);
    assert.equal(moodFooter(db, noon, 'pay'), null);
    assert.match(text(await run('bank')), /What the mood is changing[\s\S]*Nothing right now/);
    assert.equal(moodChange(db, noon), null, 'the first check only remembers');
    // a crisis: everything changes, and it's news
    transfer(db, { from: RESERVE, to: wallet(G, A), cents: Math.round(balance(db, RESERVE) * 0.9), reason: 'mod.give' });
    clearBankCache(db);
    const bank = text(await run('bank'));
    assert.match(bank, /Payouts are 5% lower/);
    assert.match(bank, /Marquez's prices are up 20%/);
    assert.match(bank, /TODD charges 40% on a bailout \(20% normally\)/);
    assert.equal(moodFooter(db, noon, 'pay'), '🔴 The Bank is Crisis: payouts are 5% lower today.');
    assert.match(moodFooter(db, noon, 'savings')!, /savings pay 50% more interest/);
    const ch = moodChange(db, noon)!;
    assert.deepEqual(ch, { from: 'steady', to: 'crisis' });
    assert.match(moodNews(ch), /now Crisis[\s\S]*was Steady[\s\S]*TODD charges 40%/);
    assert.equal(moodChange(db, noon), null, 'news once');
    assert.equal(moodEffects(MOODS.steady).length, 0);
    assert.match(text(await run('savings')), /savings pay 50% more interest today/);
    // a company in debt shows it
    lendToCompany(db, 'NACH', polygons(1_000), noon);
  } finally { BANK_MOODS.on = false; }
});

test('the Job Board: errands, odd jobs, a gig and begging on one card; the old commands are its helpers', async () => {
  const { run } = setup();
  const r = await run('board');
  const t = text(r);
  assert.match(t, /📋 Job Board/);
  assert.match(t, /Errands:\*\* 0 of 3 done\. Finish all three for \*\*⬡200\.00\*\*/);
  assert.match(t, /Odd jobs:\*\* 10 of 10 left today/);
  assert.match(t, /Gig:\*\* ready now/);
  assert.match(t, /Beg:\*\* ready now/);
  assert.match(t, /A steady job pays more/);
  assert.deepEqual(r.buttons!.flat().map((b) => b.label), ['Odd job', 'Gig', 'Beg', 'Errands']);
  assert.equal(find('board')!.helpers!.gig, 'gig');
  for (const c of ['gig', 'errands', 'oddjob', 'beg']) assert.equal(find(c)!.helperOf, 'board');
  // pressing Gig starts a gig; the board then shows the cooldown
  const { db, ctx } = setup();
  const b = await execute(find('board')!, ctx(), {});
  const gig = press(ctx(), b.buttons!.flat().find((x) => x.label === 'Gig')!.id);
  assert.match(JSON.stringify(gig), /Gig/);
  assert.match(text(await execute(find('board')!, ctx(), {})), /Gig:\*\* next one <t:/);
  assert.ok(audit(db).ok);
});

test('the Tour: seven steps from game events; new players earn, held until the account is 7 days old', async () => {
  const { db, run, later } = setup();
  db.setMeta('room.since', String(noon - DAY));
  const first = text(await run('daily'));
  assert.match(first, /Tour step 1 of 7 done: Claim your daily\.\*\* \*\*⬡100\.00\*\* added to your Tour reward, paid once your account here is 7 days old\. The next step is to work one shift/);
  const tour = text(await run('start'));
  assert.match(tour, /1 of 7 done/);
  assert.match(tour, /Step 2 of 7: Work one shift\.\*\* Apply at a company with `r!apply RRM` \(or NACH, BLU, BNW, BSTG\), then use `r!work`\. Pay follows the company's share price\./);
  assert.match(tour, /~~Step 1: Claim your daily~~/);
  assert.match(tour, /⬡100\.00 is held for you/);
  assert.match(tour, /Step 5: Buy anything from Marquez/);
  // a week later the held reward is paid on the next command
  later(8 * DAY);
  const before = balance(db, wallet(G, A));
  assert.match(text(await run('inventory')), /Your Tour reward is paid: ⬡100\.00/);
  assert.equal(balance(db, wallet(G, A)) - before, polygons(100));
  // the rest of the steps, then Learned the Ropes and the finishing bonus (the account is old enough now)
  for (const s of ['shift', 'share', 'fish', 'shop', 'errands']) markStep(db, G, A, s, noon + 8 * DAY);
  const b2 = balance(db, wallet(G, A));
  markStep(db, G, A, 'goal', noon + 8 * DAY);
  assert.ok(db.get('SELECT 1 FROM achievements WHERE user_id = ? AND id = ?', A, 'learned_the_ropes'));
  assert.ok(balance(db, wallet(G, A)) - b2 >= polygons(100 + 300));
  assert.match(text(await run('start')), /All 7 steps are done/);
  assert.ok(audit(db).ok);
});

test('the Tour for players who were here first: no Polygons, earlier steps counted, and no reminder line', async () => {
  const { db, run, later } = setup();
  await run('daily');                              // joined before the Tour opened
  db.setMeta('room.since', String(noon + HOUR));
  later(2 * HOUR);
  const tour = text(await run('start'));
  assert.match(tour, /1 of 7 done/, 'the daily they already claimed counts');
  assert.match(tour, /for players who joined this server after it opened/);
  assert.doesNotMatch(text(await run('balance')), /New here\?/);
  // a new player gets the reminder line once a day, until they hide it
  const r = text(await run('balance', {}, B));
  assert.match(r, /New here\? The Tour shows you around in 7 steps/);
  assert.doesNotMatch(text(await run('balance', {}, B)), /New here\?/, 'once a day');
  await run('start', { action: 'hide' }, B);
  later(DAY);
  assert.doesNotMatch(text(await run('balance', {}, B)), /New here\?/, 'hidden');
});

test('Next Goal: the three closest achievements from the counters; a pinned one shows on r!bal and r!profile', async () => {
  const { db, run } = setup();
  await run('balance');
  setProgress(db, A, 'fish_caught', 150); setProgress(db, A, 'gigs', 5);
  const g = text(await run('goal'));
  assert.match(g, /\*\*1\. Plenty of Fish in the Sea:\*\* Catch 200 fish\. \*150 of 200\*/);
  assert.match(g, /\*\*2\. Gig Economy/);
  assert.match(text(await run('goal', { action: 'pin 1' })), /Next goal pinned: Plenty of Fish in the Sea/);
  const bal = await run('balance');
  assert.equal(bal.embeds![0]!.footer?.text, '🏆 Next goal: Plenty of Fish in the Sea. Catch 200 fish. (150 of 200)');
  assert.match(text(await run('profile')), /Next goal:\*\* Plenty of Fish in the Sea\. Catch 200 fish\. \*150 of 200\*/);
  assert.match(text(await run('goal', { action: 'pin impeached' })).toString(), /can't be pinned|Secret|already|unknown/i);
});

test('the Catch-Up: the first command after a day away opens with one card on what happened', async () => {
  const { db, run, later, ctx } = setup();
  await run('balance');
  later(2 * HOUR);
  assert.doesNotMatch(text(await run('balance')), /While you were away/, 'not after two hours');
  later(2 * DAY);
  addInbox(db, A, G, 'Order filled', 'Bought 3 NACH.', noon + DAY);
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(40), reason: 'dividends', guildId: G, now: noon + DAY });
  const r = await run('balance');
  assert.equal(r.embeds![0]!.title, '📰 While you were away');
  assert.match(r.embeds![0]!.description!, /Came in while you were away:\*\* dividends ⬡40\.00/);
  assert.match(r.embeds![0]!.description!, /1 new note in your inbox:\*\* Order filled/);
  assert.match(r.embeds![1]!.title!, /Balance/, 'the command\'s own reply follows');
  assert.doesNotMatch(text(await run('balance')), /While you were away/, 'once');
  assert.match(text(await execute(find('catchup')!, ctx(), {})), /Order filled/);
});

test('Out of Office: earned by playing, pauses the pet and carries streaks, ends early on an earning command', async () => {
  const { db, run, later, now } = setup();
  await run('daily');
  assert.match(text(await run('away', { days: '5' })), /no away days banked yet\. You earn 1 for every 7 days you play here \(6 more to go\)/);
  for (let d = 1; d <= 14; d++) db.run('INSERT OR IGNORE INTO activity (guild_id, user_id, day) VALUES (?, ?, ?)', G, A, `2026-11-${String(d).padStart(2, '0')}`);
  assert.match(text(await run('away')), /\*\*2 away days\*\* banked/);
  for (let d = 15; d <= 30; d++) db.run('INSERT OR IGNORE INTO activity (guild_id, user_id, day) VALUES (?, ?, ?)', G, A, `2026-11-${String(d).padStart(2, '0')}`);
  assert.match(text(await run('away')), /\*\*4 away days\*\* banked/);
  db.run('UPDATE room SET away_banked = 10 WHERE guild_id = ? AND user_id = ?', G, A);
  db.run('INSERT INTO pets (guild_id, user_id, kind, name, xp, level, full, mood, at, petted_at, played_at, adopted_at) VALUES (?, ?, ?, ?, 0, 1, 90, 90, ?, 0, 0, ?)', G, A, 'dog', 'Rex', now(), now());
  assert.ok(text(await run('away', { days: '5' })).includes('Out of Office is set for 5 days, until Sunday, December 20. Your pet, your streaks, your company\'s upkeep count and your buildings\' condition are paused. Loans, rent and the market continue.'));
  later(5 * DAY + HOUR);
  const pet = petOf(db, G, A, now())!;
  assert.ok(pet.full > 85, `the pet waited (${pet.full})`);
  const back = text(await run('daily'));
  assert.match(back, /Out of Office ended on Sunday, December 20/);
  assert.match(back, /Streak: \*\*2 days/, 'the daily streak carried over the week away');
  // another player comes back early: unused whole days go back in the bank
  await run('balance', {}, B);
  db.run('UPDATE room SET away_banked = 5 WHERE guild_id = ? AND user_id = ?', G, B);
  await run('away', { days: '5' }, B);
  later(DAY + HOUR);
  const early = text(await run('daily', {}, B));
  assert.match(early, /Out of Office has ended\*\*, because `r!daily` earns\. 3 unused days went back in your bank/);
  assert.match(text(await run('away', { days: '2' }, B)), /once every 30 days/);
  assert.ok(audit(db).ok);
});
