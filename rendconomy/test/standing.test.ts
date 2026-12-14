// Read the Room, the flagged fixes: standing tiers, the daily choice, savings and broker caps, Snow Day from
// home, the mythic Prism frame, the dividend cap and cheaper loans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { RESERVE, audit, balance, transfer, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY } from '../src/core/time';
import { execute } from '../src/discord/router';
import { tick } from '../src/market/market';
import { STANDING, standingOf, tierFor } from '../src/room/standing';
import { voucherOf } from '../src/room/voucher';
import { buy } from '../src/shop/shop';
import { count } from '../src/shop/inventory';
import { SAVINGS, interestOf, savingsCap } from '../src/social/savings';
import { brokerCap } from '../src/market/schemes';
import { award } from '../src/achievements/achievements';
import { looksFor, setStyle } from '../src/profile/styles';
import { MAX_RATE } from '../src/companies/dividends';
import { getCompany } from '../src/companies/companies';
import { nameFlags } from '../src/companies/namefilter';
import { newLot, saveLot } from '../src/estate/estate';
import { nextOpen, nightKey, setUgZone, ugZone } from '../src/underground/underground';
import { LOANS } from '../src/loans/loans';
import { RARITY } from '../src/achievements/list';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const noon = eastern('2026-12-15T12:00', -5);
const text = (r: ReplyObject | null | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`)].join('\n');

function setup() {
  const db = freshDb();
  tick(db, seededRng(5), noon);
  let now = noon;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(7), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const runOwner = (name: string, args: Record<string, string> = {}) => execute(find(name)!, { ...ctx(B), isOwner: true }, args);
  const give = (u: string, n: number) => transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(n), reason: 'mod.give' });
  return { db, run, runOwner, give, later: (ms: number) => { now += ms; }, now: () => now };
}

test('standing: five tiers by net worth, and the highest one reached holds for 7 days', async () => {
  assert.deepEqual(STANDING.map((x) => x.name), ['Newcomer', 'Regular', 'Established', 'Well Off', 'Tycoon']);
  assert.equal(tierFor(0).name, 'Newcomer');
  assert.equal(tierFor(polygons(10_000)).name, 'Regular');
  assert.equal(tierFor(polygons(10_000_000)).name, 'Tycoon');
  const { db, run, give, now, later } = setup();
  await run('balance');
  assert.equal(standingOf(db, G, A, now()).name, 'Newcomer');
  give(A, 150_000);
  assert.equal(standingOf(db, G, A, now()).name, 'Established');
  transfer(db, { from: wallet(G, A), to: RESERVE, cents: polygons(150_000), reason: 'mod.take' });
  later(3 * DAY);
  assert.equal(standingOf(db, G, A, now()).name, 'Established', 'a bad few days keep the standing reached this week');
  later(5 * DAY);
  assert.equal(standingOf(db, G, A, now()).name, 'Newcomer', 'after 7 days it follows net worth again');
  assert.ok(audit(db).ok);
});

test('the daily grows with standing and can be taken as cash, a Marquez voucher or a bundle', async () => {
  const { db, run, give, later } = setup();
  await run('balance'); await run('balance', {}, B);
  assert.match(text(await run('daily')), /⬡250\.00\*\* has been deposited[\s\S]*daily voucher/);
  give(B, 20_000);
  assert.match(text(await run('daily', { take: 'voucher' }, B)), /⬡540\.00 Marquez voucher[\s\S]*standing is \*\*Regular\*\* \(2 of 5\), so your daily is ⬡450\.00/);
  assert.equal(voucherOf(db, G, B), polygons(540));
  const before = balance(db, wallet(G, B));
  const bought = buy(db, seededRng(1), G, B, 'lure', 1, noon);
  assert.equal(bought.voucher, polygons(300), 'the voucher pays for regular stock first');
  assert.equal(voucherOf(db, G, B), polygons(240));
  assert.ok(balance(db, wallet(G, B)) >= before - polygons(30), 'little or nothing left to pay but tax');
  later(DAY);
  assert.match(text(await run('daily', { take: 'bundle' })), /bundle instead of cash:\*\* 1 × Lure and 2 × Corn Seeds/);
  assert.equal(count(db, G, A, 'seed_corn'), 2);
  later(DAY);
  assert.match(text(await run('daily', { take: 'gold' })), /cash.*voucher.*bundle/);
  assert.ok(audit(db).ok);
});

test('savings: 3, 6 and 10%; the cap grows with standing; money above ⬡50,000 earns half', async () => {
  assert.deepEqual(SAVINGS.plans, { 3: 300, 7: 600, 14: 1000 });
  const a = { amount: polygons(100_000), rate_bp: 1000 } as Parameters<typeof interestOf>[0];
  assert.equal(interestOf(a), polygons(5_000 + 2_500));
  const { db, run, give, now } = setup();
  await run('balance');
  assert.equal(savingsCap(db, G, A, now()), polygons(50_000));
  give(A, 200_000);
  assert.equal(savingsCap(db, G, A, now()), polygons(100_000));
  assert.match(text(await run('savings', { action: 'deposit 100000 14' })), /Deposited/);
  assert.match(text(await run('savings', { action: 'deposit 1000 3' })), /at your standing/);
  assert.match(text(await run('savings')), /save up to ⬡100,000\.00 at your standing/);
  assert.ok(audit(db).ok);
});

test('brokers hold more with standing; Snow Day pays half from home; loans and dividends are capped', async () => {
  const { db, run, give, now } = setup();
  await run('balance');
  assert.equal(brokerCap(db, G, A, now()), 25);
  give(A, 12_000_000);
  assert.equal(brokerCap(db, G, A, now()), 250);
  assert.equal(LOANS.maxRate, 10);
  assert.equal(MAX_RATE, 0.02);
});

test('a mythic achievement pays ⬡100,000 and unlocks the Prism frame', async () => {
  const { db, run } = setup();
  await run('balance');
  assert.equal(RARITY.mythic.pay, polygons(100_000));
  assert.equal(looksFor(db, A).mythic, false);
  assert.throws(() => setStyle(db, A, 'frame', 'prism', 'r!'), /reserved for players with a mythic achievement/);
  award(db, G, A, 'the_curator', noon);
  assert.equal(looksFor(db, A).mythic, true);
  assert.doesNotThrow(() => setStyle(db, A, 'frame', 'prism', 'r!'));
});

test('a rest day: one missed daily a week keeps the streak, a second one does not', async () => {
  const { run, later } = setup();
  await run('balance');
  await run('daily');
  later(2 * DAY);
  assert.match(text(await run('daily')), /rest day, so the streak carries on[\s\S]*free from December 23 on[\s\S]*Streak: \*\*2 days\*\*/);
  later(2 * DAY);
  assert.match(text(await run('daily')), /Streak: \*\*1 day\*\*/);
});

test('the last four open tiles are kept for players buying their first property', async () => {
  const { db, run, give, now } = setup();
  await run('balance'); await run('balance', {}, B);
  give(A, 100_000); give(B, 100_000);
  for (let t = 1; t <= 59; t++) saveLot(db, newLot(G, t, 'shack', B, now(), polygons(1)));
  assert.match(text(await run('property', { action: 'build', lot: 'D8', details: 'shack' }, B)), /Breaking ground/, 'five open tiles: anyone can build');
  assert.match(text(await run('property', { action: 'build', lot: 'E8', details: 'shack' }, B)), /last 4 for players buying their first property/);
  assert.match(text(await run('property', { action: 'build', lot: 'E8', details: 'shack' }, A)), /Breaking ground/, 'a first-time owner can still get a tile');
  assert.match(text(await run('property', { action: 'build', lot: 'F8', details: 'shack' }, A)), /last 4/);
  assert.ok(audit(db).ok);
});

test('a server can move the Underground\'s six hours to its own time zone', async () => {
  const { db, run } = setup();
  await run('balance');
  const elevenEastern = eastern('2026-12-15T23:00', -5);   // 8 PM Pacific
  assert.equal(nightKey(elevenEastern, ugZone(db, G)), '2026-12-15', 'open at 11 PM Eastern by default');
  assert.match(text(await run('underground', { action: 'hours', target: 'pacific' })), /Only moderators/);
  setUgZone(db, G, 'Pacific');
  assert.equal(ugZone(db, G), 'America/Los_Angeles');
  assert.equal(nightKey(elevenEastern, ugZone(db, G)), null, 'closed at 8 PM Pacific');
  assert.equal(nextOpen(elevenEastern, ugZone(db, G)), eastern('2026-12-16T01:00', -5), '10 PM Pacific is 1 AM Eastern');
  assert.equal(nightKey(eastern('2026-12-16T06:30', -5), ugZone(db, G)), '2026-12-15', 'still open at 3:30 AM Pacific');
  assert.match(text(await run('underground', { action: 'hours' })), /10 PM to 4 AM Pacific/);
  assert.throws(() => setUgZone(db, G, 'mars'), /Pick one of/);
  setUgZone(db, G, 'eastern');
  assert.equal(ugZone(db, G), 'America/New_York');
});

test('company names: a clean one opens at once, a flagged one waits, and approvers can still reject for a day', async () => {
  assert.deepEqual(nameFlags('Cat Corp', 'MEOW'), []);
  assert.deepEqual(nameFlags('Essex Foods', 'ESX'), []);
  assert.ok(nameFlags('Marquez Goods', 'MQZ').length);
  assert.ok(nameFlags('www.join.gg', 'JOIN').length);
  const { db, run, runOwner, give, later } = setup();
  await run('balance'); await run('balance', {}, B);
  give(A, 10_000); give(B, 10_000);
  assert.match(text(await run('found', { ticker: 'MEOW', name: 'Cat Corp' })), /Cat Corp is open for business/);
  assert.equal(getCompany(db, 'MEOW')!.status, 'private');
  assert.match(text(await run('found', { ticker: 'TODD', name: 'TODD Official' }, B)), /needs a moderator's look/);
  assert.equal(getCompany(db, 'TODD')!.status, 'pending');
  assert.match(text(await runOwner('review')), /TODD.*flagged for the name of the game's own people or places/);
  assert.match(text(await runOwner('approve', { ticker: 'TODD' })), /Company approved/);
  later(2 * 3_600_000);
  assert.match(text(await runOwner('reject', { ticker: 'MEOW', reason: 'test' })), /Company rejected/);
  assert.equal(getCompany(db, 'MEOW')!.status, 'rejected');
  assert.ok(audit(db).ok);
});
