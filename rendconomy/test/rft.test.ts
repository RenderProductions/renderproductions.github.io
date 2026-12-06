import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH, has } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { balance, wallet, audit } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { player } from '../src/core/economy';
import { RFT, rftAchieve, rftCashout, rftStatus } from '../src/games/rft';

const G = 'g1', A = '111111111111111111';

test('File Tycoon: ⬡5 per ⬡1,000 earned, from an allowance that refills over time (no daily cap), never the same earnings twice', () => {
  const db = freshDb();
  const t0 = Date.UTC(2026, 10, 25, 17), HOUR = 3_600_000;
  player(db, G, A, polygons(500), t0);
  const start = balance(db, wallet(G, A));
  assert.equal(rftStatus(db, A, t0).room, 2000, 'a new player starts with two days\' worth');
  assert.match(rftCashout(db, G, A, '{"earned":900}', t0), /Nothing new/);
  assert.match(rftCashout(db, G, A, '{"earned":12345}', t0), /paid ⬡60\.00/);           // 12 thousands
  assert.equal(balance(db, wallet(G, A)) - start, polygons(60));
  assert.match(rftCashout(db, G, A, '{"earned":12345}', t0), /Nothing new/, 'the same earnings never pay twice');
  // a big session: everything that's left in the allowance
  assert.match(rftCashout(db, G, A, '{"earned":1012345}', t0), /paid ⬡1,940\.00[\s\S]*rest keeps/);
  assert.match(rftCashout(db, G, A, '{"earned":1012345}', t0), /all you can for now/);
  // six hours later: a quarter of a day's ⬡1,000 has come back
  assert.match(rftCashout(db, G, A, '{"earned":1012345}', t0 + 6 * HOUR), /paid ⬡250\.00/);
  // three days off: it holds two days' worth, no more
  assert.equal(rftStatus(db, A, t0 + 6 * HOUR + 3 * 24 * HOUR).room, 2000);
  assert.match(rftCashout(db, G, A, '{"earned":-5}', t0), /didn't believe/);
  assert.match(rftCashout(db, G, A, 'nope', t0), /could not be read/);
  assert.equal(RFT.perDay, polygons(1000));
  assert.ok(audit(db).ok);
});

test('File Tycoon achievements unlock in the bot, and only its own', () => {
  const db = freshDb();
  player(db, G, A, polygons(500), 0);
  assert.match(rftAchieve(db, G, A, 'rft_first_byte'), /First Byte/);
  assert.ok(has(db, A, 'rft_first_byte'));
  assert.match(rftAchieve(db, G, A, 'rft_first_byte'), /Already/);
  assert.match(rftAchieve(db, G, A, 'millionaire'), /Unknown/);
  assert.deepEqual(rftStatus(db, A).achievements, ['rft_first_byte']);
});

test('chat pay keeps a fingerprint of the last paid message, never its text', async () => {
  const { fingerprint } = await import('../src/social/chatter.js');
  const a = fingerprint('hello there friends'), b = fingerprint('hello there friends');
  assert.equal(a, b);
  assert.notEqual(a, fingerprint('hello there friend'));
  assert.ok(!a.includes('hello'));
});
