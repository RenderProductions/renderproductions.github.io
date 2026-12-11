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

// boards, built with the game's own engine (the same file the page runs)
import { createRequire } from 'node:module';
import { RFT_ENGINE_FILE, RFT_DATA_FILE, rftBoard, rftCost, rftRate } from '../src/games/rft';
import fs from 'node:fs';
const E = createRequire(__filename)(RFT_ENGINE_FILE);
const D = E.prepare(JSON.parse(fs.readFileSync(RFT_DATA_FILE, 'utf8')));
function starter() {
  const W = E.world(D);
  const m = E.addNode(W, 'wifi_onboard'), d = E.addNode(W, 'dl_document'), u = E.addNode(W, 'uploader'), k = E.addNode(W, 'market_basic');
  W.wires = [[m, 0, d, 0], [d, 0, u, 0], [m, 1, u, 1], [u, 0, k, 0]].map(([a, ap, b, bp]) => ({ fromNode: a, fromPort: ap, toNode: b, toPort: bp }));
  return W;
}
function bigger() {
  const W = starter();
  W.hw.nic = 1;
  const ids = Object.keys(W.nodes);
  const sc = E.addNode(W, 'scanner'), pm = E.addNode(W, 'market_premium');
  // downloader → scanner → uploader, and a second market
  W.wires = W.wires.filter((w: { fromNode: string; toNode: string }) => !(w.fromNode === ids[1] && w.toNode === ids[2]));
  W.wires.push({ fromNode: ids[1], fromPort: 0, toNode: sc, toPort: 0 }, { fromNode: sc, fromPort: 0, toNode: ids[2], toPort: 0 }, { fromNode: ids[2], fromPort: 0, toNode: pm, toPort: 0 });
  return W;
}

test('File Tycoon engine: the same board earns the same, whatever the step, and packs both ways', () => {
  const a = starter(), b = starter();
  for (let i = 0; i < 4000; i++) E.step(D, a, 0.05);
  for (let i = 0; i < 2000; i++) E.step(D, b, 0.1);
  assert.ok(Math.abs(a.totalEarned - b.totalEarned) / a.totalEarned < 0.02, 'frame rate changes nothing');
  const p = E.pack(D, bigger());
  assert.equal(E.pack(D, E.unpack(D, p)), p);
  assert.equal(E.unpack(D, p.replace(/^h=\d/, 'h=9')), null, 'no hardware tier 9');
  assert.equal(E.unpack(D, p + ',0.0.0.0'), null, 'no wire from a module into itself');
  assert.ok(rftRate(bigger()) > rftRate(starter()), 'a better board earns more');
  assert.equal(rftCost(starter()), 100, 'the first modem, uploader and market are free');
});

test('File Tycoon: a cash-out runs the real board, and pays no more than it could have earned', () => {
  const db = freshDb();
  const t0 = Date.UTC(2026, 11, 7, 17), MIN = 60_000;
  player(db, G, A, polygons(500), t0);
  const start = balance(db, wallet(G, A));
  const req = (e: number, W = starter()) => JSON.stringify({ e, p: E.pack(D, W) });
  assert.match(rftCashout(db, G, A, req(900), t0), /Nothing new/);
  assert.match(rftCashout(db, G, A, JSON.stringify({ e: 50_000, h: '00000', b: '0.1' }), t0), /Refresh the game/, 'an old page is told to refresh');
  // the first cash-out: two weeks of a starter board covers this easily
  assert.match(rftCashout(db, G, A, req(12_345), t0), /paid ⬡5\.40 into your wallet \(⬡0\.60 went to the Bank of Render Vision\)/);
  assert.equal(balance(db, wallet(G, A)) - start, polygons(5.4));
  assert.match(rftCashout(db, G, A, req(12_345), t0), /Nothing new/, 'the same earnings never pay twice');
  // ten minutes later, a starter board can't have made a billion
  const before = balance(db, wallet(G, A));
  assert.match(rftCashout(db, G, A, req(1_000_012_345), t0 + 10 * MIN), /paid|more than your board/);
  const most = rftRate(starter()) * RFT.slack * 600;
  assert.ok(balance(db, wallet(G, A)) - before <= Math.ceil(most / 1000) * RFT.perThousand, 'no more than the board could earn');
  // a board nobody could have paid for yet is not believed: the last board is used
  const huge = bigger(); huge.hw.cpu = 4;   // The Gregulator
  const r = rftCashout(db, G, A, req(1_000_012_345, huge), t0 + 70 * MIN);
  assert.ok(/last board/.test(r) || /more than your board/.test(r), r);
  // garbage
  assert.match(rftCashout(db, G, A, JSON.stringify({ e: -5, p: 'h=00000;m=;w=' }), t0), /didn't believe/);
  assert.match(rftCashout(db, G, A, JSON.stringify({ e: 5000, p: 'h=00000;m=zz:0;w=' }), t0), /didn't believe/);
  assert.match(rftCashout(db, G, A, 'nope', t0), /could not be read/);
  assert.ok(audit(db).ok);
});

test('File Tycoon: a new save starts counting from zero, without paying anything twice', () => {
  const db = freshDb();
  const t0 = Date.UTC(2026, 11, 10, 17), MIN = 60_000;
  player(db, G, A, polygons(500), t0);
  const req = (e: number) => JSON.stringify({ e, p: E.pack(D, starter()) });
  assert.match(rftCashout(db, G, A, req(50_000), t0), /paid/);
  assert.equal(rftStatus(db, A).credited, 50_000);
  // a fresh board (another browser, or starting over) has earned 3,000 in its first half hour
  const before = balance(db, wallet(G, A));
  assert.match(rftCashout(db, G, A, req(3_000), t0 + 30 * MIN), /paid/, 'a lower total is a new save, not nothing');
  assert.ok(balance(db, wallet(G, A)) > before, 'and the wallet goes up');
  assert.equal(rftStatus(db, A).credited, 3_000);
  assert.match(rftCashout(db, G, A, req(3_000), t0 + 31 * MIN), /Nothing new/, 'the new save never pays twice either');
  assert.ok(audit(db).ok);
});

test('File Tycoon: someone new who claims a fortune with a board they could never have bought gets nothing', () => {
  const db = freshDb();
  player(db, G, A, polygons(500), 0);
  const huge = bigger(); huge.hw = { cpu: 4, ram: 4, storage: 4, nic: 4, cooler: 4 };
  assert.match(rftCashout(db, G, A, JSON.stringify({ e: 50_000, p: E.pack(D, huge) }), Date.UTC(2026, 11, 9)), /didn't believe/);
  assert.ok(rftBoard(E.pack(D, huge)));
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
