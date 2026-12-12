// Achievements: earned once, kept forever (through the reset too), and they follow a player across
// servers. Each pays out once by rarity, from the Reserve, in the server it was unlocked in.
import { addMoment, compact } from '../core/moments';
import { CATEGORY_TITLES, COUNT_TITLES, REWARDS } from './rewards';
import { completionOf } from './list';
import { addItem } from '../shop/inventory';
import { ownsPaint, unlockPaint } from '../profile/styles';
import { rarityE } from '../discord/icons';
import { economy } from '../config';
import type { Db } from '../core/db';
import { payFromReserve, player } from '../core/economy';
import { emit } from '../core/events';
import { wallet } from '../core/ledger';
import { format, type Cents } from '../core/money';
import { currentRequest } from '../core/request';
import { dayKey } from '../core/time';
import { ACHIEVEMENTS, BY_ID, CATEGORIES, NO_COMPLETION, RARITY, UNPAID, type Category } from './list';

/** Server bonuses on achievement rewards (the museum's Full Collection). */
let awardBoost: (db: Db, guildId: string) => number = () => 1;
export const setAwardBoost = (fn: (db: Db, guildId: string) => number): void => { awardBoost = fn; };

/** Tests that check exact balances switch payouts off. */
export const TUNING = { pay: true };

/** Backstage (and its completion) pays no Polys: the site unlocks them, and anyone could fake that. */
export const pays = (id: string): boolean => { const a = BY_ID[id]; return !!a && !UNPAID.includes(a.cat) && !UNPAID.includes(completionOf(id) as Category); };

export const has = (db: Db, userId: string, id: string): boolean => !!db.get('SELECT 1 FROM achievements WHERE user_id = ? AND id = ?', userId, id);

export function unlocked(db: Db, userId: string): { id: string; guild_id: string | null; unlocked_at: number }[] {
  return db.all<{ id: string; guild_id: string | null; unlocked_at: number }>('SELECT id, guild_id, unlocked_at FROM achievements WHERE user_id = ? ORDER BY unlocked_at', userId)
    .filter((r) => BY_ID[r.id]);
}

/**
 * Unlocks an achievement: records it, pays its reward in that server, and announces it on the reply
 * when the player is the one using the command. Returns the announcement, or '' if they had it already.
 */
