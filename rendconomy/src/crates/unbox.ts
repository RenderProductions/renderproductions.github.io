// What players do with crates: find them, buy keys, open them, and count with Strange rods.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { on } from '../core/events';
import { RESERVE, balance, transfer, wallet } from '../core/ledger';
import { addMoment } from '../core/moments';
import { format, type Cents } from '../core/money';
import { currentRequest } from '../core/request';
import { toddDebt } from '../loans/loans';
import { addInbox } from '../social/inbox';
import { addItem, count, takeItem } from '../shop/inventory';
import {
  CRATES, EFFECTS, LOOT, RANKS, SERIES, cratesLive, strangeRodOf, dropping, foundThisWeek, fullName, markFound, nextSerial, parseUnique, rankOf, seriesOf, strangeCount,
  type DropSource, type Loot, type Series, type Tier
} from './crates';

/** Random numbers for drops and openings (tests swap it out). */
let rand: () => number = Math.random;
export const setCrateRand = (fn: () => number): void => { rand = fn; };

// ---------------------------------------------------------------- finding crates

/** Maybe finds a crate for an action. Returns the series found, or null. Adds a line to the reply when there is one. */
export function maybeDrop(db: Db, g: string, u: string, source: DropSource, now: number, quiet = false): Series | null {
  const s = dropping(now);
  if (!s || foundThisWeek(db, g, u, now) >= CRATES.weeklyCap) return null;
  if (rand() >= CRATES.chance[source]) return null;
  addItem(db, g, u, s.item);
  markFound(db, g, u, now);
  const line = `${s.emoji} **You found a ${s.name}!** Open it with a key: \`crate open\`.`;
  const req = currentRequest();
  if (!quiet && req && req.userId === u) req.notes.push(line);
  else addInbox(db, u, g, `You found a ${s.name}`, `${s.emoji} It's in your inventory. Keys are ${format(CRATES.keyPrice)} from Marquez: \`crate key\`.`, now);
  return s;
}

// ---------------------------------------------------------------- keys

/** Buys keys from Marquez. Returns what they cost. */
export function buyKeys(db: Db, g: string, u: string, n: number, now: number): Cents {
  if (!cratesLive(now)) throw new GameError('crate.soon', `Marquez doesn't carry keys yet. They come in with the first crates on ${prettyDate(SERIES[0]!.from)}.`);
  if (!Number.isInteger(n) || n < 1 || n > 25) throw new GameError('crate.keys', 'Keys come 1 to 25 at a time.');
  if (toddDebt(db, g, u) > 0) throw new GameError('crate.todd', 'TODD: "Keys? With MY Polygons? Pay me back first." (`repay`)');
  const cost = CRATES.keyPrice * n;
  if (balance(db, wallet(g, u)) < cost) throw new GameError('funds.short', `${n} key${n === 1 ? '' : 's'} cost${n === 1 ? 's' : ''} ${format(cost)}. You have ${format(balance(db, wallet(g, u)))}.`);
  return db.tx(() => {
    transfer(db, { from: wallet(g, u), to: RESERVE, cents: cost, reason: 'crate.key', guildId: g, actorId: u, now, note: { qty: n } });
    addItem(db, g, u, CRATES.key, n);
    return cost;
  });
}

// ---------------------------------------------------------------- opening

export interface Opened { series: Series; item: string; tier: Tier; loot: Loot; reel: Loot[] }

const pickTier = (): Tier => {
  const total = CRATES.odds.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [t, w] of CRATES.odds) { if ((r -= w) < 0) return t; }
  return 'common';
};
const pickOf = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rand() * xs.length))]!;

