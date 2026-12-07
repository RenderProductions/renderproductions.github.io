import { siteSlice } from '../src/core/economy';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { RESERVE, balance, transfer, wallet } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { execute } from '../src/discord/router';
import { CHESS, chessFinish, chessStart, chessStatus, mapsFor } from '../src/games/chess';
import fs from 'node:fs';
import path from 'node:path';

const G = 'g1', A = '111111111111111111', B = '222222222222222222';
const text = (r: ReplyObject) => [r.content ?? '', ...(r.embeds ?? []).map((e) => `${e.title}\n${e.description}`), ...(r.list ?? []).map((x) => x.text)].join('\n');

test('Iso-Chess: unlocks are one per player, and show up in the status', async () => {
  const db = freshDb();
  const ctx = (): Ctx => ({ db, config: botConfig(), rng: seededRng(2), now: Date.now(), guildId: G, channelId: 'c', user: { id: A, name: 'A' }, isOwner: false, isMod: false, notes: [] });
  await execute(find('balance')!, ctx(), {});
  transfer(db, { from: RESERVE, to: wallet(G, A), cents: polygons(5000), reason: 'mod.give' });
  assert.deepEqual(chessStatus(db, G, A).owned, []);
  assert.match(text(await execute(find('purchase')!, ctx(), { item: 'chess_gambit' })), /Gambit/);
  assert.deepEqual(chessStatus(db, G, A).owned, ['chess_gambit']);
  assert.match(text(await execute(find('purchase')!, ctx(), { item: 'chess_gambit' })), /already have/);
});

test('Iso-Chess: the bot builds the same maps as the site', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'games', 'chess', 'run.js'), 'utf8');
  const grab = (name: string) => { const a = src.indexOf(`  function ${name}(`); let d = 0, k = src.indexOf('{', a); for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) break; } return src.slice(a, k + 1); };
  const site = new Function('ACTS', `${grab('rng')}\n${grab('buildAct')}\nreturn (seed) => [0,1,2].map((a) => buildAct(a, rng(seed + a * 7919)).rows);`)([{ name: '' }, { name: '' }, { name: '' }]);
  for (const seed of [1, 42, 123456, 2 ** 31 - 5]) assert.deepEqual(JSON.parse(JSON.stringify(site(seed))), mapsFor(seed));
});

test('Iso-Chess: runs need a ticket, pay once, are checked against the map, and capped per day', async () => {
  const db = freshDb();
  const now = Date.now();
  await execute(find('balance')!, { db, config: botConfig(), rng: seededRng(2), now, guildId: G, channelId: 'c', user: { id: A, name: 'A' }, isOwner: false, isMod: false, notes: [] }, {});
  const w = wallet(G, A);
  const before = balance(db, w);
  // a real path: the first act's battles and elites in order, then its boss
  const t = chessStart(db, G, A, now - 3_600_000, 777);
  const maps = mapsFor(777);
  const path: number[][] = []; let col = 0;
  for (let y = 0; y < 6; y++) { if (y > 0) col = maps[0]![y - 1]![col]!.links[0]!; path.push([0, y, col]); }
  const kinds = path.map(([, y, x]) => maps[0]![y!]![x!]!.type).filter((k) => k === 'battle' || k === 'elite' || k === 'boss');
  const fights = kinds.map(() => [1, 6, 120, 6]);
  const p = path.map((s) => s.join('.')).join('|');
  const run = (o: object) => chessFinish(db, G, A, JSON.stringify(o), now);
  const want = kinds.reduce((s, k) => s + (k === 'battle' ? CHESS.pay.battle : k === 'elite' ? CHESS.pay.elite : CHESS.pay.boss), 0);
  assert.match(run({ id: t.ticket, v: 0, p, f: fights }), /paid you/);
  assert.equal(balance(db, w) - before, want - siteSlice(want), 'the Bank of Render Vision takes its slice of site cash-outs');
  assert.match(run({ id: t.ticket, v: 0, p, f: fights }), /already been paid/);
  assert.match(run({ id: 'nope', v: 0, p, f: fights }), /ticket/);
  const bad = (o: object) => { const tk = chessStart(db, G, A, now - 3_600_000, 777); return run({ id: tk.ticket, ...o }); };
  assert.match(bad({ v: 0, p, f: fights.slice(1) }), /didn't believe it/, 'fights must match the map');
  assert.match(bad({ v: 0, p: '0.0.0|0.2.0', f: fights }), /didn't believe it/, 'rows can\'t be skipped');
  assert.match(bad({ v: 1, p, f: fights }), /didn't believe it/, 'a victory needs all three acts');
  assert.match(bad({ v: 0, p, f: fights.map(() => [1, 6, 2, 6]) }), /didn't believe it/, 'too fast');
  assert.match(bad({ v: 0, p, f: fights.map((f, i) => (i === 0 ? [0, 6, 120, 6] : f)) }), /didn't believe it/, 'a lost fight ends the run');
  const other = chessStart(db, G, B, now, 777);
  assert.match(run({ id: other.ticket, v: 0, p, f: fights }), /someone else/);
  assert.ok(chessStatus(db, G, A, now).paid > 0);
});

