// /mydata (Dec 2): a player sees everything the bot keeps about them, and only them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { seededRng } from '../src/core/rng';
import { execute } from '../src/discord/router';
import { tick } from '../src/market/market';
import { addItem } from '../src/shop/inventory';
import { dataOf } from '../src/commands/mydata';
import * as mod from '../src/commands/mydata';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject) => (r.embeds ?? []).map((e) => `${e.title}\n${e.description}`).join('\n');

test('/mydata lists what the bot keeps about you, privately, and nobody else\'s', async () => {
  const db = freshDb();
  const now = eastern('2026-12-02T12:00', -5);
  tick(db, seededRng(1), now);
  const ctx = (user: string): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  await execute(find('daily')!, ctx(A), {});
  addItem(db, G, A, 'coffee', 2);
  await execute(find('daily')!, ctx(B), {});
  addItem(db, G, B, 'mystery', 9);
  const r = await execute(find('mydata')!, ctx(A), {});
  assert.equal(r.ephemeral, true);
  const t = text(r);
  assert.match(t, new RegExp(A));
  assert.match(t, /Items: 1/);
  assert.match(t, /Profile: public/);
  assert.match(t, /Not kept:\*\* your messages/);
  assert.doesNotMatch(t, new RegExp(B), 'never another player');
  assert.ok(t.length < 4096);
  assert.ok(dataOf(db, G, A).some(([table]) => table === 'players'));
});

test('every table that holds player data has a plain-language name in /mydata', () => {
  const db = freshDb();
  const named = (mod as unknown as { NAMES?: Record<string, unknown> }).NAMES;
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'src', 'commands', 'mydata.ts'), 'utf8') as string;
  const missing: string[] = [];
  for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    const cols = db.all<{ name: string }>(`PRAGMA table_info(${name})`).map((c) => c.name);
    if (!['user_id', 'owner_id', 'lender_id', 'borrower_id', 'from_id', 'to_id', 'voter_id'].some((c) => cols.includes(c))) continue;
    if (!new RegExp(`\\b${name}: \\[`).test(src)) missing.push(name);
  }
  void named;
  assert.deepEqual(missing, [], 'name these in NAMES (src/commands/mydata.ts)');
});
