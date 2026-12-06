// Not a test: a tool (run by hand) that runs every command with a set of arguments, presses every button and
// dropdown option it gets (two levels deep), fills every form, and checks every payload against Discord's rules.
// Lists crashes and anything Discord would refuse or show wrong.  `node dist/test/bug-sweep.js`
import { TUNING as ACH } from '../src/achievements/achievements';
ACH.pay = false;
import { freshDb } from './helpers';
import { commands, find } from '../src/commands';
import type { Ctx, ReplyObject, SessionReply, Button } from '../src/commands/types';
import { botConfig } from '../src/config';
import { transfer, wallet, RESERVE } from '../src/core/ledger';
import { polygons } from '../src/core/money';
import { seededRng } from '../src/core/rng';
import { execute, press, forSweep } from '../src/discord/router';
import { addItem } from '../src/shop/inventory';
import { ITEMS } from '../src/shop/items';
import { tick } from '../src/market/market';
import fs from 'node:fs';
import { EMOJI_DIR, setCustomEmojis } from '../src/discord/emoji';
// load the bot's pixel emojis, as in Discord, so titles and links carry custom emojis like they really do
setCustomEmojis(fs.readdirSync(EMOJI_DIR).filter((f) => f.startsWith('rc_') && f.endsWith('.png')).map((f, i) => ({ name: f.slice(0, -4), id: String(1e17 + i) })));
import { seedTreasuries } from '../src/market/treasury';

const problems = new Map<string, Set<string>>();
const flag = (what: string, where: string) => { const s = problems.get(what) ?? new Set(); s.add(where); problems.set(what, s); };
const BAD_TEXT = /\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b|Infinity|⬡-|\$\{/;

function walk(o: unknown, fn: (k: string, v: unknown, parent: Record<string, unknown>) => void) {
  if (Array.isArray(o)) o.forEach((x) => walk(x, fn));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { fn(k, v, o as Record<string, unknown>); walk(v, fn); }
}

function checkPayload(p: unknown, where: string) {
  const json = JSON.parse(JSON.stringify(p));
  const ids = new Set<string>();
  let count = 0, textLen = 0;
  walk(json, (k, v, parent) => {
    if (k === 'type' && typeof v === 'number') count++;
    if (k === 'custom_id' && typeof v === 'string') {
      if (v.length > 100) flag(`custom_id over 100 characters (${v.length})`, where);
      if (ids.has(v)) flag(`duplicate custom_id ${v.replace(/^[^:]+:/, '…:')}`, where);
      ids.add(v);
    }
    if (k === 'content' && typeof v === 'string') {
      textLen += v.length;
      if (!v.trim()) flag('empty text', where);
      if (/\[[^\]]*<a?:\w+:\d+>[^\]]*\]\(/.test(v)) flag('link text with a custom emoji (shows raw)', where);
      if (BAD_TEXT.test(v.replace(/<a?:\w+:\d+>/g, ''))) flag(`odd text: ${v.match(BAD_TEXT)![0]} in “${v.slice(Math.max(0, v.search(BAD_TEXT) - 40), v.search(BAD_TEXT) + 20).replace(/\n/g, ' ')}”`, where);
    }
    if (k === 'label' && typeof v === 'string' && BAD_TEXT.test(v)) flag(`odd label: ${v}`, where);
    if (k === 'options' && Array.isArray(v) && parent.type === 3) {
      if (!v.length) flag('dropdown with no options', where);
      const vals = v.map((o: { value: string }) => o.value);
      if (new Set(vals).size !== vals.length) flag('dropdown with duplicate values', where);
      if (v.filter((o: { default?: boolean }) => o.default).length > 1) flag('dropdown with several defaults', where);
    }
    if (k === 'components' && Array.isArray(v) && parent.type === 1) {
      if (!v.length) flag('empty action row', where);
      if (v.length > 5) flag('action row over 5', where);
    }
    if (parent.type === 2 && k === 'style' && !parent.label && !parent.emoji) flag('button with no label or emoji', where);
  });
  if ((json.flags ?? 0) & (1 << 15)) {
    if (count > 40) flag(`card over 40 components (${count})`, where);
    if (textLen > 4000) flag(`card text over 4000 (${textLen})`, where);
  } else {
    if ((json.content ?? '').length > 2000) flag('content over 2000', where);
    for (const e of json.embeds ?? []) {
      if ((e.title ?? '').length > 256) flag('embed title over 256', where);
      if ((e.description ?? '').length > 4096) flag('embed description over 4096', where);
      for (const f of e.fields ?? []) if (f.value.length > 1024 || !f.value.trim()) flag('embed field empty or over 1024', where);
      walk(e, (k, v) => { if (typeof v === 'string' && ['title', 'description', 'value', 'name'].includes(k) && BAD_TEXT.test(v.replace(/<a?:\w+:\d+>/g, ''))) flag(`odd text: ${v.match(BAD_TEXT)![0]} in “${v.slice(Math.max(0, v.search(BAD_TEXT) - 40), v.search(BAD_TEXT) + 20).replace(/\n/g, ' ')}”`, where); });
    }
  }
}

