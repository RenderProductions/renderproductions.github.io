// Crates (TF2-style): crates drop for free while you play, keys come from Marquez, and a key opens a crate.
//  - Each crate belongs to a series, tied to a season. A series only drops during its event; after that it never
//    drops again, so unopened crates become rare. Keys open any series, forever.
//  - What's inside has a tier (the achievement tiers): Common 55%, Rare 28%, Epic 12%, Legendary 4%, and Mythic
//    1%, which is always an Unusual: a cosmetic from the crate with an animated effect on the site profile.
//  - Rods out of a crate are always Strange: they count every fish you land with them, and climb ranks.
//  - Everything out of a crate is tradable, and Mr. Glaz buys it (125% of its value, like collectibles). The
//    museum doesn't take crate collectibles.
//  - Keys and crates are never sold for real money. Nothing here is.
// Item ids: crate_<series> for a crate, crate_key for a key, cr_<thing> for plain loot (stacks), and
// cx.<serial>.<cr_thing>[.<effect>] for one-of-a-kind loot (Strange rods and Unusuals): one per id, so the
// inventory, trades, gifts and player stores handle them like any other item.
import { polygons, type Cents } from '../core/money';
import type { Db } from '../core/db';
import { dayKey, weekKey } from '../core/time';

export type Tier = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
export type LootKind = 'name' | 'banner' | 'paint' | 'frame' | 'collectible' | 'rod';

export const CRATES = {
  key: 'crate_key',
  keyPrice: polygons(2490),
  /** Crates a player can find per server per week (Monday to Sunday, Eastern). */
  weeklyCap: 3,
  /** The chance one action finds a crate, while a series is dropping. */
  chance: { daily: 0.10, shift: 0.02, gig: 0.01, cast: 0.01, harvest: 0.02, heist: 0.25 } as Record<DropSource, number>,
  odds: [['common', 55], ['rare', 28], ['epic', 12], ['legendary', 4], ['mythic', 1]] as [Tier, number][],
  /** What Mr. Glaz values each tier at (he pays 125% of it). An open crate is worth less than a key on average. */
  value: { common: polygons(300), rare: polygons(1000), epic: polygons(2500), legendary: polygons(7500), mythic: polygons(40_000) } as Record<Tier, Cents>
};
export type DropSource = 'daily' | 'shift' | 'gig' | 'cast' | 'harvest' | 'heist';

export interface Loot { id: string; emoji: string; name: string; tier: Exclude<Tier, 'mythic'>; kind: LootKind; desc: string;
  /** The profile setting it unlocks (a paint, banner, frame or name color id). */
  look?: string;
  /** Rods: which rod it works as (0 Bamboo, 1 Fiberglass, 2 Carbon). */
  rodTier?: number }

export interface Series { id: string; item: string; name: string; emoji: string; number: number; season: string;
  /** Drops from the start of `from` to the end of `until` (Eastern dates). */
  from: string; until: string; loot: string[]; effects: string[] }

const L = (id: string, emoji: string, name: string, tier: Loot['tier'], kind: LootKind, desc: string, extra: Partial<Loot> = {}): Loot => ({ id, emoji, name, tier, kind, desc, ...extra });

export const LOOT: Record<string, Loot> = Object.fromEntries([
  L('cr_rosey', '🌸', 'Rosey Pink Name Color', 'common', 'name', 'Your name on the site profile, in soft rose pink.', { look: 'rosey' }),
  L('cr_hearts', '💕', 'Hearty Hearts Banner', 'common', 'banner', 'A profile banner covered in little hearts.', { look: 'hearts' }),
  L('cr_letter', '💌', 'Lovely Letter', 'common', 'collectible', 'Sealed with a wax heart. Nobody knows who sent it.'),
  L('cr_candied', '🍬', 'Candied Hearts Paint Bucket', 'common', 'paint', 'Pastel pink and mint, like a candy heart. A profile theme.', { look: 'candied' }),
  L('cr_rosegold', '🌹', 'Rose Gold Paint Bucket', 'rare', 'paint', 'Warm rose gold with a soft shine. A profile theme.', { look: 'rosegold' }),
  L('cr_chocolates', '🍫', 'Box Of Chocolates', 'rare', 'collectible', 'A heart-shaped box. One is missing. Nobody will say who.'),
  L('cr_rod_bamboo', '🎣', 'Sweetheart Bamboo Rod', 'rare', 'rod', 'A pink Bamboo Rod wrapped in red ribbon. Fishes like a Bamboo Rod. Always Strange.', { rodTier: 0 }),
  L('cr_heartbroken', '💔', 'Heartbroken Paint Bucket', 'epic', 'paint', 'Deep red with a crack running through it. A profile theme.', { look: 'heartbroken' }),
  L('cr_cupid', '💘', 'Cupid Frame', 'epic', 'frame', 'A profile frame with little wings and a pulsing pink glow.', { look: 'cupid' }),
  L('cr_rod_fiberglass', '🎣', 'Sweetheart Fiberglass Rod', 'epic', 'rod', 'Rose-red fiberglass with a heart on the reel. Fishes like a Fiberglass Rod (the River). Always Strange.', { rodTier: 1 }),
  L('cr_carlgift', '🎁', "Carl's Valentine's Gift", 'legendary', 'collectible', 'A cardboard heart Tiny Carl cut out himself. The tape is crooked. It is perfect.'),
  L('cr_rod_carbon', '🎣', 'Sweetheart Carbon Rod', 'legendary', 'rod', 'Carbon black with a gold heart inlay. Fishes like a Carbon Rod (the Pier). Always Strange.', { rodTier: 2 })
].map((l) => [l.id, l]));

