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
