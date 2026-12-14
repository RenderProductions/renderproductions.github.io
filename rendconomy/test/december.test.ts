// A whole December, run through the real commands: the holiday shelf, the advent calendar with the museum's
// Winter wing, Secret Santa from sign-ups to Christmas morning, Snow Day, and New Year. (Quality check, Nov 29.)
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
import { happenings } from '../src/discord/status';
import { activeEvent, startEvent } from '../src/events/world';
import { holidayTick } from '../src/holidays/holidays';
import { addItem, count } from '../src/shop/inventory';
import { stockOf } from '../src/shop/shop';

const G = 'g1', A = '111111111111111111', B = '222222222222222222', C = '333333333333333333', D = '444444444444444444';
const text = (r: ReplyObject | undefined | null) => [r?.content ?? '', ...(r?.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r?.list ?? []).map((x) => x.text)].join('\n');
const at = (d: string) => eastern(d, -5);

test('December, start to finish', async () => {
  const db = freshDb();
  let now = at('2026-11-30T23:00');
  const ctx = (user: string): Ctx => ({ db, config: botConfig(), rng: seededRng(7), now, guildId: G, channelId: 'c', user: { id: user, name: `P${user[0]}` }, isOwner: false, isMod: false, notes: [] });
  const run = (name: string, args: Record<string, string> = {}, user = A) => execute(find(name)!, ctx(user), args);
  const set = (d: string) => { now = at(d); };
  for (const u of [A, B, C, D]) { await run('balance', {}, u); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(20_000), reason: 'mod.give' }); }

  // November 30th: nothing yet
  assert.match(text(await run('shop')), /./);
  assert.equal(stockOf(db, G, 'col_ornament'), 0);
  assert.match(text(await run('advent')), /runs in December/);

  // half past midnight on December 1st, hours before the first truck: the holiday shelf is already stocked
  set('2026-12-01T00:30');
  const shelf = text(await run('shop', { shelf: 'holiday' }));
  for (const name of ['Polygon Ornament', 'Gingerbread TODD', 'Snow Globe', 'Nutcracker']) assert.match(shelf, new RegExp(name), name);
  assert.doesNotMatch(shelf, /Star Topper/, 'the Star Topper is only behind door 25');
  assert.match(text(await run('purchase', { item: 'ornament' })), /Polygon Ornament/);
  assert.match(text(await run('purchase', { item: 'ornament' })), /this year's Polygon Ornament/);
  assert.ok(happenings(db, now, 1).some((l) => /Advent door 1 is open/.test(l)));

  // the advent calendar, with the museum's Winter wing doubling the Polygons behind each door
  const before = balance(db, wallet(G, A));
  assert.match(text(await run('advent')), /Door 1:.*⬡250/);
  assert.equal(balance(db, wallet(G, A)) - before, polygons(250));
  for (const id of ['col_ornament', 'col_gingerbread', 'col_snowglobe', 'col_nutcracker', 'col_startopper']) { addItem(db, G, B, id, 1); await run('museum', { action: 'donate', item: id }, B); }
  set('2026-12-04T10:00');   // a Friday: Black Friday doesn't touch holiday stock
  const b2 = balance(db, wallet(G, A));
  assert.match(text(await run('advent')), /Door 4:.*⬡600/);
  assert.equal(balance(db, wallet(G, A)) - b2, polygons(600), 'door 4 pays double with the Winter wing');

  // Secret Santa: four sign up, one leaves, sign-ups close on the 14th
  for (const u of [A, B, C, D]) assert.match(text(await run('santa', { action: 'join' }, u)), /You're in/);
  assert.match(text(await run('santa', { action: 'leave' }, D)), /left Secret Santa/);
  set('2026-12-15T09:00');
  assert.match(text(await run('santa', { action: 'join' }, D)), /closed on December 14/);
  const dms: string[] = [];
  const send = (u: string, _g: string, t: (s: string) => string) => dms.push(`${u}: ${t('Test Server')}`);
  holidayTick(db, now, seededRng(3), send, (id) => id, 'r!');
  assert.equal(dms.length, 3);
  assert.ok(dms.every((d) => /you're shopping for <@\d+>/.test(d)));

  // gifts: Polygons with a note, an item, and one Santa who forgets
  set('2026-12-20T12:00');
  addItem(db, G, B, 'coffee', 1);
  assert.match(text(await run('santa', { action: 'gift', polygons: '500', item: '| Merry Christmas!' })), /wrap \*\*⬡500\.00\*\*[\s\S]*Merry Christmas!/);
  assert.match(text(await run('santa', { action: 'gift', polygons: 'coffee' }, B)), /wrap .*Coffee/);
  assert.match(text(await run('santa', { action: 'gift', polygons: '100' })), /already wrapped/);

  // a Snow Day: work from home at half pay, double chat pay
  await run('apply', { ticker: 'RRM' }, C);
  startEvent(db, 'snow_day', undefined, now);
  assert.equal(activeEvent(db, now)?.id, 'snow_day');
  assert.doesNotMatch(text(await run('work', {}, C)), /office is closed/, 'the shift is worked from home');

  // Christmas morning: everything's delivered once, and the forgotten one hears from Marquez
  set('2026-12-25T08:00');
  dms.length = 0;
  holidayTick(db, now, seededRng(3), send, (id) => id, 'r!');
  holidayTick(db, now, seededRng(3), send, (id) => id, 'r!');
  assert.equal(dms.length, 3);
  assert.ok(dms.some((d) => /was <@111111111111111111>\. They gave you \*\*⬡500\.00\*\*[\s\S]*Merry Christmas!/.test(d)));
  assert.ok(dms.some((d) => /They gave you a \*\*coffee\*\*/.test(d)));
  assert.ok(dms.some((d) => /forgot, so Marquez left something/.test(d)));
  assert.equal(balance(db, 'santa:g1'), 0, 'the escrow is empty');

  // the rest of the doors on Boxing Day, then New Year
  set('2026-12-26T10:00');
  assert.match(text(await run('advent')), /Door 25:.*Star Topper/);
  set('2027-01-01T00:30');
  assert.match(text(await run('advent')), /runs in December/);
  await run('shop');
  assert.equal(stockOf(db, G, 'col_ornament'), 0, 'the holiday shelf empties at New Year');
  assert.match(text(await run('purchase', { item: 'snow globe' })), /back in December/);
  assert.equal(count(db, G, A, 'col_ornament'), 2, 'one bought, one from door 6');
  assert.ok(audit(db).ok);
});
