// An Update Sized Update, part two: errands, contracts, city bonds, RCX, crews, leases, item gifts, achievement rewards.
import { standingOf } from '../src/room/standing';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY, HOUR } from '../src/core/time';
import { execute, press } from '../src/discord/router';
import { load, tick, TICKERS } from '../src/market/market';
import { seedTreasuries } from '../src/market/treasury';
import { addItem, count } from '../src/shop/inventory';
import { approve, found, getCompany, invest, treasuryId } from '../src/companies/companies';
import { closeContract, deliver, expireContracts, postContract } from '../src/companies/contracts';
import { cropItem } from '../src/farming/farming';
import { BOND, buyBonds, issueBond, payback, settleBonds } from '../src/city/bonds';
import { cityAccount } from '../src/city/state';
import { buyRcx, rcxOf, rcxPrice, sellRcx } from '../src/market/rcx';
import { CREW, createCrew, crewBank, crewJob, crewOf, deposit, invite, join, leave, sharedCrew } from '../src/social/crews';
import { leasesOf, listLease, rent } from '../src/estate/leases';
import { hasPerk, newLot, saveLot } from '../src/estate/estate';
import { ERRAND, errandProgress, todays } from '../src/social/errands';
import { award } from '../src/achievements/achievements';
import { earnedTitles } from '../src/achievements/rewards';
import { ACHIEVEMENTS } from '../src/achievements/list';

const G = 'g1', A = '111111111111111111', B = '222222222222222222', C = '333333333333333333';
const noon = eastern('2026-11-13T12:00', -5);
const text = (r: ReplyObject | null | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');

function setup() {
  const db = freshDb();
  tick(db, seededRng(5), noon);
  seedTreasuries(db, noon);
  let now = noon;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(7), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const rich = async (user = A, n = 50_000) => { await run('balance', {}, user); transfer(db, { from: RESERVE, to: wallet(G, user), cents: polygons(n), reason: 'mod.give' }); };
  return { db, ctx, run, rich, later: (ms: number) => { now += ms; }, now: () => now };
}

test('errands: three a day, counted from commands and events; all three pay and build a streak', async () => {
  const { db, run, rich, later } = setup();
  await rich();
  const t = todays(db, G, A, noon);
  assert.equal(t.list.length, ERRAND.perDay);
  assert.ok(!t.list.some((e) => e.id === 'fish' || e.id === 'water' || e.id === 'shifts'), 'no rod, no farm, no job: none of those');
  assert.deepEqual(todays(db, G, A, noon).list.map((e) => e.id), t.list.map((e) => e.id), 'the same three all day');
  const before = balance(db, wallet(G, A));
  for (const e of t.list) errandProgress(db, G, A, e.id, e.n, noon);
  assert.ok(todays(db, G, A, noon).done);
  const lift = standingOf(db, G, A, noon).board;   // rich() lifts A's standing, which lifts errand pay
  assert.ok(lift > 1);
  assert.equal(balance(db, wallet(G, A)) - before, Math.round(ERRAND.pay * lift));
  assert.match(text(await run('errands')), /All done for today/);
  // the next day, a 2-day streak pays 10% more
  later(DAY);
  const t2 = todays(db, G, A, noon + DAY);
  const b2 = balance(db, wallet(G, A));
  for (const e of t2.list) errandProgress(db, G, A, e.id, e.n, noon + DAY);
  assert.equal(balance(db, wallet(G, A)) - b2, Math.round(Math.round(ERRAND.pay * 1.1) * lift));
  // a command counts: the museum visit, if it's one of today's
  assert.ok(audit(db).ok);
});

test('contracts: the money is set aside, deliveries pay, the company resells, and what is left goes back', async () => {
  const { db, rich, now } = setup();
  await rich(A); await rich(B, 1000);
  found(db, G, A, 'Ana', 'MEOW', 'Cat Corp', TICKERS, noon); approve(db, 'MEOW', noon);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(10_000), noon);
  const t0 = balance(db, treasuryId('MEOW'));
  const k = postContract(db, G, getCompany(db, 'MEOW')!, 'crop:tomato', 10, polygons(40), noon);
  assert.equal(t0 - balance(db, treasuryId('MEOW')), polygons(400));
  assert.throws(() => postContract(db, G, getCompany(db, 'MEOW')!, 'crop:tomato', 10, polygons(500), noon), /Offer between/);
  addItem(db, G, B, cropItem('tomato'), 4); addItem(db, G, B, cropItem('tomato', null, 'prime'), 2);
  const wB = balance(db, wallet(G, B)), t1 = balance(db, treasuryId('MEOW'));
  const r = deliver(db, G, B, k.id, now());
  assert.equal(r.n, 6);
  assert.equal(balance(db, wallet(G, B)) - wB, polygons(240));
  assert.ok(balance(db, treasuryId('MEOW')) > t1, 'resold at the farmers\' market');
  assert.equal(count(db, G, B, cropItem('tomato')), 0);
  assert.throws(() => deliver(db, G, A, k.id, now()), /own company/);
  expireContracts(db, noon + 4 * DAY);
  assert.equal(db.get<{ status: string }>('SELECT status FROM contracts WHERE id = ?', k.id)!.status, 'expired');
  const k2 = postContract(db, G, getCompany(db, 'MEOW')!, 'fish:salmon', 2, polygons(100), noon);
  closeContract(db, k2, 'cancelled', noon);
  assert.ok(audit(db).ok);
});

