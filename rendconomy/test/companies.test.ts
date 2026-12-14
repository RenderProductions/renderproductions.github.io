import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, escrow, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY } from '../src/core/time';
import { execute } from '../src/discord/router';
import { tick } from '../src/market/market';
import { bidOn, companiesTick, die, getCompany, treasury, treasuryId, holding, worthOf } from '../src/companies/companies';
import { siteFiles } from '../src/site/publish';
import { payFor } from '../src/work/shift';
import { JOB_RULES, RANK_PAY } from '../src/work/jobs';

const G = 'g1', A = '111111111111111111', B = '222222222222222222', OWNER = '999999999999999999';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noon = eastern('2026-11-13T12:00', -5);

function setup() {
  const db = freshDb();
  tick(db, seededRng(2), noon);
  let now = noon;
  const ctx = (user = A, owner = false): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: owner, isMod: owner, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A, owner = false) => execute(find(name)!, ctx(user, owner), args);
  const fund = (u: string, p: number) => transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' });
  return { db, ctx, run, fund, later: (ms: number) => { now += ms; }, now: () => now };
}

test('found, approve or reject, invest, upgrade, go public, trade shares, salary', async () => {
  const { db, run, fund } = setup();
  await run('balance'); await run('balance', {}, B);
  fund(A, 50_000); fund(B, 20_000);
  assert.match(text(await run('found', { ticker: 'RRM', name: 'Nope' })), /already a listed company/);
  assert.match(text(await run('found', { ticker: 'MEOW', name: 'Cat Corp' })), /Founded: Cat Corp \(MEOW\)/);
  assert.match(text(await run('approve', { ticker: 'MEOW' }, B)), /restricted to the bot owner/);
  assert.match(text(await run('upgrade')), /costs ⬡5,000\.00 from the treasury/, 'Read the Room: a clean name opens at once');
  await run('invest', { amount: '20000' });
  assert.match(text(await run('upgrade')), /now a Small Business/);
  assert.match(text(await run('upgrade')), /now a Firm/);
  assert.match(text(await run('chart', { ticker: 'MEOW' })), /private company/);
  assert.match(text(await run('ipo')), /Cat Corp is public[\s\S]*Opening price/);
  assert.match(text(await run('chart', { ticker: 'MEOW' })), /Cat Corp \(MEOW\)[\s\S]*24h high[\s\S]*really worth/);
  assert.match(text(await run('buy', { ticker: 'MEOW', shares: '10' })), /cannot own shares of your own company/);
  const before = treasury(db, getCompany(db, 'MEOW')!);
  assert.match(text(await run('buy', { ticker: 'MEOW', shares: '10' }, B)), /Bought 10 MEOW/);
  assert.ok(treasury(db, getCompany(db, 'MEOW')!) > before, 'IPO shares fund the treasury');
  assert.match(text(await run('balance', {}, B)), /Player company shares[\s\S]*\*\*MEOW\*\* · 10 × ⬡[\d,.]+ = ⬡/, 'each player company has its own line on /bal');
  assert.match(text(await run('sell', { ticker: 'MEOW', shares: '10' }, B)), /Sold 10 MEOW/);
  assert.match(text(await run('salary', { amount: 'max' })), /Salary paid/);
  assert.match(text(await run('salary', { amount: '1' })), /once a day/);
  assert.match(text(await run('exchange')), /MEOW\*\* · Cat Corp · Firm/);
  const pc = JSON.parse(siteFiles(db)['player-companies.json']!);
  assert.equal(pc.companies[0].ticker, 'MEOW');
  assert.ok(audit(db).ok);
});

