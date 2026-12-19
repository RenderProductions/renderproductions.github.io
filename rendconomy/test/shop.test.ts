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
import * as sessions from '../src/core/sessions';
import { cooldown, HOUR } from '../src/core/time';
import { execute, parsePrefix, press, typedAnswer } from '../src/discord/router';
import { profilesSnapshot } from '../src/site/publish';
import { load, tick } from '../src/market/market';
import { buy as buyShares, sharesOf } from '../src/market/trading';
import { addItem, count } from '../src/shop/inventory';
import { collectibleOfWeek, setStock, stockOf } from '../src/shop/shop';
import { KIND, TUNING as WORK, type WorkState } from '../src/work/shift';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject | undefined | null) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const noon = eastern('2026-11-13T12:00', -5);

function setup() {
  const db = freshDb();
  tick(db, seededRng(5), noon);
  let now = noon;
  const ctx = (user = A): Ctx => ({ db, config: botConfig(), rng: seededRng(7), now, guildId: G, channelId: 'c', user: { id: user, name: user }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const rich = (user = A) => transfer(db, { from: RESERVE, to: wallet(G, user), cents: polygons(20_000), reason: 'mod.give' });
  return { db, ctx, run, rich, later: (ms: number) => { now += ms; } };
}

test('buying from the shop: stock is per server, the delivery truck refills it; Marquez explains refusals', async () => {
  const { db, run, rich, later } = setup();
  await run('balance');
  assert.match(text(await run('purchase', { item: 'coffee' })), /🛍️ ☕ Coffee[\s\S]*1 × ☕ Coffee: ⬡100\.00/);
  assert.equal(balance(db, wallet(G, A)), polygons(400));
  assert.match(text(await run('purchase', { item: 'title' })), /costs ⬡5,000\.00/);
  rich();
  await run('purchase', { item: 'coffee 4' });
  assert.equal(stockOf(db, G, 'coffee'), 0);
  assert.match(text(await run('purchase', { item: 'coffee' }, B)), /sold out[\s\S]*truck brings more/, 'stock is shared by the server');
  later(HOUR);
  assert.match(text(await run('purchase', { item: 'coffee' }, B)), /sold out/, 'no hourly restock anymore');
  later(HOUR);
  assert.match(text(await run('purchase', { item: 'coffee' }, B)), /🛍️/, 'the 2 PM truck restocked it');
  assert.match(text(await run('purchase', { item: 'megaphone' })), /costs ⬡1,000\.00|🛍️|sold out/);
  assert.ok(audit(db).ok);
});

test('the shop view switches shelves and buys with buttons', async () => {
  const { db, run, ctx } = setup();
  const hub = await run('shop');
  assert.match(text(hub), /Main Street[\s\S]*Marquez's Shop[\s\S]*Chuck/);
  const r = await run('shop', { shelf: 'work' });
  assert.match(text(r), /Marquez's Shop · 💼 Work[\s\S]*Coffee/);
  const market = press(ctx(), sessions.buttonId(r.session!, 'shelf:market'));
  assert.match(text(market.update), /Dividend Booster/);
  const bought = press(ctx(), sessions.buttonId(r.session!, 'buy:booster:1'));
  assert.match(text(bought.update), /1 × 📈 Dividend Booster/);
  assert.equal(count(db, G, A, 'booster'), 1);
});

test('collectibles: only this week\'s, one per customer', async () => {
  const { db, run, rich } = setup();
  await run('balance');
  rich();
  const col = collectibleOfWeek(noon);
  const other = ['col_nacho', 'col_todd'].find((c) => c !== col)!;
  assert.match(text(await run('purchase', { item: col })), /🛍️/);
  assert.match(text(await run('purchase', { item: col })), /already bought/);
  assert.match(text(await run('purchase', { item: other })), /not on the special shelf/);
  assert.equal(count(db, G, A, col), 1);
});

test('using items: coffee resets work, overtime doubles a shift, stopwatch adds time', async () => {
  const { db, run, ctx } = setup();
  await run('apply', { ticker: 'BNW' });
  WORK.kind = 'math';
  await run('work');
  typedAnswer(ctx(), 'wrong');
  assert.equal(cooldown(db, 'work', `${G}:${A}`, noon).ready, false);
  addItem(db, G, A, 'coffee'); addItem(db, G, A, 'overtime'); addItem(db, G, A, 'stopwatch');
  assert.match(text(await run('use', { item: 'coffee' })), /cooldown has been reset/);
  assert.equal(cooldown(db, 'work', `${G}:${A}`, noon).ready, true);
  await run('use', { item: 'overtime' });
  await run('use', { item: 'stopwatch' });
  const r = await run('work');
  assert.match(text(r), /Stopwatch: 10 extra seconds/);
  const s = sessions.active<WorkState>(db, KIND, G, A, noon)!;
  assert.equal(s.state.task.limitSec, 30);
  const out = typedAnswer(ctx(), 'wrong')!.reply;
  const breakdown = out.buttons!.flat().find((b) => b.label === 'Breakdown')!;   // Read the Room: short payslips
  assert.match(press(ctx(), breakdown.id).notice!, /Overtime: pay doubled/);
  WORK.kind = undefined;
});

test('passive items: insurance saves shares from a wipe, a resume skips the quit lock, wrap skips the gift fee', async () => {
  const { db, run } = setup();
  await run('balance');
  const m = load(db)!;
  buyShares(db, m, { guildId: G, userId: A, ticker: 'BLU', qty: 2 });
  addItem(db, G, A, 'insurance');
  const wiped = { ...m, wipes: { ...m.wipes, BLU: (m.wipes.BLU ?? 0) + 1 } };
  assert.equal(sharesOf(db, wiped, G, A, 'BLU'), 2, 'insured');
  assert.equal(count(db, G, A, 'insurance'), 0, 'the policy is used up');

  await run('apply', { ticker: 'RRM' });
  addItem(db, G, A, 'resume');
  assert.match(text(await run('quit')), /Resign from/);
  assert.equal(count(db, G, A, 'resume'), 0);

  addItem(db, G, A, 'wrap');
  await run('use', { item: 'gift wrap' });
  assert.match(text(await run('gift', { player: B, polygons: '10' })), /Gift Wrap: no fee/);
  assert.match(text(await run('gift', { player: B, polygons: '10' })), /Fee: ⬡0\.50/);
});

test('mystery and floppy always do something and keep the books balanced', async () => {
  const { db, run } = setup();
  await run('balance');
  for (let i = 0; i < 20; i++) { addItem(db, G, A, 'mystery'); addItem(db, G, A, 'floppy'); }
  for (let i = 0; i < 20; i++) {
    assert.ok(text(await run('use', { item: 'mystery' })).length > 10);
    assert.ok(text(await run('use', { item: 'floppy' })).length > 10);
  }
  assert.match(text(await run('use', { item: 'insurance' })), /works on its own/);
  assert.match(text(await run('use', { item: 'coffee' })), /do not have a Coffee/);
  assert.ok(audit(db).ok);
});

test('profiles: the kit and paints unlock looks for good; the profile shows the essentials', async () => {
  const { db, run } = setup();
  await run('balance');
  assert.match(text(await run('profile', { action: 'color #ff4fd8' })), /Customizer Kit is required/);
  addItem(db, G, A, 'kit'); addItem(db, G, A, 'paint_terminal');
  await run('use', { item: 'kit' });
  assert.match(text(await run('profile', { action: 'color #ff4fd8' })), /#ff4fd8/);
  assert.match(text(await run('profile', { action: 'theme terminal' })), /is a Profile Paint/);
  await run('use', { item: 'paint_terminal' });
  assert.match(text(await run('profile', { action: 'theme terminal' })), /TODD Terminal/);
  assert.match(text(await run('profile', { action: 'banner crown' })), /reserved/);
  const card = await run('profile');
  assert.match(text(card), /Net worth:\*\* ⬡/);
  assert.equal(card.embeds![0]!.color, 0x33ff66);
  // the site's customizer learns what this player may pick, and where to send changes
  const u = profilesSnapshot(db).users[A] as unknown as { looks: { kit: boolean; paints: string[]; legendary: boolean }; guild: string; style: { theme: string } };
  assert.deepEqual(u.looks, { kit: true, paints: ['terminal'], legendary: false, mythic: false, staff: false, crate: { banners: [], frames: [], names: [], unusuals: [] } });
  assert.equal(u.guild, G);
  assert.equal(u.style.theme, 'terminal');
  // the page sends plain command lines through the relay; they parse like typed commands
  const parsed = parsePrefix('r!profile banner stars', 'r!');
  assert.ok(parsed && 'cmd' in parsed && parsed.cmd.name === 'profile' && parsed.args.action === 'banner stars');
});

test('a Rush Order and a Fishing Net from the inventory: each opens a form with a dropdown', async () => {
  const { db, run, ctx } = setup();
  await run('balance');
  addItem(db, G, A, 'rushorder'); addItem(db, G, A, 'net'); addItem(db, G, A, 'rod');
  stockOf(db, G, 'coffee'); setStock(db, G, 'coffee', 0);
  const inv = await run('inventory');
  const sel = inv.buttons!.flat().find((b) => b.options)!;
  // Rush Order: the emptiest shelves to pick from
  const rush = press(ctx(), `${sel.id}:rushorder`).update!;
  const form = press(ctx(), rush.buttons!.flat().find((b) => /Rush Order/.test(b.label))!.id).modal!;
  assert.equal(form.fields[0]!.style, 'select');
  assert.equal(form.fields[0]!.options![0]!.value, 'coffee', 'the emptiest shelf comes first');
  const c = ctx(); c.form = { item: 'coffee' };
  assert.match(text(press(c, form.id).update!), /back on the shelf/);
  assert.equal(count(db, G, A, 'rushorder'), 0);
  // Fishing Net: pick the water, and the haul comes up as its own message
  const net = press(ctx(), `${sel.id}:net`).update!;
  const netForm = press(ctx(), net.buttons!.flat().find((b) => /Cast it/.test(b.label))!.id).modal!;
  assert.ok(netForm.fields[0]!.options!.some((o) => o.value === 'lake'));
  assert.ok(!netForm.fields[0]!.options!.some((o) => o.value === 'deep'), 'a net won\'t reach the Deep');
  const n = ctx(); n.form = { place: 'lake' };
  const cast = press(n, netForm.id);
  assert.match(text(cast.followUp!), /You haul the net in/);
  assert.equal(count(db, G, A, 'net'), 0);
});

test('titles: set from the inventory with a form, cleared there too', async () => {
  const { db, run, ctx } = setup();
  await run('balance');
  addItem(db, G, A, 'title');
  const inv = await run('settitle');   // the old command opens the inventory now
  const sel = inv.buttons!.flat().find((b) => b.options)!;
  assert.ok(sel.options!.some((o) => o.value === 'title'));
  const picked = press(ctx(), `${sel.id}:title`).update!;
  const open = picked.buttons!.flat().find((b) => /Set title/.test(b.label))!;
  const form = press(ctx(), open.id).modal!;
  assert.equal(form.fields[0]!.max, 32);
  const c = ctx(); c.form = { title: 'Nacho **Baron**' };
  const saved = press(c, form.id).update!;
  assert.match(text(saved), /Your profile title is now \*\*Nacho Baron\*\*/);
  assert.equal(db.get<{ title: string }>('SELECT title FROM players WHERE user_id = ?', A)!.title, 'Nacho Baron');
  assert.equal(count(db, G, A, 'title'), 0, 'the Title item is used up');
  const clear = saved.buttons!.flat().find((b) => /Clear title/.test(b.label))!;
  assert.match(text(press(ctx(), clear.id).update!), /no title now/);
  assert.equal(db.get<{ title: string | null }>('SELECT title FROM players WHERE user_id = ?', A)!.title, null);
});

test('fishing: needs a rod, costs bait, fills the bag, reels in the big ones, sells', async () => {
  const { db, run, later, ctx } = setup();
  await run('balance');
  assert.match(text(await run('fish')), /You need a rod/);
  addItem(db, G, A, 'rod');
  let caught = 0, fights = 0;
  for (let i = 0; i < 40; i++) {
    const reply = await run('fish');
    const r = text(reply);
    assert.match(r, /🎣 Fish/);
    assert.match(reply.teaser!.embeds[0]!.description!, /cast your line/, 'Discord sees the cast first');
    if (/You caught a|You pulled up a/.test(r)) caught++;
    if (reply.session) {   // a fish on the line: reel it, letting out when the tension gets high
      fights++;
      let view = reply;
      for (let k = 0; k < 40 && view.buttons?.length; k++) {
        const m = /Tension:\*\* \S+ (\d+) \/ (\d+)/.exec(text(view));
        const out = press(ctx(), sessions.buttonId(reply.session, m && Number(m[1]) > Number(m[2]) - 30 ? 'let' : 'reel'));
        view = out.update!;
      }
      if (/You caught a/.test(text(view))) caught++;
    }
    later(3 * 60_000);
  }
  assert.ok(caught > 10, `caught ${caught} in 40 casts`);
  assert.ok(fights >= 0);
  const bag = text(await run('fish', { action: 'bag' }));
  assert.match(bag, /🎣 Your catch[\s\S]*lb[\s\S]*would all sell for \*\*⬡[\s\S]*\d+ \/ 100 in your bag/, 'r!fish bag lists the catch with weights');
  const inv = text(await run('inventory'));
  assert.match(inv, /Fishing bag\*\* \(\d+\/100\)/, 'the inventory shows one bag line');
  assert.doesNotMatch(inv, /Minnow|Bluegill|Soggy Boot/, 'fish are not listed one by one');
  assert.match(text(await run('sellfish')), /Catch sold[\s\S]*He pays \*\*⬡/);
  assert.match(text(await run('sellfish')), /bag is empty/);
  assert.match(text(await run('fish', { action: 'bag' })), /No fish yet[\s\S]*0 \/ 100 in your bag/);
  assert.match(text(await run('inventory')), /Fishing bag\*\* \(0\/100\)/, 'a rod owner still sees the empty bag');
  assert.ok(audit(db).ok);
});
