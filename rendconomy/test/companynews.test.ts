import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { RESERVE, transfer, wallet } from '../src/core/ledger';
import { player } from '../src/core/economy';
import { polygons } from '../src/core/money';
import { approve, companiesTick, found, getCompany, invest, newsOf, salary, upgrade } from '../src/companies/companies';
import { companiesSnapshot } from '../src/site/publish';
import { TICKERS } from '../src/market/market';

const G = 'g', A = 'alice', DAY = 86_400_000, t0 = Date.UTC(2026, 11, 1, 17);

test('Player company news: founding, investing, levelling up, salaries and missed upkeep make the news, newest first', () => {
  const db = freshDb();
  player(db, G, A, 0);
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(100_000), reason: 'test' });
  found(db, G, A, 'Alice', 'MEOW', 'Meow Inc', TICKERS, t0);
  approve(db, 'MEOW', t0);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(20_000), t0 + 1);
  invest(db, getCompany(db, 'MEOW')!, G, A, polygons(50), t0 + 2);          // small change isn't news
  upgrade(db, getCompany(db, 'MEOW')!, t0 + 3);
  salary(db, getCompany(db, 'MEOW')!, polygons(100), t0 + 4);
  // empty the treasury, then let a day pass: upkeep is missed
  const c = getCompany(db, 'MEOW')!;
  transfer(db, { from: `company:MEOW`, to: RESERVE, cents: db.get<{ balance: number }>("SELECT balance FROM accounts WHERE id = 'company:MEOW'")!.balance, reason: 'test' });
  companiesTick(db, t0 + DAY + 5, () => 0.5);
  const kinds = newsOf(db, 'MEOW').map((n) => n.kind);
  assert.deepEqual(kinds, ['missed', 'salary', 'upgrade', 'invest', 'founded']);
  assert.match(newsOf(db, 'MEOW')[3]!.headline, /The CEO puts ⬡20,000\.00 into Meow Inc\./);
  const snap = companiesSnapshot(db, t0 + DAY + 10);
  const pub = snap.companies.find((x) => x.ticker === 'MEOW')!;
  assert.equal(pub.news.length, 5);
  assert.equal(pub.news[0]!.kind, 'missed');
  assert.ok(!Number.isNaN(Date.parse(pub.news[0]!.time)));
  assert.equal(c.ticker, 'MEOW');
});