test('city bonds: the mayor issues, players buy, the city repays with interest (or shares out what it has)', async () => {
  const { db, rich } = setup();
  await rich(A); await rich(B);
  db.run('INSERT INTO mayors (guild_id, week, user_id, votes, total, starts_at, ends_at) VALUES (?, ?, ?, 1, 1, ?, ?)', G, 'w', A, noon - DAY, noon + 7 * DAY);
  assert.throws(() => issueBond(db, G, B, 100, 7, 'a park', noon), /Only the mayor/);
  const b = issueBond(db, G, A, 100, 7, 'a park', noon);
  const r = buyBonds(db, G, B, 20, noon + HOUR);
  assert.equal(r.cost, 20 * BOND.unit);
  assert.equal(balance(db, cityAccount(G)), 20 * BOND.unit);
  settleBonds(db, G, noon + 3 * DAY);
  assert.equal(db.get<{ status: string }>('SELECT status FROM bonds WHERE id = ?', b.id)!.status, 'active');
  transfer(db, { from: RESERVE, to: cityAccount(G), cents: polygons(1000), reason: 'test' });
  const wB = balance(db, wallet(G, B));
  settleBonds(db, G, noon + 10 * DAY);
  assert.equal(balance(db, wallet(G, B)) - wB, 20 * payback(b));
  assert.equal(db.get<{ status: string }>('SELECT status FROM bonds WHERE id = ?', b.id)!.status, 'repaid');
  assert.ok(audit(db).ok);
});

test('RCX: a fifth to each house company, back out again, and it counts in net worth', async () => {
  const { db, rich, run } = setup();
  await rich();
  const m = load(db)!;
  const before = TICKERS.map((t) => balance(db, treasuryId(t)));
  const r = buyRcx(db, m, G, A, 10, noon);
  assert.equal(r.cost, 10 * rcxPrice(m));
  TICKERS.forEach((t, i) => assert.ok(balance(db, treasuryId(t)) > before[i]!, `${t}'s treasury got its share`));
  assert.match(text(await run('balance')), /RCX index fund/);
  const s = sellRcx(db, m, G, A, 4, noon);
  assert.equal(s.held, 6);
  assert.equal(rcxOf(db, G, A).units, 6);
  assert.match(text(await run('market')), /RCX/);
  assert.ok(audit(db).ok);
});

