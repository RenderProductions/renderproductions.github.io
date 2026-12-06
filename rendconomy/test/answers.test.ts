// Every answer can be pressed: shift tasks, odd jobs and TODD's drop-ins all come with buttons, so the bot
// never needs to read what people type (Discord's Message Content permission). Typing still works where it can.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx } from '../src/commands/types';
import { botConfig } from '../src/config';
import { balance, wallet } from '../src/core/ledger';
import { seededRng } from '../src/core/rng';
import { execute, press } from '../src/discord/router';
import { KINDS, isRight, makeTask } from '../src/work/tasks';
import { makeJob } from '../src/commands/connections';
import { chatPay, pressDrop, question, startDrop } from '../src/social/chatter';

test('every shift task has buttons, and exactly the right one passes', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const [style, kinds] of Object.entries(KINDS)) for (const kind of kinds) for (const tier of [0, 3]) {
      const t = makeTask(style, seededRng(seed), { kind, tier });
      assert.ok(t.choices?.length, `${style} ${kind} has buttons`);
      if (t.steps) { assert.ok(isRight(t, t.steps.join(' '))); continue; }
      if (t.pickAll) { assert.ok(isRight(t, [...t.pickAll].sort().join(' '))); continue; }   // Raid Alert: every bot, any order
      const right = t.choices!.filter((c) => isRight(t, c.value));
      assert.equal(right.length, 1, `${style} ${kind} tier ${tier} seed ${seed}: one right button (${t.choices!.map((c) => c.label).join(', ')}; ${t.shown})`);
    }
  }
});

test('odd jobs: four buttons, one right; pressing it pays', async () => {
  for (let seed = 1; seed <= 80; seed++) {
    const j = makeJob(seededRng(seed));
    assert.equal(j.choices!.length, 4, j.prompt);
    assert.equal(j.choices!.filter((c) => c === j.answer).length, 1, j.prompt);
  }
  const db = freshDb();
  const ctx = (u = '111111111111111111'): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now: 1_000_000_000, guildId: 'g1', channelId: 'c', user: { id: u, name: 'A' }, isOwner: false, isMod: false, notes: [] });
  await execute(find('balance')!, ctx(), {});
  const r = await execute(find('oddjob')!, ctx(), {});
  const row = r.buttons![0]!;
  assert.equal(row.length, 4);
  assert.match(press(ctx('222222222222222222'), row[0]!.id).notice ?? '', /another player/);
  const before = balance(db, wallet('g1', '111111111111111111'));
  // press the right one
  const job = db.get<{ state: string }>("SELECT state FROM sessions WHERE kind = 'oddjob'")!;
  const st = JSON.parse(job.state) as { answer: string; choices: string[] };
  const out = press(ctx(), row[st.choices.indexOf(st.answer)]!.id);
  assert.match(JSON.stringify(out.followUp), /Odd job done/);
  assert.ok(balance(db, wallet('g1', '111111111111111111')) > before);
});

test('drop-ins: buttons, one guess each, the first right press wins', async () => {
  for (let seed = 1; seed <= 80; seed++) {
    const q = question(null, seededRng(seed));
    assert.ok(q.choices.length >= 2, q.q);
    assert.ok(q.choices.includes(q.shown), q.q);
  }
  const db = freshDb();
  const ctx = (u: string): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now: 1_000_000_000, guildId: 'g1', channelId: 'chan', user: { id: u, name: u.slice(0, 1) }, isOwner: false, isMod: false, notes: [] });
  const drop = startDrop(null, 'g1', 'chan', 1_000_000_000, seededRng(4));
  const right = drop.choices.indexOf(drop.shown), wrong = right === 0 ? 1 : 0;
  assert.match((pressDrop(ctx('1'), drop.endsAt, wrong) as { notice: string }).notice, /You're out/);
  assert.match((pressDrop(ctx('1'), drop.endsAt, right) as { notice: string }).notice, /already guessed/);
  await execute(find('balance')!, ctx('2'), {});
  assert.ok('won' in pressDrop(ctx('2'), drop.endsAt, right));
  assert.match((pressDrop(ctx('3'), drop.endsAt, right) as { notice: string }).notice, /over/);
});

test('chat pay without message text: still paid, still capped by the cooldown', async () => {
  const db = freshDb();
  let now = 1_000_000_000;
  const ctx = (): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now, guildId: 'g1', channelId: 'c', user: { id: '1', name: 'A' }, isOwner: false, isMod: false, notes: [] });
  await execute(find('balance')!, ctx(), {});
  assert.ok(chatPay(ctx(), null) > 0);
  assert.equal(chatPay(ctx(), null), 0, 'cooldown');
  now += 120_000;
  assert.ok(chatPay(ctx(), null) > 0, 'no repeat check without text');
});

test('what-next hints: once, and only for new players', async () => {
  const db = freshDb();
  let now = 1_000_000_000;
  const ctx = (u: string): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now, guildId: 'g1', channelId: 'c', user: { id: u, name: 'A' }, isOwner: false, isMod: false, notes: [] });
  const first = await execute(find('daily')!, ctx('1'), {});
  assert.match(JSON.stringify(first), /Next: get a job/);
  now += 25 * 3_600_000;
  assert.doesNotMatch(JSON.stringify(await execute(find('daily')!, ctx('1'), {})), /Next: get a job/, 'once');
  await execute(find('balance')!, ctx('2'), {});
  now += 8 * 24 * 3_600_000;
  assert.doesNotMatch(JSON.stringify(await execute(find('daily')!, ctx('2'), {})), /Next:/, 'not for players who have been around');
});
