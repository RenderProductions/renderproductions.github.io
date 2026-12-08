import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH, has } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { balance, wallet, audit } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { player } from '../src/core/economy';
import { RFT, maxRate, rftAchieve, rftCashout, rftStatus } from '../src/games/rft';

const G = 'g1', A = '111111111111111111';

test('File Tycoon: no cap, but every cash-out is checked against what the board could have earned', () => {
  const db = freshDb();
  const t0 = Date.UTC(2026, 11, 7, 17), MIN = 60_000;
  player(db, G, A, polygons(500), t0);
  const start = balance(db, wallet(G, A));
  const starter = { wifi_onboard: 1, dl_document: 1, network_binder: 1, uploader: 1, market_basic: 1 };
  const req = (earned: number, board: object = starter, hw = [0, 0, 0, 0, 0]) => JSON.stringify({ earned, hw, board });
  assert.match(rftCashout(db, G, A, req(900), t0), /Nothing new/);
  // the first cash-out under the check: up to the old allowance
  assert.match(rftCashout(db, G, A, req(12345), t0), /paid ⬡5\.40 into your wallet \(⬡0\.60 went to the Bank of Render Vision\)/);
  assert.equal(balance(db, wallet(G, A)) - start, polygons(5.4));
  assert.match(rftCashout(db, G, A, req(12345), t0), /Nothing new/, 'the same earnings never pay twice');
  // ten minutes later, a starter board can't have made a billion
  const r = rftCashout(db, G, A, req(1_000_012_345), t0 + 10 * MIN);
  assert.match(r, /paid|more than your setup/);
  const most = maxRate(starter, [0, 0, 0, 0, 0]) * 600;
  assert.ok(balance(db, wallet(G, A)) - start <= polygons(6) + Math.ceil(most / 1000) * RFT.perThousand, 'no more than the board could earn');
  // a bigger board earns more in the same time
  assert.ok(maxRate({ ...starter, market_premium: 3, encryptor: 1, decoder: 1 }, [0, 0, 0, 3, 0]) > maxRate(starter, [0, 0, 0, 0, 0]) * 5);
  // honest earnings over a real play time are paid in full
  const later = t0 + 120 * MIN;
  const before = balance(db, wallet(G, A));
  const fresh = 50_000;
  const credited0 = Number(rftStatus(db, A, later).credited);
  assert.match(rftCashout(db, G, A, req(credited0 + fresh), later), /paid ⬡22\.50 into your wallet \(⬡2\.50/, 'still under ⬡10,000 today: the Bank takes 10%');
  assert.equal(balance(db, wallet(G, A)) - before, polygons(22.5));
  // hardware nobody could have paid for, and garbage
  assert.match(rftCashout(db, G, A, req(credited0 + fresh + 5000, starter, [4, 0, 0, 0, 0]), later), /didn't believe/, 'The Gregulator on ⬡55,000');
  assert.match(rftCashout(db, G, A, req(-5), t0), /didn't believe/);
  // the compact form the site sends (it has to fit in 200 characters)
  const compact = JSON.stringify({ e: credited0 + fresh + 20_000, h: '00000', b: '0.1,6.1,5.1,20.1,21.1' });
  assert.ok(('__rft cashout ' + compact).length < 200);
  assert.match(rftCashout(db, G, A, compact, later + 60 * MIN), /paid ⬡9\.00/);
  assert.match(rftCashout(db, G, A, 'nope', t0), /could not be read/);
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
