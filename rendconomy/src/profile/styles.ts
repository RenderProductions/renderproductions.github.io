// Profile looks: what a player's profile card looks like on the site (and its color in /profile).
// Styles follow a player to every server. The Customizer Kit unlocks any accent color, the preset themes
// and the basic banners. Profile Paints unlock fancy themes, one each. Legendary or mythic achievements
// unlock the crown banner and the glowing frame. The site draws these from names, never raw CSS.
import { getProgress, setProgress, unlocked } from '../achievements/achievements';
import { BY_ID } from '../achievements/list';
import type { Db } from '../core/db';
import { isStaff } from './staff';
import { EFFECTS, lootAnywhere, looksOfKind, ownsLook, parseUnique, type LootKind } from '../crates/crates';

export const PRESETS: Record<string, { label: string; hex: string }> = {
  gold: { label: 'Gold', hex: '#ffe600' }, market: { label: 'Market green', hex: '#3ddc84' }, rrm: { label: 'Render Room red', hex: '#ff5c61' },
  nach: { label: 'Nacho orange', hex: '#ff9f1c' }, blu: { label: 'BLU blue', hex: '#4da3ff' }, bnw: { label: 'BNW teal', hex: '#2ee6c5' },
  bstg: { label: 'BSTG purple', hex: '#b46cff' }, bot: { label: 'Blurple', hex: '#8c9bff' }, games: { label: 'Arcade pink', hex: '#ff4fd8' }, notes: { label: 'Cyan', hex: '#38e1ff' }
};
export const PAINTS: Record<string, { label: string; hex: string; emoji: string }> = {
  holo: { label: 'Holographic', hex: '#c9a7ff', emoji: '🌈' }, terminal: { label: 'TODD Terminal', hex: '#33ff66', emoji: '🖥️' },
  sunset: { label: 'Sunset', hex: '#ff7a59', emoji: '🌇' }, void: { label: 'Void', hex: '#e8e8e8', emoji: '🕳️' }, goldrush: { label: 'Gold Rush', hex: '#ffcf33', emoji: '🪙' },
  candycane: { label: 'Candy Cane', hex: '#ff4d5e', emoji: '🍬' }, frost: { label: 'Frost', hex: '#9fe3ff', emoji: '❄️' },
  static: { label: 'Static', hex: '#b8c4d6', emoji: '📺' },
  // crates: kept in the inventory, not used up, so they can be traded
  candied: { label: 'Candied Hearts', hex: '#ffa6c9', emoji: '🍬' }, rosegold: { label: 'Rose Gold', hex: '#f4b6a6', emoji: '🌹' }, heartbroken: { label: 'Heartbroken', hex: '#d6283f', emoji: '💔' }
};
export const BANNERS: Record<string, string> = { gradient: 'Gradient', scanlines: 'Scanlines', honeycomb: 'Honeycomb', grid: 'Grid', stars: 'Stars', crown: 'Crown (legendary achievements)', hearts: 'Hearty Hearts (from a crate)' };
export const FRAMES: Record<string, string> = { none: 'None', glow: 'Glow (legendary achievements)', prism: 'Prism (mythic achievements)', fire: 'Fire (the bot\'s owners and admins)', cupid: 'Cupid (from a crate)' };
/** Name colors: only from crates so far. */
export const NAMES: Record<string, { label: string; hex: string }> = { rosey: { label: 'Rosey Pink', hex: '#ff8fb8' } };
const STAFF_ONLY = new Set(['fire']);
const LEGENDARY_ONLY = new Set(['crown', 'glow']);
const MYTHIC_ONLY = new Set(['prism']);   // Read the Room: a mythic achievement's own frame

export interface Style { theme?: string; color?: string; banner?: string; frame?: string; pin?: string; name?: string; fx?: string }

