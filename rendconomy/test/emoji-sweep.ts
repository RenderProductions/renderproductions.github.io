// Not a test: a tool (run by hand) that runs every command with every pixel emoji loaded and lists the standard
// emojis that still reach Discord, and where (message text, embed title, button). `node dist/test/emoji-sweep.js`
import fs from 'node:fs';
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { commands, find } from '../src/commands';
import type { Ctx, ReplyObject } from '../src/commands/types';
import { botConfig } from '../src/config';
import { transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { execute } from '../src/discord/router';
import { EMOJI_DIR, setCustomEmojis, pixOne, pixText } from '../src/discord/emoji';
import { addItem } from '../src/shop/inventory';
import { ITEMS } from '../src/shop/items';

const names = fs.readdirSync(EMOJI_DIR).filter((f) => f.startsWith('rc_') && f.endsWith('.png')).map((f) => f.slice(0, -4));
setCustomEmojis(names.map((n, i) => ({ name: n, id: String(1e17 + i) })));
const EMO = /(?:\p{Extended_Pictographic}|[☀-➿⬀-⯿])️?(?:‍\p{Extended_Pictographic}️?)*/gu;
const found = new Map<string, Map<string, Set<string>>>();   // emoji -> where -> commands
const note = (text: string | undefined, where: string, cmd: string) => {
  const raw = String(text ?? ''); const out = ['footer', 'button', 'menu'].includes(where) ? raw : pixText(raw);   // what Discord gets (router payload)
  for (const m of out.replace(/<a?:\w+:\d+>/g, '').matchAll(EMO)) {
    const e = m[0].replace(/️/g, '');
    if ('⬡⬢◆▲▼★☆'.includes(e)) continue;
    const w = found.get(e) ?? new Map(); const s = w.get(where) ?? new Set(); s.add(cmd); w.set(where, s); found.set(e, w);
  }
};
const scan = (r: ReplyObject | undefined, cmd: string) => {
  if (!r) return;
  note(r.content, 'text', cmd);
  for (const e of r.embeds ?? []) { note(e.title, 'title', cmd); note(e.description, 'text', cmd); for (const f of e.fields ?? []) { note(f.name, 'field name', cmd); note(f.value, 'text', cmd); } note(e.footer as unknown as string, 'footer', cmd); }
  for (const row of r.buttons ?? []) for (const b of row) { note(b.label, 'button', cmd); note(b.emoji && pixOne(b.emoji), 'button emoji', cmd); for (const o of b.options ?? []) { note(o.label, 'menu', cmd); note(o.emoji && pixOne(o.emoji), 'menu emoji', cmd); note(o.description, 'menu', cmd); } }
};
(async () => {
  const db = freshDb();
  const G = 'g1', A = '111111111111111111', B = '222222222222222222';
  let now = Date.UTC(2026, 10, 20, 17, 0);
  const ctx = (u = A): Ctx => ({ db, config: botConfig(), rng: seededRng(9), now, guildId: G, channelId: 'c', user: { id: u, name: 'A' }, isOwner: true, isMod: true, notes: [] });
  for (const u of [A, B]) { await execute(find('daily')!, ctx(u), {}); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(500_000), reason: 'mod.give' }); }
  for (const id of Object.keys(ITEMS)) addItem(db, G, A, id, 2);
  const tries: Record<string, Record<string, string>[]> = {
    shop: ['', 'work', 'garden', 'casino', 'fun', 'style', 'chess', 'tackle', 'chuck', 'card', 'stores', 'holiday', 'party'].map((s) => ({ shelf: s })),
    fish: [{}, { action: 'bag' }, { action: 'dex' }, { action: 'shop' }, { action: 'records' }, { action: 'tournament' }, { action: 'river' }],
    property: [{}, { action: 'map' }, { action: 'buildings' }, { action: 'wholesale' }, { action: 'landmark' }, { action: 'build', lot: 'A1', amount: 'shack' }],
    market: [{}], company: [{}], help: [{}, { command: 'fish' }], slots: [{ bet: '10' }], coinflip: [{ bet: '10', side: 'heads' }], dice: [{ bet: '10' }],
    roulette: [{ bet: '10', on: 'red' }], blackjack: [{ bet: '10' }], hilo: [{ bet: '10' }], mines: [{ bet: '10' }], rocket: [{ bet: '10' }], bus: [{ bet: '10' }],
    plant: [{ crop: 'carrot' }], farm: [{}], work: [{}], apply: [{ ticker: 'RRM' }], gig: [{}], underground: [{}], mayor: [{}], vip: [{}], museum: [{}], birthday: [{}],
    leaderboard: [{}], achievements: [{}], profile: [{}], balance: [{}], inventory: [{}], job: [{}], reserve: [{}], odds: [{}], gambling: [{}], heist: [{}], lottery: [{}]
  };
  for (const c of commands) {
    for (const args of tries[c.name] ?? [{}]) {
      try { scan(await execute(c, ctx(), args), `${c.name}${Object.values(args).filter(Boolean).length ? ' ' + Object.values(args).join(' ') : ''}`); } catch { /* skip */ }
      now += 61_000;
    }
  }
  const rows = [...found].map(([e, w]) => [e, [...w].map(([where, cs]) => `${where}: ${[...cs].slice(0, 4).join(', ')}${cs.size > 4 ? ` +${cs.size - 4}` : ''}`).join(' | '), [...w.values()].reduce((n, s) => n + s.size, 0)] as const);
  rows.sort((a, b) => b[2] - a[2]);
  console.log(`${rows.length} standard emojis still reach Discord (${names.length} pixel emojis loaded)\n`);
  for (const [e, where] of rows) console.log(`${e}  ${where}`);
})();