/** Unusual effects. Placeholders until the final list is picked: names and looks can change freely before launch. */
export const EFFECTS: Record<string, { name: string; emoji: string }> = {
  heartbeat: { name: 'Heartbeat', emoji: '💓' },
  petals: { name: 'Falling Petals', emoji: '🌸' },
  arrows: { name: "Cupid's Arrows", emoji: '💘' }
};

export const SERIES: Series[] = [
  { id: 'lovestruck', item: 'crate_lovestruck', name: 'Lovestruck Crate', emoji: '💝', number: 1, season: "Valentine's Day 2027", from: '2027-02-07', until: '2027-02-21',
    loot: ['cr_rosey', 'cr_hearts', 'cr_letter', 'cr_candied', 'cr_rosegold', 'cr_chocolates', 'cr_rod_bamboo', 'cr_heartbroken', 'cr_cupid', 'cr_rod_fiberglass', 'cr_carlgift', 'cr_rod_carbon'],
    effects: ['heartbeat', 'petals', 'arrows'] }
];
export const seriesOf = (item: string): Series | undefined => SERIES.find((s) => s.item === item);

/** Crates are out once the first series starts: keys go on sale and `crate` works. */
export const cratesLive = (now = Date.now()): boolean => SERIES.some((s) => dayKey(now) >= s.from);
/** The series dropping right now, if any. */
export const dropping = (now = Date.now()): Series | undefined => { const d = dayKey(now); return SERIES.find((s) => d >= s.from && d <= s.until); };

// ---------------------------------------------------------------- one-of-a-kind loot

export interface Unique { serial: number; base: Loot; effect: string | null }
/** Reads a cx.<serial>.<base>[.<effect>] id. */
export function parseUnique(id: string): Unique | null {
  const m = /^cx\.(\d+)\.(cr_[a-z_]+)(?:\.([a-z]+))?$/.exec(id);
  const base = m ? LOOT[m[2]!] : undefined;
  if (!m || !base) return null;
  if (m[3] && !EFFECTS[m[3]]) return null;
  return { serial: Number(m[1]), base, effect: m[3] ?? null };
}
export const isStrange = (u: Unique): boolean => u.base.kind === 'rod';
export const isUnusual = (u: Unique): boolean => !!u.effect;
/** Any crate item: a crate, a key, plain loot or one-of-a-kind loot. */
export const isCrateThing = (id: string): boolean => id === CRATES.key || !!seriesOf(id) || !!LOOT[id] || !!parseUnique(id);
/** Loot that came out of a crate (what Mr. Glaz buys). */
export const isLoot = (id: string): boolean => !!LOOT[id] || !!parseUnique(id);

export function uniqueName(u: Unique): string { return `${isUnusual(u) ? 'Unusual' : 'Strange'} ${u.base.name}`; }
export function lootValue(id: string): Cents {
  const u = parseUnique(id);
  if (u) return isUnusual(u) ? CRATES.value.mythic : CRATES.value[u.base.tier];
  const l = LOOT[id];
  return l ? CRATES.value[l.tier] : 0;
}
export const tierOf = (id: string): Tier | null => { const u = parseUnique(id); if (u) return isUnusual(u) ? 'mythic' : u.base.tier; return LOOT[id]?.tier ?? null; };

// ---------------------------------------------------------------- Strange ranks

