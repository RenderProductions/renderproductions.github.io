// The Play hub's home screen on the site, and forms that buttons open (Discord modals) filled in on the site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx } from '../src/commands/types';
import { botConfig } from '../src/config';
import { RESERVE, transfer, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';

const G = 'g1', A = '111111111111111111';
function setup(start = eastern('2026-12-07T12:00', -5)) {
  const db = freshDb();
  let now = start;
  const ctx = (u = A): Ctx => ({ db, config: botConfig(), rng: seededRng(7 + Math.floor(now / 1000)), now, guildId: G, channelId: 'c', user: { id: u, name: u }, isOwner: false, isMod: false, notes: [] });
  const run = async (n: string, args: Record<string, string> = {}, u = A) => { const r = await execute(find(n)!, ctx(u), args); now += 1000; return r; };
  const fund = async (u: string, p = 50_000) => { await run('balance', {}, u); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' }); };
  return { db, ctx, run, fund, now: () => now };
}
import { homeStatus } from '../src/site/home';
import { me } from '../src/commands/shared';
import { adopt } from '../src/social/pets';
import { addItem } from '../src/shop/inventory';
import { execute, press } from '../src/discord/router';
import { petOf } from '../src/social/pets';

test('the home screen: wallet, daily, pet, farm, crew, stuff, all without changing anything', async () => {
  const s = setup();
  await s.fund(A);
  const ctx = s.ctx();
  const m = me(ctx);
  let h = homeStatus(s.db, G, A, m.player, m.wallet, s.now());
  assert.equal(h.daily.ready, true);
  assert.equal(h.pet, null);
  assert.ok(h.shelter.some((k) => k.id === 'dog'));
  assert.equal(h.crew, null);
  assert.equal(h.farm.ready + h.farm.growing, 0);
  adopt(s.db, G, A, 'dog', 'Biscuit', s.now());
  addItem(s.db, G, A, 'coffee', 2);
  addItem(s.db, G, A, 'resume', 1);
  h = homeStatus(s.db, G, A, m.player, m.wallet, s.now());
  assert.equal(h.pet?.name, 'Biscuit');
  assert.equal(h.pet?.kind, 'dog');
  const coffee = h.items.find((i) => i.id === 'coffee')!, resume = h.items.find((i) => i.id === 'resume')!;
  assert.equal(coffee.qty, 2); assert.equal(coffee.use, true);
  assert.equal(resume.use, false, 'passive items have no Use button');
  await s.run('daily');
  const after = me(s.ctx());
  assert.equal(homeStatus(s.db, G, A, after.player, after.wallet, s.now()).daily.ready, false);
});

test('a form from a button, filled in on the site: adopting a pet with a name', async () => {
  const s = setup();
  await s.fund(A);
  const shelf = await s.run('pet');
  const btn = (shelf.list ?? []).map((x) => x.button).find((b) => b && /adopt:cat$/.test(b.id))!;
  const ctx = s.ctx();
  const r1 = press(ctx, btn.id);
  assert.ok(r1.modal, 'the Adopt button opens a form');
  const ctx2 = s.ctx(); ctx2.form = { name: 'Mittens' };
  press(ctx2, r1.modal!.id);
  assert.equal(petOf(s.db, G, A, s.now())?.name, 'Mittens');
});
