import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { DAY } from '../src/core/time';
import { execute, press } from '../src/discord/router';
import { activeLoans } from '../src/loans/loans';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}\n${e.footer?.text ?? ''}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noon = eastern('2026-11-13T12:00', -5);

function setup() {
  const db = freshDb();
  let now = noon;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  return { db, ctx, run, later: (ms: number) => { now += ms; } };
}

test('TODD bails out only the broke, blocks gambling and gifts until repaid', async () => {
  const { db, run } = setup();
  assert.match(text(await run('bailout')), /NOT broke/);
  transfer(db, { from: wallet(G, A), to: RESERVE, cents: polygons(450), reason: 'mod.take' });
  assert.match(text(await run('bailout')), /\+⬡500\.00[\s\S]*owe TODD \*\*⬡600\.00/);
  assert.match(text(await run('bailout')), /STILL owe me ⬡600\.00/);
  assert.match(text(await run('coinflip', { bet: '10' })), /With MY money/);
  assert.match(text(await run('gift', { player: B, polygons: '10' })), /Pay me back first/);
  const bal = text(await run('balance'));
  assert.match(bal, /What you owe[\s\S]*Owed to TODD: \*\*−⬡600\.00/, 'balance shows the debt');
  assert.match(bal, /Net worth: −⬡[\s\S]*In debt: you owe \*\*⬡600\.00\*\*[\s\S]*`r!repay` pays TODD back/, 'and explains the net worth');
  assert.match(text(await run('balance', { player: A }, B)), /What they owe[\s\S]*In debt: they owe/, 'someone else\'s balance says "they"');
  assert.match(text(await run('repay', { polygons: '200' })), /Still owed to TODD: \*\*⬡400\.00/);
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(400), reason: 'mod.give' });
  assert.match(text(await run('repay', { polygons: 'all' })), /PAID IN FULL/);
  assert.match(text(await run('coinflip', { bet: '10' })), /Coinflip/);
  assert.ok(audit(db).ok);
});

test('player loans: request, accept, interest, overdue garnishing, payback', async () => {
  const { db, run, ctx, later } = setup();
  await run('balance', {}, B);
  const req = await run('loan', { lender: B, polygons: '200', rate: '10' });
  assert.match(text(req), /asks to borrow \*\*⬡200\.00\*\* at \*\*10%/);
  assert.match(press(ctx(A), sessions.buttonId(req.session!, 'yes')).notice!, /Only the player asked/);
  assert.match(text(press(ctx(B), sessions.buttonId(req.session!, 'yes')).update), /Loan issued/);
  assert.equal(balance(db, wallet(G, A)), polygons(700));
  assert.equal(balance(db, wallet(G, B)), polygons(300));

  later(2 * DAY);
  assert.match(text(await run('loans')), /⬡242\.00\*\* at 10%/, '200 x 1.1 x 1.1');
  later(6 * DAY); // overdue: interest stopped at 7 days
  const owedAtDue = Math.round(20000 * 1.1 ** 7);
  assert.equal(activeLoans(db, G, { borrower: A }, noon + 8 * DAY)[0]!.owed, owedAtDue);

  const before = balance(db, wallet(G, B));
  const daily = await run('daily');
  assert.match(text(daily), /⬡125\.00 of that went to <@222222222222222222> for an overdue loan/);
  assert.equal(balance(db, wallet(G, B)) - before, polygons(125));
  assert.match(text(await run('gift', { player: B, polygons: '10' })), /overdue loan/);
  assert.match(text(await run('payback', { lender: B, polygons: 'all' })), /repaid in full|Still owed/);
  assert.ok(audit(db).ok);
});

test('declining and forgiving', async () => {
  const { run, ctx } = setup();
  await run('balance', {}, B);
  const req = await run('loan', { lender: B, polygons: '50' });
  assert.match(text(press(ctx(B), sessions.buttonId(req.session!, 'no')).update), /declined/);
  const req2 = await run('loan', { lender: B, polygons: '50' });
  press(ctx(B), sessions.buttonId(req2.session!, 'yes'));
  assert.match(text(await run('forgive', { borrower: A }, B)), /no longer owes you ⬡50\.00/);
  assert.match(text(await run('loans')), /You owe\*\*\nNothing/);
});

test('asking the bot itself for a loan is an instant no', async () => {
  const db = freshDb();
  const BOT = '999999999999999999';
  const ctx: Ctx = { db, config: botConfig(), rng: seededRng(1), now: Date.now(), guildId: G, channelId: 'c', user: { id: A, name: 'Nacho' }, isOwner: false, isMod: false, notes: [], botId: BOT };
  await execute(find('balance')!, ctx, {});
  const r = await execute(find('loan')!, ctx, { lender: BOT, polygons: '10000', rate: '0' });
  const text = [r.content ?? '', ...(r.embeds ?? []).map((e) => e.description ?? '')].join('\n');
  assert.match(text, /The house doesn't lend[\s\S]*bailout/);
  assert.equal(r.buttons, undefined, 'no Accept button that nobody can press');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM sessions')!.n, 0);
});

test('collections: 3 days past due, the lender takes it from what the borrower owns (never buildings)', async () => {
  const { addItem, count } = await import('../src/shop/inventory.js');
  const { loanNotices } = await import('../src/discord/background.js');
  const { db, run, ctx, later } = setup();
  await run('balance', {}, B);
  const req = await run('loan', { lender: B, polygons: '400', rate: '0' });
  press(ctx(B), sessions.buttonId(req.session!, 'yes'));
  // A spends it all on coffee and stops playing
  transfer(db, { from: wallet(G, A), to: RESERVE, cents: balance(db, wallet(G, A)), reason: 'mod.take' });
  addItem(db, G, A, 'coffee', 20);
  assert.match(text(await run('collect', { borrower: A }, B)), /isn't due until/);
  later(7 * DAY + 1);
  assert.deepEqual(loanNotices(db, noon + 7 * DAY + 1).map((n) => [n.userId, n.title]), [[A, 'Your loan is overdue']]);
  assert.match(text(await run('collect', { borrower: A }, B)), /half of what they earn already goes to you/);
  later(3 * DAY);
  assert.deepEqual(loanNotices(db, noon + 10 * DAY + 1).map((n) => n.title), ['You can collect', 'Your lender can collect']);
  assert.equal(loanNotices(db, noon + 10 * DAY + 2).length, 0, 'each notice once');
  const b0 = balance(db, wallet(G, B));
  const out = text(await run('collect', { borrower: A }, B));
  assert.match(out, /Collected[\s\S]*Coffee[\s\S]*You get \*\*⬡400\.00\*\*[\s\S]*paid in full/);
  assert.equal(balance(db, wallet(G, B)) - b0, polygons(400), 'the lender gets exactly what they were owed');
  assert.equal(count(db, G, A, 'coffee'), 9, '11 coffees at ⬡40 covered ⬡400 and the ⬡40 fee');
  assert.equal(activeLoans(db, G, { borrower: A }).length, 0);
  assert.ok(audit(db).ok);
});

test('collections with nothing to take', async () => {
  const { db, run, ctx, later } = setup();
  await run('balance', {}, B);
  const req = await run('loan', { lender: B, polygons: '400', rate: '0' });
  press(ctx(B), sessions.buttonId(req.session!, 'yes'));
  transfer(db, { from: wallet(G, A), to: RESERVE, cents: balance(db, wallet(G, A)), reason: 'mod.take' });
  later(10 * DAY + 1);
  assert.match(text(await run('collect', { borrower: A }, B)), /Nothing to collect[\s\S]*still owe you \*\*⬡400\.00/);
});
