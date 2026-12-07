// Iso-Chess on the site (games/chess): what a player has unlocked, and a few Polygons for finished runs.
// The game runs in the browser, so the bot can't see it being played: payouts are small, capped per day,
// paid once per run, and a run that claims more than is possible (or was played impossibly fast) pays nothing.
import { economy } from '../config';
import { getProgress, setProgress } from '../achievements/achievements';
import type { Db } from '../core/db';
import { payFromReserve, siteCut } from '../core/economy';
import { wallet } from '../core/ledger';
import { format, polygons } from '../core/money';
import { dayKey } from '../core/time';
import { ITEMS } from '../shop/items';
import { count } from '../shop/inventory';

export const CHESS = {
  pay: { battle: polygons(10), elite: polygons(25), boss: polygons(60), victory: polygons(150) },
  dailyCap: polygons(250),
  /** 3 acts: at most 15 fights before the bosses (5 rows each), 3 bosses */
  maxFights: 15, maxBosses: 3,
  /** nobody plays a turn faster than this */
  minSecondsPerTurn: 3
};
export const UNLOCKS = Object.values(ITEMS).filter((i) => i.unlock).map((i) => i.id);

const today = (now: number) => Number(dayKey(now).replace(/-/g, ''));
function paidToday(db: Db, userId: string, now: number): number {
  return getProgress(db, userId, 'chess_day') === today(now) ? getProgress(db, userId, 'chess_paid') : 0;
}

export function chessStatus(db: Db, guildId: string, userId: string, now = Date.now()) {
  return {
    owned: UNLOCKS.filter((id) => count(db, guildId, userId, id) > 0),
    paid: paidToday(db, userId, now) / 100,
    cap: CHESS.dailyCap / 100
  };
}

// ---------------------------------------------------------------- the run check (Loose Ends)
// A paid run starts with a ticket: the bot picks the seed, so it can build the same three maps the site builds
// (run.js's rng and buildAct, ported below; keep them in step) and walk the path the player says they took. What a
// run pays comes from that walk, never from what the site claims: the kinds of fight are the map's, every fight
// before the last has to be won, and every fight has to be long enough for the turns and moves it reports.
export const TICKET_MS = 3 * 24 * 3_600_000;   // a ticket lasts three days
const ACT_SIZE = [8, 9, 10];
export function chessRng(seed: number) {
  let a = seed >>> 0;
  const next = (): number => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), chance: (p: number) => next() < p };
}
export interface MapNode { type: string; links: number[] }
export function buildAct(r: ReturnType<typeof chessRng>): MapNode[][] {
  const rows: MapNode[][] = [];
  for (let y = 0; y < 6; y++) {
    if (y === 5) { rows.push([{ type: 'boss', links: [] }]); continue; }
    const n = y === 0 ? 3 : r.int(2, 4);
    const row: MapNode[] = [];
    for (let i = 0; i < n; i++) {
      let type = 'battle';
      if (y > 0) {
        const roll = r.next();
        type = roll < 0.42 ? 'battle' : roll < 0.56 && y >= 2 ? 'elite' : roll < 0.72 ? 'event' : roll < 0.86 ? 'forge' : 'camp';
      }
      if (y === 4 && i === 0) type = 'camp';
      row.push({ type, links: [] });
    }
    rows.push(row);
  }
  for (let y = 0; y < 5; y++) {
    const a = rows[y]!, b = rows[y + 1]!;
    a.forEach((node, i) => {
      const at = Math.round((i / Math.max(1, a.length - 1)) * (b.length - 1));
      node.links = [at];
      if (b.length > 1 && r.chance(0.5)) node.links.push(Math.max(0, Math.min(b.length - 1, at + (r.chance(0.5) ? 1 : -1))));
      node.links = Array.from(new Set(node.links));
    });
    b.forEach((_, j) => { if (!a.some((n) => n.links.includes(j))) a[Math.min(a.length - 1, Math.round((j / Math.max(1, b.length - 1)) * (a.length - 1)))]!.links.push(j); });
  }
  return rows;
}
export const mapsFor = (seed: number): MapNode[][][] => [0, 1, 2].map((a) => buildAct(chessRng(seed + a * 7919)));

/** A ticket for a new run: its id and the seed its maps are built from. */
export function chessStart(db: Db, guildId: string, userId: string, now = Date.now(), seed = Math.floor(Math.random() * 2 ** 31)): { ticket: string; seed: number } {
  const ticket = 't' + now.toString(36) + Math.floor(Math.random() * 1e9).toString(36);
  db.setMeta(`chess.ticket:${ticket}`, JSON.stringify({ u: userId, g: guildId, seed, at: now }));
  return { ticket, seed };
}