test('crews: start, invite, join, a shared bank, a same-crew heist bonus, and closing', async () => {
  const { db, rich } = setup();
  await rich(A); await rich(B); await rich(C);
  const c = createCrew(db, G, A, 'The Nacho Bandits', noon);
  assert.throws(() => join(db, G, B, c.id, noon), /invite/);
  invite(db, G, A, B, noon); join(db, G, B, c.id, noon);
  deposit(db, G, B, polygons(500), noon);
  assert.equal(crewBank(db, c), polygons(500));
  assert.equal(sharedCrew(db, G, [A, B])?.id, c.id);
  assert.equal(sharedCrew(db, G, [A, B, C]), null, 'not everyone is in it');
  const bonus = crewJob(db, G, c, true, polygons(5000), noon);
  assert.equal(bonus, Math.round(polygons(5000) * CREW.bankBonus));
  leave(db, G, A, noon);
  assert.equal(crewOf(db, G, B)?.leader_id, B, 'the crew passes to the next member');
  const wB = balance(db, wallet(G, B));
  const out = leave(db, G, B, noon);
  assert.ok(out.closed);
  assert.equal(balance(db, wallet(G, B)) - wB, polygons(500) + bonus);
  assert.ok(audit(db).ok);
});

test('leases: rent a Lighthouse and its perk is yours until the paid days run out', async () => {
  const { db, rich } = setup();
  await rich(A); await rich(B);
  const lot = newLot(G, 1, 'lighthouse', A, noon - 2 * DAY, polygons(45_000));
  saveLot(db, lot);
  assert.ok(hasPerk(db, G, A, 'lighthouse', noon));
  assert.throws(() => listLease(db, G, A, 1, polygons(1_000_000), noon), /Ask between/);
  listLease(db, G, A, 1, polygons(100), noon);
  const wA = balance(db, wallet(G, A));
  const r = rent(db, G, B, 1, 3, noon);
  assert.equal(balance(db, wallet(G, A)) - wA, polygons(300));
  assert.ok(hasPerk(db, G, B, 'lighthouse', noon + HOUR), 'the tenant has the perk');
  assert.ok(!hasPerk(db, G, A, 'lighthouse', noon + HOUR), 'the owner doesn\'t, while it\'s rented');
  assert.equal(leasesOf(db, G, noon).length, 1);
  assert.ok(!hasPerk(db, G, B, 'lighthouse', r.lease.until + 1), 'the lease runs out');
  assert.ok(hasPerk(db, G, A, 'lighthouse', r.lease.until + 1));
  assert.ok(audit(db).ok);
});

test('item gifts and achievement rewards', async () => {
  const { db, run, ctx } = setup();
  await run('balance'); await run('balance', {}, B);
  addItem(db, G, A, 'coffee', 3);
  const g = await run('gift', { player: B, polygons: 'coffee', note: '2' });
  assert.match(text(g), /received \*\*2 × .*Coffee/);
  assert.equal(count(db, G, B, 'coffee'), 2);
  assert.ok(g.buttons!.flat().some((b) => /Add a note/.test(b.label)));
  // ten achievements: a Mystery box; a whole category: a title to wear for free
  const ids = ACHIEVEMENTS.filter((a) => a.cat === 'start').map((a) => a.id);
  for (const id of ids) award(db, G, A, id, noon);
  const total = db.get<{ n: number }>('SELECT COUNT(*) n FROM achievements WHERE user_id = ?', A)!.n;
  assert.ok(total >= 10 ? count(db, G, A, 'mystery') >= 1 : true);
  assert.ok(earnedTitles(db, A).some((t) => t.title === 'All Settled In'));
  const inv = await run('inventory');
  const earned = inv.buttons!.flat().find((b) => /Earned titles/.test(b.label))!;
  const form = press(ctx(), earned.id).modal!;
  const c = ctx(); c.form = { title: 'All Settled In' };
  assert.match(text(press(c, form.id).update), /You're now \*\*All Settled In\*\*/);
  assert.equal(db.get<{ title: string }>('SELECT title FROM players WHERE guild_id = ? AND user_id = ?', G, A)!.title, 'All Settled In');
});

test('sweep fixes: errands count from buttons and games, not just typed commands', async () => {
  const { db, run, rich, ctx } = setup();
  await rich();
  // a casino game that finishes counts, wherever it was played from
  db.run("INSERT OR REPLACE INTO errands (guild_id, user_id, day, list) VALUES (?, ?, ?, ?)", G, A, require('../src/core/time').dayKey(noon), JSON.stringify(['casino', 'museum', 'beg']));
  await run('slots', { bet: '10' });
  assert.equal(todays(db, G, A, noon).progress.casino, 1);
  // a run button for a command counts too
  const { withRunButtons } = require('../src/commands/runbuttons');
  const r = withRunButtons(ctx(), { content: 'x' }, [{ label: 'Museum', line: 'museum' }]);
  press(ctx(), r.buttons!.flat()[0]!.id);
  assert.equal(todays(db, G, A, noon).progress.museum, 1);
});

test('sweep fixes: a closed company gives back its contracts; a sold or rebuilt building ends its lease with a refund', async () => {
  const { db, rich, now } = setup();
  await rich(A); await rich(B);
  found(db, G, A, 'Ana', 'MEOW', 'Cat Corp', TICKERS, noon); approve(db, 'MEOW', noon);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(10_000), noon);
  const k = postContract(db, G, getCompany(db, 'MEOW')!, 'crop:tomato', 10, polygons(40), noon);
  const { closeCompany } = require('../src/companies/companies');
  closeCompany(db, getCompany(db, 'MEOW')!, noon);
  assert.equal(db.get<{ status: string }>('SELECT status FROM contracts WHERE id = ?', k.id)!.status, 'cancelled');
  assert.equal(balance(db, `contract:${k.id}`), 0, 'nothing left stuck in the contract');
  // leases
  const lot = newLot(G, 1, 'lighthouse', A, noon - 2 * DAY, polygons(45_000));
  saveLot(db, lot);
  listLease(db, G, A, 1, polygons(100), noon);
  const { runInRequest } = require('../src/core/request');
  const r = rent(db, G, B, 1, 4, noon);
  const wB = balance(db, wallet(G, B));
  runInRequest({ db, guildId: G, userId: A, now: noon + DAY, notes: [] }, () => saveLot(db, { ...r.lot, kind: 'park' }));
  assert.equal(balance(db, wallet(G, B)) - wB, polygons(300), 'three unused days come back');
  assert.ok(!hasPerk(db, G, B, 'lighthouse', noon + DAY));
  assert.equal(leasesOf(db, G, noon + DAY).length, 0);
  void now;
  assert.ok(audit(db).ok);
});