/** Opens one crate with one key. Which crate: the series named, or the oldest one they have. */
export function openCrate(db: Db, g: string, u: string, now: number, which?: Series): Opened {
  if (toddDebt(db, g, u) > 0) throw new GameError('crate.todd', 'TODD: "No crates while you owe me. Gambling is gambling." (`repay`)');
  const series = which ?? SERIES.find((s) => count(db, g, u, s.item) > 0);
  if (!series || count(db, g, u, series.item) < 1) throw new GameError('crate.none', 'You don\'t have a crate to open. They drop from shifts, fishing, harvests, heists and your daily, during their event.');
  if (count(db, g, u, CRATES.key) < 1) throw new GameError('crate.nokey', `You need a key. Marquez sells them for ${format(CRATES.keyPrice)}: \`crate key\`.`);
  return db.tx(() => {
    takeItem(db, g, u, series.item);
    takeItem(db, g, u, CRATES.key);
    const tier = pickTier();
    const pool = series.loot.map((id) => LOOT[id]!);
    let item: string, loot: Loot;
    if (tier === 'mythic') {
      // an Unusual: any cosmetic in the crate, with an effect
      loot = pickOf(pool.filter((l) => l.look));
      item = `cx.${nextSerial(db)}.${loot.id}.${pickOf(series.effects)}`;
    } else {
      loot = pickOf(pool.filter((l) => l.tier === tier));
      item = loot.kind === 'rod' ? `cx.${nextSerial(db)}.${loot.id}` : loot.id;
    }
    addItem(db, g, u, item);
    db.setMeta(`crate.opened:${u}`, String(Number(db.meta(`crate.opened:${u}`) ?? 0) + 1));
    if (tier === 'legendary' || tier === 'mythic') addMoment(`🔑 Someone just unboxed ${tier === 'mythic' ? 'an Unusual' : `a ${loot.name}`}!`, now);
    // the reel: a few things spinning past before it lands
    const reel = Array.from({ length: 4 }, () => pickOf(pool));
    return { series, item, tier, loot, reel };
  });
}

// ---------------------------------------------------------------- Strange counting

/** Counts a landed fish on their Strange rod. Returns a line when the rod ranks up. */
export function countFish(db: Db, g: string, u: string, bestPlainTier: number): string | null {
  const id = strangeRodOf(db, g, u, bestPlainTier);
  if (!id) return null;
  const serial = parseUnique(id)!.serial;
  const before = strangeCount(db, serial), after = before + 1;
  db.setMeta(`crate.count:${serial}`, String(after));
  if (rankOf(after) !== rankOf(before)) return `🎣 Your rod ranked up: it's now a **${fullName(db, id)}** (${after.toLocaleString('en-US')} fish).`;
  return null;
}

// ---------------------------------------------------------------- the listeners

export function installCrates(): void {
  const drop = (g: string, u: string, source: DropSource) => { const req = currentRequest(); if (req) maybeDrop(req.db, g, u, source, req.now); };
  on('daily.claimed', (e) => drop(e.guildId, e.userId, 'daily'));
  on('work.shift', (e) => { if (e.result === 'pass') drop(e.guildId, e.userId, 'shift'); });
  on('work.gig', (e) => { if (e.result === 'pass') drop(e.guildId, e.userId, 'gig'); });
  on('fish.cast', (e) => drop(e.guildId, e.userId, 'cast'));
  // harvests and heists call maybeDrop themselves (a heist pays a whole crew, often outside anyone's command)
}

// ---------------------------------------------------------------- finding their things

/** One of their crate items by what they typed: "No. 12", "12" after a #, "strange sweetheart bamboo rod", "unusual cupid frame",
 *  "cupid frame", or plain loot by name. Unique items first (the lowest number when several match). */
export function ownedLoot(db: Db, g: string, u: string, text: string): string | null {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const t = norm(text).replace(/^(?:no|number) /, '');
  if (!t) return null;
  const mine = db.all<{ item: string }>('SELECT item FROM inventory WHERE guild_id = ? AND user_id = ? AND qty > 0', g, u).map((r) => r.item);
  const uniques = mine.map((id) => ({ id, x: parseUnique(id) })).filter((r) => r.x).sort((a, b) => a.x!.serial - b.x!.serial);
  const num = /^(\d+)$/.exec(t);
  if (num) return uniques.find((r) => r.x!.serial === Number(num[1]))?.id ?? null;
  const hit = uniques.find((r) => [fullName(db, r.id), fullName(null, r.id), r.x!.base.name, `${r.x!.base.name} ${r.x!.effect ? EFFECTS[r.x!.effect]!.name : ''}`].some((n) => norm(n) === t))
    ?? uniques.find((r) => t.length >= 4 && norm(fullName(db, r.id)).includes(t));
  if (hit) return hit.id;
  return mine.find((id) => LOOT[id] && norm(LOOT[id]!.name) === t) ?? null;
}

// ---------------------------------------------------------------- words

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const prettyDate = (key: string): string => { const [y, m, d] = key.split('-').map(Number); return `${MONTHS[m! - 1]} ${d}, ${y}`; };
export const effectName = (id: string): string => EFFECTS[id]?.name ?? id;
export { RANKS, seriesOf };
