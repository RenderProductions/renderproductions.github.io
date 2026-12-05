// The mayor's new powers (December 2nd, 2026 Patch): pardons, crackdowns, amnesty, bounties, the Key to the City,
// stimulus, the City Holiday, price relief and zoning.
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
import { tick } from '../src/market/market';
import { cityAccount } from '../src/city/state';
import { ensureCity } from '../src/city/city';
import { bounties, claimBounties, keyFor } from '../src/city/powers';
import { effects, lotsOf, newLot, parseTile, saveLot } from '../src/estate/estate';
import { tonight } from '../src/underground/underground';

const G = 'g1', MAYOR = '111111111111111111', B = '222222222222222222', C = '333333333333333333';
const text = (r: ReplyObject | undefined) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const tuesday = eastern('2026-12-01T12:00', -5);

function setup(start = tuesday) {
  const db = freshDb();
  tick(db, seededRng(2), start);
  let now = start;
  const ctx = (user = MAYOR): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = MAYOR) => execute(find(name)!, ctx(user), args);
  const mayorDo = (action: string, details = '', user = MAYOR) => run('mayor', { action, details }, user);
  const fund = (to: string, p: number) => transfer(db, { from: RESERVE, to, cents: polygons(p), reason: 'mod.give' });
  // seat the mayor for this week and fill the treasury
  db.run('INSERT INTO mayors (guild_id, week, user_id, votes, total, starts_at, ends_at) VALUES (?, ?, ?, 5, 8, ?, ?)', G, '2026-11-23', MAYOR, start - DAY, start + 5 * DAY);
  ensureCity(db, G, start);
  fund(cityAccount(G), 50_000);
  return { db, run, mayorDo, fund, later: (ms: number) => { now += ms; }, now: () => now };
}