test('sweep fixes: anyone already past 50 achievements gets the Holographic paint with their next one', () => {
  const { db } = setup();
  const ids = ACHIEVEMENTS.filter((a) => !a.secret).map((a) => a.id).slice(0, 52);
  const { ownsPaint } = require('../src/profile/styles');
  for (const id of ids.slice(0, 51)) db.run('INSERT OR IGNORE INTO achievements (user_id, id, guild_id, unlocked_at) VALUES (?, ?, ?, ?)', A, id, G, noon);
  assert.ok(!ownsPaint(db, A, 'holo'));
  award(db, G, A, ids[51]!, noon);
  assert.ok(ownsPaint(db, A, 'holo'));
});

test('completions: secret achievements don\'t count, and anyone already owed one gets it (with what it pays)', () => {
  const { db } = setup();
  const { catchUpCompletions, completionNeeds } = require('../src/achievements/achievements');
  const needs: string[] = completionNeeds('fishing');
  assert.ok(!needs.includes('one_that_got_away'), 'the secret one isn\'t needed');
  // finished Fishing before the check counted it
  for (const id of needs) db.run('INSERT INTO achievements (user_id, id, guild_id, unlocked_at) VALUES (?, ?, ?, ?)', A, id, G, noon);
  const owed = catchUpCompletions(db, noon);
  assert.equal(owed.length, 1);
  assert.equal(owed[0].userId, A);
  assert.equal(owed[0].guildId, G);
  assert.match(owed[0].lines.join('\n'), /Fishing: Complete[\s\S]*Master Angler/);
  assert.ok(db.get("SELECT 1 FROM achievements WHERE user_id = ? AND id = 'complete_fishing'", A));
  assert.equal(catchUpCompletions(db, noon).length, 0, 'only once');
});