export const getStyle = (db: Db, userId: string): Style => { try { return JSON.parse(db.meta(`style:${userId}`) ?? '{}') as Style; } catch { return {}; } };
const save = (db: Db, userId: string, s: Style) => db.setMeta(`style:${userId}`, JSON.stringify(s));
export const hasKit = (db: Db, userId: string): boolean => getProgress(db, userId, 'customizer') > 0;
/** The crate item behind a look, if it comes from a crate ('paint', 'candied' → cr_candied). */
const crateLook = (kind: LootKind, id: string): string | undefined => looksOfKind(kind)[id]?.id;
export const ownsPaint = (db: Db, userId: string, id: string): boolean => getProgress(db, userId, `paint_${id}`) > 0 || (!!crateLook('paint', id) && ownsLook(db, userId, crateLook('paint', id)!));
/** Can they wear this crate look (they own the item, or an Unusual one, in any server)? true for looks that don't come from crates. */
export const wearable = (db: Db, userId: string, kind: LootKind, id: string): boolean => { const c = crateLook(kind, id); return !c || ownsLook(db, userId, c); };
/** Their Unusuals, in any server: the item, what it is, and its effect. */
export function unusualsOf(db: Db, userId: string): { id: string; serial: number; kind: LootKind; look: string; effect: string }[] {
  return lootAnywhere(db, userId).map((id) => ({ id, x: parseUnique(id) })).filter((r) => r.x?.effect && r.x.base.look)
    .map((r) => ({ id: r.id, serial: r.x!.serial, kind: r.x!.base.kind, look: r.x!.base.look!, effect: r.x!.effect! })).sort((a, b) => a.serial - b.serial);
}
const SLOT: Partial<Record<LootKind, keyof Style>> = { paint: 'theme', banner: 'banner', frame: 'frame', name: 'name' };
/** The Unusual effect showing, if they still own it and still wear what it's on. */
export function effectShowing(db: Db, userId: string, s: Style = getStyle(db, userId)): { effect: string; serial: number } | null {
  if (!s.fx) return null;
  const u = unusualsOf(db, userId).find((x) => x.id === s.fx);
  return u && s[SLOT[u.kind]!] === u.look ? { effect: u.effect, serial: u.serial } : null;
}
export const unlockKit = (db: Db, userId: string): void => setProgress(db, userId, 'customizer', 1);
export const unlockPaint = (db: Db, userId: string, id: string): void => setProgress(db, userId, `paint_${id}`, 1);
const legendary = (db: Db, userId: string) => unlocked(db, userId).some((r) => ['legendary', 'mythic'].includes(BY_ID[r.id]?.rarity ?? ''));
const mythic = (db: Db, userId: string) => unlocked(db, userId).some((r) => BY_ID[r.id]?.rarity === 'mythic');

/** What a player may pick from, for the site's customizer. */
export interface CrateLooks { banners: string[]; frames: string[]; names: string[]; unusuals: { id: string; serial: number; kind: LootKind; look: string; effect: string; name: string }[] }
export function looksFor(db: Db, userId: string): { kit: boolean; paints: string[]; legendary: boolean; mythic: boolean; staff: boolean; crate: CrateLooks } {
  return { kit: hasKit(db, userId), paints: Object.keys(PAINTS).filter((id) => ownsPaint(db, userId, id)), legendary: legendary(db, userId), mythic: mythic(db, userId), staff: isStaff(db, userId),
    crate: { banners: Object.keys(looksOfKind('banner')).filter((id) => wearable(db, userId, 'banner', id)), frames: Object.keys(looksOfKind('frame')).filter((id) => wearable(db, userId, 'frame', id)),
      names: Object.keys(looksOfKind('name')).filter((id) => wearable(db, userId, 'name', id)), unusuals: unusualsOf(db, userId).map((u) => ({ id: u.id, serial: u.serial, kind: u.kind, look: u.look, effect: u.effect, name: EFFECTS[u.effect]!.name })) } };
}

/** The accent color as a number, for embeds. */
export function styleColor(db: Db, userId: string, fallback: number): number {
  const s = getStyle(db, userId);
  const hex = s.color ?? (s.theme ? (PRESETS[s.theme] ?? PAINTS[s.theme])?.hex : undefined);
  return hex ? parseInt(hex.slice(1), 16) : fallback;
}

