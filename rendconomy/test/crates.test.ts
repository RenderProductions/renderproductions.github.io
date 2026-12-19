// Crates (TF2-style): drops during a series' event, keys from Marquez, opening, Strange rods, Unusuals on the profile,
// trading one-of-a-kind items by number, and Mr. Glaz buying crate loot.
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
import { execute } from '../src/discord/router';
import { tick } from '../src/market/market';
import { addItem, count, items } from '../src/shop/inventory';
import { CRATES, LOOT, SERIES, fullName, lootValue, parseUnique, rankOf, strangeCount } from '../src/crates/crates';
import { countFish, maybeDrop, openCrate, setCrateRand } from '../src/crates/unbox';
import { rodTier } from '../src/fishing/docks';
import { profilesSnapshot } from '../src/site/publish';
import { anyItem } from '../src/shop/items';
import { bailout } from '../src/loans/loans';
import { sellToGlaz, valueOf } from '../src/museum/museum';
import { runInRequest } from '../src/core/request';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject | undefined | null) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`)].join('\n');
const before = eastern('2027-01-20T12:00', -5);
const during = eastern('2027-02-10T12:00', -5);
const after = eastern('2027-03-10T12:00', -5);

function setup(at = during) {
  const db = freshDb();
  tick(db, seededRng(5), at);
  let now = at;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(7), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (line: string, user = A) => execute(find('crate')!, ctx(user), { action: line });
  const cmd = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const rich = (user = A) => transfer(db, { from: RESERVE, to: wallet(G, user), cents: polygons(20_000), reason: 'mod.give' });
  return { db, ctx, run, cmd, rich, later: (ms: number) => { now += ms; }, now: () => now };
}
/** Makes the next rolls come out as given (the tier roll is out of 100). */
const rolls = (...xs: number[]) => { let i = 0; setCrateRand(() => xs[Math.min(i++, xs.length - 1)]!); };

test('crates: nothing before the first series; keys from Marquez once it starts; Marquez\'s shelf never sells crate things', async () => {
  const early = setup(before);
  await early.cmd('balance');
  assert.match(text(await early.run('')), /expecting a delivery[\s\S]*February 7, 2027/);
  early.rich();
  assert.match(text(await early.run('key')), /expecting a delivery/, 'no keys yet either');

  const { db, run, cmd, rich } = setup();
  await cmd('balance'); rich();
  const start = balance(db, wallet(G, A));
  assert.match(text(await run('key 2')), /2 crate keys[\s\S]*−⬡4,980\.00/);
  assert.equal(count(db, G, A, CRATES.key), 2);
  assert.equal(start - balance(db, wallet(G, A)), polygons(4980));
  assert.match(text(await cmd('purchase', { item: 'crate_key' })), /behind the counter/);
  assert.match(text(await cmd('purchase', { item: 'cr_cupid' })), /comes out of a crate/);
  assert.ok(audit(db).ok);
});

test('crates drop from play during their event, at most 3 a week, and never after it', async () => {
  const { db, ctx } = setup();
  rolls(0);   // every roll finds one
  const c = ctx();
  for (let i = 0; i < 5; i++) runInRequest({ db, guildId: G, userId: A, now: during, notes: c.notes }, () => maybeDrop(db, G, A, 'cast', during));
  assert.equal(count(db, G, A, 'crate_lovestruck'), CRATES.weeklyCap);
  assert.match(c.notes[0]!, /You found a Lovestruck Crate/);
  assert.equal(maybeDrop(db, G, A, 'cast', during + 8 * 86_400_000), SERIES[0], 'a new week, a new allowance');
  assert.equal(maybeDrop(db, G, B, 'cast', after), null, 'the series is over');
  rolls(0.99);
  assert.equal(maybeDrop(db, G, B, 'daily', during), null, 'most actions find nothing');
  setCrateRand(Math.random);
});

test('opening: a key and a crate make one item; rods are always Strange and fish like their plain twin', async () => {
  const { db, run, cmd } = setup();
  await cmd('balance');
  assert.match(text(await run('open')), /You don't have a crate/);
  addItem(db, G, A, 'crate_lovestruck', 3);
  assert.match(text(await run('open')), /You need a key/);
  addItem(db, G, A, CRATES.key, 3);
  // common: plain loot that stacks
  rolls(0.1, 0);
  assert.match(text(await run('open')), /Common![\s\S]*Rosey Pink Name Color/);
  assert.equal(count(db, G, A, 'cr_rosey'), 1);
  // legendary: the second legendary is the Sweetheart Carbon Rod, a Strange one-of-a-kind
  rolls(0.97, 0.99);
  const r = text(await run('open'));
  assert.match(r, /Legendary![\s\S]*Strange Sweetheart Carbon Rod[\s\S]*Carbon Rod/);
  const rod = items(db, G, A).find((x) => x.item.startsWith('cx.'))!.item;
  assert.equal(parseUnique(rod)!.base.id, 'cr_rod_carbon');
  assert.equal(rodTier(db, G, A), 2, 'it opens the Pier');
  for (let i = 0; i < 10; i++) countFish(db, G, A, -1);
  assert.equal(strangeCount(db, parseUnique(rod)!.serial), 10);
  assert.equal(fullName(db, rod), 'Strange Unremarkable Sweetheart Carbon Rod');
  assert.equal(rankOf(0), 'Strange');
  assert.match(text(await run(`inspect No. ${parseUnique(rod)!.serial}`)), /Fish landed:\*\* 10 · rank \*\*Unremarkable/);
  // a better plain rod does the fishing instead: the Strange one doesn't count
  addItem(db, G, A, 'rod_polygon');
  countFish(db, G, A, 3);
  assert.equal(strangeCount(db, parseUnique(rod)!.serial), 10);
  assert.equal(count(db, G, A, 'crate_lovestruck'), 1);
  assert.equal(count(db, G, A, CRATES.key), 1);
  setCrateRand(Math.random);
});

test('Unusuals: about 1 in 100, a cosmetic with an effect; it shows on the site only while you own it and wear it', async () => {
  const { db, run, cmd } = setup();
  await cmd('balance'); await cmd('balance', {}, B);
  addItem(db, G, A, 'crate_lovestruck'); addItem(db, G, A, CRATES.key);
  rolls(0.995, 0, 0);   // mythic, the first cosmetic, the first effect
  const r = text(await run('open'));
  assert.match(r, /Mythic![\s\S]*Unusual Rosey Pink Name Color[\s\S]*Heartbeat/);
  const fx = items(db, G, A).find((x) => x.item.startsWith('cx.'))!.item;
  const no = parseUnique(fx)!.serial;
  assert.equal(lootValue(fx), CRATES.value.mythic);
  // wearing it: profile effect <No.> puts on the name color too
  assert.match(text(await cmd('profile', { action: `effect ${no}` })), /Heartbeat/);
  let st = (profilesSnapshot(db).users[A] as { style?: Record<string, string> }).style!;
  assert.equal(st.name, 'rosey'); assert.equal(st.fx, 'heartbeat');
  // traded away by number: it stops showing for A and B can wear it
  await cmd("trade", { action: `<@${B}> No. ${no} for 1` });
  const offer = db.get<{ id: number }>('SELECT id FROM trades ORDER BY id DESC LIMIT 1')!;
  await cmd('trade', { action: `accept ${offer.id}` }, B);
  assert.equal(count(db, G, B, fx), 1);
  st = (profilesSnapshot(db).users[A] as { style?: Record<string, string> }).style ?? {};
  assert.equal(st.fx, undefined); assert.equal(st.name, undefined);
  assert.match(text(await cmd('profile', { action: `effect ${no}` }, B)), /Heartbeat/);
  setCrateRand(Math.random);
});

test('crate cosmetics need no Customizer Kit, just the item; crate collectibles pin; the museum doesn\'t take them, Mr. Glaz does', async () => {
  const { db, cmd } = setup();
  await cmd('balance');
  assert.match(text(await cmd('profile', { action: 'frame cupid' })), /comes from a crate/);
  addItem(db, G, A, 'cr_cupid'); addItem(db, G, A, 'cr_heartbroken'); addItem(db, G, A, 'cr_carlgift');
  assert.match(text(await cmd('profile', { action: 'frame cupid' })), /frame is now \*\*Cupid/);
  assert.match(text(await cmd('profile', { action: 'theme heartbroken' })), /theme is now \*\*Heartbroken/);
  assert.match(text(await cmd('profile', { action: "pin carl's valentine's gift" })), /pinned/i);
  const st = (profilesSnapshot(db).users[A] as { style?: Record<string, string> }).style!;
  assert.deepEqual([st.frame, st.theme, st.pin], ['cupid', 'heartbroken', 'cr_carlgift']);
  assert.ok((profilesSnapshot(db).collectibles as { id: string }[]).some((c) => c.id === 'cr_carlgift'));
  assert.match(text(await cmd('museum', { action: "donate carl's valentine's gift" })), /Donate a collectible/);
  assert.equal(valueOf(db, 'cr_carlgift'), CRATES.value.legendary);
  assert.equal(anyItem('cr_carlgift')!.name, LOOT.cr_carlgift!.name);
  // Mr. Glaz: 125% of its value, once it's been held a week (the clock started when it was added)
  const paid = runInRequest({ db, guildId: G, userId: A, now: during, notes: [] }, () => sellToGlaz(db, G, A, 'cr_carlgift', 'n1', during + 8 * 86_400_000));
  assert.equal(paid, Math.round(CRATES.value.legendary * 1.25));
  assert.equal(count(db, G, A, 'cr_carlgift'), 0);
});

test('TODD says no crates or keys while you owe him', async () => {
  const { db, run, cmd } = setup();
  await cmd('balance');
  bailout(db, G, A, 0, during);
  addItem(db, G, A, 'crate_lovestruck'); addItem(db, G, A, CRATES.key);
  assert.match(text(await run('open')), /TODD/);
  assert.match(text(await run('key')), /TODD/);
  assert.throws(() => openCrate(db, G, A, during), /TODD|owe/);
});