export function award(db: Db, guildId: string | null, userId: string, id: string, now = Date.now()): string {
  const a = BY_ID[id];
  if (!a) throw new Error(`Unknown achievement: ${id}`);
  const r = db.run('INSERT OR IGNORE INTO achievements (user_id, id, guild_id, unlocked_at) VALUES (?, ?, ?, ?)', userId, id, guildId, now);
  if (r.changes === 0) return '';
  const rarity = RARITY[a.rarity];
  if (id === 'millionaire') addMoment('💰 We just got a new millionaire', now);
  else if (a.rarity === 'legendary' || a.rarity === 'mythic') addMoment(`🏆 Someone just unlocked ${a.name}`, now);
  let line = `**Achievement unlocked:** ${rarityE(a.rarity)} **${a.name}**: ${a.desc}.`;
  if (guildId && TUNING.pay && pays(id)) {
    player(db, guildId, userId, economy.startingCash, now);
    const paid = payFromReserve(db, economy.reserveStart, { to: wallet(guildId, userId), cents: Math.round(rarity.pay * awardBoost(db, guildId)), reason: 'achievement', guildId, actorId: userId, now, note: { id } });
    if (paid > 0) line += ` Reward: ${format(paid)}.`;
  }
  emit('achievement.unlocked', { guildId, userId, id });
  // more rewards: a Mystery box every 10 achievements, the Holographic paint at 50, and titles (An Update Sized Update)
  const total = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM achievements WHERE user_id = ?', userId)!.n;
  if (guildId && total % REWARDS.boxEvery === 0) { addItem(db, guildId, userId, 'mystery', 1); line += `\n🎁 **${total} achievements!** A Mystery box is in your inventory.`; }
  if (id === 'complete_backstage' && !ownsPaint(db, userId, REWARDS.backstagePaint)) { unlockPaint(db, userId, REWARDS.backstagePaint); line += '\n📺 **Behind the Curtain:** the Static profile paint is yours.'; }
  if (total >= REWARDS.paintAt && !ownsPaint(db, userId, REWARDS.paint)) { unlockPaint(db, userId, REWARDS.paint); line += `\n🌈 **${REWARDS.paintAt} achievements:** the Holographic profile paint is yours.`; }
  const title = completionOf(id) ? CATEGORY_TITLES[completionOf(id)!] : COUNT_TITLES.find(([n]) => n === total)?.[1];
  if (title) line += `\n🏷️ **New title earned: ${title}.** Set it from your inventory (\`r!inventory\`).`;
  const req = currentRequest();
  if (req && req.userId === userId) req.notes.push(line);
  // every achievement in a category: its completion achievement
  const done = `complete_${a.cat}`;
  if (BY_ID[done] && !NO_COMPLETION.includes(a.cat)) {
    const ids = completionNeeds(a.cat);
    const n = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM achievements WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`, userId, ...ids)!.n;
    if (n >= ids.length) {
      const more = award(db, guildId, userId, done, now);
      if (more) line += '\n' + more;
    }
  }
  return line;
}

/** What a category's completion achievement asks for: every achievement in it except the secret ones (they're
 *  hidden, and some, like Impeached, nobody should have to go after). Backstage is all secrets, so it needs them all. */
export const completionNeeds = (cat: Category): string[] => ACHIEVEMENTS.filter((x) => x.cat === cat && (!x.secret || cat === 'backstage')).map((x) => x.id);

/**
 * Completion achievements anyone is owed: they finished a category before the completion check counted it (it used
 * to need the secret ones too, and it only looked when something new in the category unlocked). Runs at startup;
 * awards them in the server of their latest achievement in that category, and says what each player got.
 */
export function catchUpCompletions(db: Db, now = Date.now()): { userId: string; guildId: string | null; lines: string[] }[] {
  const out = new Map<string, { userId: string; guildId: string | null; lines: string[] }>();
  const cats = (Object.keys(CATEGORIES) as Category[]).filter((c) => BY_ID[`complete_${c}`] && !NO_COMPLETION.includes(c));
  for (const { user_id: u } of db.all<{ user_id: string }>('SELECT DISTINCT user_id FROM achievements')) {
    for (const cat of cats) {
      const have = new Set(db.all<{ id: string }>('SELECT id FROM achievements WHERE user_id = ?', u).map((r) => r.id));
      const needs = completionNeeds(cat);
      if (have.has(`complete_${cat}`) || !needs.every((id) => have.has(id))) continue;
      const g = db.get<{ guild_id: string | null }>(`SELECT guild_id FROM achievements WHERE user_id = ? AND guild_id IS NOT NULL AND id IN (${needs.map(() => '?').join(',')}) ORDER BY unlocked_at DESC LIMIT 1`, u, ...needs)?.guild_id ?? null;
      const line = award(db, g, u, `complete_${cat}`, now);
      if (!line) continue;
      const e = out.get(u) ?? { userId: u, guildId: g, lines: [] };
      e.lines.push(line); out.set(u, e);
    }
  }
  return [...out.values()];
}

/** Awards in the current request (the usual case: something the player just did). */
export function awardHere(id: string, userId?: string): string {
  const req = currentRequest();
  if (!req) return '';
  return award(req.db, req.guildId, userId ?? req.userId, id, req.now);
}

// ---------------------------------------------------------------- counters

export function bump(db: Db, userId: string, key: string, by = 1): number {
  db.run('INSERT INTO progress (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = value + excluded.value', userId, key, by);
  return getProgress(db, userId, key);
}
export function setProgress(db: Db, userId: string, key: string, value: number): void {
  db.run('INSERT INTO progress (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value', userId, key, value);
}
export function getProgress(db: Db, userId: string, key: string): number {
  return db.get<{ value: number }>('SELECT value FROM progress WHERE user_id = ? AND key = ?', userId, key)?.value ?? 0;
}

/** Share of players who have each achievement. */
export function rarityStats(db: Db): { players: number; pct: (id: string) => number } {
  const players = db.get<{ n: number }>('SELECT COUNT(DISTINCT user_id) AS n FROM players')!.n;
  const counts = Object.fromEntries(db.all<{ id: string; n: number }>('SELECT id, COUNT(*) AS n FROM achievements GROUP BY id').map((r) => [r.id, r.n]));
  return { players, pct: (id) => (players ? Math.round(((counts[id] ?? 0) / players) * 1000) / 10 : 0) };
}

/** What a player's achievements unlocked in a server are worth (the fresh-start payout after the reset). */
export function payoutValue(db: Db, guildId: string, userId: string): Cents {
  return unlocked(db, userId).filter((r) => r.guild_id === guildId && pays(r.id)).reduce((s, r) => s + RARITY[BY_ID[r.id]!.rarity].pay, 0);
}

/** Farm to Table: harvest, fish and work a shift on the same (Eastern) day. */
export function sameDay(db: Db, userId: string, what: 'harvest' | 'fish' | 'work', now = Date.now()): void {
  const today = Number(dayKey(now).replace(/-/g, ''));
  setProgress(db, userId, `ftt_${what}`, today);
  if (['harvest', 'fish', 'work'].every((k) => getProgress(db, userId, `ftt_${k}`) === today)) awardHere('farm_to_table', userId);
}