/** Changes one setting. Returns a confirmation, or throws a message for the player. */
export function setStyle(db: Db, userId: string, what: string, value: string, prefix: string): string {
  const s = getStyle(db, userId);
  const v = value.trim().toLowerCase();
  if (what === 'reset') { save(db, userId, {}); return 'Your profile has been reset to the default look.'; }
  if (what === 'pin') { if (!v || v === 'none') { delete s.pin; save(db, userId, s); return 'Nothing is pinned.'; } s.pin = v; save(db, userId, s); return 'Collectible pinned.'; }
  if (what === 'frame' && STAFF_ONLY.has(v)) {   // staff get the Fire frame without a kit
    if (!isStaff(db, userId)) throw new Error('The Fire frame is reserved for the bot\'s owners and admins.');
    s.frame = v; save(db, userId, s);
    return `Your profile frame is now **${FRAMES[v]}**. 🔥`;
  }
  if (what === 'frame' && MYTHIC_ONLY.has(v)) {   // Read the Room: a mythic achievement earns the Prism frame, kit or not
    if (!mythic(db, userId)) throw new Error('The Prism frame is reserved for players with a mythic achievement.');
    s.frame = v; save(db, userId, s);
    return `Your profile frame is now **${FRAMES[v]}**. 🌈`;
  }
  // crates: their looks need no kit, just the item (anywhere)
  const fromCrate = (kind: LootKind) => !!crateLook(kind, v);
  if (what === 'name') {
    if (!v || v === 'none') { delete s.name; save(db, userId, s); return 'Your name is back to its normal color.'; }
    if (!NAMES[v]) throw new Error(`Name colors: ${Object.keys(NAMES).join(', ')}, or none. They come from crates.`);
    if (!wearable(db, userId, 'name', v)) throw new Error(`**${NAMES[v]!.label}** comes from a crate. You don't have one.`);
    s.name = v; save(db, userId, s); return `Your name is now **${NAMES[v]!.label}**.`;
  }
  if (what === 'effect') {
    if (!v || v === 'none') { delete s.fx; save(db, userId, s); return 'No Unusual effect showing.'; }
    const mine = unusualsOf(db, userId);
    const n = Number(v.replace(/^(?:no\.?\s*|#)/, ''));
    const u = mine.find((x) => x.serial === n) ?? mine.find((x) => EFFECTS[x.effect]!.name.toLowerCase() === v || x.effect === v);
    if (!u) throw new Error(mine.length ? `Your Unusuals: ${mine.map((x) => `No. ${x.serial} (${EFFECTS[x.effect]!.name})`).join(', ')}.` : 'You don\'t have an Unusual. They\'re the rarest thing in a crate (about 1 in 100).');
    s[SLOT[u.kind]!] = u.look; if (u.kind === 'paint') delete s.color; s.fx = u.id; save(db, userId, s);
    return `Your Unusual is on: **${EFFECTS[u.effect]!.name}**, on your ${u.kind === 'paint' ? 'theme' : u.kind === 'name' ? 'name' : u.kind}.`;
  }
  if ((what === 'theme' && fromCrate('paint')) || (what === 'banner' && fromCrate('banner')) || (what === 'frame' && fromCrate('frame'))) {
    const kind: LootKind = what === 'theme' ? 'paint' : what;
    const label = what === 'theme' ? PAINTS[v]!.label : what === 'banner' ? BANNERS[v]! : FRAMES[v]!;
    if (!wearable(db, userId, kind, v)) throw new Error(`**${label.replace(/ \(from a crate\)$/, '')}** comes from a crate. You don't have one.`);
    s[what] = v; if (what === 'theme') delete s.color; save(db, userId, s);
    return `Your profile ${what} is now **${label.replace(/ \(from a crate\)$/, '')}**.`;
  }
  if (!hasKit(db, userId)) throw new Error(`A Profile Customizer Kit is required. Marquez sells them: \`${prefix}shop profile\`.`);
  if (what === 'color') {
    const m = /^#?([0-9a-f]{6})$/.exec(v);
    if (!m) throw new Error('Colors are six-digit hex codes, for example `#ff4fd8`.');
    s.color = `#${m[1]}`; if (s.theme && PAINTS[s.theme]) delete s.theme; save(db, userId, s);
    return `Your profile color is now **#${m[1]}**.`;
  }
  if (what === 'theme') {
    if (PRESETS[v]) { s.theme = v; delete s.color; save(db, userId, s); return `Your profile theme is now **${PRESETS[v]!.label}**.`; }
    if (PAINTS[v]) {
      if (!ownsPaint(db, userId, v)) throw new Error(v === 'static' ? '**Static** is earned, not sold. Find everything behind the curtain.' : `**${PAINTS[v]!.label}** is a Profile Paint. Buy it from Marquez, then use it.`);
      s.theme = v; delete s.color; save(db, userId, s); return `Your profile theme is now **${PAINTS[v]!.label}**.`;
    }
    throw new Error(`Themes: ${Object.keys(PRESETS).join(', ')}, or a Profile Paint you own (${Object.keys(PAINTS).join(', ')}).`);
  }
  if (what === 'banner' || what === 'frame') {
    const list = what === 'banner' ? BANNERS : FRAMES;
    if (!list[v]) throw new Error(`${what === 'banner' ? 'Banners' : 'Frames'}: ${Object.keys(list).join(', ')}.`);
    if (LEGENDARY_ONLY.has(v) && !legendary(db, userId)) throw new Error('That one is reserved for players with a legendary or mythic achievement.');
    s[what] = v; save(db, userId, s);
    return `Your profile ${what} is now **${list[v]}**.`;
  }
  throw new Error(`Use \`${prefix}profile color|theme|banner|frame|name|effect|pin|reset <value>\`.`);
}
