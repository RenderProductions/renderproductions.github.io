// The bot's own emojis. Upload the images in bot/emojis/ to the Developer Portal (your application ->
// Emojis) under the same names (rc_new, rc_changed, ...). On startup the bot looks them up by name, so no
// IDs need copying. Until an emoji is uploaded, the plain Unicode one stands in.
// Custom emojis show in message text, embed titles and descriptions, field values, buttons and menus.
// On startup the bot also uploads any rc_*.png in bot/emojis/ it doesn't have yet (EMOJI_SYNC=0 turns that off).
import fs from 'node:fs';
import path from 'node:path';
import type { Client } from 'discord.js';

export const FALLBACK = {
  // answers
  yes: '✅', no: '❌', time: '⌛',
  // slot reels
  cherry: '🍒', lemon: '🍋', bell: '🔔', triangle: '🔺', diamond: '💎',
  // update posts
  new: '🆕', changed: '🔧', fixed: '🩹', hotfix: '🔥', removed: '🗑️',
  // money
  polygon: '⬡', daily: '🌅', reserve: '🏦', savings: '🐷', receipt: '🧾',
  // work
  work: '💼', gig: '🛠️', promoted: '🎉',
  // market
  stonks: '📈', crash: '📉', up: '▲', down: '▼', quickadd: '⚡', company: '🏢', broker: '👔',
  // the Rend-Sino
  slots: '🎰', coinflip: '🪙', dice: '🎲', roulette: '🎡', blackjack: '🃏', mines: '💣', rocket: '🚀', hilo: '🔼',
  // fishing, the shop, TODD
  fishing: '🎣', shop: '🛍️', todd: '🖥️',
  // farming
  farm: '🌾', wateringcan: '💧', harvest: '🧺', newplot: '🪧', fertilizer: '🧪', greenhouse: '🏡', farmhand: '🧑‍🌾', compost: '♻️', scarecrow: '🧑‍🌾', crow: '🐦‍⬛', rain: '🌧️', storm: '⛈️',
  // people
  gift: '🎁', loan: '📜', heist: '🦹', lottery: '🎟️',
  // real estate
  connector: '👁️', heat: '★', heat_off: '☆', raid: '🚨',
  property: '🏠', repair: '🔨', tax: '🧾', bid: '✉️', auction: '🔨', sold: '🪧', key: '🔑', evict: '🚪', squatter: '🛌', fullset: '👑',
  // progress
  achievement: '🏆', leaderboard: '🏅', event: '🌐'
} as const;
export type EmojiKey = keyof typeof FALLBACK;

const custom: Record<string, string> = {};

export const emoji = (k: EmojiKey): string => custom[k] ?? FALLBACK[k];
/** For families of emojis (roulette pockets r0..r36, cards like cah or c10s): the bot's emoji, or a fallback. */
export const emojiOr = (name: string, fallback: string): string => custom[name] ?? fallback;
export const hasEmoji = (name: string): boolean => name in custom;

export const EMOJI_DIR = path.join(__dirname, '..', '..', '..', '..', 'bot', 'emojis');

/** For tests, and for the startup lookup below. */
export function setCustomEmojis(list: { name: string | null; id: string; animated?: boolean | null }[]): string[] {
  const found: string[] = [];
  for (const e of list) {
    const k = e.name?.startsWith('rc_') ? e.name.slice(3) : null;
    if (k) { custom[k] = `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`; found.push(k); }
  }
  return found;
}

/**
 * Uploads every rc_*.png in bot/emojis/ that the application doesn't have yet (or has an older drawing of, per
 * bot/emojis/redrawn.json), one at a time
 * (discord.js waits out rate limits), then reloads. Returns how many were added.
 */
