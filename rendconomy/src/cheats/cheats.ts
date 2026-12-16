// Cheat codes (the user's idea, Nov 28): the Konami code on the site's Play tab opens a little box, and typing a
// code there does something for the whole server. The Reserve pays. Each player can use each code once a week,
// and each code works once a day per server, so a busy server can't drain the Reserve with it. Every use is
// announced in the market news (no names: "someone typed MEGA MILLIONS").
import { jackpotOf } from '../casino/core';
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { addMoment } from '../core/moments';
import { format, polygons, type Cents } from '../core/money';
import { DAY, cooldown, duration, startCooldown } from '../core/time';
import { CROPS } from '../farming/farming';
import { ITEMS, isCollectible } from '../shop/items';
import { addItem } from '../shop/inventory';
import { restockOne } from '../shop/shop';
import { heatNow } from '../underground/underground';

export const CHEAT = {
  perPlayerMs: 7 * DAY,
  perServerMs: DAY,
  jackpot: polygons(2500),
  worms: 15,
  rain: { cents: polygons(1500), people: 6 },
  layLow: 20                       // one star of Heat
};

export interface CheatResult { title: string; text: string; news: string }
interface Cheat { name: string; run(db: Db, g: string, now: number): CheatResult }

/** Starts a Polygon rain in the server's busiest channel. Set by the bot; returns false if there's nowhere to rain. */
let rainMaker: (guildId: string, cents: Cents, people: number) => boolean = () => false;
export const setRainMaker = (fn: typeof rainMaker): void => { rainMaker = fn; };
let announcer: (text: string) => void = () => {};
export const setCheatAnnouncer = (fn: (text: string) => void): void => { announcer = fn; };

const players = (db: Db, g: string): string[] => db.all<{ user_id: string }>('SELECT user_id FROM players WHERE guild_id = ?', g).map((r) => r.user_id);
const giveAll = (db: Db, g: string, item: string, n: number): number => { const ps = players(db, g); for (const u of ps) addItem(db, g, u, item, n); return ps.length; };

export const CHEATS: Record<string, Cheat> = {
  'mega millions': {
    name: 'MEGA MILLIONS',
    run(db, g) {
      db.setMeta(`casino.jackpot:${g}`, String(jackpotOf(db, g) + CHEAT.jackpot));
      return { title: '💎 Mega Millions', text: `**${format(CHEAT.jackpot)}** more in this server's progressive jackpot. It's now ${format(jackpotOf(db, g))}.`, news: `${format(CHEAT.jackpot)} more in their server's jackpot.` };
    }
  },
  'here fishy': {
    name: 'HERE FISHY',
    run(db, g) {
      const n = giveAll(db, g, 'worm', CHEAT.worms);
      return { title: '🪱 Here Fishy', text: `**${CHEAT.worms} Worms** for all ${n} players in this server. Chuck would like to know where you got them.`, news: `${CHEAT.worms} Worms for everyone in their server.` };
    }
  },
  'make it rain': {
    name: 'MAKE IT RAIN',
    run(db, g) {
      if (!rainMaker(g, CHEAT.rain.cents, CHEAT.rain.people)) throw new GameError('cheat.rain', 'Nobody has been chatting lately, so there\'s nowhere to rain. Try again when the server is busy.');
      return { title: '☔ Make It Rain', text: `**${format(CHEAT.rain.cents)}** is raining down in the server's busiest channel. The first ${CHEAT.rain.people} to press Grab split it.`, news: `${format(CHEAT.rain.cents)} raining down in their server.` };
    }
  },
  'coffee break': {
    name: 'COFFEE BREAK',
    run(db, g) {
      const n = giveAll(db, g, 'coffee', 1);
      return { title: '☕ Coffee Break', text: `A **Coffee** for all ${n} players in this server. It resets your work cooldown when you use it.`, news: 'a Coffee for everyone in their server.' };
    }
  },
  'green thumb': {
    name: 'GREEN THUMB',
    run(db, g, now) {
      const rows = db.all<{ user_id: string; slot: number; crop: string }>('SELECT user_id, slot, crop FROM farm_plots WHERE guild_id = ? AND wilted = 0 AND ready_at IS NULL', g);
      for (const p of rows) {
        const grow = CROPS[p.crop]?.growMs;
        if (grow) db.run('UPDATE farm_plots SET progress = ?, ready_at = ?, updated_at = ?, stage_since = ? WHERE guild_id = ? AND user_id = ? AND slot = ?', grow, now, now, now, g, p.user_id, p.slot);
      }
      return { title: '🌱 Green Thumb', text: rows.length ? `**${rows.length}** growing ${rows.length === 1 ? 'crop is' : 'crops are'} ready to harvest, on every farm in this server.` : 'Every farm in this server is ready... but nothing was growing. Plant something first next time.', news: 'every crop in their server ready to harvest.' };
    }
  },
  'extra delivery': {
    name: 'EXTRA DELIVERY',
    run(db, g) {
      let n = 0;
      for (const it of Object.values(ITEMS)) if (!isCollectible(it.id) && it.ready !== false && it.id !== 'rushorder') n += restockOne(db, g, it.id);
      return { title: '🚚 Extra Delivery', text: n ? `Carl makes a surprise stop with Marquez's truck: **${n}** items back on his shelves, every one of them full again.` : 'Carl makes a surprise stop with Marquez\'s truck, but every shelf was already full.', news: 'a surprise delivery to Marquez\'s shelves in their server.' };
    }
  },
  'lay low': {
    name: 'LAY LOW',
    run(db, g, now) {
      const rows = db.all<{ user_id: string }>('SELECT user_id FROM underground WHERE guild_id = ?', g);
      let cooled = 0;
      for (const r of rows) {
        const heat = heatNow(db, g, r.user_id, now);
        if (heat <= 0) continue;
        db.run('UPDATE underground SET heat = ? WHERE guild_id = ? AND user_id = ?', Math.max(0, heat - CHEAT.layLow), g, r.user_id);
        cooled++;
      }
      return { title: '🕶️ Lay Low', text: cooled ? `Everyone in this server is a star cooler: **${cooled}** ${cooled === 1 ? 'player' : 'players'} had Heat taken off. Mr. Glaz is not happy about it.` : 'Nobody here had any Heat to lose. Mr. Glaz is relieved.', news: 'a star of Heat off everyone in their server.' };
    }
  }
};

