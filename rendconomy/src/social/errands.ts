// Daily errands (An Update Sized Update, December 2026): three small goals a day, drawn from across the game,
// so everyone has a reason to try the corners they skip. Finish all three for a bonus that grows with an
// errand streak. Progress comes from game events (a shift, a purchase, a gift...) and from commands run.
import { standingOf } from '../room/standing';
import type { Db } from '../core/db';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { emit, on } from '../core/events';
import { wallet } from '../core/ledger';
import { format, polygons, type Cents } from '../core/money';
import { currentRequest } from '../core/request';
import { dayKey, previousDay } from '../core/time';
import { seededRng } from '../core/rng';
import { addItem, count } from '../shop/inventory';
import { RODS } from '../fishing/fishing';

export interface Errand { id: string; text: string; n: number; emoji: string; can?: (db: Db, g: string, u: string) => boolean }
const hasRod = (db: Db, g: string, u: string) => RODS.some((r) => count(db, g, u, r.id) > 0);
const hasCrops = (db: Db, g: string, u: string) => !!db.get('SELECT 1 FROM farm_plots WHERE guild_id = ? AND user_id = ?', g, u);
const hasJob = (db: Db, g: string, u: string) => !!db.get<{ job: string | null }>('SELECT job FROM players WHERE guild_id = ? AND user_id = ?', g, u)?.job;

export const ERRANDS: Errand[] = [
  { id: 'shifts', text: 'Work 2 shifts', n: 2, emoji: '💼', can: hasJob },
  { id: 'gig', text: 'Take a gig', n: 1, emoji: '🛠️' },
  { id: 'oddjob', text: 'Do 2 odd jobs', n: 2, emoji: '🧰' },
  { id: 'fish', text: 'Go fishing 3 times', n: 3, emoji: '🎣', can: hasRod },
  { id: 'water', text: 'Water your crops', n: 1, emoji: '💧', can: hasCrops },
  { id: 'harvest', text: 'Harvest your farm', n: 1, emoji: '🧺', can: hasCrops },
  { id: 'casino', text: 'Play 3 Rend-Sino games', n: 3, emoji: '🎰' },
  { id: 'shop', text: 'Buy something at Marquez\'s', n: 1, emoji: '🛍️' },
  { id: 'gift', text: 'Send someone a gift', n: 1, emoji: '🎁' },
  { id: 'stock', text: 'Buy shares in any company', n: 1, emoji: '📈' },
  { id: 'museum', text: 'Visit the museum', n: 1, emoji: '🏛️' },
  { id: 'cityhall', text: 'Check in at City Hall', n: 1, emoji: '🏛️' },
  { id: 'map', text: 'Look over the city map', n: 1, emoji: '🗺️' },
  { id: 'contract', text: 'Deliver on a company contract', n: 1, emoji: '📦', can: (db, g, u) => !!db.get("SELECT 1 FROM contracts c JOIN companies co ON co.ticker = c.ticker WHERE c.guild_id = ? AND c.status = 'open' AND co.owner_id != ?", g, u) },
  { id: 'beg', text: 'Ask around for spare change', n: 1, emoji: '🪙' }
];
const BY = Object.fromEntries(ERRANDS.map((e) => [e.id, e]));

export const ERRAND = { perDay: 3, pay: polygons(200), streakStep: 0.1, streakMax: 1, weeklyGift: ['mystery', 1] as [string, number] };

/** The errands a command counts toward just by running (fishing, the casino, the farm and odd jobs count where
 *  they happen, so buttons count too). */
export function errandOfCommand(name: string, _firstWord = ''): string | null {
  return ({ museum: 'museum', mayor: 'cityhall', property: 'map', map: 'map', beg: 'beg' } as Record<string, string>)[name] ?? null;
}

