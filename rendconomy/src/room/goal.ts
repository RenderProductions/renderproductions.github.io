// Next Goal (Read the Room): the three achievements a player is closest to, worked out from the counters the
// achievements already keep, and one they pin. With little progress anywhere, it suggests achievements in the
// categories the player has started (common ones first), never secret, Backstage, Mastery or seasonal ones.
import { ACHIEVEMENTS, BY_ID, RARITY, type Achievement, type Category } from '../achievements/list';
import { getProgress, has } from '../achievements/achievements';
import type { Db } from '../core/db';
import { emit } from '../core/events';
import { GameError } from '../core/errors';
import { format, polygons } from '../core/money';

/** [progress key, how much it takes, achievement, is it Polygons] */
const COUNTED: [string, number, string, boolean?][] = [
  ['chat_pay', polygons(2500), 'chatterbox', true], ['dividends', polygons(1000), 'dividend_collector', true],
  ['team_shifts', 10, 'team_player'], ['gigs', 25, 'gig_economy'], ['gifted', polygons(1000), 'generous', true],
  ['fish_caught', 200, 'fish_in_the_sea'], ['oddjobs', 50, 'odd_one_out'], ['goods_made', 1000, 'industrial_revolution'],
  ['harvests', 500, 'bumper_crop'], ['carrots', 100, 'whats_up_doc'], ['pumpkins', 25, 'great_pumpkin'],
  ['hand_harvests', 500, 'farmhand_of_the_year'], ['scarecrow_saves', 25, 'scarecrow_season'], ['farm_earned', polygons(100_000), 'cash_crop', true]
];
const SKIP: readonly Category[] = ['backstage', 'mastery', 'secret', 'holiday', 'birthday', 'site'];

export interface Goal { a: Achievement; have?: number; need?: number; money?: boolean; pct: number }

export const goalLine = (g: Goal): string => `${g.a.name}. ${g.a.desc}.`;
export const goalProgress = (g: Goal): string => g.need === undefined ? RARITY[g.a.rarity].label : `${g.money ? format(g.have!) : g.have!.toLocaleString('en-US')} of ${g.money ? format(g.need) : g.need.toLocaleString('en-US')}`;

/** Every goal the player could aim at, closest first. */
export function goalsFor(db: Db, userId: string, n = 3): Goal[] {
  const out: Goal[] = [];
  for (const [key, need, id, money] of COUNTED) {
    const a = BY_ID[id];
    if (!a || has(db, userId, id)) continue;
    const have = Math.min(need, getProgress(db, userId, key));
    if (have > 0) out.push({ a, have, need, money: !!money, pct: have / need });
  }
  out.sort((x, y) => y.pct - x.pct);
  if (out.length >= n) return out.slice(0, n);
  // nothing counted yet: lean toward categories the player has started, easiest first
  const mine = new Set(db.all<{ id: string }>('SELECT id FROM achievements WHERE user_id = ?', userId).map((r) => BY_ID[r.id]?.cat).filter(Boolean));
  const taken = new Set(out.map((g) => g.a.id));
  const rest = ACHIEVEMENTS.filter((a) => !a.secret && !SKIP.includes(a.cat) && !a.id.startsWith('complete_') && !taken.has(a.id) && !has(db, userId, a.id))
    .sort((x, y) => (Number(mine.has(y.cat)) - Number(mine.has(x.cat))) || RARITY[x.rarity].order - RARITY[y.rarity].order);
  return [...out, ...rest.slice(0, n - out.length).map((a) => ({ a, pct: 0 }))];
}

const key = (userId: string) => `goal:${userId}`;

/** The pinned goal, if it is still unearned (an earned one unpins itself). */
export function pinnedGoal(db: Db, userId: string): Goal | null {
  const id = db.meta(key(userId));
  if (!id) return null;
  if (!BY_ID[id] || has(db, userId, id)) { db.setMeta(key(userId), ''); return null; }
  const counted = COUNTED.find((c) => c[2] === id);
  if (!counted) return { a: BY_ID[id]!, pct: 0 };
  const [k, need, , money] = counted;
  const have = Math.min(need, getProgress(db, userId, k));
  return { a: BY_ID[id]!, have, need, money: !!money, pct: have / need };
}

/** Pins an achievement by its number on the goals card (1–3), its name or its id. */
export function pinGoal(db: Db, guildId: string | null, userId: string, which: string): Achievement {
  const w = which.trim().toLowerCase();
  const list = goalsFor(db, userId);
  const a = /^[1-3]$/.test(w) ? list[Number(w) - 1]?.a
    : ACHIEVEMENTS.find((x) => x.id === w || x.name.toLowerCase() === w) ?? ACHIEVEMENTS.find((x) => x.name.toLowerCase().startsWith(w));
  if (!a) throw new GameError('goal.unknown', 'Pin one of the three goals by its number (`r!goal pin 1`), or an achievement by name.');
  if (a.secret) throw new GameError('goal.secret', 'Secret achievements can\'t be pinned. Finding them is the point.');
  if (has(db, userId, a.id)) throw new GameError('goal.have', `You already have **${a.name}**.`);
  db.setMeta(key(userId), a.id);
  emit('goal.pinned', { guildId, userId, id: a.id });
  return a;
}
export const unpinGoal = (db: Db, userId: string): void => db.setMeta(key(userId), '');
export const hasPinned = (db: Db, userId: string): boolean => !!db.meta(key(userId));