export interface Checked { ok: boolean; why?: string; b: number; e: number; x: number; v: boolean }
/** Walks a run's path over its maps and checks its fights. */
export function checkRun(seed: number, pathRaw: string, fights: unknown, victory: boolean, startedAt: number, now: number): Checked {
  const no = (why: string): Checked => ({ ok: false, why, b: 0, e: 0, x: 0, v: false });
  const maps = mapsFor(seed);
  const path = String(pathRaw || '').split('|').filter(Boolean).map((s) => s.split('.').map(Number));
  if (!path.length || path.length > 3 * 6 || path.some((p) => p.length !== 3 || p.some((n) => !Number.isInteger(n) || n < 0))) return no('path');
  const kinds: string[] = [];
  let act = 0, row = -1, col = -1;
  for (const [a, y, x] of path as [number, number, number][]) {
    if (a !== act) { if (a !== act + 1 || row !== 5) return no('act'); act = a; row = -1; col = -1; }
    if (y !== row + 1) return no('row');
    const node = maps[act]?.[y]?.[x];
    if (!node) return no('node');
    if (row >= 0 && !maps[act]![row]![col]!.links.includes(x)) return no('link');
    row = y; col = x;
    if (node.type === 'battle' || node.type === 'elite' || node.type === 'boss') kinds.push(node.type);
  }
  const f = Array.isArray(fights) ? fights : [];
  if (f.length !== kinds.length) return no('fights');
  let b = 0, e = 0, x = 0, secs = 0;
  for (let i = 0; i < f.length; i++) {
    const [won, turns, s, moves] = (Array.isArray(f[i]) ? f[i] : []) as number[];
    if (![won, turns, s, moves].every((n) => Number.isInteger(n) && (n as number) >= 0)) return no('fight');
    if (!won && i !== f.length - 1) return no('lost');   // a lost fight ends the run
    if ((turns as number) < 2 || (moves as number) > (turns as number) * 2 + 2 || (moves as number) < 1) return no('turns');
    if ((s as number) < (turns as number) * CHESS.minSecondsPerTurn) return no('fast');
    secs += s as number;
    if (won) { if (kinds[i] === 'battle') b++; else if (kinds[i] === 'elite') e++; else x++; }
  }
  if (secs * 1000 > now - startedAt + 60_000) return no('clock');   // more time in fights than since the ticket
  const v = victory && x === 3 && act === 2 && row === 5 && f.length > 0 && !!(f[f.length - 1] as number[])[0];
  if (victory && !v) return no('victory');
  return { ok: true, b, e, x, v };
}

/** Pays for a finished run. Returns what to tell the player. */
export function chessFinish(db: Db, guildId: string, userId: string, raw: string, now = Date.now()): string {
  let r: { id?: unknown; v?: unknown; p?: unknown; f?: unknown };
  try { r = JSON.parse(raw); } catch { return 'That run report could not be read.'; }
  const id = String(r.id ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 40);
  const t = id ? db.meta(`chess.ticket:${id}`) : null;
  if (!t) return 'This run didn\'t start with a ticket from RendConomy (log in before you start a run), so it can\'t be paid.';
  const ticket = JSON.parse(t) as { u: string; g: string; seed: number; at: number; paid?: number };
  if (ticket.u !== userId) return 'That run belongs to someone else.';
  if (ticket.paid) return 'This run has already been paid for.';
  if (now - ticket.at > TICKET_MS) return 'That run\'s ticket ran out (runs have three days). Nothing paid.';
  db.setMeta(`chess.ticket:${id}`, JSON.stringify({ ...ticket, paid: now }));
  const c = checkRun(ticket.seed, String(r.p ?? ''), r.f, !!r.v, ticket.at, now);
  if (!c.ok) return 'Render\'s Vision looked at this run and didn\'t believe it. Nothing paid.';
  const { b, e, x } = c, v = c.v ? 1 : 0;
  const earned = b * CHESS.pay.battle + e * CHESS.pay.elite + x * CHESS.pay.boss + (v ? CHESS.pay.victory : 0);
  if (!earned) return 'Run recorded. Win a battle next time to earn some Polygons.';
  const before = paidToday(db, userId, now);
  const room = Math.max(0, CHESS.dailyCap - before);
  if (!room) return `Run recorded. You've already earned today's ${format(CHESS.dailyCap)} from Iso-Chess; come back tomorrow.`;
  const gross = Math.min(earned, room), cut = siteCut(db, userId, gross, now);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(guildId, userId), cents: gross, reason: 'chess', guildId, actorId: userId, now, note: { slice: cut } }, { slice: cut });
  setProgress(db, userId, 'chess_day', today(now));
  setProgress(db, userId, 'chess_paid', before + gross);
  return `RendConomy paid you ${format(paid)} for this run (${format(cut)} went to the Bank of Render Vision)${gross < earned ? `. Today's cap is ${format(CHESS.dailyCap)}` : ''}.`;
}
