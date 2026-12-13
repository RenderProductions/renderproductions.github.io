// Automatic update logs: when a new update appears at the top of the patch notes page
// (patch-notes/index.html in this repo), the bot posts it once in the updates channel and pings the
// updates role. The page stays the only place patch notes are written. If a note is changed on the page
// after it was posted (an update pushed too fast, then fixed), the bot edits its own post to match, with no
// second ping, for up to 24 hours after posting (the user's idea, Dec 12).
//   UPDATES_CHANNEL_ID, UPDATES_ROLE_ID in .env; leave the channel empty to switch it off (the test bot).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { APIEmbed } from 'discord.js';
import { FALLBACK, emoji, emojiOr, type EmojiKey } from '../discord/emoji';
import type { Db } from '../core/db';

export interface UpdateEntry { id: string; title: string; date: string; hotfix?: boolean; quick?: boolean; intro: string; sections: { heading: string; items: string[] }[]; outro: string }

export const PATCH_NOTES_FILE = path.join(__dirname, '..', '..', '..', '..', 'patch-notes', 'index.html');
export const PATCH_NOTES_URL = 'https://renderproductions.github.io/patch-notes/';
const SITE_ROOT = 'https://renderproductions.github.io';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ', '&mdash;': '—', '&ndash;': '–', '&hellip;': '…', '&rarr;': '→' };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|[a-z]+);/gi, (m, d, h) => (d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ENTITIES[m.toLowerCase()] ?? m));

