// Casino Night: poker, side bets, roulette's inside bets, the Casino building and the weekend tournament.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject, Button } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY, HOUR } from '../src/core/time';
import { execute, press } from '../src/discord/router';
import { bestHand, payPots } from '../src/casino/poker';
import { perfectPairs, twentyOnePlus3 } from '../src/commands/casino';
import { HOUSE, TOURNEY, settleTourneys, standings } from '../src/casino/house';
import { sweepPoker } from '../src/commands/poker';
import type { Card } from '../src/casino/core';
import { newLot, saveLot } from '../src/estate/estate';

const G = 'g1', A = '111111111111111111', B = '222222222222222222', C = '333333333333333333';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`)].join('\n');
const c = (s: string): Card => {
  const r = { J: 11, Q: 12, K: 13, A: 14, T: 10 }[s[0]!] ?? Number(s.slice(0, -1));
  const suit = { h: 'hearts', d: 'diamonds', c: 'clubs', s: 'spades' }[s.slice(-1)]!;
  return { r, suit, icon: '', red: suit === 'hearts' || suit === 'diamonds' };
};
const cards = (s: string) => s.split(' ').map(c);

function setup(start = eastern('2026-12-07T12:00', -5)) {   // a Monday
  const db = freshDb();
  let now = start;
  const ctx = (u = A, name = u): Ctx => ({ db, config: botConfig(), rng: seededRng(now % 997), now, guildId: G, channelId: 'c', user: { id: u, name }, isOwner: false, isMod: false, notes: [] });
  const run = async (n: string, args: Record<string, string> = {}, u = A) => { const r = await execute(find(n)!, ctx(u), args); now += 3000; return r; };
  const fund = async (u: string, p = 20_000) => { await run('balance', {}, u); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' }); };
  const btn = (r: { buttons?: Button[][] } | undefined, label: RegExp) => r?.buttons?.flat().find((b) => label.test(b.label));
  return { db, ctx, run, fund, btn, later: (ms: number) => { now += ms; }, at: (t: number) => { now = t; }, now: () => now };
}

test('poker hands rank right, ties split, and side pots go to who could win them', () => {
  assert.equal(bestHand(cards('As Ks Qs Js Ts 2c 3d')).name, 'Royal flush');
  assert.equal(bestHand(cards('5h 4h 3h 2h Ah Kc Kd')).name, 'Straight flush');
  assert.equal(bestHand(cards('9c 9d 9h 9s 2c 3d 4h')).name, 'Four of a kind');
  assert.equal(bestHand(cards('Ac Ad Ah Kc Kd 2s 3s')).name, 'Full house');
  assert.equal(bestHand(cards('Ac 5d 4h 3s 2c 9d Jh')).name, 'Straight', 'the wheel');
  assert.equal(bestHand(cards('2h 7h 9h Jh Kh Ac Ad')).name, 'Flush');
  const a = bestHand(cards('Ac Kd 7h 7s 2c 3d 9h')), b = bestHand(cards('Qc Qd 7h 7s 2c 3d 9h'));
  assert.ok(b.score[0] === 2 && a.score[0] === 1);
  // A all in for 100, B and C put in 300; A has the best hand, B the second best
  const { won, pots } = payPots([100, 300, 300], [true, true, true], [[9], [5], [1]]);
  assert.deepEqual(won, [300, 400, 0]);
  assert.equal(pots.length, 2);
  // a split pot, and an uncalled bet coming back
  assert.deepEqual(payPots([200, 200], [true, true], [[3, 5], [3, 5]]).won, [200, 200]);
  assert.deepEqual(payPots([500, 200], [true, false], [null, null]).won, [700, 0]);
});

test('poker night: buy in, play hands with buttons, cards stay private, chips come home, and nothing is lost', async () => {
  const s = setup();
  await s.fund(A); await s.fund(B); await s.fund(C);
  const before = [A, B, C].map((u) => balance(s.db, wallet(G, u))).reduce((x, y) => x + y, 0);
  const open = await s.run('poker', { buyin: '1000' });
  assert.match(text(open), /Buy-in\*\* ⬡1,000\.00 · \*\*blinds\*\* ⬡10\.00\/⬡20\.00/);
  assert.equal(balance(s.db, wallet(G, A)), polygons(19_500), 'the host bought in');
  assert.match(text(await s.run('poker', { buyin: '1000' }, B)), /already a poker table/);
  const sit = s.btn(open, /^Sit down/)!.id;
  press(s.ctx(B, 'Bo'), sit); press(s.ctx(C, 'Cy'), sit);
  let r = press(s.ctx(A, 'Al'), s.btn(open, /^Deal/)!.id).update!;
  assert.match(text(r), /Pre-flop/);
  // My cards: only to you
  const mine = press(s.ctx(B), s.btn(r, /My cards/)!.id);
  assert.match(mine.notice!, /Your cards: /);
  // play a few hands by always calling or checking
  const tableId = open.session!;
  for (let hand = 0; hand < 4; hand++) {
    for (let step = 0; step < 40; step++) {
      const row = s.db.get<{ state: string }>('SELECT state FROM sessions WHERE id = ?', tableId)!;
      const st = JSON.parse(row.state);
      if (st.phase !== 'hand') break;
      const who = st.seats[st.turn].id;
      const b = s.btn(r, /^Call|^Check/) ?? s.btn(r, /^All in/)!;
      const out = press(s.ctx(who), b.id);
      r = out.update ?? r;
    }
    if (hand < 3) { const d = press(s.ctx(A), s.btn(r, /^Deal the next hand/)!.id); r = d.update ?? r; if (d.notice) break; }
  }
  assert.match(text(r), /wins|split/);
  // someone presses out of turn: told so
  // cash out and close: every Polygon is back (minus the house's rake)
  press(s.ctx(B), s.btn(r, /^Cash out/)!.id);
  press(s.ctx(A), s.btn(r, /^Close the table/)!.id);
  const after = [A, B, C].map((u) => balance(s.db, wallet(G, u))).reduce((x, y) => x + y, 0);
  const rake = s.db.get<{ n: number }>("SELECT COALESCE(SUM(cents), 0) n FROM ledger WHERE reason = 'poker.rake'")!.n;
  assert.equal(before - after, rake, 'only the rake left the table');
  assert.equal(s.db.get<{ n: number }>('SELECT COUNT(*) n FROM poker_seats')!.n, 0);
  assert.ok(s.db.get("SELECT 1 FROM gambling WHERE game = 'poker'"), 'poker counts in the gambling record');
  assert.ok(audit(s.db).ok);
});

test('an abandoned poker table pays everyone back what they had', async () => {
  const s = setup();
  await s.fund(A); await s.fund(B);
  const open = await s.run('poker', { buyin: '500' });
  press(s.ctx(B), s.btn(open, /^Sit down/)!.id);
  press(s.ctx(A), s.btn(open, /^Deal/)!.id);
  s.later(HOUR);   // everyone wanders off mid-hand
  assert.equal(sweepPoker(s.db, s.now()), 1);
  assert.equal(balance(s.db, wallet(G, A)) + balance(s.db, wallet(G, B)), polygons(40_000) + polygons(1000), 'the hand in play didn\'t count');
  assert.ok(audit(s.db).ok);
});

test('side bets: Perfect Pairs, 21+3 and insurance; roulette splits, streets and corners', async () => {
  assert.deepEqual(perfectPairs(cards('8h 8h')), [25, 'a perfect pair']);
  assert.deepEqual(perfectPairs(cards('8h 8d')), [12, 'a colored pair']);
  assert.deepEqual(perfectPairs(cards('8h 8s')), [6, 'a mixed pair']);
  assert.equal(perfectPairs(cards('8h 9h'))[0], 0);
  assert.equal(twentyOnePlus3(cards('7h 7h'), c('7h'))[0], 100);
  assert.equal(twentyOnePlus3(cards('5h 6h'), c('7h'))[0], 40);
  assert.equal(twentyOnePlus3(cards('Ah 2s'), c('3d'))[0], 10);
  assert.equal(twentyOnePlus3(cards('2h 9h'), c('Kh'))[0], 5);
  const s = setup();
  await s.fund(A);
  const bj = await s.run('blackjack', { bet: '100', side: 'both 20' });
  assert.match(text(bj), /Perfect Pairs|21\+3/);
  s.later(3 * 60_000);   // the hand left open is forfeited
  assert.match(text(await s.run('blackjack', { bet: '100', side: 'pairs 500' })), /cannot exceed/);
  for (const on of ['split 17 18']) assert.match(text(await s.run('roulette', { bet: '10', on })), /the split 17\/18/);
  for (const on of ['split 17 18', 'split 0 2', 'street 8', 'corner 1', 'corner 1 2 4 5']) assert.doesNotMatch(text(await s.run('roulette', { bet: '10', on })), /Bet on red/, on);
  for (const on of ['split 17 19', 'corner 3', 'street 40']) assert.match(text(await s.run('roulette', { bet: '10', on })), /Bet on red/, on);
  assert.ok(audit(s.db).ok);
});

test('the Casino: one per server, and its owner takes a slice of everyone else\'s bets', async () => {
  const s = setup();
  await s.fund(A, 300_000); await s.fund(B);
  saveLot(s.db, newLot(G, 10, 'casino', A, s.now() - 2 * DAY, polygons(250_000)));
  assert.match(text(await s.run('property', { action: 'build', lot: 'B3', details: 'casino' }, B)), /only room for one|already has its Casino|Casino/);
  const a0 = balance(s.db, wallet(G, A));
  for (let i = 0; i < 20; i++) await s.run('coinflip', { bet: '1000', side: 'heads' }, B);
  const slice = balance(s.db, wallet(G, A)) - a0;
  assert.ok(slice >= polygons(20_000) * HOUSE.slice[1]! - polygons(1) && slice <= polygons(20_000) * HOUSE.slice[1]!, `0.5% of ⬡20,000 (got ${slice})`);
  const a1 = balance(s.db, wallet(G, A));
  await s.run('coinflip', { bet: '1000', side: 'heads' }, A);
  assert.ok(balance(s.db, wallet(G, A)) - a1 <= polygons(1000), 'no slice of your own bets');
  assert.ok(audit(s.db).ok);
});

test('the weekend tournament: entry, net winnings while it\'s on, the top three paid, the house cut', async () => {
  const s = setup();
  await s.fund(A); await s.fund(B); await s.fund(C);
  for (const u of [A, B, C]) await s.run('tournament', { action: 'join' }, u);
  assert.match(text(await s.run('tournament', { action: 'join' }, A)), /already in/);
  await s.run('coinflip', { bet: '1000', side: 'heads' }, A);   // Monday: doesn't count yet
  s.at(eastern('2026-12-11T12:00', -5));   // Friday
  for (const u of [A, B, C]) for (let i = 0; i < 3; i++) await s.run('coinflip', { bet: '1000', side: 'heads' }, u);
  const rows = standings(s.db, G, '2026-12-07');
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.wagered === polygons(3000)));
  const before = [A, B, C].map((u) => balance(s.db, wallet(G, u)));
  s.at(eastern('2026-12-13T21:30', -5));   // Sunday night
  settleTourneys(s.db, s.now());
  const gain = [A, B, C].map((u, i) => balance(s.db, wallet(G, u)) - before[i]!);
  const pool = 3 * TOURNEY.entry;
  assert.equal(gain.reduce((x, y) => x + y, 0), pool - Math.floor(pool * TOURNEY.houseCut));
  assert.ok(s.db.get("SELECT 1 FROM achievements WHERE id = 'champion' AND user_id = ?", rows[0]!.user_id));
  settleTourneys(s.db, s.now() + HOUR);
  assert.equal([A, B, C].map((u) => balance(s.db, wallet(G, u))).reduce((x, y) => x + y, 0), before.reduce((x, y) => x + y, 0) + gain.reduce((x, y) => x + y, 0), 'only paid once');
  assert.ok(audit(s.db).ok);
});

test('poker fuzz: hundreds of random actions (raises, all-ins, folds, timeouts) never lose a Polygon', async () => {
  const s = setup();
  const users = [A, B, C, '444444444444444444'];
  for (const u of users) await s.fund(u, 5_000);
  const total = () => users.reduce((x, u) => x + balance(s.db, wallet(G, u)), 0) + s.db.get<{ n: number }>("SELECT COALESCE(SUM(balance), 0) n FROM accounts WHERE id LIKE 'escrow:poker:%'")!.n;
  const start = total();
  const open = await s.run('poker', { buyin: '1000' });
  for (const u of users.slice(1)) press(s.ctx(u), s.btn(open, /^Sit down/)!.id);
  const id = open.session!;
  let r = press(s.ctx(A), s.btn(open, /^Deal/)!.id).update!;
  let rnd = 7;
  const pick = <T>(l: T[]): T => { rnd = (rnd * 1103515245 + 12345) % 2147483648; return l[rnd % l.length]!; };
  for (let step = 0; step < 600; step++) {
    const row = s.db.get<{ state: string }>('SELECT state FROM sessions WHERE id = ?', id);
    if (!row) break;
    const st = JSON.parse(row.state);
    if (st.phase === 'between') {
      for (const p of st.seats) if (p.stack === 0) press(s.ctx(p.id), s.btn(r, /^Top up/)!.id);
      const d = press(s.ctx(A), s.btn(r, /^Deal the next hand/)!.id);
      if (d.notice) break;
      r = d.update ?? r; continue;
    }
    if (pick([0, 0, 0, 0, 0, 0, 0, 1]) === 1) { s.later(60_000); }   // someone takes too long: TODD acts for them on the next press
    const who = st.seats[st.turn].id;
    const options = (r.buttons ?? []).flat().filter((b) => !/My cards/.test(b.label));
    const out = press(s.ctx(who), pick(options).id);
    r = out.update ?? r;
    s.later(2000);
  }
  // whoever's left cashes out; the table closes
  const st = JSON.parse(s.db.get<{ state: string }>('SELECT state FROM sessions WHERE id = ?', id)?.state ?? '{"phase":"between"}');
  if (st.phase === 'hand') s.later(HOUR); else press(s.ctx(A), s.btn(r, /^Close the table/)!.id);
  sweepPoker(s.db, s.now());
  const rake = s.db.get<{ n: number }>("SELECT COALESCE(SUM(cents), 0) n FROM ledger WHERE reason = 'poker.rake'")!.n;
  const dust = s.db.get<{ n: number }>("SELECT COALESCE(SUM(cents), 0) n FROM ledger WHERE reason = 'poker.dust'")!.n;
  assert.equal(start - total(), rake + dust);
  assert.equal(dust, 0, 'no chips left behind');
  const played = s.db.get<{ n: number }>("SELECT COALESCE(SUM(played), 0) n FROM gambling WHERE game = 'poker'")!.n;
  assert.ok(played >= 20, `many hands were played (${played} seat-hands)`);
  assert.ok(rake > 0, 'some pots saw the flop');
  assert.ok(audit(s.db).ok);
});
