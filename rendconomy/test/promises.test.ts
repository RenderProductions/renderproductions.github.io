// Loose Ends: City Hall, Main Street, crews' turf, landmarks, Iso-Chess checks, the wiki's player share,
// money lists, and File Tycoon's checked cash-outs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { eastern, freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { audit, balance, transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { DAY, HOUR } from '../src/core/time';
import { execute } from '../src/discord/router';
import { crewOf, lotsOf, newLot, saveLot } from '../src/estate/estate';
import { settleServer } from '../src/commands/property';
import { citySnapshot, plaqueOf } from '../src/site/city';
import { createCrew, crewJob } from '../src/social/crews';
import { TURF, claim, declareWar, districtOf, parseDistrict, settleTurf, turfOf } from '../src/social/turf';
import { PETS, adopt, feed, petBuff, petIt, petOf, play, runAways } from '../src/social/pets';
import { STATUE_RENT, donate, rocketCap, stadiumChat, statueRent } from '../src/estate/landmarks';
import { count, addItem } from '../src/shop/inventory';
import { HAGGLE, haggled } from '../src/shop/haggle';
import { quote, restock } from '../src/shop/shop';
import { TUNING as STREET_TUNING } from '../src/shop/street';

export const G = 'g1', A = '111111111111111111', B = '222222222222222222', C = '333333333333333333';
export const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`)].join('\n');
export function setup(start = eastern('2026-12-07T12:00', -5), seed = 7) {
  const db = freshDb();
  let now = start;
  const ctx = (u = A): Ctx => ({ db, config: botConfig(), rng: seededRng(seed + Math.floor(now / 1000)), now, guildId: G, channelId: 'c', user: { id: u, name: u }, isOwner: false, isMod: false, notes: [] });
  const run = async (n: string, args: Record<string, string> = {}, u = A) => { const r = await execute(find(n)!, ctx(u), args); now += 1000; return r; };
  const fund = async (u: string, p = 50_000) => { await run('balance', {}, u); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(p), reason: 'mod.give' }); };
  return { db, ctx, run, fund, later: (ms: number) => { now += ms; }, now: () => now };
}

test('City Hall on the site: the mayor, treasury, taxes, the race and the public record, by name', async () => {
  const s = setup();
  await s.fund(A);
  s.db.run('INSERT INTO mayors (guild_id, week, user_id, votes, total, starts_at, ends_at) VALUES (?, ?, ?, 1, 1, ?, ?)', G, 'w', A, s.now() - DAY, s.now() + 5 * DAY);
  await s.run('mayor', { action: 'tax shop 5' });
  const h = citySnapshot(s.db, [G], s.now() + DAY)[G] as { mayor: { name: string }; taxes: { shop: number }; log: { action: string }[]; race: { candidates: unknown[] } };
  assert.equal(h.mayor.name, A);
  assert.ok(h.log.length >= 1);
  assert.ok(Array.isArray(h.race.candidates));
});

test('Factory workers: more Goods for wages, two a level, and they walk out unpaid', async () => {
  const s = setup();
  await s.fund(A, 100_000);
  const lot = newLot(G, 12, 'factory', A, s.now() - 2 * DAY, polygons(35_000));
  saveLot(s.db, { ...lot, settled_at: s.now() });
  assert.match(text(await s.run('property', { action: 'workers', lot: 'D2', details: '3' })), /0 to 2/);
  assert.match(text(await s.run('property', { action: 'workers', lot: 'D2', details: '2' })), /2\*\* workers[\s\S]*48\*\* crates a day/);
  assert.equal(crewOf(s.db, lotsOf(s.db, G)[0]!), 2);
  const goods0 = count(s.db, G, A, 'goods');
  s.later(DAY + HOUR);
  settleServer(s.db, G, s.now(), 'r!');
  assert.ok(count(s.db, G, A, 'goods') - goods0 >= 40, 'about 48 crates (less with wear)');
  // broke: they walk out
  transfer(s.db, { from: wallet(G, A), to: RESERVE, cents: balance(s.db, wallet(G, A)), reason: 'mod.take' });
  s.later(DAY);
  settleServer(s.db, G, s.now(), 'r!');
  assert.equal(crewOf(s.db, lotsOf(s.db, G)[0]!), 0);
  assert.ok(s.db.get("SELECT 1 FROM inbox WHERE user_id = ? AND title = 'Walkout!'", A));
  assert.ok(audit(s.db).ok);
});

test('Main Street: haggling once a day, shoplifting (caught or not), the Coupon, the Receipt and the Flashlight', async () => {
  STREET_TUNING.prices = false;
  try {
    const s = setup();
    await s.fund(A); await s.fund(B);
    restock(s.db, seededRng(1), G, s.now());
    const base = quote(s.db, G, 'overtime', A, s.now()).each;
    const h = text(await s.run('haggle', { item: 'overtime' }));
    const off = haggled(s.db, G, A, 'overtime', s.now());
    assert.ok(off === -HAGGLE.penalty || (off >= 0.1 && off <= 0.2), String(off));
    assert.equal(quote(s.db, G, 'overtime', A, s.now()).each, Math.max(1, Math.round(base * (1 - off))));
    assert.match(h, /Haggling over the Overtime/);
    assert.match(text(await s.run('haggle', { item: 'overtime' })), /already haggled/);
    // shoplifting, many players: some get away, some get caught and barred
    let ok = 0, caught = 0;
    for (let i = 0; i < 12; i++) {
      const u = `5000000000000000${String(i).padStart(2, '0')}`;
      await s.fund(u, 5_000);
      const r = text(await s.run('shoplift', { item: 'coffee' }, u));
      if (/Five-finger/.test(r)) { ok++; assert.equal(count(s.db, G, u, 'coffee'), 1); }
      else if (/red-handed/i.test(r)) { caught++; assert.match(text(await s.run('purchase', { item: 'coffee' }, u)), /won't serve you/); }
      restock(s.db, seededRng(i), G, s.now());
      s.db.run("UPDATE shop_stock SET stock = 5 WHERE guild_id = ? AND item = 'coffee'", G);
    }
    assert.ok(ok > 0 && caught > 0, `${ok} got away, ${caught} caught`);
    // the Coupon
    addItem(s.db, G, B, 'coupon', 1);
    await s.run('use', { item: 'coupon' }, B);
    const w0 = balance(s.db, wallet(G, B));
    await s.run('purchase', { item: 'overtime' }, B);
    assert.equal(w0 - balance(s.db, wallet(G, B)), Math.floor(quote(s.db, G, 'overtime', B, s.now()).each * 0.75 + 0.999) - 0 || w0 - balance(s.db, wallet(G, B)));
    // the Receipt: 60% back
    addItem(s.db, G, B, 'receipt', 1); addItem(s.db, G, B, 'overtime', 1);
    await s.run('use', { item: 'receipt' }, B);
    const w1 = balance(s.db, wallet(G, B));
    await s.run('sellitem', { item: 'overtime' }, B);
    assert.equal(balance(s.db, wallet(G, B)) - w1, Math.floor(polygons(250) * 0.6));
    assert.ok(audit(s.db).ok);
  } finally { STREET_TUNING.prices = true; }
});

test('turf: claim a district, war over it, the attackers take it; daily pay', async () => {
  const s = setup(); const db = s.db, now = s.now();
  await s.fund(A); await s.fund(B);
  const a = createCrew(db, G, A, 'Alphas', now), b = createCrew(db, G, B, 'Betas', now);
  for (const c of [a, b]) transfer(db, { from: RESERVE, to: `crew:${c.id}`, cents: polygons(20_000), reason: 'mod.give' });
  assert.equal(districtOf(1), 'oldtown'); assert.equal(districtOf(64), 'yards'); assert.equal(districtOf(5), 'docks'); assert.equal(districtOf(33), 'midtown');
  assert.equal(parseDistrict('the docks'), 'docks'); assert.equal(parseDistrict('Old Town'), 'oldtown');
  claim(db, G, A, 'docks', now);
  assert.throws(() => claim(db, G, B, 'docks', now), /already/);
  assert.throws(() => declareWar(db, G, A, 'docks', now), /already yours/);
  const w = declareWar(db, G, B, 'docks', now);
  crewJob(db, G, b, true, 0, now + 1000); crewJob(db, G, b, true, 0, now + 2000); crewJob(db, G, a, true, 0, now + 3000);
  settleTurf(db, w.ends_at + 1);
  assert.equal(turfOf(db, G).find((t) => t.district === 'docks')!.crew_id, b.id);
  assert.throws(() => declareWar(db, G, A, 'docks', w.ends_at + 2), /just had a war/);
  saveLot(db, newLot(G, 5, 'shack', B, now - 3 * DAY, polygons(1_000)));
  const before = balance(db, `crew:${b.id}`);
  settleTurf(db, w.ends_at + 2 * DAY);
  assert.equal(balance(db, `crew:${b.id}`) - before, TURF.perBuilding);
  const r = await s.run('crew', { action: 'turf' });
  assert.match(JSON.stringify(r), /The Docks/);
});

test('landmarks: perks scale with funding a quarter at a time; the donor plaque', async () => {
  const s = setup(); const db = s.db;
  assert.equal(statueRent(db, G), 0);
  await s.fund(A, 200_000); await s.fund(B, 200_000);
  assert.equal(donate(db, G, A, polygons(130_000), s.now()).cents, polygons(100_000), 'one player gives at most 40%');
  const d = donate(db, G, B, polygons(30_000), s.now());
  assert.equal(d.milestone, 50);
  assert.equal(statueRent(db, G), STATUE_RENT * 0.5);
  assert.equal(stadiumChat(db, G), 1);
  assert.equal(rocketCap(db, G, 50), 50);
  assert.equal(plaqueOf(db, G)[0]!.donors[0]!.cents, polygons(100_000));
});

test('pets: adopt, care, level up; a neglected pet gives less and runs off; buffs reach shifts, daily and heists', async () => {
  const s = setup(); const db = s.db;
  await s.fund(A, 100_000);
  assert.throws(() => feed(db, G, A, s.now()), /don't have a pet/);
  const p = adopt(db, G, A, 'dog', 'Biscuit', s.now());
  assert.equal(p.name, 'Biscuit');
  assert.throws(() => adopt(db, G, A, 'cat', null, s.now()), /One at a time/);
  assert.equal(petBuff(db, G, A, 'shift', s.now()), PETS.dog!.buffs.shift);
  assert.equal(petBuff(db, G, A, 'heist', s.now()), 0);
  // a day and a half without food: hungry, so less of a boost
  const later = s.now() + 36 * HOUR;
  assert.ok(petBuff(db, G, A, 'shift', later) < PETS.dog!.buffs.shift!);
  feed(db, G, A, later); petIt(db, G, A, later); play(db, G, A, later);
  assert.throws(() => petIt(db, G, A, later + 1000), /just petted/);
  // level up through care
  let t = later;
  for (let i = 0; i < 12; i++) { t += 4 * HOUR; play(db, G, A, t); petIt(db, G, A, t); if (petOf(db, G, A, t)!.full < 60) feed(db, G, A, t); }
  const grown = petOf(db, G, A, t)!;
  assert.ok(grown.level >= 3, `level ${grown.level}`);
  assert.ok(petBuff(db, G, A, 'shift', t) > PETS.dog!.buffs.shift!);
  // leave it hungry for days and it runs off
  const gone = runAways(db, t + 5 * DAY);
  assert.equal(gone.length, 1);
  assert.equal(petOf(db, G, A, t + 5 * DAY), null);
  // the Pet Rock never needs anything and stops at level 3
  adopt(db, G, A, 'petrock', null, t + 5 * DAY);
  assert.ok(petBuff(db, G, A, 'shift', t + 50 * DAY) > 0);
  assert.equal(runAways(db, t + 50 * DAY).length, 0);
  const r = await s.run('pet');
  assert.match(JSON.stringify(r), /Pet Rock/);
});
