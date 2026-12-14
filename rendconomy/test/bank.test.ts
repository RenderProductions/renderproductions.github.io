// The Bank of Render Vision (December 2026): payouts are minted, the Bank keeps a slice of what players earn,
// site cash-outs pay a bigger slice the more is cashed out in a day, and Marquez keeps his share of sales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANK_REAL, eastern, freshDb } from './helpers';
import { BANK, payFromReserve, player, siteCut, siteSlice } from '../src/core/economy';
import { RESERVE, audit, balance, storeAccount, transfer, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { buy, restock, sellBack } from '../src/shop/shop';

const G = 'g1', A = '111111111111111111';
const real = <T>(fn: () => T): T => {
  const was = { slice: BANK.slice, marquez: BANK.marquez };
  Object.assign(BANK, BANK_REAL);
  try { return fn(); } finally { Object.assign(BANK, was); }
};

test('a payout is new money: the player gets 90%, the Bank keeps 10% and grows', () => real(() => {
  const db = freshDb(), now = eastern('2026-12-07T12:00', -5);
  player(db, G, A, 0, now);
  const bank = balance(db, RESERVE);
  const paid = payFromReserve(db, 0, { to: wallet(G, A), cents: polygons(100), reason: 'work.shift', guildId: G, actorId: A, now });
  assert.equal(paid, polygons(90));
  assert.equal(balance(db, wallet(G, A)), polygons(90));
  assert.equal(balance(db, RESERVE) - bank, polygons(10), 'the Bank keeps its slice');
  // a crew bank or a pot gets the whole amount; only wallets pay the slice
  assert.ok(audit(db).ok, 'every Polygon is still accounted for');
}));

test('payouts no longer shrink or stop when the Bank is low', () => real(() => {
  const db = freshDb(polygons(1)), now = eastern('2026-12-07T12:00', -5);
  player(db, G, A, 0, now);
  assert.equal(payFromReserve(db, polygons(25_000_000), { to: wallet(G, A), cents: polygons(500), reason: 'daily', guildId: G, now }), polygons(450));
}));

test('site cash-outs: brackets, counted over the whole day so splitting doesn\'t help', () => {
  assert.equal(siteSlice(polygons(1_000)), polygons(100), '10% up to ⬡10,000');
  assert.equal(siteSlice(polygons(50_000)), polygons(1_000 + 8_000), '20% from ⬡10,000 to ⬡100,000');
  assert.equal(siteSlice(polygons(2_000_000)), polygons(1_000 + 18_000 + 665_000), '35% above ⬡100,000 (Read the Room took away the 50% bracket)');
  const db = freshDb(), now = eastern('2026-12-07T12:00', -5);
  let split = 0;
  for (let i = 0; i < 10; i++) split += siteCut(db, A, polygons(5_000), now);
  assert.equal(split, siteSlice(polygons(50_000)), 'ten ⬡5,000 cash-outs pay the same as one ⬡50,000');
  assert.equal(siteCut(db, A, polygons(1_000), now + 86_400_000), polygons(100), 'a new day starts at 10% again');
});

test('Marquez keeps 60% of a sale, buys back from his own pocket, and is on the Polygons board', () => real(() => {
  const db = freshDb(), now = eastern('2026-12-07T12:00', -5), rng = seededRng(3);
  player(db, G, A, 0, now);
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(10_000), reason: 'mod.give' });
  restock(db, rng, G, now);
  const bank = balance(db, RESERVE);
  const b = buy(db, rng, G, A, 'coffee', 2, now);
  const spent = polygons(10_000) - balance(db, wallet(G, A));
  assert.ok(b && spent > 0);
  assert.equal(balance(db, storeAccount(G)), Math.floor(spent * 0.6));
  assert.equal(balance(db, RESERVE) - bank, spent - Math.floor(spent * 0.6));
  const till = balance(db, storeAccount(G));
  const back = sellBack(db, G, A, 'coffee', 1, now);
  assert.equal(balance(db, storeAccount(G)), till - back.paid, 'his own money');
  assert.ok(audit(db).ok);
}));

// ---------------------------------------------------------------- moods, the rate, company loans
import { BANK_MOODS, MOODS, bankState, clearBankCache, debtOf, lendToCompany, repayFromRevenue } from '../src/core/bank';
import { ensureAccount, mint } from '../src/core/ledger';
import { quote } from '../src/shop/shop';

const moods = <T>(fn: () => T): T => { BANK_MOODS.on = true; try { return fn(); } finally { BANK_MOODS.on = false; } };

test('the mood follows how much of the money is in the vault', () => moods(() => {
  const db = freshDb(polygons(1_000_000)), now = eastern('2026-12-07T12:00', -5);
  player(db, G, A, 0, now);
  assert.equal(bankState(db, now).mood, 'flush', 'all the money is in the vault');
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(700_000), reason: 'mod.give' });
  clearBankCache(db);
  assert.equal(bankState(db, now).mood, 'steady', '30% in the vault');
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(150_000), reason: 'mod.give' });
  clearBankCache(db);
  assert.equal(bankState(db, now).mood, 'tight', '15%');
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(100_000), reason: 'mod.give' });
  clearBankCache(db);
  const st = bankState(db, now);
  assert.equal(st.mood, 'crisis', '5%');
  // in a crisis: payouts down 5%, Marquez up 20%
  const paid = payFromReserve(db, 0, { to: wallet(G, A), cents: polygons(100), reason: 'work.shift', guildId: G, now });
  assert.equal(paid, polygons(95));
  const was = BANK_MOODS.on; BANK_MOODS.on = false;
  const calm = quote(db, G, 'coffee', A, now).each;
  BANK_MOODS.on = was;
  assert.equal(quote(db, G, 'coffee', A, now).each, Math.round(calm * MOODS.crisis.prices));
  // site cash-outs and sales back aren't moved by the mood
  assert.equal(payFromReserve(db, 0, { to: wallet(G, A), cents: polygons(100), reason: 'estate.sell', guildId: G, now }), polygons(100));
}));

test('company loans: the Bank covers a short treasury, the debt grows by the rate and is repaid from revenue', () => moods(() => {
  const db = freshDb(polygons(1_000_000)), now = eastern('2026-12-07T12:00', -5);
  assert.match(lendToCompany(db, 'NACH', polygons(10_000), now), /NACH borrows ⬡10,000\.00 from the Bank of Render Vision/);
  const later = now + 86_400_000;
  const rate = bankState(db, later).info.rate;
  assert.equal(debtOf(db, 'NACH', later), Math.round(polygons(10_000) * (1 + rate)), 'a day of interest');
  ensureAccount(db, 'company:NACH', 'company', null, null, now);
  mint(db, polygons(4_000), 'test');
  transfer(db, { from: RESERVE, to: 'company:NACH', cents: polygons(4_000), reason: 'treasury.revenue' });
  const bank = balance(db, RESERVE);
  const back = repayFromRevenue(db, 'NACH', 'company:NACH', polygons(4_000), later);
  assert.equal(back, polygons(2_000), 'half the revenue');
  assert.equal(balance(db, RESERVE) - bank, back);
  assert.equal(debtOf(db, 'NACH', later), Math.round(polygons(10_000) * (1 + rate)) - polygons(2_000));
}));
