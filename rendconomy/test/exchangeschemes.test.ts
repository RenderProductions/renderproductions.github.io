// Schemes on the Exchange: orders, brokers and shorts on player companies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { RESERVE, audit, balance, ensureAccount, transfer, wallet } from '../src/core/ledger';
import { player } from '../src/core/economy';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { load, tick, TICKERS } from '../src/market/market';
import { seedTreasuries } from '../src/market/treasury';
import { approve, closeCompany, die, found, getCompany, holding, invest } from '../src/companies/companies';
import { checkOrders, checkShorts, hireBroker, brokerOf, brokerTick, listOrders, listShorts, openShort, placeOrder, setBrokerRule } from '../src/market/schemes';
import { quoteAny, tradableAny } from '../src/market/venue';
import { GameError } from '../src/core/errors';

const G = 'guild1', A = 'alice', B = 'bob';
const noon = eastern('2026-11-13T12:00', -5);
const code = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof GameError) return e.code; throw e; } return 'ok'; };

function setup() {
  const db = freshDb();
  tick(db, seededRng(1), noon);
  seedTreasuries(db, noon);
  for (const u of [A, B]) {
    player(db, G, u, 0);
    ensureAccount(db, wallet(G, u), 'wallet', G, u);
    transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(100_000), reason: 'test' });
  }
  found(db, G, A, 'Alice', 'MEOW', 'Meow Inc', TICKERS, noon);
  approve(db, 'MEOW', noon);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(20_000), noon);
  db.run("UPDATE companies SET status = 'public', price = 10, offering_left = 400, history = '[10]' WHERE ticker = 'MEOW'");
  return db;
}
const setPrice = (db: ReturnType<typeof freshDb>, p: number) => db.run("UPDATE companies SET price = ?, history = ? WHERE ticker = 'MEOW'", p, JSON.stringify([10, p]));

test('Exchange orders: a limit buy fills at the price the trade really costs, then a limit sell', () => {
  const db = setup();
  const m = load(db)!;
  assert.ok(tradableAny(db, m, 'meow').player);
  placeOrder(db, G, B, { side: 'buy', kind: 'limit', ticker: 'MEOW', qty: 20, price: polygons(9.5) }, noon);
  setPrice(db, 9.4);   // 20 shares push the fill to about 9.63: above the limit, so it waits
  checkOrders(db, m, noon);
  assert.equal(holding(db, G, B, 'MEOW'), 0);
  setPrice(db, 9);
  checkOrders(db, m, noon);
  assert.equal(holding(db, G, B, 'MEOW'), 20);
  assert.equal(listOrders(db, G, B).length, 0);
  placeOrder(db, G, B, { side: 'sell', kind: 'limit', ticker: 'MEOW', qty: null, price: polygons(12) }, noon);
  setPrice(db, 13);
  checkOrders(db, m, noon);
  assert.equal(holding(db, G, B, 'MEOW'), 0);
  assert.ok(audit(db).ok);
});

test('Exchange orders: an order on a company that closes is cancelled and its money comes back', () => {
  const db = setup();
  const m = load(db)!;
  const before = balance(db, wallet(G, B));
  placeOrder(db, G, B, { side: 'buy', kind: 'limit', ticker: 'MEOW', qty: 10, price: polygons(5) }, noon);
  die(db, getCompany(db, 'MEOW')!, 'Missed upkeep 3 days in a row', noon);
  checkOrders(db, m, noon);
  assert.equal(listOrders(db, G, B).length, 0);
  assert.equal(balance(db, wallet(G, B)), before);
});

test('Exchange brokers: follow rules on a player company', () => {
  const db = setup();
  const m = load(db)!;
  hireBroker(db, G, B, { name: 'Penny Pincher', trait: 'steady' }, noon);
  setBrokerRule(db, brokerOf(db, G, B)!, 'MEOW', 'buyUntil', polygons(11));
  brokerTick(db, brokerOf(db, G, B)!, m, noon, seededRng(2));
  assert.equal(holding(db, G, B, 'MEOW'), 5, 'a steady broker buys 5 a tick');
  setBrokerRule(db, brokerOf(db, G, B)!, 'MEOW', 'sellAt', polygons(14));
  setPrice(db, 15);
  brokerTick(db, brokerOf(db, G, B)!, m, noon, seededRng(2));
  assert.equal(holding(db, G, B, 'MEOW'), 0);
  assert.ok(brokerOf(db, G, B)!.profit > 0);
  assert.ok(audit(db).ok);
});

test('Exchange shorts: no shorting your own company, a cap of 40, and how closing settles them', () => {
  const db = setup();
  const m = load(db)!;
  const q = () => tradableAny(db, m, 'MEOW');
  assert.equal(code(() => openShort(db, m, G, A, q(), 5, noon)), 'short.own');
  assert.equal(code(() => openShort(db, m, G, B, q(), 41, noon)), 'short.max');
  openShort(db, m, G, B, q(), 20, noon);
  // the price going to 0 (it went under): pays out in full
  const before = balance(db, wallet(G, B));
  die(db, getCompany(db, 'MEOW')!, 'Share price hit 0', noon);
  assert.equal(quoteAny(db, m, 'MEOW')!.status, 'bankrupt');
  checkShorts(db, m, noon);
  assert.equal(listShorts(db, G, B).length, 0);
  assert.ok(balance(db, wallet(G, B)) - before >= polygons(200), 'margin back plus the full profit');
  assert.ok(audit(db).ok);
});

test('Exchange shorts: an owner closing their company settles at the last price, not 0', () => {
  const db = setup();
  const m = load(db)!;
  openShort(db, m, G, B, tradableAny(db, m, 'MEOW'), 10, noon);
  const before = balance(db, wallet(G, B));
  closeCompany(db, getCompany(db, 'MEOW')!, noon);
  assert.equal(quoteAny(db, m, 'MEOW')!.status, 'gone');
  checkShorts(db, m, noon);
  assert.equal(listShorts(db, G, B).length, 0);
  assert.equal(balance(db, wallet(G, B)) - before, polygons(50), 'just the margin back: no gain, no loss');
  assert.ok(audit(db).ok);
});