/** A bit of the page's HTML as Discord markdown. */
export function toMarkdown(html: string): string {
  return decode(html
    // tags become markers first: a custom emoji looks like a tag (<:name:id>) and would be stripped below
    .replace(/<span class="tag new">\s*NEW\s*<\/span>/gi, '\u0001new\u0001 ')
    .replace(/<span class="tag(?: changed)?\s*">\s*CHANGED\s*<\/span>/gi, '\u0001changed\u0001 ')
    .replace(/<span class="tag fix">\s*FIXED\s*<\/span>/gi, '\u0001fixed\u0001 ')
    .replace(/<span class="tag removed">\s*REMOVED\s*<\/span>/gi, '\u0001removed\u0001 ')
    // <img class="emoji" data-emoji="new" ...> on the page: the same emoji in Discord
    .replace(/<img [^>]*data-emoji="(\w+)"[^>]*>/gi, (_, k: string) => `\u0001${k}\u0001 `)
    .replace(/<span class="tag[^"]*">[^<]*<\/span>/gi, '')
    .replace(/<\/?(strong|b)>/gi, '**')
    .replace(/<\/?(em|i)>/gi, '*')
    .replace(/<\/?code>/gi, '`')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, (_, href: string, label: string) => `[${label}](${href.startsWith('/') ? SITE_ROOT + href : href})`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')).trim().replace(/\u0001(\w+)\u0001 ?/g, (m, k: string) => { const e = k in FALLBACK ? emoji(k as EmojiKey) : emojiOr(k, ''); return e ? e + (m.endsWith(' ') ? ' ' : '') : ''; }).trim();
}

/** Every update on the patch notes page, newest first. */
export function allUpdates(html: string): UpdateEntry[] {
  return [...html.matchAll(/<article class="log[^"]*" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)].map((m) => parseEntry(m[1]!, m[2]!));
}

/** The newest update on the patch notes page, or null if the page can't be read. */
export function newestUpdate(html: string): UpdateEntry | null {
  const m = /<article class="log[^"]*" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/.exec(html);
  return m ? parseEntry(m[1]!, m[2]!) : null;
}

/**
 * What to post: every entry newer than the last one posted, oldest first. If the last one isn't on
 * the page (or nothing was posted yet), only the newest, so a fresh bot doesn't post the whole history.
 */
export function pendingUpdates(entries: UpdateEntry[], lastId: string | null): UpdateEntry[] {
  const at = lastId ? entries.findIndex((e) => e.id === lastId) : -1;
  if (at === 0) return [];
  return at > 0 ? entries.slice(0, at).reverse() : entries.slice(0, 1);
}

/** Finds an entry by its id or title, in part ("animation" finds Animation Expansion). */
export function findUpdate(entries: UpdateEntry[], query: string): UpdateEntry | null {
  const q = query.trim().toLowerCase();
  if (!q) return entries[0] ?? null;
  return entries.find((e) => e.id === q) ?? entries.find((e) => e.id.includes(q) || e.title.toLowerCase().includes(q)) ?? null;
}

/**
 * What to post from the live page (checked every few minutes, so site-only updates post without a
 * restart). Same as pendingUpdates, except a page that doesn't have the last posted entry yet (GitHub
 * Pages still publishing, or a cached copy) posts nothing, instead of re-posting its newest entry.
 */
export function livePending(entries: UpdateEntry[], lastId: string | null): UpdateEntry[] {
  if (!entries.length || (lastId && !entries.some((e) => e.id === lastId))) return [];
  return pendingUpdates(entries, lastId);
}

/** Every update on the live patch notes page, newest first ([] if the site can't be reached). */
export async function fetchLiveUpdates(url = PATCH_NOTES_URL): Promise<UpdateEntry[]> {
  try {
    const r = await fetch(`${url}?t=${Date.now()}`, { signal: AbortSignal.timeout(15_000), headers: { 'Cache-Control': 'no-cache' } });
    return r.ok ? allUpdates(await r.text()) : [];
  } catch { return []; }
}

export function readAllUpdates(file = PATCH_NOTES_FILE): UpdateEntry[] {
  try { return allUpdates(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

function parseEntry(id: string, body: string): UpdateEntry {
  const title = toMarkdown(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body)?.[1] ?? id);
  const label = /<div class="label">([\s\S]*?)<\/div>/.exec(body)?.[1] ?? '';
  const date = toMarkdown([...label.matchAll(/<span>([^<]*)<\/span>/g)].map((x) => x[1]).join(' '));
  const afterTitle = body.slice(body.indexOf('</h2>') + 5);
  const firstH3 = afterTitle.search(/<h3/);
  const intro = toMarkdown((/<p>([\s\S]*?)<\/p>/.exec(firstH3 < 0 ? afterTitle : afterTitle.slice(0, firstH3))?.[1]) ?? '');
  const sections = [...afterTitle.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>\s*<ul>([\s\S]*?)<\/ul>/g)].map((x) => ({
    heading: toMarkdown(x[1]!),
    items: [...x[2]!.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((li) => toMarkdown(li[1]!))
  }));
  const lastUl = afterTitle.lastIndexOf('</ul>');
  const outro = lastUl >= 0 ? toMarkdown((/<p>([\s\S]*?)<\/p>/.exec(afterTitle.slice(lastUl))?.[1]) ?? '') : '';
  return { id, title, date, intro, sections, outro, hotfix: /HOTFIX/i.test(label), quick: /QUICK\s*ADD/i.test(label) };
}

export function readNewestUpdate(file = PATCH_NOTES_FILE): UpdateEntry | null {
  try { return newestUpdate(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** The update as one tidy embed, inside Discord's limits (fields of 1,024 characters, 6,000 in all). */
export function updateEmbed(u: UpdateEntry): APIEmbed {
  const fields: { name: string; value: string }[] = [];
  let budget = 5000 - u.title.length - u.intro.length;
  for (const s of u.sections.slice(0, 20)) {
    // a long section (custom emojis are ~38 characters each) carries on in a second field instead of being cut
    const chunks: string[] = [''];
    for (const it of s.items) {
      const line = `• ${it}`.slice(0, 1000) + '\n';
      if (chunks[chunks.length - 1]!.length + line.length > 1024) chunks.push('');
      chunks[chunks.length - 1] += line;
    }
    let full = false;
    for (const [i, c] of chunks.entries()) {
      const value = c.trim() || '—', name = i === 0 ? s.heading.slice(0, 256) : '\u200b';
      if (budget - value.length - name.length < 0) { fields.push({ name: 'More', value: `The rest is on the [patch notes page](${PATCH_NOTES_URL}#${u.id}).` }); full = true; break; }
      budget -= value.length + name.length;
      fields.push({ name, value });
    }
    if (full) break;
  }
  return {
    title: u.title.slice(0, 256),
    url: `${PATCH_NOTES_URL}#${u.id}`,
    description: [u.hotfix && `${emoji('hotfix')} **Hotfix**`, u.quick && `${emoji('quickadd')} **Quick Add**`, u.intro, u.outro && `\n${u.outro}`].filter(Boolean).join('\n').slice(0, 1500) || undefined,
    color: 0xffe600,
    fields,
    ...(u.date ? { footer: { text: u.date } } : {})
  };
}

export const ROLE_BUTTON_ID = 'updates:role';

/** Where an update was posted in Discord. */
export interface PostedRef { channelId: string; messageId: string }
/** What the bot remembers about a post: where it is, when it went up, and what it said (a fingerprint). */
interface PostRecord extends PostedRef { at: number; hash: string; gone?: boolean }

/** A fingerprint of what a note says: changes whenever its text does. */
export function entryHash(u: UpdateEntry): string {
  return crypto.createHash('sha1').update(JSON.stringify([u.title, u.date, u.hotfix, u.quick, u.intro, u.sections, u.outro])).digest('hex').slice(0, 16);
}
/** Posts stay editable this long. */
export const EDIT_WINDOW_MS = 86_400_000;   // a day (the user, Dec 12)
const recordKey = (id: string) => `updates.msg:${id}`;
export function rememberPost(db: Db, u: UpdateEntry, ref: PostedRef, now = Date.now()): void {
  db.setMeta(recordKey(u.id), JSON.stringify({ channelId: ref.channelId, messageId: ref.messageId, at: now, hash: entryHash(u) } satisfies PostRecord));
}
function postRecord(db: Db, id: string): PostRecord | null {
  if (!id) return null;
  try { const r = JSON.parse(db.meta(recordKey(id)) ?? 'null') as PostRecord | null; return r && r.messageId ? r : null; } catch { return null; }
}
/** Posted notes that have changed on the page since, and are still young enough to edit. */
export function editsDue(db: Db, entries: UpdateEntry[], now = Date.now()): { u: UpdateEntry; ref: PostedRef }[] {
  const out: { u: UpdateEntry; ref: PostedRef }[] = [];
  for (const u of entries.slice(0, 15)) {
    const r = postRecord(db, u.id);
    if (r && !r.gone && now - r.at <= EDIT_WINDOW_MS && r.hash !== entryHash(u)) out.push({ u, ref: { channelId: r.channelId, messageId: r.messageId } });
  }
  return out;
}
/** Every post the bot remembers, newest first. */
function allRecords(db: Db): (PostRecord & { id: string })[] {
  return db.all<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'updates.msg:%'")
    .map((r) => { try { return { ...(JSON.parse(r.value) as PostRecord), id: r.key.slice('updates.msg:'.length) }; } catch { return null; } })
    .filter((r): r is PostRecord & { id: string } => !!r && !!r.messageId).sort((a, b) => b.at - a.at);
}
/**
 * What to post, knowing what the bot has posted before. The last note posted may have been renamed or folded
 * into another (an update pushed too fast, then tidied): then the newest note on the page that was posted
 * marks where to carry on from, so nothing is posted twice. `live`: a page that has neither is behind (still
 * publishing), so nothing is posted; at a restart, only the newest note is.
 */
export function pendingFor(db: Db, entries: UpdateEntry[], lastId: string | null, live: boolean): UpdateEntry[] {
  if (!entries.length) return [];
  let at = lastId ? entries.findIndex((e) => e.id === lastId) : -1;
  if (at < 0) at = entries.findIndex((e) => postRecord(db, e.id));
  if (at >= 0) return entries.slice(0, at).reverse();
  return live && lastId ? [] : entries.slice(0, 1);
}
/** Posts (under 24 hours old) whose note is gone from the page: folded into another note, or taken down. */
export function vanished(db: Db, entries: UpdateEntry[], now = Date.now()): { id: string; ref: PostedRef }[] {
  if (entries.length < 5) return [];   // a page that didn't load properly never deletes anything
  const ids = new Set(entries.map((e) => e.id));
  return allRecords(db).filter((r) => !r.gone && now - r.at <= EDIT_WINDOW_MS && !ids.has(r.id)).map((r) => ({ id: r.id, ref: { channelId: r.channelId, messageId: r.messageId } }));
}
export function forgetPost(db: Db, id: string): void {
  const r = postRecord(db, id);
  if (r) db.setMeta(recordKey(id), JSON.stringify({ ...r, gone: true }));
}

/** After an edit: the post now says what the page says. */
export function markEdited(db: Db, u: UpdateEntry): void {
  const r = postRecord(db, u.id);
  if (r) db.setMeta(recordKey(u.id), JSON.stringify({ ...r, hash: entryHash(u) }));
}

/** Posts an update in the updates channel (set by the bot at startup). Returns where, or null if posting is off. */
let poster: ((u: UpdateEntry) => Promise<PostedRef | null>) | null = null;
export const setUpdatePoster = (fn: (u: UpdateEntry) => Promise<PostedRef | null>): void => { poster = fn; };
export const postUpdate = (u: UpdateEntry): Promise<PostedRef | null> => (poster ? poster(u) : Promise.resolve(null));
/** Edits an earlier post to match its note (set by the bot at startup). False if it couldn't. */
let editor: ((u: UpdateEntry, ref: PostedRef) => Promise<boolean>) | null = null;
export const setUpdateEditor = (fn: (u: UpdateEntry, ref: PostedRef) => Promise<boolean>): void => { editor = fn; };
export const editUpdate = (u: UpdateEntry, ref: PostedRef): Promise<boolean> => (editor ? editor(u, ref) : Promise.resolve(false));
/** Deletes an earlier post whose note is gone (set by the bot at startup). */
let remover: ((ref: PostedRef) => Promise<boolean>) | null = null;
export const setUpdateRemover = (fn: (ref: PostedRef) => Promise<boolean>): void => { remover = fn; };
export const removeUpdate = (ref: PostedRef): Promise<boolean> => (remover ? remover(ref) : Promise.resolve(false));