test('rejection refunds; a private company that misses upkeep 7 days closes, with warnings on day 1 and day 5', async () => {
  const { db, run, fund, now } = setup();
  await run('balance'); fund(A, 3000);
  await run('found', { ticker: 'BAD', name: 'Bad Name' });
  const before = balance(db, wallet(G, A));
  assert.match(text(await run('reject', { ticker: 'BAD', reason: 'name' }, OWNER, true)), /refunded/);
  assert.equal(balance(db, wallet(G, A)) - before, polygons(2500));
  await run('found', { ticker: 'POOR', name: 'Poor Co' });
  await run('approve', { ticker: 'POOR' }, OWNER, true);
  transfer(db, { from: treasuryId('POOR'), to: RESERVE, cents: treasury(db, getCompany(db, 'POOR')!), reason: 'test' });
  companiesTick(db, now() + 3 * DAY + 1000, () => 0.5);
  assert.equal(getCompany(db, 'POOR')!.status, 'private', 'still open after 3 missed days');
  const warned = () => db.all<{ body: string }>('SELECT body FROM inbox WHERE user_id = ? AND title = ?', A, 'POOR upkeep').map((r) => r.body);
  assert.equal(warned().length, 1);
  assert.match(warned()[0]!, /missed its upkeep today.*closes after 7 missed days/);
  companiesTick(db, now() + 5 * DAY + 1000, () => 0.5);
  assert.match(warned()[1]!, /missed its upkeep 5 days in a row/);
  companiesTick(db, now() + 7 * DAY + 1000, () => 0.5);
  assert.equal(getCompany(db, 'POOR')!.status, 'dead');
  assert.ok(audit(db).ok);
});

test('jobs at player companies earn for the treasury', async () => {
  const { db, run, fund } = setup();
  await run('balance'); await run('balance', {}, B); fund(A, 3000);
  await run('found', { ticker: 'JOBS', name: 'Job Co' });
  await run('approve', { ticker: 'JOBS' }, OWNER, true);
  assert.match(text(await run('apply', { ticker: 'JOBS' }, B)), /Hired: Job Co/);
  const before = treasury(db, getCompany(db, 'JOBS')!);
  const { typedAnswer } = await import('../src/discord/router.js');
  await run('work', {}, B);
  const s = (await import('../src/core/sessions.js')).active<{ task: { grade: { type: string; value?: string; values?: string[] }; steps?: string[] } }>(db, 'work', G, B, noon)!;
  const g = s.state.task.grade;
  typedAnswer({ db, config: botConfig(), rng: seededRng(9), now: noon + 1000, guildId: G, channelId: 'c', user: { id: B, name: B }, isOwner: false, isMod: false, notes: [] },
    s.state.task.steps ? s.state.task.steps.join(' ') : g.type === 'exact' ? g.value! : g.type === 'oneOf' ? g.values![0]! : '0');
  assert.ok(treasury(db, getCompany(db, 'JOBS')!) > before, 'the shift added revenue');
});

test('takeover: a controlling stake bids; with no defense it completes', async () => {
  const { db, run, fund, now } = setup();
  await run('balance'); await run('balance', {}, B); fund(A, 50_000); fund(B, 200_000);
  await run('found', { ticker: 'PREY', name: 'Prey Inc' });
  await run('approve', { ticker: 'PREY' }, OWNER, true);
  await run('invest', { amount: '20000' }); await run('upgrade'); await run('upgrade'); await run('ipo');
  assert.match(text(await run('takeover', { action: 'bid PREY' }, B)), /needs 200 of the 400/);
  for (let i = 0; i < 10; i++) await run('buy', { ticker: 'PREY', shares: '20' }, B);
  assert.equal(holding(db, G, B, 'PREY'), 200);
  assert.match(text(await run('takeover', { action: 'bid PREY' }, B)), /Takeover bid: Prey Inc/);
  companiesTick(db, now() + DAY + 1000, () => 0.5);
  assert.equal(getCompany(db, 'PREY')!.owner_id, B);
  assert.ok(audit(db).ok);
});

