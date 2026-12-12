import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { award, completionNeeds, has } from '../src/achievements/achievements';
import { ACHIEVEMENTS, BY_ID, HINTS } from '../src/achievements/list';
import { earnedTitles } from '../src/achievements/rewards';
import { balance, wallet } from '../src/core/ledger';
import { ownsPaint } from '../src/profile/styles';
import { SECRET_IDS, secretAchieve, secretStatus } from '../src/site/secrets';

const G = 'g1', A = '111111111111111111', NOW = Date.parse('2026-12-12T12:00:00-05:00');

test('there are 23 Backstage secrets, each secret and hinted, and none names Marquez or Wonder', () => {
  assert.equal(SECRET_IDS.length, 23);
  for (const id of SECRET_IDS) {
    const a = BY_ID[id]!;
    assert.ok(a.secret, id);
    assert.ok(HINTS[id], id);
    assert.doesNotMatch(`${a.name} ${a.desc} ${HINTS[id]}`, /cedar|marquez|wonder/i, id);
  }
  assert.deepEqual([...completionNeeds('backstage')].sort(), [...SECRET_IDS].sort());
  assert.ok(ACHIEVEMENTS.some((a) => a.id === 'complete_backstage'));
});

test('a Backstage secret unlocks once and pays nothing', () => {
  const db = freshDb();
  const before = balance(db, wallet(G, A));
  assert.match(secretAchieve(db, G, A, 'bs_knock_knock', NOW), /Achievement unlocked/);
  assert.equal(secretAchieve(db, G, A, 'bs_knock_knock', NOW), 'Already unlocked.');
  assert.equal(balance(db, wallet(G, A)), before);
  assert.deepEqual(secretStatus(db, A).achievements, ['bs_knock_knock']);
});

test('only Backstage ids can be claimed from the site', () => {
  const db = freshDb();
  assert.equal(secretAchieve(db, G, A, 'day_one', NOW), 'Unknown achievement.');
  assert.equal(secretAchieve(db, G, A, 'complete_backstage', NOW), 'Unknown achievement.');
  assert.ok(!has(db, A, 'day_one'));
});

test('Round Trip needs Soon, Friend from r!404 first', () => {
  const db = freshDb();
  assert.equal(secretAchieve(db, G, A, 'bs_round_trip', NOW), 'Not yet.');
  award(db, G, A, 'soon_friend', NOW);
  assert.match(secretAchieve(db, G, A, 'bs_round_trip', NOW), /Achievement unlocked/);
});

test('finding all 23 gives Behind the Curtain, the Backstage Pass title and the Static paint', () => {
  const db = freshDb();
  award(db, G, A, 'soon_friend', NOW);
  const before = balance(db, wallet(G, A));
  let last = '';
  for (const id of SECRET_IDS) last = secretAchieve(db, G, A, id, NOW);
  assert.ok(has(db, A, 'complete_backstage'));
  assert.match(last, /Behind the Curtain/);
  assert.ok(ownsPaint(db, A, 'static'));
  assert.ok(earnedTitles(db, A).some((t) => t.title === 'Backstage Pass'));
  assert.equal(balance(db, wallet(G, A)), before);
});
