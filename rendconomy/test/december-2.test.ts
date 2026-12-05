// December 2nd, 2026 Patch: the inventory's Use panel, and slash options that say what they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { commands, find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { seededRng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { execute, press } from '../src/discord/router';
import { tick } from '../src/market/market';
import { addItem, count } from '../src/shop/inventory';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');

function setup(start = eastern('2026-12-02T12:00', -5)) {
  const db = freshDb();
  tick(db, seededRng(2), start);
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now: start, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  return { db, ctx, run: (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args) };
}

test('the inventory picks an item and uses 1, 5 or all of it', async () => {
  const t = setup();
  await t.run('balance');
  addItem(t.db, G, A, 'mystery', 7); addItem(t.db, G, A, 'coffee', 2); addItem(t.db, G, A, 'net', 1);
  const inv = await t.run('inventory');
  assert.ok(inv.session);
  const sel = inv.buttons!.flat().find((b) => b.options);
  assert.ok(sel, 'a dropdown of items to use or sell');
  assert.deepEqual(sel!.options!.map((o) => o.value).sort(), ['coffee', 'mystery', 'net']);
  // the net is cast with /fish net, so it can only be sold here
  const net = press(t.ctx(), `${sel!.id}:net`).update as ReplyObject;
  assert.ok(!net.buttons!.flat().some((b) => /^Use/.test(b.label)) && net.buttons!.flat().some((b) => /^Sell 1/.test(b.label)));
  const picked = press(t.ctx(), `${sel!.id}:mystery`).update as ReplyObject;
  const labels = picked.buttons!.flat().map((b) => b.label);
  assert.ok(labels.includes('Use 1') && labels.includes('Use 5') && labels.some((l) => /Use all \(7\)/.test(l)), labels.join(', '));
  const five = picked.buttons!.flat().find((b) => b.label === 'Use 5')!;
  const after = press(t.ctx(), five.id).update as ReplyObject;
  assert.match(text(after), /Mystery × 5/);
  assert.equal(count(t.db, G, A, 'mystery'), 2);
  // coffee is one at a time: only Use 1
  const p2 = press(t.ctx(), `${sel!.id}:coffee`).update as ReplyObject;
  assert.deepEqual(p2.buttons!.flat().filter((b) => /^Use/.test(b.label)).map((b) => b.label), ['Use 1']);
  // selling back to Marquez from the inventory
  const sellAll = (press(t.ctx(), `${sel!.id}:mystery`).update as ReplyObject).buttons!.flat().find((b) => /^Sell all 2/.test(b.label));
  assert.ok(sellAll, 'Sell all (2)');
  const sold = press(t.ctx(), sellAll!.id).update as ReplyObject;
  assert.match(text(sold), /Marquez looks it over/);
  assert.equal(count(t.db, G, A, 'mystery'), 0);
  // someone else can't press it
  assert.match(press(t.ctx(B), five.id).notice ?? '', /open your own/);
});

test('gambling takes a bet; other slash options say what they are', () => {
  for (const name of ['blackjack', 'bus', 'coinflip', 'derby', 'dice', 'hilo', 'mines', 'rocket', 'roulette', 'slots', 'table']) {
    const opts = find(name)!.options!.map((o) => o.name);
    assert.ok(opts.includes('bet') && !opts.includes('amount'), `${name}: ${opts.join(', ')}`);
  }
  assert.ok(find('buy')!.options!.some((o) => o.name === 'shares'));
  assert.ok(find('gift')!.options!.some((o) => o.name === 'polygons'));
  assert.ok(find('use')!.options!.some((o) => o.name === 'quantity'));
  assert.ok(find('property')!.options!.some((o) => o.name === 'details'));
  const slash = commands.filter((c) => !c.helperOf);
  const vague = slash.flatMap((c) => (c.options ?? []).filter((o) => o.name === 'amount' || o.name === 'extra').map((o) => `${c.name}.${o.name}`));
  assert.deepEqual(vague, [], 'no slash option is just "amount" or "extra"');
  void sessions;
});