/** Fish landed with a Strange rod. Our own ladder (TF2's has its own; this one is RendConomy's). */
export const RANKS: [number, string][] = [
  [0, 'Strange'], [10, 'Unremarkable'], [25, 'Scarcely Damp'], [45, 'Mildly Fishy'], [70, 'Hooked'], [100, 'Reel Talk'], [135, 'Bait-Worthy'],
  [175, 'Rather Slippery'], [225, 'Gill-Gotten'], [275, 'Tide-Turning'], [350, 'Net-Worthy'], [500, 'Lake-Clearing'], [750, 'Feared by Trout'],
  [1000, 'Chuck-Approved'], [1500, 'Deep-Dwelling'], [2500, 'Ocean-Draining'], [5000, 'Whale-Wrangling'], [7500, 'Moby-Minded'], [10000, "Marquez's Favorite"]
];
export const rankOf = (n: number): string => [...RANKS].reverse().find(([at]) => n >= at)![1];
export const strangeCount = (db: Db, serial: number): number => Number(db.meta(`crate.count:${serial}`) ?? 0);

/** The full name of a one-of-a-kind item, with its Strange rank when the count is known. */
export function fullName(db: Db | null, id: string): string {
  const u = parseUnique(id);
  if (!u) return LOOT[id]?.name ?? seriesOf(id)?.name ?? id;
  if (isUnusual(u)) return `Unusual ${u.base.name}`;
  const n = db ? strangeCount(db, u.serial) : 0;
  const rank = rankOf(n);
  return `${rank === 'Strange' ? 'Strange' : `Strange ${rank}`} ${u.base.name}`;
}

// ---------------------------------------------------------------- state (meta keys: nothing needs a new table)

export function nextSerial(db: Db): number { const n = Number(db.meta('crate.serial') ?? 0) + 1; db.setMeta('crate.serial', String(n)); return n; }
export const foundThisWeek = (db: Db, g: string, u: string, now: number): number => Number(db.meta(`crate.found:${g}:${u}:${weekKey(now)}`) ?? 0);
export function markFound(db: Db, g: string, u: string, now: number): void { db.setMeta(`crate.found:${g}:${u}:${weekKey(now)}`, String(foundThisWeek(db, g, u, now) + 1)); }
export const openedBy = (db: Db, u: string): number => Number(db.meta(`crate.opened:${u}`) ?? 0);

/** Who owns a one-of-a-kind item or a plain piece of loot, in any server (style ownership follows a player everywhere). */
export const ownsAnywhere = (db: Db, userId: string, item: string): boolean =>
  !!db.get('SELECT 1 FROM inventory WHERE user_id = ? AND item = ? AND qty > 0', userId, item);
/** Every crate item a player has, in any server. */
export const lootAnywhere = (db: Db, userId: string): string[] =>
  db.all<{ item: string }>("SELECT DISTINCT item FROM inventory WHERE user_id = ? AND qty > 0 AND (item LIKE 'cr\\_%' ESCAPE '\\' OR item LIKE 'cx.%')", userId).map((r) => r.item);
/** Does this player own the cosmetic (plain, or an Unusual one) anywhere? */
export function ownsLook(db: Db, userId: string, lootId: string): boolean {
  return lootAnywhere(db, userId).some((id) => id === lootId || parseUnique(id)?.base.id === lootId);
}
/** The look a cosmetic unlocks, by kind ('paint' → 'candied'). */
export const looksOfKind = (kind: LootKind): Record<string, Loot> => Object.fromEntries(Object.values(LOOT).filter((l) => l.kind === kind && l.look).map((l) => [l.look!, l]));

// ---------------------------------------------------------------- Sweetheart rods

/** The Strange rod that does the fishing: the best Sweetheart rod, if it's at least as good as their best plain rod. */
export function strangeRodOf(db: Db, g: string, u: string, bestTier: number): string | null {
  const mine = db.all<{ item: string }>("SELECT item FROM inventory WHERE guild_id = ? AND user_id = ? AND qty > 0 AND item LIKE 'cx.%'", g, u)
    .map((r) => ({ id: r.item, x: parseUnique(r.item) })).filter((r) => r.x && r.x.base.kind === 'rod')
    .sort((a, b) => (b.x!.base.rodTier! - a.x!.base.rodTier!) || (a.x!.serial - b.x!.serial));
  return mine[0] && mine[0].x!.base.rodTier! >= bestTier ? mine[0].id : null;
}
/** The best rod tier among their Sweetheart rods here (-1: none). */
export function crateRodTier(db: Db, g: string, u: string): number {
  let best = -1;
  for (const r of db.all<{ item: string }>("SELECT item FROM inventory WHERE guild_id = ? AND user_id = ? AND qty > 0 AND item LIKE 'cx.%'", g, u)) {
    const x = parseUnique(r.item);
    if (x?.base.kind === 'rod') best = Math.max(best, x.base.rodTier!);
  }
  return best;
}

