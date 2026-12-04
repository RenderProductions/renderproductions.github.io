import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eastern, freshDb } from './helpers';
import { economy } from '../src/config';
import { RESERVE, audit, balance, ensureAccount, transfer, wallet } from '../src/core/ledger';
import { player } from '../src/core/economy';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { ENGINE, TICK_MS } from '../src/market/engine';
import { load, tick, TICKERS } from '../src/market/market';
import { buy, pendingDividends, sell } from '../src/market/trading';
import { SEED, applyMoves, payOwed, seedTreasuries, takeStrapped, treasuryView } from '../src/market/treasury';
import { approve, buyShares, found, getCompany, invest, treasuryId } from '../src/companies/companies';
import { accrue, companyOwed, setDividend } from '../src/companies/dividends';
import { GameError } from '../src/core/errors';

const G = 'guild1', A = 'alice', B = 'bob';
const noon = eastern('2026-11-13T12:00', -5);
const T = (db: ReturnType<typeof freshDb>, t: string) => balance(db, treasuryId(t));
const code = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof GameError) return e.code; throw e; } return 'ok'; };

function openMarket() {
  const db = freshDb();
  tick(db, seededRng(1), noon);
  seedTreasuries(db, noon);
  player(db, G, A, economy.startingCash);
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(200_000), reason: 'test' });
  return db;
}

test('Treasuries: each house company starts with its seed from the Reserve, once', () => {
  const db = openMarket();
  const reserve = balance(db, RESERVE);
  for (const t of TICKERS) assert.equal(T(db, t), polygons(SEED[t]!), t);
  seedTreasuries(db, noon);
  assert.equal(balance(db, RESERVE), reserve, 'seeding again does nothing');
  assert.ok(audit(db).ok, 'no Polygons made or lost');
});

test('Treasuries: buying pays the company, selling is paid by it, and the Reserve covers a shortfall (which is news)', () => {
  const db = openMarket();
  const m = load(db)!;
  const before = T(db, 'BLU'), reserve = balance(db, RESERVE);
  const bought = buy(db, m, { guildId: G, userId: A, ticker: 'BLU', qty: 10 });
  assert.equal(T(db, 'BLU'), before + bought.totalCents, 'the purchase went into BLU\'s treasury');
  assert.equal(balance(db, RESERVE), reserve, 'not into the Reserve');
  // empty BLU's treasury, then sell: the Reserve pays what the treasury can't
  transfer(db, { from: treasuryId('BLU'), to: RESERVE, cents: T(db, 'BLU') - 100, reason: 'test' });
  const r2 = balance(db, RESERVE);
  const sold = sell(db, m, { guildId: G, userId: A, ticker: 'BLU', qty: 10 });
  assert.equal(T(db, 'BLU'), 0, 'the treasury paid everything it had');
  assert.equal(balance(db, RESERVE), r2 - (sold.totalCents - 100), 'the Reserve covered the rest');
  assert.deepEqual(takeStrapped(db), ['BLU'], 'and the next tick makes it news');
  assert.ok(audit(db).ok);
});

test('Treasuries: dividends are paid from the company\'s treasury; a short one still owes the rest', () => {
  const db = openMarket();
  const m = load(db)!;
  const at = (idx: number) => ({ ...m, dividends: { ...m.dividends, BSTG: idx } });
  const base = m.dividends.BSTG ?? 0;
  buy(db, at(base), { guildId: G, userId: A, ticker: 'BSTG', qty: 100 });
  const p = pendingDividends(db, at(base + 2), G, A);          // ⬡2 a share: ⬡200 owed
  assert.ok(Math.abs(p.owed.BSTG! - 200) < 1e-9);
  // the treasury only has ⬡150 left
  transfer(db, { from: treasuryId('BSTG'), to: RESERVE, cents: T(db, 'BSTG') - polygons(150), reason: 'test' });
  const w = balance(db, wallet(G, A));
  const paid = payOwed(db, G, A, [{ table: 'holdings', ticker: 'BSTG', owed: p.owed.BSTG! }], noon);
  assert.equal(paid.BSTG, polygons(150));
  assert.equal(balance(db, wallet(G, A)), w + polygons(150));
  const left = pendingDividends(db, at(base + 2), G, A);
  assert.ok(Math.abs(left.owed.BSTG! - 50) < 1e-9, `⬡50 still owed, got ${left.owed.BSTG}`);
  assert.ok(audit(db).ok);
});