test('takeover: a poison pill costs the bidder a break fee and shields the company for a week', async () => {
  const { db, run, fund, later } = setup();
  await run('balance'); await run('balance', {}, B); fund(A, 50_000); fund(B, 200_000);
  await run('found', { ticker: 'PREY', name: 'Prey Inc' });
  await run('approve', { ticker: 'PREY' }, OWNER, true);
  await run('invest', { amount: '20000' }); await run('upgrade'); await run('upgrade'); await run('ipo');
  for (let i = 0; i < 10; i++) await run('buy', { ticker: 'PREY', shares: '20' }, B);
  const bidder0 = balance(db, wallet(G, B));
  await run('takeover', { action: 'bid PREY' }, B);
  const premium = bidder0 - balance(db, wallet(G, B));
  assert.ok(premium > 0);
  const owner0 = balance(db, wallet(G, A));
  const d = text(await run('takeover', { action: 'defend' }));
  assert.match(d, /Takeover defeated[\s\S]*break fee[\s\S]*can't be bid on again until/);
  const fee = Math.round(premium * 0.2);
  assert.equal(bidder0 - balance(db, wallet(G, B)), fee, 'the bidder loses the break fee');
  const pill = Math.round(worthOf(db, getCompany(db, 'PREY')!) * 0.1);
  assert.ok(Math.abs(balance(db, wallet(G, A)) - owner0 - (fee - pill)) <= pill, 'the owner paid the pill and got the fee');
  // spamming: the next bid bounces off the shield
  assert.match(text(await run('takeover', { action: 'bid PREY' }, B)), /fought off a takeover recently/);
  assert.match(text(await run('company', { ticker: 'PREY' })), /Shielded from takeovers until/);
  assert.equal(bidOn(db, 'PREY'), null);
  // a week later the shield is down
  later(7 * DAY + 1000);
  assert.match(text(await run('takeover', { action: 'bid PREY' }, B)), /Takeover bid: Prey Inc/);
  assert.ok(audit(db).ok);
});

test('the one-time REND fix: removes the bid, refunds the bidder in full, shields it, and runs once', async () => {
  const { db, run, fund, now } = setup();
  const { runFixes } = await import('../src/fixes.js');
  const { shieldedUntil } = await import('../src/companies/companies.js');
  await run('balance'); await run('balance', {}, B); fund(A, 50_000); fund(B, 200_000);
  await run('found', { ticker: 'REND', name: 'Render Co' });
  await run('approve', { ticker: 'REND' }, OWNER, true);
  await run('invest', { amount: '20000' }); await run('upgrade'); await run('upgrade'); await run('ipo');
  for (let i = 0; i < 10; i++) await run('buy', { ticker: 'REND', shares: '20' }, B);
  const before = balance(db, wallet(G, B));
  await run('takeover', { action: 'bid REND' }, B);
  assert.ok(bidOn(db, 'REND'));
  const out = runFixes(db, now());
  assert.equal(out.length, 9, 'the REND fix, the IPO prices, the fish bag, the sprinkler refund, the plow, the chat texts, the founding players, the shift reminders and the treasuries');
  assert.match(out[0]!, /REND|rend-takeover.*removed the bid/);
  assert.equal(bidOn(db, 'REND'), null);
  assert.equal(balance(db, wallet(G, B)), before, 'refunded in full');
  assert.equal(shieldedUntil(db, 'REND', now()), now() + 7 * DAY);
  assert.equal(getCompany(db, 'REND')!.owner_id, A);
  assert.deepEqual(runFixes(db, now()), [], 'runs once');
  assert.match(text(await run('takeover', { action: 'bid REND' }, B)), /fought off a takeover recently/);
  assert.ok(audit(db).ok);
});

test('the one-time REND fix does nothing harmful when there is no REND', async () => {
  const { db } = setup();
  const { runFixes } = await import('../src/fixes.js');
  assert.match(runFixes(db)[0]!, /no company REND/);
});

test('Refined Everything!: close your company, or sell it to another player', async () => {
  const { db, run, fund, later } = setup();
  await run('balance'); await run('balance', {}, B);
  fund(A, 60_000); fund(B, 60_000);
  await run('found', { ticker: 'MEOW', name: 'Marquez Cats' });   // flagged by the name check, so it waits
  assert.match(text(await run('closecompany', { confirm: 'confirm' })), /waiting for approval/);
  await run('approve', { ticker: 'MEOW' }, OWNER, true);
  await run('invest', { amount: '7500' });   // 10,000 in the treasury
  assert.match(text(await run('closecompany')), /You get \*\*⬡9,000(\.00)?\*\*[\s\S]*can't be undone/);
  assert.equal(getCompany(db, 'MEOW')!.status, 'private', 'the preview changes nothing');

  // sell it to B instead
  assert.match(text(await run('sellcompany', { action: `<@${B}> 5000` })), /for sale/);
  assert.match(text(await run('sellcompany', { action: 'accept' })), /Nobody has offered/);
  const a0 = balance(db, wallet(G, A));
  assert.match(text(await run('sellcompany', { action: 'accept' }, B)), /Marquez Cats is yours/);
  assert.equal(getCompany(db, 'MEOW')!.owner_id, B);
  assert.equal(balance(db, wallet(G, A)) - a0, polygons(5000));
  assert.match(text(await run('closecompany')), /do not run a company/);

  // B closes it: 90% of the treasury, and no new company for a week
  const b0 = balance(db, wallet(G, B));
  assert.match(text(await run('closecompany', { confirm: 'confirm' }, B)), /is closed/);
  assert.equal(balance(db, wallet(G, B)) - b0, polygons(9000));
  assert.equal(getCompany(db, 'MEOW')!.status, 'dead');
  assert.match(text(await run('found', { ticker: 'WOOF', name: 'Dog Corp' }, B)), /closed a company recently/);
  later(8 * DAY);
  assert.match(text(await run('found', { ticker: 'WOOF', name: 'Dog Corp' }, B)), /Founded/);
  assert.ok(audit(db).ok);
});

test('closing a public company buys out its shareholders first', async () => {
  const { db, run, fund } = setup();
  await run('balance'); await run('balance', {}, B);
  fund(A, 60_000); fund(B, 20_000);
  await run('found', { ticker: 'MEOW', name: 'Cat Corp' });
  await run('approve', { ticker: 'MEOW' }, OWNER, true);
  await run('invest', { amount: '20000' });
  await run('upgrade'); await run('upgrade'); await run('ipo');
  await run('buy', { ticker: 'MEOW', shares: '10' }, B);
  const price = Math.round(getCompany(db, 'MEOW')!.price * 100);
  const b0 = balance(db, wallet(G, B));
  assert.match(text(await run('closecompany')), /1 shareholder get bought out/);
  await run('closecompany', { confirm: 'confirm' });
  assert.equal(balance(db, wallet(G, B)) - b0, price * 10, 'B is paid the share price for every share');
  assert.equal(holding(db, G, B, 'MEOW'), 0);
  assert.ok(audit(db).ok);
});

test('a company that dies with a takeover bid on it gives the bidder their premium back', async () => {
  const { db, run, fund, now } = setup();
  await run('balance'); await run('balance', {}, B); fund(A, 50_000); fund(B, 200_000);
  await run('found', { ticker: 'PREY', name: 'Prey Inc' });
  await run('approve', { ticker: 'PREY' }, OWNER, true);
  await run('invest', { amount: '20000' }); await run('upgrade'); await run('upgrade'); await run('ipo');
  for (let i = 0; i < 10; i++) await run('buy', { ticker: 'PREY', shares: '20' }, B);
  await run('takeover', { action: 'bid PREY' }, B);
  const premium = bidOn(db, 'PREY')!.premium;
  const b0 = balance(db, wallet(G, B));
  die(db, getCompany(db, 'PREY')!, 'Share price hit 0', now());
  assert.equal(balance(db, wallet(G, B)) - b0, premium);
  assert.equal(balance(db, escrow(G, B)), 0);
  assert.ok(audit(db).ok);
});

test('player-company pay follows its share price once public, between 0.25x and 3x', async () => {
  const { db, run, fund } = setup();
  await run('balance'); fund(A, 60_000);
  await run('found', { ticker: 'MEOW', name: 'Cat Corp' });
  await run('approve', { ticker: 'MEOW' }, OWNER, true);
  await run('invest', { amount: '20000' }); await run('upgrade'); await run('upgrade');
  const base = Math.round(JOB_RULES.basePay * RANK_PAY[0] * 1.2);
  assert.equal(payFor(db, 'MEOW', 0), base, 'private: level only');
  await run('ipo');
  const ipo = getCompany(db, 'MEOW')!.price;
  assert.equal(payFor(db, 'MEOW', 0), base, 'at the IPO price, the same');
  db.run('UPDATE companies SET price = ? WHERE ticker = ?', ipo * 2, 'MEOW');
  assert.equal(payFor(db, 'MEOW', 0), Math.round(base * 2));
  db.run('UPDATE companies SET price = ? WHERE ticker = ?', ipo * 50, 'MEOW');
  assert.equal(payFor(db, 'MEOW', 0), Math.round(base * 3), 'capped at 3x');
  db.run('UPDATE companies SET price = ? WHERE ticker = ?', ipo / 100, 'MEOW');
  assert.equal(payFor(db, 'MEOW', 0), Math.round(base * 0.25), 'never below a quarter');
});
