import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { CHEAT, cheatStatus, setCheatAnnouncer, setRainMaker, useCheat } from '../src/cheats/cheats';
import { jackpotOf } from '../src/casino/core';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY, HOUR } from '../src/core/time';
import { execute, press } from '../src/discord/router';
import { addItem, count } from '../src/shop/inventory';
import { plotsOf, stageOf } from '../src/farming/farming';
import { addHeat, heatNow } from '../src/underground/underground';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
function setup() {
  const db = freshDb();
  let now = 1_000_000_000;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const fund = (u: string, p: number) => transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' });
  return { db, ctx, run, fund, later: (ms: number) => { now += ms; }, now: () => now };
}

test('cheat codes: what each does, once a week per player and once a day per server, announced without names', async () => {
  const s = setup();
  const { db, run } = s;
  await run('balance'); await run('balance', {}, B);
  const said: string[] = [];
  setCheatAnnouncer((t) => said.push(t));
  const before = jackpotOf(db, G);
  assert.match(useCheat(db, G, A, '  Mega   Millions! ', s.now()).text, /more in this server's progressive jackpot/);
  assert.equal(jackpotOf(db, G), before + CHEAT.jackpot);
  assert.match(said[0]!, /Someone typed \*\*MEGA MILLIONS\*\*/);
  assert.doesNotMatch(said[0]!, /1111/, 'no names in the news');
  assert.throws(() => useCheat(db, G, B, 'mega millions', s.now()), /already used MEGA MILLIONS today/);
  s.later(DAY + HOUR);
  assert.throws(() => useCheat(db, G, A, 'mega millions', s.now()), /used MEGA MILLIONS this week/);
  useCheat(db, G, B, 'mega millions', s.now());
  assert.throws(() => useCheat(db, G, A, 'free money', s.now()), /Nothing happens/);

  useCheat(db, G, A, 'here fishy', s.now());
  assert.equal(count(db, G, A, 'worm'), CHEAT.worms);
  assert.equal(count(db, G, B, 'worm'), CHEAT.worms);
  useCheat(db, G, A, 'coffee break', s.now());
  assert.equal(count(db, G, B, 'coffee'), 1);

  // Green Thumb: growing crops are ready at once
  s.fund(A, 1000); addItem(db, G, A, 'seed_pumpkin', 3);
  await run('plant', { crop: 'pumpkin' });
  assert.notEqual(stageOf(plotsOf(db, G, A)[0]!), 'ready');
  useCheat(db, G, B, 'green thumb', s.now());
  assert.match(text(await run('harvest')), /Pumpkin/);

  // Lay Low: a star off everyone's Heat
  addHeat(db, G, A, 50, s.now());
  useCheat(db, G, A, 'lay low', s.now());
  assert.equal(heatNow(db, G, A, s.now()), 50 - CHEAT.layLow);

  // Make It Rain needs somewhere to rain, and isn't used up when there's nowhere
  setRainMaker(() => false);
  assert.throws(() => useCheat(db, G, A, 'make it rain', s.now()), /nowhere to rain/);
  let rained = 0;
  setRainMaker((_g, cents) => { rained = cents; return true; });
  useCheat(db, G, A, 'make it rain', s.now());
  assert.equal(rained, CHEAT.rain.cents);

  useCheat(db, G, A, 'extra delivery', s.now());
  assert.deepEqual(cheatStatus(db, G, A, s.now()).map((c) => c.name).sort(), ['COFFEE BREAK', 'EXTRA DELIVERY', 'HERE FISHY', 'LAY LOW', 'MAKE IT RAIN', 'MEGA MILLIONS']);
  assert.ok(audit(db).ok);
});

test('buttons instead of typed extras: a trade offer accepted with a button, only by the right player', async () => {
  const s = setup();
  const { db, run, ctx } = s;
  await run('balance'); await run('balance', {}, B);
  s.fund(A, 500); addItem(db, G, B, 'coffee', 1);
  const offer = await run('trade', { action: `<@${B}> 100 for coffee` });
  const accept = offer.buttons!.at(-1)![0]!;
  assert.equal(accept.label, 'Accept');
  const wrong = press(ctx(A), accept.id);
  assert.match(wrong.notice ?? '', /isn't for you|not for you|wasn't offered|No open trade|offer/i);
  const r = press(ctx(B), accept.id);
  assert.match(text(r.update), /Trade #\d+ done/);
  assert.equal(count(db, G, A, 'coffee'), 1);
  assert.deepEqual(r.update!.buttons, []);
});

test('wholesale seeds: pick a seed, then Buy buttons', async () => {
  const s = setup();
  const { db, run, ctx } = s;
  await run('balance');
  s.fund(A, 100_000);
  const { perkLevel } = await import('../src/estate/estate.js');
  // no Warehouse: no buttons
  assert.equal((await run('property', { action: 'wholesale' })).buttons!.length, 0);
  assert.equal(perkLevel(db, G, A, 'warehouse', s.now()), 0);
  await run('property', { action: 'build', lot: 'A1', details: 'warehouse' });
  s.later(DAY);
  const menu = await run('property', { action: 'wholesale' });
  const pick = menu.buttons![0]![0]!;
  assert.ok(pick.options!.some((o) => o.value === 'carrot'));
  const picked = press(ctx(), `${pick.id}:carrot`);
  const buy5 = picked.update!.buttons![1]!.find((b) => b.label === 'Buy 5')!;
  const r = press(ctx(), buy5.id);
  assert.match(text(r.update), /\*\*5 Carrot Seeds\*\*/);
  assert.equal(count(db, G, A, 'seed_carrot'), 5);
  assert.ok(audit(db).ok);
});