export async function syncAppEmojis(client: Client<true>, dir = EMOJI_DIR, log: (m: string) => void = console.log): Promise<number> {
  let files: string[];
  try { files = fs.readdirSync(dir).filter((f) => /^rc_[a-z0-9_]{1,29}\.png$/.test(f)); } catch { return 0; }
  const current = await client.application.emojis.fetch();
  // redrawn art: bot/emojis/redrawn.json says when each was redrawn; Discord's copy is replaced once if it's older
  let redrawn: Record<string, string> = {};
  try { redrawn = JSON.parse(fs.readFileSync(path.join(dir, 'redrawn.json'), 'utf8')) as Record<string, string>; } catch { /* none */ }
  for (const e of current.values()) {
    const at = e.name ? Date.parse(redrawn[e.name] ?? '') : NaN;
    if (!e.name || Number.isNaN(at) || e.createdTimestamp >= at || !files.includes(`${e.name}.png`)) continue;
    try { await e.delete(); current.delete(e.id); log(`[emoji] replacing redrawn ${e.name}`); }
    catch (err) { log(`[emoji] could not replace ${e.name}: ${(err as Error).message}`); }
  }
  const have = new Set(current.map((e) => e.name));
  const missing = files.filter((f) => !have.has(f.slice(0, -4)));
  if (!missing.length) return 0;
  log(`[emoji] uploading ${missing.length} new emojis...`);
  let added = 0;
  for (const f of missing) {
    try { await client.application.emojis.create({ attachment: path.join(dir, f), name: f.slice(0, -4) }); added++; }
    catch (e) { log(`[emoji] could not upload ${f}: ${(e as Error).message}`); }
  }
  await loadAppEmojis(client);
  log(`[emoji] uploaded ${added} of ${missing.length}.`);
  return added;
}

/** Fetches the application's emojis once the bot is ready. */
export async function loadAppEmojis(client: Client<true>): Promise<string[]> {
  try {
    const list = await client.application.emojis.fetch();
    return setCustomEmojis([...list.values()].map((e) => ({ name: e.name, id: e.id, animated: e.animated })));
  } catch (e) {
    console.error('[emoji] could not load application emojis:', (e as Error).message);
    return [];
  }
}

// ------------------------------------------------------------- auto-pixel
// Every standard emoji the bot has its own art for is swapped for that art on the way out, so a raw '🛡️' in a
// line reads the same as emoji('...'). One map, bot/emojis/pix.json, shared with the site (rv.js's PIX is built
// from it by tools/sync-pix.py, and a test checks they match). Code spans and footers are left alone, and a
// string that would grow past Discord's limit for it keeps its standard emojis.
export const PIX: Record<string, string> = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(EMOJI_DIR, 'pix.json'), 'utf8')); } catch { return {}; }
})();
const PIX_RE = new RegExp(`(${Object.keys(PIX).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\uFE0F?`, 'g');

/** One standard emoji (a button's, say) as the bot's art when it has it. */
export const pixOne = (e: string): string => { const n = PIX[e.replace(/\uFE0F/g, '')]; return (n && custom[n]) ?? e; };

/** A line of text with its standard emojis swapped for the bot's art, outside `code`. Unchanged if it would pass `limit`. */
export function pixText(s: string, limit = Infinity): string {
  if (!s || !Object.keys(custom).length || !Object.keys(PIX).length) return s;
  const out = s.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(PIX_RE, (m, k: string) => custom[PIX[k]!] ?? m))).join('');
  return out.length > limit ? s : out;
}

/**
 * Text with the bot's own emojis turned back into standard ones, for webhook posts (the news feed, cheat
 * announcements): webhooks can't show an app's emojis, so Discord would print them as ":rc_snowday:".
 */
export function unpix(s: string): string {
  return s.replace(/<a?:rc_(\w+):\d+>/g, (_m, name: string) => {
    const std = Object.keys(PIX).find((k) => PIX[k] === name) ?? (FALLBACK as Record<string, string>)[name] ?? UNPIX_EXTRA[name];
    return std ?? '';
  });
}
const UNPIX_EXTRA: Record<string, string> = { snowday: '❄️', snowman: '☃️', fishing: '🎣', social: '💬' };
/** A whole webhook body (content and embeds) with unpix() applied to every string in it. */
export function unpixDeep<T>(v: T): T {
  if (typeof v === 'string') return unpix(v) as T;
  if (Array.isArray(v)) return v.map(unpixDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpixDeep(x)])) as T;
  return v;
}