function check(r: ReplyObject | undefined, where: string) {
  if (!r) return;
  if (r.content === 'An internal error occurred. It has been logged.') flag('CRASH', where);
  try { checkPayload(forSweep.payload(r), where); } catch (e) { flag(`payload refused: ${(e as Error).message.split('\n')[0]}`, where); }
  try { checkPayload(forSweep.payload({ ...r, card: false, list: undefined, buttons: r.buttons?.filter((row) => !row[0]?.options) }), where + ' (as embed)'); } catch { /* an embed fallback only */ }
}

const presses = (r: ReplyObject | undefined): string[] => {
  const out: string[] = [];
  for (const row of r?.buttons ?? []) for (const b of row as Button[]) {
    if (b.disabled || b.id.startsWith('http')) continue;
    if (b.options) for (const o of b.options.slice(0, 6)) out.push(`${b.id}:${o.value}`); else out.push(b.id);
  }
  for (const l of r?.list ?? []) if (l.button && !l.button.disabled) out.push(l.button.id);
  return out;
};

const errors: string[] = [];
const origError = console.error;
console.error = (...a: unknown[]) => { errors.push(a.map((x) => x instanceof Error ? x.stack?.split('\n').slice(0, 3).join(' | ') : String(x)).join(' ')); };

(async () => {
  const db = freshDb();
  const G = 'g1', A = '111111111111111111', B = '222222222222222222';
  let now = Date.UTC(2026, 11, 3, 17, 0);
  tick(db, seededRng(3), now); seedTreasuries(db, now);
  // SWEEP_AS=new: a brand-new player with nothing, not a moderator. SWEEP_ARGS=junk: every option gets odd input.
  const fresh = process.env.SWEEP_AS === 'new', junk = process.env.SWEEP_ARGS;
  const ME = fresh ? '333333333333333333' : A;
  const ctx = (u = ME): Ctx => ({ db, config: botConfig(), rng: seededRng(9), now, guildId: G, channelId: 'c', user: { id: u, name: 'A' }, isOwner: !fresh, isMod: !fresh, notes: [], avatarOf: () => null } as Ctx);
  for (const u of [A, B]) { await execute(find('daily')!, ctx(u), {}); transfer(db, { from: RESERVE, to: wallet(G, u), cents: polygons(2_000_000), reason: 'mod.give' }); }
  for (const id of Object.keys(ITEMS)) addItem(db, G, A, id, 3);
  // a life to poke at: a job, a farm, a building, a company, a crew
  const seed: [string, Record<string, string>][] = [
    ['apply', { ticker: 'RRM' }], ['farm', { action: 'buy' }], ['plant', { crop: 'carrot' }], ['property', { action: 'build', lot: 'A1', amount: 'lighthouse' }],
    ['found', { ticker: 'MEOW', name: 'Cat Corp' }], ['crew', { action: 'start The Bandits' }], ['buy', { ticker: 'RRM', amount: '5' }]
  ];
  for (const [c, a] of seed) { const cmd = find(c); if (cmd) await execute(cmd, ctx(A), a); }
  const tries: Record<string, Record<string, string>[]> = {
    shop: ['', 'work', 'garden', 'casino', 'fun', 'style', 'chess', 'tackle', 'stores', 'holiday'].map((s) => ({ shelf: s })),
    fish: [{}, { action: 'bag' }, { action: 'dex' }, { action: 'shop' }, { action: 'records' }, { action: 'tournament' }],
    property: [{}, { action: 'map' }, { action: 'buildings' }, { action: 'leases' }, { action: 'lease', lot: 'A1', amount: '100' }],
    company: [{}, { action: 'contract 10 tomato at 30' }, { action: 'flavor' }], contracts: [{}], bonds: [{}], crew: [{}, { action: 'top' }], errands: [{}],
    gift: [{ player: B, polygons: 'coffee', note: '2' }, { player: B, polygons: '10' }],
    help: [{}, { command: 'fish' }], slots: [{ bet: '10' }], coinflip: [{ bet: '10', side: 'heads' }], dice: [{ bet: '10' }],
    roulette: [{ bet: '10', on: 'red' }, { bet: '10', on: 'corner 1' }], hilo: [{ bet: '10' }], mines: [{ bet: '10' }], rocket: [{ bet: '10' }], bus: [{ bet: '10' }],
    poker: [{ buyin: '500' }], tournament: [{}, { action: 'join' }], blackjack: [{ bet: '10' }, { bet: '10', side: 'both 10' }],
    buy: [{ ticker: 'RCX', amount: '3' }], sell: [{ ticker: 'RCX', amount: '1' }], chart: [{ ticker: 'RRM' }, { ticker: 'RCX' }], market: [{}],
    work: [{}], gig: [{}], oddjob: [{}], job: [{}], hiring: [{}], inventory: [{}], profile: [{}], leaderboard: [{}], achievements: [{}], balance: [{}]
  };
  const skip = new Set(['restart', 'shutdown', 'reset', 'wipe', 'mydata']);
  let n = 0;
  for (const c of commands) {
    if (skip.has(c.name)) continue;
    const sets = junk ? ['abc', '-5', '0', '99999999999', 'all', '<@222222222222222222>', '1.5', '💀', 'a'.repeat(300)].map((v) => Object.fromEntries((c.options ?? []).map((o) => [o.name, v]))) : tries[c.name] ?? [{}];
    for (const args of sets) {
      const label = `${c.name}${Object.values(args).length ? ' ' + Object.values(args).join(' ').slice(0, 40) : ''}`;
      const before = errors.length;
      let r: ReplyObject;
      try { r = await execute(c, ctx(), args); } catch (e) { flag(`THROWN: ${(e as Error).message}`, label); continue; }
      check(r, label); n++;
      // press everything, two levels down
      let level = presses(r).map((id) => ({ id, path: label }));
      for (let depth = 0; depth < 2 && level.length; depth++) {
        const next: typeof level = [];
        for (const { id, path } of level.slice(0, 25)) {
          const where = `${path} › ${id.split(':').slice(1).join(':') || id}`;
          let s: SessionReply;
          try { s = press(ctx(), id); } catch (e) { flag(`THROWN: ${(e as Error).message}`, where); continue; }
          n++;
          if (s.notice && /internal error/i.test(s.notice)) flag('CRASH', where);
          if (s.update) { check(s.update, where); next.push(...presses(s.update).map((x) => ({ id: x, path: where }))); }
          if (s.followUp) check(s.followUp, where + ' (follow-up)');
          if (s.modal) {
            const m = s.modal;
            try { forSweep.modalOf(m).toJSON(); } catch (e) { flag(`modal refused: ${(e as Error).message.split('\n')[0]}`, where); }
            if (m.id.length > 100) flag('modal custom_id over 100', where);
            if (m.fields.length > 5) flag('modal over 5 fields', where);
            for (const f of m.fields) {
              if (f.label.length > 45) flag(`modal label over 45: ${f.label}`, where);
              if (f.style === 'select' && !(f.options ?? []).length) flag('modal dropdown with no options', where);
              if (f.value && f.max && f.value.length > f.max) flag('modal value longer than its max', where);
            }
            // fill the form with something plausible
            const c2 = ctx(); c2.form = Object.fromEntries(m.fields.map((f) => [f.id, f.style === 'select' ? (f.options?.[0]?.value ?? '') : (f.value || (/amount|days|qty|units|price|how many|number/i.test(f.label + f.id) ? '2' : 'Test'))]));
            try { const s2 = press(c2, m.id); n++; if (s2.notice && /internal error/i.test(s2.notice)) flag('CRASH', where + ' › form'); if (s2.update) check(s2.update, where + ' › form'); if (s2.followUp) check(s2.followUp, where + ' › form (follow-up)'); } catch (e) { flag(`THROWN: ${(e as Error).message}`, where + ' › form'); }
          }
        }
        level = next;
      }
      for (const e of errors.slice(before)) flag(`logged: ${e.slice(0, 220)}`, label);
      now += 61_000;
    }
  }
  console.error = origError;
  console.log(`${n} replies checked, ${problems.size} kinds of problem\n`);
  for (const [what, where] of [...problems].sort((a, b) => (a[0].startsWith('CRASH') || a[0].startsWith('logged') ? -1 : 1) - (b[0].startsWith('CRASH') || b[0].startsWith('logged') ? -1 : 1))) {
    console.log(`• ${what}\n    ${[...where].slice(0, 6).join('\n    ')}${where.size > 6 ? `\n    …and ${where.size - 6} more` : ''}`);
  }
})();
