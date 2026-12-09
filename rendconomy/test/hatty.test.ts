import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { siteSlice } from '../src/core/economy';
import { balance, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { HATTY, hattyAchieve, hattyEarned, hattyFinish, hattyStart, hattyStatus } from '../src/games/hatty';
import { find } from '../src/commands';
import { botConfig } from '../src/config';
import { seededRng } from '../src/core/rng';
import { execute } from '../src/discord/router';
import type { Db } from '../src/core/db';
async function join(db: Db, id: string) { await execute(find('balance')!, { db, config: botConfig(), rng: seededRng(1), now: Date.now(), guildId: G, channelId: 'c', user: { id, name: id }, isOwner: false, isMod: false, notes: [] }, {}); }

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const H = 3_600_000;

test('Hatty-Hunt: deeper stages pay more per round', () => {
  assert.equal(hattyEarned(0), 0);
  assert.equal(hattyEarned(3), polygons(45));                 // the Forest
  assert.equal(hattyEarned(6), polygons(45 + 60));            // the Town
  assert.equal(hattyEarned(10), polygons(45 + 60 + 75 + 30)); // the Catacombs, then the Gates
});

test('Hatty-Hunt: a ticketed hunt pays once, for rounds that could have been played', async () => {
  const db = freshDb(), t0 = Date.UTC(2026, 11, 9, 15);
  await join(db, A); await join(db, B); const start = balance(db, wallet(G, A));
  const { ticket } = hattyStart(db, G, A, t0);
  // 4 rounds can't be cleared in 20 seconds
  assert.match(hattyFinish(db, G, A, JSON.stringify({ id: ticket, r: 4 }), t0 + 20_000), /didn't believe/);
  const t2 = hattyStart(db, G, A, t0).ticket;
  assert.match(hattyFinish(db, G, B, JSON.stringify({ id: t2, r: 1 }), t0 + 60_000), /someone else/);
  const t3 = hattyStart(db, G, A, t0).ticket;
  assert.match(hattyFinish(db, G, A, JSON.stringify({ id: t3, r: 4 }), t0 + 5 * 60_000), /paid you/);
  assert.equal(balance(db, wallet(G, A)) - start, hattyEarned(4) - siteSlice(hattyEarned(4)), 'the Bank of Render Vision takes its slice');
  assert.match(hattyFinish(db, G, A, JSON.stringify({ id: t3, r: 4 }), t0 + 5 * 60_000), /already been paid/);
  assert.match(hattyFinish(db, G, A, JSON.stringify({ id: 'nope', r: 4 }), t0), /ticket/);
  assert.equal(hattyStatus(db, A, t0 + H).paid, hattyEarned(4) / 100);
});

test('Hatty-Hunt: the daily cap', async () => {
  const db = freshDb(), t0 = Date.UTC(2026, 11, 9, 15);
  await join(db, A); const start = balance(db, wallet(G, A));
  for (let i = 0; i < 3; i++) {
    const { ticket } = hattyStart(db, G, A, t0 + i * H);
    hattyFinish(db, G, A, JSON.stringify({ id: ticket, r: 10 }), t0 + i * H + 30 * 60_000);
  }
  assert.ok(balance(db, wallet(G, A)) - start <= HATTY.dailyCap && balance(db, wallet(G, A)) - start >= HATTY.dailyCap - siteSlice(HATTY.dailyCap));
  assert.equal(hattyStatus(db, A, t0 + 3 * H).paid, HATTY.dailyCap / 100);
});

test('Hatty-Hunt: achievements go on the Discord account, once each, only the game\'s own', async () => {
  const db = freshDb(); await join(db, A);
  assert.match(hattyAchieve(db, G, A, 'hatty_goliath'), /David versus Goliath/);
  assert.match(hattyAchieve(db, G, A, 'hatty_goliath'), /Already/);
  assert.match(hattyAchieve(db, G, A, 'rft_gregulator'), /Unknown/);
  assert.match(hattyAchieve(db, G, A, 'millionaire'), /Unknown/);
  assert.match(hattyAchieve(db, G, A, 'hatty_repent'), /Repent/);
  assert.deepEqual(hattyStatus(db, A).achievements, ['hatty_goliath', 'hatty_repent']);
});