interface Row { list: string; progress: string; done: number }
/** Today's three errands for someone (picked the same way all day, from what they can do). */
export function todays(db: Db, g: string, u: string, now: number): { day: string; list: Errand[]; progress: Record<string, number>; done: boolean } {
  const day = dayKey(now);
  let row = db.get<Row>('SELECT list, progress, done FROM errands WHERE guild_id = ? AND user_id = ? AND day = ?', g, u, day);
  if (!row) {
    const rng = seededRng([...`${g}:${u}:${day}`].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7));
    const pool = rng.shuffle(ERRANDS.filter((e) => !e.can || e.can(db, g, u)));
    const list = pool.slice(0, ERRAND.perDay).map((e) => e.id);
    db.run('INSERT OR IGNORE INTO errands (guild_id, user_id, day, list) VALUES (?, ?, ?, ?)', g, u, day, JSON.stringify(list));
    row = { list: JSON.stringify(list), progress: '{}', done: 0 };
  }
  return { day, list: (JSON.parse(row.list) as string[]).map((id) => BY[id]!).filter(Boolean), progress: JSON.parse(row.progress) as Record<string, number>, done: !!row.done };
}

export function errandStreak(db: Db, g: string, u: string, now: number): number {
  const r = db.get<{ last_day: string | null; streak: number }>('SELECT last_day, streak FROM errand_streaks WHERE guild_id = ? AND user_id = ?', g, u);
  if (!r?.last_day) return 0;
  const today = dayKey(now);
  return r.last_day === today || r.last_day === previousDay(today) ? r.streak : 0;
}
export const errandPay = (streak: number): Cents => Math.round(ERRAND.pay * (1 + Math.min(ERRAND.streakMax, Math.max(0, streak - 1) * ERRAND.streakStep)));

/** Counts progress on an errand, if it's one of today's; finishing all three pays out. */
export function errandProgress(db: Db, g: string | null, u: string, id: string, n = 1, now = Date.now()): void {
  if (!g || !db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', g, u)) return;
  const t = todays(db, g, u, now);
  const e = t.list.find((x) => x.id === id);
  if (!e || t.done || (t.progress[id] ?? 0) >= e.n) return;
  t.progress[id] = Math.min(e.n, (t.progress[id] ?? 0) + n);
  const all = t.list.every((x) => (t.progress[x.id] ?? 0) >= x.n);
  db.run('UPDATE errands SET progress = ?, done = ? WHERE guild_id = ? AND user_id = ? AND day = ?', JSON.stringify(t.progress), all ? 1 : 0, g, u, t.day);
  const notes = currentRequest()?.userId === u ? currentRequest()!.notes : null;
  if (t.progress[id] === e.n && !all) notes?.push(`${e.emoji} Errand done: **${e.text}**. ${t.list.filter((x) => (t.progress[x.id] ?? 0) < x.n).length} to go (\`r!errands\`).`);
  if (!all) return;
  // all three: the bonus, the streak, and a gift every 7 days
  const prev = db.get<{ last_day: string | null; streak: number }>('SELECT last_day, streak FROM errand_streaks WHERE guild_id = ? AND user_id = ?', g, u);
  const streak = prev?.last_day === previousDay(t.day) ? prev.streak + 1 : 1;
  db.run('INSERT INTO errand_streaks (guild_id, user_id, last_day, streak) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET last_day = excluded.last_day, streak = excluded.streak', g, u, t.day, streak);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(g, u), cents: Math.round(errandPay(streak) * standingOf(db, g, u, now).board), reason: 'errands', guildId: g, actorId: u, now });
  const gift = streak % 7 === 0 ? ERRAND.weeklyGift : null;
  if (gift) addItem(db, g, u, gift[0], gift[1]);
  emit('errands.done', { guildId: g, userId: u, streak });
  notes?.push(`📋 **All of today's errands are done!** +${format(paid)}${streak >= 2 ? ` (a ${streak}-day errand streak)` : ''}.${gift ? ' 🎁 A week of errands: a Mystery box is in your inventory.' : ''}`);
}

let installed = false;
/** Game events that count toward errands. */
export function installErrands(): void {
  if (installed) return;
  installed = true;
  const db = () => currentRequest()?.db;
  on('work.shift', (e) => { const d = db(); if (d && e.rush === 0) errandProgress(d, e.guildId, e.userId, 'shifts'); });
  on('work.gig', (e) => { const d = db(); if (d) errandProgress(d, e.guildId, e.userId, 'gig'); });
  on('shop.bought', (e) => { const d = db(); if (d) errandProgress(d, e.guildId, e.userId, 'shop'); });
  on('gift.sent', (e) => { const d = db(); if (d) errandProgress(d, e.guildId, e.fromId, 'gift'); });
  on('stock.bought', (e) => { const d = db(); if (d) errandProgress(d, e.guildId, e.userId, 'stock'); });
}
