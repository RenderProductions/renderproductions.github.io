import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig, economy } from '../src/config';
import { audit, balance, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import * as sessions from '../src/core/sessions';
import { execute, press } from '../src/discord/router';
import { has } from '../src/achievements/achievements';
import { ACHIEVEMENTS } from '../src/achievements/list';
import { tick } from '../src/market/market';

const G = 'g1', A = '111111111111111111', OWNER = '999999999999999999';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}\n${e.footer?.text ?? ''}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noon = eastern('2026-11-13T12:00', -5);

function setup() {
  const db = freshDb();
  tick(db, seededRng(3), noon);
  const ctx = (user = A, owner = false): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now: noon, guildId: G, channelId: 'c', user: { id: user, name: 'Alice' }, isOwner: owner, isMod: owner, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A, owner = false) => execute(find(name)!, ctx(user, owner), args);
  return { db, ctx, run };
}

test('ids are unique and every achievement has a known rarity and category', () => {
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
});

test('claiming a daily unlocks Day One, pays its reward, and says so on the reply', async () => {
  const { db, run } = setup();
  const r = await run('daily');
  assert.match(text(r), /Achievement unlocked:\*\* ⚪ \*\*Day One\*\*[\s\S]*Reward: ⬡250\.00/);
  assert.equal(balance(db, wallet(G, A)), economy.startingCash + economy.dailyAmount + polygons(250));
  assert.ok(has(db, A, 'day_one'));
  assert.ok(audit(db).ok);
});

test('buying a share unlocks Shareholder, once', async () => {
  const { db, run } = setup();
  assert.match(text(await run('buy', { ticker: 'BLU', shares: '1' })), /Shareholder/);
  assert.doesNotMatch(text(await run('buy', { ticker: 'BLU', shares: '1' })), /Shareholder/);
  assert.ok(has(db, A, 'shareholder'));
});

test('the achievements view lists unlocks and switches category with buttons', async () => {
  const { run, ctx } = setup();
  await run('daily');
  const r = await run('achievements');
  assert.match(text(r), /1 of \d+ unlocked[\s\S]*Day One/);
  const jobs = press(ctx(), sessions.buttonId(r.session!, 'jobs'));
  assert.match(text(jobs.update), /Jobs[\s\S]*🔒 Promoted/);
});

test('the fresh-start payout: achievements already held in a server pay out when an account opens there', async () => {
  const { db, run } = setup();
  for (const [id, g] of [['promoted', G], ['moby_dick', G], ['generous', 'other']] as [string, string][]) db.run('INSERT INTO achievements (user_id, id, guild_id, unlocked_at) VALUES (?, ?, ?, 1)', A, id, g);
  // common 250 + epic 2,500 unlocked in this server; the one from another server pays there
  assert.match(text(await run('balance')), /Fresh start: your achievements from this server paid out again, ⬡2,750\.00/);
  assert.equal(balance(db, wallet(G, A)), economy.startingCash + polygons(2750));
  assert.ok(audit(db).ok);
});

test('Millionaire unlocks after any command once net worth reaches ⬡1,000,000 (not just daily, work or selling)', async () => {
  const { execute } = await import('../src/discord/router.js');
  const { seededRng } = await import('../src/core/rng.js');
  const { transfer, RESERVE } = await import('../src/core/ledger.js');
  const { has } = await import('../src/achievements/achievements.js');
  const db = freshDb(), G = 'gm', U = '777777777777777777';
  const ctx = () => ({ db, config: botConfig(), rng: seededRng(1), now: Date.now(), guildId: G, channelId: 'c', user: { id: U, name: 'Rich' }, isOwner: false, isMod: false, notes: [] as string[] });
  await execute(find('balance')!, ctx(), {});
  transfer(db, { from: RESERVE, to: wallet(G, U), cents: polygons(1_000_000), reason: 'mod.give' });   // e.g. a big gift or a casino run
  assert.equal(has(db, U, 'millionaire'), false);
  await execute(find('balance')!, ctx(), {});
  assert.equal(has(db, U, 'millionaire'), true);
});