test('Treasuries: the engine sees free money (after owed dividends) and the shares players hold', () => {
  const db = openMarket();
  const m = load(db)!;
  const at = (idx: number) => ({ ...m, dividends: { ...m.dividends, RRM: idx } });
  buy(db, at(0), { guildId: G, userId: A, ticker: 'RRM', qty: 50 });
  const v = treasuryView(db, at(1));                            // ⬡1 a share earned, not collected: ⬡50 owed
  assert.equal(v.held.RRM, 50);
  assert.ok(Math.abs(v.treasuries.RRM! - (T(db, 'RRM') / 100 - 50)) < 1e-6);
});

test('Treasuries: the engine earns revenue while open, and a board can\'t promise more than its treasury covers', () => {
  const C = ENGINE.COMPANIES.map((c) => c.id);
  const rng = seededRng(7);
  const rand = () => rng.next();
  let r = ENGINE.tick({ now: noon, rand, treasuries: Object.fromEntries(C.map((c) => [c, 1_000_000])), held: {} });
  let revenue = 0;
  for (let i = 1; i <= 24; i++) {                               // two hours, open
    r = ENGINE.tick({ old: r.data, state: r.state, now: noon + i * TICK_MS, rand, treasuries: Object.fromEntries(C.map((c) => [c, 1_000_000])), held: {} });
    revenue += (r.moves ?? []).filter((mv) => mv.kind === 'revenue').reduce((s, mv) => s + mv.polys, 0);
  }
  assert.ok(revenue > 0, 'revenue comes in while the market is open');
  // BSTG's treasury can't cover a quarter of a day for a million shares: its dividend stops at once
  r = ENGINE.tick({ old: r.data, state: r.state, now: noon + 25 * TICK_MS, rand, treasuries: { ...Object.fromEntries(C.map((c) => [c, 1_000_000])), BSTG: 10 }, held: { BSTG: 1_000_000 } });
  const bstg = r.data.companies.find((c) => c.id === 'BSTG') as unknown as { divRate: number; treasury: number };
  assert.equal(bstg.divRate, 0, 'suspended');
  assert.ok(typeof bstg.treasury === 'number');
});

test('Treasuries: the bot carries out the engine\'s moves, never more than there is', () => {
  const db = openMarket();
  const t = T(db, 'NACH'), reserve = balance(db, RESERVE);
  applyMoves(db, [{ id: 'NACH', kind: 'revenue', polys: 500 }, { id: 'NACH', kind: 'invest', polys: 1000 }, { id: 'NACH', kind: 'withdraw', polys: 10_000_000 }], noon);
  assert.equal(T(db, 'NACH'), 0, 'a cash-out takes at most what\'s there');
  assert.equal(balance(db, RESERVE), reserve + t, 'and it went back to the Reserve');
  assert.ok(audit(db).ok);
});

test('Player company dividends: the CEO sets them, they grow while open, pay from the treasury, and pause when it can\'t cover a day', () => {
  const db = openMarket();
  player(db, G, B, polygons(100_000));
  ensureAccount(db, wallet(G, B), 'wallet', G, B);
  found(db, G, A, 'Alice', 'MEOW', 'Meow Inc', TICKERS, noon);
  approve(db, 'MEOW', noon);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(50_000), noon);
  db.run("UPDATE companies SET status = 'public', price = 10, offering_left = 1000 WHERE ticker = 'MEOW'");   // as if it had gone public
  const c = getCompany(db, 'MEOW')!;
  assert.equal(code(() => setDividend(db, c, B, 1)), 'co.owner');
  assert.equal(code(() => setDividend(db, c, A, 5)), 'co.div', 'more than 3% a day');
  buyShares(db, G, B, getCompany(db, 'MEOW')!, 10, noon);
  setDividend(db, getCompany(db, 'MEOW')!, A, 2);
  assert.equal(getCompany(db, 'MEOW')!.div_rate, 0.02);
  accrue(db, true, noon);                                      // starts the clock
  accrue(db, true, noon + 15 * 60_000);                         // 15 minutes open
  const price = getCompany(db, 'MEOW')!.price;
  const expect = 10 * price * 0.02 * (15 / (18 * 60));
  const owed = companyOwed(db, G, B);
  assert.equal(owed.length, 1);
  assert.ok(Math.abs(owed[0]!.owed - expect) < 1e-6, `${owed[0]!.owed} vs ${expect}`);
  accrue(db, false, noon + 30 * 60_000);                        // closed: nothing grows
  assert.ok(Math.abs(companyOwed(db, G, B)[0]!.owed - expect) < 1e-6);
  // drain the treasury: dividends pause
  transfer(db, { from: treasuryId('MEOW'), to: RESERVE, cents: T(db, 'MEOW'), reason: 'test' });
  accrue(db, true, noon + 45 * 60_000);
  assert.equal(getCompany(db, 'MEOW')!.div_rate, 0, 'paused');
  assert.ok(audit(db).ok);
});