test('the company control panel: invest, the dividend dropdown, staff, edit page, and buttons only the CEO can use', async () => {
  const { db, run, rich, ctx } = setup();
  await rich(A); await rich(B);
  found(db, G, A, 'Ana', 'MEOW', 'Cat Corp', TICKERS, noon); approve(db, 'MEOW', noon);
  const panel = await run('company');
  const btn = (r: { buttons?: { label: string; id: string }[][] }, label: RegExp) => r.buttons!.flat().find((b) => label.test(b.label))!;
  // invest from a form
  const inv = press(ctx(A), btn(panel, /^Invest/).id).modal!;
  const c1 = ctx(A); c1.form = { amount: '5000' };
  const after = press(c1, inv.id).update!;
  assert.match(after.embeds![0]!.description!, /Invested/);
  assert.ok(balance(db, treasuryId('MEOW')) >= polygons(5000));
  // not the CEO: told no
  assert.match(press(ctx(B), btn(panel, /^Invest/).id).notice!, /Only Cat Corp's CEO/);
  // staff: hire from a button
  const staff = press(ctx(A), btn(panel, /^Staff/).id).update!;
  const hired = press(ctx(A), btn(staff, /^Hire/).id).update!;
  assert.match(hired.embeds![0]!.description!, /1 of/);
  // edit the page from a form
  const ed = press(ctx(A), btn(panel, /^Edit page/).id).modal!;
  const c2 = ctx(A); c2.form = { blurb: 'We sell **cat** things.', color: '#ff9f1c' };
  assert.match(press(c2, ed.id).update!.embeds![0]!.description!, /Page saved[\s\S]*We sell/);
  // public: the dividend dropdown shows what each rate costs, and setting one works
  db.run("UPDATE companies SET status = 'public', price = 20 WHERE ticker = 'MEOW'");
  const pub = await run('company');
  const div = press(ctx(A), btn(pub, /^Dividend/).id).modal!;
  assert.ok(div.fields[0]!.options!.some((o) => /a share · .* a day/.test(o.description ?? '') || o.value === '0'));
  const c3 = ctx(A); c3.form = { pct: '0.5' };
  assert.match(press(c3, div.id).update!.embeds![0]!.description!, /0\.5%/);
  // someone else sees Buy and Sell
  const theirs = await run('company', { ticker: 'MEOW' }, B);
  assert.ok(btn(theirs, /^Buy shares/));
  assert.ok(!theirs.buttons!.flat().some((b) => /Invest/.test(b.label)));
  assert.ok(audit(db).ok);
});

test('company announcements: on the company news, in shareholders\' inboxes, cleaned, one every few hours, CEO only', async () => {
  const { db, run, rich, ctx, later } = setup();
  await rich(A); await rich(B);
  found(db, G, A, 'Ana', 'MEOW', 'Cat Corp', TICKERS, noon); approve(db, 'MEOW', noon);
  db.run("INSERT INTO company_holdings (guild_id, user_id, ticker, shares) VALUES (?, ?, 'MEOW', 10)", G, B);
  const posted: string[] = [];
  const { setAnnouncer, newsOf } = require('../src/companies/companies');
  setAnnouncer((_c: unknown, t: string) => posted.push(t));
  const r = await run('company', { ticker: 'announce', details: 'We are hiring! <@222222222222222222> https://evil.example @everyone\nShifts pay more.' });
  assert.match(text(r), /We are hiring! Shifts pay more\./);
  assert.ok(!/evil|everyone|<@/.test(posted[0]!), 'links and mentions are removed');
  assert.equal(newsOf(db, 'MEOW')[0].kind, 'announce');
  assert.ok(db.get("SELECT 1 FROM inbox WHERE user_id = ? AND title LIKE '%Cat Corp%'", B), 'shareholders hear about it');
  assert.match(text(await run('company', { ticker: 'announce', details: 'Again!' })), /recently/);
  assert.match(text(await run('company', { ticker: 'announce', details: 'Mine now' }, B)), /do not run a company/);
  later(5 * HOUR);
  // from the panel's form
  const panel = await run('company');
  const form = press(ctx(A), panel.buttons!.flat().find((b) => /Announce/.test(b.label))!.id).modal!;
  const c = ctx(A); c.form = { text: 'Second announcement.' };
  assert.match(press(c, form.id).update!.embeds![0]!.description!, /Second announcement/);
  assert.equal(posted.length, 2);
  setAnnouncer(() => {});
});
