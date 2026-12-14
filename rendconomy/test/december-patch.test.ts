// December 1st, 2026 Patch (all three NachoBellGrande1065's ideas): the Fishing Net, Global Reminders, and Fih.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { HOUR, MINUTE } from '../src/core/time';
import { execute, press } from '../src/discord/router';
import { tick } from '../src/market/market';
import { addItem, count } from '../src/shop/inventory';
import { FISHING, NET, SPECIES, bagOf, netHaul } from '../src/fishing/fishing';
import { dueReminders, migrateShiftReminders, setReminder, subscriptions } from '../src/reminders/reminders';

const G = 'g1', A = '111111111111111111';
const text = (r: ReplyObject | undefined | null) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');

function setup(start = eastern('2026-12-01T12:00', -5)) {
  const db = freshDb();
  tick(db, seededRng(5), start);
  let now = start, seed = 1;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(seed++), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const fund = (u: string, p: number) => transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' });
  return { db, ctx, run, fund, later: (ms: number) => { now += ms; }, now: () => now, reseed: (n: number) => { seed = n; } };
}

// ---------------------------------------------------------------- the Fishing Net

test('a net brings up 3 fish from shore and 6 to 8 from a boat, and is used up', async () => {
  const t = setup();
  await t.run('daily');
  addItem(t.db, G, A, 'rod'); addItem(t.db, G, A, 'net', 3);
  const r1 = await t.run('fish', { action: 'net' });
  assert.match(text(r1), /3 fish/, text(r1));
  assert.equal(bagOf(t.db, G, A).length, 3);
  assert.equal(count(t.db, G, A, 'net'), 2, 'the net is used up');
  assert.match(text(await t.run('fish', { action: 'net' })), /fish need a moment/, 'it shares the fishing cooldown');
  t.later(FISHING.cooldownMs + 1000);
  addItem(t.db, G, A, 'boat'); addItem(t.db, G, A, 'rod_carbon');
  const r2 = await t.run('fish', { action: 'net pier' });
  const n = bagOf(t.db, G, A).length - 3;
  assert.ok(n >= 7 && n <= 8, `the pier from a boat: ${n} fish\n${text(r2)}`);
  assert.match(text(r2), /over the side of your Boat/);
  t.later(FISHING.cooldownMs + 1000);
  assert.match(text(await t.run('fish', { action: 'net deep' })), /won't reach the bottom of the Deep/);
  assert.equal(audit(t.db).ok, true);
});

test('a net never brings up junk or legends, and stops when the bag is full', async () => {
  const rng = seededRng(9);
  for (const place of ['lake', 'river', 'pier', 'sewer', 'ice'] as const) {
    for (let i = 0; i < 200; i++) {
      for (const h of netHaul(place, 8, { rodTier: 3, hour: 12, rain: false, storm: true, luck: 0.5 }, rng)) {
        assert.ok(SPECIES[h.id]!.size >= 1 && SPECIES[h.id]!.size <= 3, `${place}: ${h.id}`);
      }
    }
  }
  assert.deepEqual(NET.shore.lake, [3, 3]); assert.deepEqual(NET.boat.river, [6, 8]);
  const t = setup();
  await t.run('daily');
  addItem(t.db, G, A, 'rod'); addItem(t.db, G, A, 'net');
  for (let i = 0; i < 99; i++) t.db.run('INSERT INTO fish_bag (guild_id, user_id, species, lb, value, caught_at) VALUES (?, ?, ?, ?, ?, ?)', G, A, 'minnow', 0.1, 600, 0);
  const r = await t.run('fish', { action: 'net' });
  assert.match(text(r), /1 fish/); assert.match(text(r), /2 more slipped back out/);
  assert.equal(bagOf(t.db, G, A).length, 100);
});

test('the net is on the tackle shelf, and r!use net says how to cast it', async () => {
  const t = setup();
  await t.run('daily');
  addItem(t.db, G, A, 'net');
  assert.match(text(await t.run('use', { item: 'net' })), /fish net/);
  assert.match(text(await t.run('fish', { action: 'shop' })), /Fishing Net/);
});

// ---------------------------------------------------------------- Fih

test('Fih calls instead of biting: Accept lands it with an achievement, Decline lets it go', async () => {
  FISHING.fihChance = 1;
  try {
    const t = setup();
    await t.run('daily'); t.fund(A, 100);
    addItem(t.db, G, A, 'rod');
    let call: ReplyObject | undefined;
    for (let i = 0; i < 40 && !call; i++) {
      const r = await t.run('fish');
      if (/Fih is calling/.test(text(r))) call = r; else t.later(FISHING.cooldownMs + 1000);
    }
    assert.ok(call?.session, 'Fih called');
    const labels = call!.buttons!.flat().map((b) => b.label);
    assert.deepEqual(labels, ['Accept', 'Decline']);
    const up = press(t.ctx(), sessions.buttonId(call!.session!, 'accept')).update!;
    assert.match(text(up as ReplyObject), /You pick up/);
    assert.match(text(up as ReplyObject), /You caught a Fih/);
    assert.ok(bagOf(t.db, G, A).some((b) => b.species === 'fih'));
    assert.ok(t.db.get("SELECT 1 FROM achievements WHERE user_id = ? AND id = 'fih_calling'", A), 'the achievement');
    // and declining
    t.later(FISHING.cooldownMs + 1000);
    let again: ReplyObject | undefined;
    for (let i = 0; i < 40 && !again; i++) { const r = await t.run('fish'); if (/Fih is calling/.test(text(r))) again = r; else t.later(FISHING.cooldownMs + 1000); }
    const before = bagOf(t.db, G, A).filter((b) => b.species === 'fih').length;
    const down = press(t.ctx(), sessions.buttonId(again!.session!, 'decline')).update!;
    assert.match(text(down as ReplyObject), /declined/);
    assert.equal(bagOf(t.db, G, A).filter((b) => b.species === 'fih').length, before);
  } finally { FISHING.fihChance = 0.01; }
});

test('Fih is rare and stays out of the Fishdex pages', () => {
  assert.equal(FISHING.fihChance, 0.01);
  assert.equal(SPECIES.fih!.event, true);
});

// ---------------------------------------------------------------- Global Reminders

test('a reminder fires once, after a cooldown it watched counting down', async () => {
  const t = setup();
  await t.run('daily');
  addItem(t.db, G, A, 'rod'); t.fund(A, 50);
  setReminder(t.db, G, A, ['fish', 'daily'], true, t.now());
  assert.deepEqual(dueReminders(t.db, t.now()).length, 0, 'nothing is due straight away');
  await t.run('fish');
  assert.deepEqual(dueReminders(t.db, t.now() + 1000), [], 'the cooldown is running');
  t.later(FISHING.cooldownMs + 1000);
  const due = dueReminders(t.db, t.now());
  assert.deepEqual(due.map((d) => d.timers.map((x) => x.id)), [['fish']]);
  assert.deepEqual(dueReminders(t.db, t.now() + MINUTE), [], 'only once');
  // the daily comes back at midnight Eastern
  t.later(13 * HOUR);
  assert.deepEqual(dueReminders(t.db, t.now()).map((d) => d.timers.map((x) => x.id)), [['daily']]);
});

test('switching one on never reports something already ready', async () => {
  const t = setup();
  await t.run('daily');
  addItem(t.db, G, A, 'rod');
  setReminder(t.db, G, A, ['fish'], true, t.now());
  t.later(HOUR);
  assert.deepEqual(dueReminders(t.db, t.now()), []);
});

test('r!remind lists timers and switches them; cooldown errors offer Remind me', async () => {
  const t = setup();
  await t.run('daily');
  const view = await t.run('remind');
  assert.match(text(view), /Daily allowance/); assert.match(text(view), /ready/);
  assert.match(text(await t.run('remind', { which: 'fish on' })), /Fishing reminders are \*\*on\*\*/);
  assert.deepEqual(subscriptions(t.db, G, A), ['fish']);
  await t.run('remind', { which: 'fish off' });
  assert.deepEqual(subscriptions(t.db, G, A), []);
  // a second daily is a cooldown error: it gets the button, and the button turns the reminder on
  const again = await t.run('daily');
  const btn = again.buttons?.flat().find((b) => b.label === 'Remind me');
  assert.ok(btn, 'Remind me on the cooldown error');
  const r = press(t.ctx(), btn!.id);
  assert.match(r.notice ?? text(r.update as ReplyObject), /Daily allowance reminders are \*\*on\*\*/);
  assert.deepEqual(subscriptions(t.db, G, A), ['daily']);
  assert.equal((await t.run('daily')).buttons?.flat().some((b) => b.label === 'Remind me') ?? false, false, 'no button once it is on');
  assert.match(text(await t.run('remind', { which: 'nonsense on' })), /no "nonsense" reminder/);
});

test('the old shift reminder moves to Global Reminders in each server with a job', () => {
  const t = setup();
  t.db.run("INSERT INTO players (guild_id, user_id, job, joined_at) VALUES (?, ?, 'RRM', 0)", G, A);
  t.db.setMeta(`remind.on:${A}`, '1');
  t.db.setMeta(`remind:${G}:${A}`, String(t.now() + 1000));
  assert.equal(migrateShiftReminders(t.db, t.now()), 1);
  assert.deepEqual(subscriptions(t.db, G, A), ['work']);
  assert.equal(t.db.meta(`remind.on:${A}`), '0');
  assert.equal(t.db.meta(`remind:${G}:${A}`), null);
});