/** "Mega  millions!" → "mega millions". */
export const normalizeCode = (text: string): string => String(text ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Uses a cheat code for a player. Throws for an unknown code, or one that's on cooldown for them or the server. */
export function useCheat(db: Db, g: string, u: string, text: string, now = Date.now()): CheatResult {
  const code = normalizeCode(text);
  const c = CHEATS[code];
  if (!c) throw new GameError('cheat.unknown', 'Nothing happens.');
  const mine = cooldown(db, `cheat:${code}`, `${g}:${u}`, now);
  if (!mine.ready) throw new GameError('cheat.cooldown', `You've used ${c.name} this week. It works for you again in ${duration(mine.remaining)}.`);
  const here = cooldown(db, `cheat:${code}`, g, now);
  if (!here.ready) throw new GameError('cheat.cooldown', `Someone in this server already used ${c.name} today. Try again in ${duration(here.remaining)}.`);
  const r = db.tx(() => {
    const out = c.run(db, g, now);
    startCooldown(db, `cheat:${code}`, `${g}:${u}`, CHEAT.perPlayerMs, now);
    startCooldown(db, `cheat:${code}`, g, CHEAT.perServerMs, now);
    const found = foundBy(db, g, u);
    if (!found.includes(code)) db.setMeta(`cheat.found:${g}:${u}`, JSON.stringify([...found, code]));
    return out;
  });
  addMoment(`🎮 Someone typed a cheat code`, now);
  announcer(`🎮 Someone typed **${c.name}**: ${r.news}`);
  return r;
}

const foundBy = (db: Db, g: string, u: string): string[] => { try { return JSON.parse(db.meta(`cheat.found:${g}:${u}`) ?? '[]') as string[]; } catch { return []; } };

/** For the box on the site: the codes this player has found, and when each works for them again. */
export function cheatStatus(db: Db, g: string, u: string, now = Date.now()): { name: string; ready: boolean; until: number }[] {
  return foundBy(db, g, u).filter((code) => CHEATS[code]).map((code) => {
    const mine = cooldown(db, `cheat:${code}`, `${g}:${u}`, now);
    return { name: CHEATS[code]!.name, ready: mine.ready, until: mine.until };
  });
}