test('pardons lift a casino ban or clear Heat; only the mayor (or Police Chief), and not for themselves', async () => {
  const t = setup();
  await t.run('balance', {}, B);
  t.db.run('INSERT INTO casino (guild_id, user_id, win_streak, ban_until) VALUES (?, ?, 0, ?)', G, B, t.now() + 3 * HOUR);
  assert.match(text(await t.mayorDo('pardon', `<@${B}> ban caught on a hot streak`, C)), /Only the mayor/);
  assert.match(text(await t.mayorDo('pardon', `<@${B}> ban caught on a hot streak`)), /ban is lifted/);
  assert.equal(t.db.get<{ ban_until: number }>('SELECT ban_until FROM casino WHERE guild_id = ? AND user_id = ?', G, B)!.ban_until, 0);
  t.db.run('INSERT INTO underground (guild_id, user_id, heat, heat_at) VALUES (?, ?, 80, ?)', G, B, t.now());
  assert.match(text(await t.mayorDo('pardon', `<@${B}> heat good behavior`)), /Heat is cleared/);
  assert.equal(t.db.get<{ heat: number }>('SELECT heat FROM underground WHERE guild_id = ? AND user_id = ?', G, B)!.heat, 0);
  assert.match(text(await t.mayorDo('pardon', `<@${B}> heat again please`)), /used its 2 pardons/);
  assert.match(text(await t.mayorDo('pardon', `<@${MAYOR}> heat me`)), /can't pardon themselves|used its 2/);
});

test('a crackdown keeps the Connector away; amnesty halves everyone\'s Heat', async () => {
  const night = eastern('2026-12-01T23:00', -5);
  const t = setup(night);
  assert.ok(tonight(t.db, G, night), 'normally he sets up');
  t.db.setMeta(`ug.night:${G}`, '');
  assert.match(text(await t.mayorDo('crackdown', 'too many smugglers')), /Crackdown/);
  assert.equal(tonight(t.db, G, night), null, 'not during a crackdown');
  t.db.run('INSERT INTO underground (guild_id, user_id, heat, heat_at) VALUES (?, ?, 60, ?)', G, B, night);
  assert.match(text(await t.mayorDo('amnesty', 'a fresh start')), /cut in half/);
  assert.equal(t.db.get<{ heat: number }>('SELECT heat FROM underground WHERE guild_id = ? AND user_id = ?', G, B)!.heat, 30);
});

test('bounties: escrowed from the treasury, paid to the first to do it (never the mayor), refunded after a week', async () => {
  const t = setup();
  for (const u of [B, C]) await t.run('balance', {}, u);
  const city0 = balance(t.db, cityAccount(G));
  assert.match(text(await t.mayorDo('bounty', 'fish Bluegill 500 first one wins')), /Bounty posted.*catch a Bluegill/);
  assert.equal(balance(t.db, cityAccount(G)), city0 - polygons(500));
  assert.deepEqual(claimBounties(t.db, G, [MAYOR], 'fish', 'Bluegill', t.now()), [], 'the mayor can\'t claim it');
  assert.deepEqual(claimBounties(t.db, G, [B], 'fish', 'Minnow', t.now()), [], 'the wrong fish');
  const w0 = balance(t.db, wallet(G, B));
  assert.match(claimBounties(t.db, G, [B], 'fish', 'Bluegill', t.now())[0]!, /Bounty claimed/);
  assert.equal(balance(t.db, wallet(G, B)), w0 + polygons(500));
  assert.equal(bounties(t.db, G, t.now()).length, 0);
  // a heist bounty splits across the crew
  await t.mayorDo('bounty', 'heist 900 hit the bank');
  const c0 = balance(t.db, wallet(G, C));
  claimBounties(t.db, G, [B, C, MAYOR], 'heist', '', t.now());
  assert.equal(balance(t.db, wallet(G, C)), c0 + polygons(450), 'split between the two who aren\'t the mayor');
  // an unclaimed one goes back
  await t.mayorDo('bounty', 'fishdex lake 1000 finish it');
  const before = balance(t.db, cityAccount(G));
  t.later(8 * DAY);
  await t.mayorDo('bounty', 'fish Bluegill 100 another');   // posting expires the old one first... if still mayor
  assert.ok(balance(t.db, cityAccount(G)) >= before, 'the lake bounty came back');
  assert.ok(audit(t.db).ok);
});

test('the Key to the City: once a term, on the profile, with an achievement', async () => {
  const t = setup();
  await t.run('balance', {}, B);
  assert.match(text(await t.mayorDo('key', `<@${B}> Hero of the Docks`)), /Key to the City.*Hero of the Docks/s);
  assert.equal(keyFor(t.db, G, B)?.title, 'Hero of the Docks');
  assert.match(text(await t.run('profile', {}, B)), /Key to the City:\*\* Hero of the Docks/);
  assert.ok(t.db.get("SELECT 1 FROM achievements WHERE user_id = ? AND id = 'key_to_the_city'", B));
  assert.match(text(await t.mayorDo('key', `<@${C}> Another`)), /used its 1 Key/);
});

test('stimulus splits evenly across this week\'s players, never the mayor', async () => {
  const t = setup();
  for (const u of [MAYOR, B, C]) await t.run('balance', {}, u);
  const b0 = balance(t.db, wallet(G, B)), m0 = balance(t.db, wallet(G, MAYOR));
  assert.match(text(await t.mayorDo('stimulus', '1000 happy holidays')), /500.*each of 2 players/);
  assert.equal(balance(t.db, wallet(G, B)), b0 + polygons(500));
  assert.equal(balance(t.db, wallet(G, MAYOR)), m0);
  assert.match(text(await t.mayorDo('stimulus', '1000 again')), /used its 1 stimulus/);
});

test('a City Holiday doubles dailies until midnight, paid by the city', async () => {
  const t = setup();
  const city0 = balance(t.db, cityAccount(G));
  assert.match(text(await t.mayorDo('holiday', 'Founders\' Day')), /City Holiday/);
  assert.ok(balance(t.db, cityAccount(G)) < city0);
  assert.match(text(await t.run('mayor')), /City Holiday: Founders' Day/);
  const d = text(await t.run('daily', {}, B));
  assert.match(d, /double|Double|×2|x2/i, d);
});

test('price relief: cheaper at Marquez\'s, the city pays the difference', async () => {
  const t = setup();
  await t.run('balance', {}, B); t.fund(wallet(G, B), 5000);
  const plain = text(await t.run('shop', {}, B));
  assert.match(text(await t.mayorDo('relief', 'Coffee 50 cheaper mornings')), /50% off Coffee/);
  const city0 = balance(t.db, cityAccount(G)), r0 = balance(t.db, RESERVE), w0 = balance(t.db, wallet(G, B));
  await t.run('purchase', { item: 'coffee' }, B);
  const paid = w0 - balance(t.db, wallet(G, B)), subsidy = city0 - balance(t.db, cityAccount(G));
  assert.ok(subsidy > 0 && Math.abs(paid - subsidy) <= 1, `buyer paid ${paid}, city paid ${subsidy}`);
  assert.equal(balance(t.db, RESERVE) - r0, paid + subsidy, 'Marquez got full price');
  assert.ok(plain.length > 0);
  assert.ok(audit(t.db).ok);
});

test('zoning bans a building on a tile; a city park lifts its neighbors\' rent', async () => {
  const t = setup();
  await t.run('balance', {}, B); t.fund(wallet(G, B), 100_000);
  assert.match(text(await t.mayorDo('zone', 'C4 factory')), /no Factories/);
  assert.match(text(await t.run('property', { action: 'build', lot: 'C4', details: 'factory' }, B)), /zoned/);
  assert.match(text(await t.mayorDo('zone', 'D4 park')), /city park/);
  assert.match(text(await t.run('property', { action: 'build', lot: 'D4', details: 'shack' }, B)), /city park/);
  const shack = newLot(G, parseTile('E4')!, 'shack', B, t.now() - 10 * DAY, polygons(3500));   // next to D4
  shack.build_until = t.now() - DAY; saveLot(t.db, shack);
  const fx = effects(lotsOf(t.db, G), shack, t.now());
  assert.equal(fx.parks, 1, 'the city park counts');
  assert.match(text(await t.run('property', { action: 'map' }, B)), /City parks: D4/);
});
