// Build It and They Will Come: each server funds landmarks together, one after another. Donations go into the
// Reserve (they leave players' hands for good), every finished landmark stands over the map and gives the whole
// server a perk, and the next one costs more.
import { award } from '../achievements/achievements';
import type { Db } from '../core/db';
import { RESERVE, transfer, wallet } from '../core/ledger';
import { GameError } from '../core/errors';
import { addMoment } from '../core/moments';
import { polygons, type Cents } from '../core/money';
import { setLandmarkRent } from './estate';

export interface Landmark { id: 'statue' | 'stadium' | 'rocket'; name: string; emoji: string; cost: Cents; perk: string }
export const LANDMARKS: Landmark[] = [
  { id: 'statue', name: 'The TODD Statue', emoji: '🗿', cost: polygons(250_000), perk: '+5% rent on every building in the server' },
  { id: 'stadium', name: 'The Stadium', emoji: '🏟️', cost: polygons(1_000_000), perk: 'chat pay ×1.25 for everyone in the server' },
  { id: 'rocket', name: 'The Rocket', emoji: '🚀', cost: polygons(5_000_000), perk: 'the Rend-Sino\'s Rocket can fly to 100x (instead of 50x)' }
];
export const STATUE_RENT = 0.05;
/** The smallest donation (so a cent can't buy Brick by Brick and Ribbon Cutting). */
export const MIN_DONATION = polygons(100);
/** No one player can pay more than this share of a landmark (Read the Room), so a server builds it together. */
export const MAX_SHARE = 0.4;
export const STADIUM_CHAT = 1.25;

interface Row { guild_id: string; idx: number; funded: number; done_at: number | null }
const rows = (db: Db, g: string): Row[] => db.all<Row>('SELECT * FROM landmarks WHERE guild_id = ? ORDER BY idx', g);

/** Finished landmarks, in order. */
export const finished = (db: Db, g: string): Landmark[] => rows(db, g).filter((r) => r.done_at !== null).map((r) => LANDMARKS[r.idx]!).filter(Boolean);
export const isBuilt = (db: Db, g: string, id: Landmark['id']): boolean => finished(db, g).some((l) => l.id === id);
/** The landmark being funded now (null once all three stand), with how much is in. */
export function current(db: Db, g: string): { idx: number; l: Landmark; funded: Cents } | null {
  const done = finished(db, g).length;
  if (done >= LANDMARKS.length) return null;
  const r = rows(db, g).find((x) => x.idx === done);
  return { idx: done, l: LANDMARKS[done]!, funded: r?.funded ?? 0 };
}
export const donors = (db: Db, g: string, idx: number, n = 5) =>
  db.all<{ user_id: string; cents: number }>('SELECT user_id, cents FROM landmark_donors WHERE guild_id = ? AND idx = ? ORDER BY cents DESC LIMIT ?', g, idx, n);

/** Loose Ends: a landmark gives part of its perk while it's being funded, a quarter at a time (25%, 50%,
 *  75% funded), and all of it once it's built. 0 to 1. */
export function progress(db: Db, g: string, id: Landmark['id']): number {
  if (isBuilt(db, g, id)) return 1;
  const c = current(db, g);
  return c && c.l.id === id ? Math.min(0.75, Math.floor((c.funded / c.l.cost) * 4) / 4) : 0;
}
export const statueRent = (db: Db, g: string): number => STATUE_RENT * progress(db, g, 'statue');
export const stadiumChat = (db: Db, g: string): number => 1 + (STADIUM_CHAT - 1) * progress(db, g, 'stadium');
export const rocketCap = (db: Db, g: string, base: number): number => Math.round(base + (100 - base) * progress(db, g, 'rocket'));

export interface Donated { cents: Cents; finished: Landmark | null; idx: number; first: boolean; milestone?: number }
/** Puts Polygons toward the current landmark (never more than it still needs). */
export function donate(db: Db, g: string, u: string, want: Cents, now: number): Donated {
  const c = current(db, g);
  if (!c) return { cents: 0, finished: null, idx: LANDMARKS.length, first: false };
  const mine = db.get<{ cents: number }>('SELECT cents FROM landmark_donors WHERE guild_id = ? AND idx = ? AND user_id = ?', g, c.idx, u)?.cents ?? 0;
  const room = Math.floor(c.l.cost * MAX_SHARE) - mine;
  if (room <= 0 && c.funded < c.l.cost) throw new GameError('landmark.share', `You have given 40% of ${c.l.name}, the most one player can give. The rest has to come from other players.`);
  const cents = Math.min(want, c.l.cost - c.funded, room);
  if (cents <= 0) return { cents: 0, finished: null, idx: c.idx, first: false };
  transfer(db, { from: wallet(g, u), to: RESERVE, cents, reason: 'landmark.donate', guildId: g, actorId: u, now, note: { landmark: c.l.id } });
  const first = !db.get('SELECT 1 FROM landmark_donors WHERE guild_id = ? AND user_id = ? LIMIT 1', g, u);
  db.run('INSERT INTO landmarks (guild_id, idx, funded) VALUES (?, ?, ?) ON CONFLICT (guild_id, idx) DO UPDATE SET funded = funded + excluded.funded', g, c.idx, cents);
  db.run('INSERT INTO landmark_donors (guild_id, idx, user_id, cents) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, idx, user_id) DO UPDATE SET cents = cents + excluded.cents', g, c.idx, u, cents);
  award(db, g, u, 'brick_by_brick', now);
  let done: Landmark | null = null;
  const before = Math.floor((c.funded / c.l.cost) * 4), after = Math.floor(((c.funded + cents) / c.l.cost) * 4);
  const milestone = after > before && after < 4 ? after * 25 : undefined;
  if (milestone) addMoment(`${c.l.emoji} A server's ${c.l.name} is ${milestone}% funded`, now);
  if (c.funded + cents >= c.l.cost) {
    db.run('UPDATE landmarks SET done_at = ? WHERE guild_id = ? AND idx = ?', now, g, c.idx);
    done = c.l;
    const all = db.all<{ user_id: string; cents: number }>('SELECT user_id, cents FROM landmark_donors WHERE guild_id = ? AND idx = ? ORDER BY cents DESC', g, c.idx);
    for (const d of all) award(db, g, d.user_id, 'ribbon_cutting', now);
    if (all[0]) award(db, g, all[0].user_id, 'foreman', now);
    if (c.l.id === 'rocket') for (const d of all) award(db, g, d.user_id, 'we_have_liftoff', now);
    addMoment(`${c.l.emoji} A server just finished building ${c.l.name}`, now);
  }
  return { cents, finished: done, idx: c.idx, first, milestone };
}

let installed = false;
export function installLandmarks(): void {
  if (installed) return;
  installed = true;
  setLandmarkRent((db, g) => statueRent(db, g));
}
