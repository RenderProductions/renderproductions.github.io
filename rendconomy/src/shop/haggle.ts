// Promises Fulfilled!: the rest of Main Street. Haggling with Marquez, and shoplifting from him.
//
// Haggling: once a day per item. He's more willing the longer you've been a customer (loyalty). A good haggle takes
// 10-20% off that item for you until midnight; a bad one and he holds firm, 10% over, for the day.
// Shoplifting: once a day. Lift one regular item off his shelf (not collectibles). Get away with it and it's yours
// (with some Heat); get caught and TODD fines you twice its price, you're barred from the shop until midnight,
// and Marquez remembers (your loyalty drops a step's worth of spending).
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, transfer, wallet } from '../core/ledger';
import type { Cents } from '../core/money';
import type { Rng } from '../core/rng';
import { dayKey } from '../core/time';
import { tomorrow } from '../city/state';
import { addHeat } from '../underground/underground';
import { crackdownOn } from '../city/powers';
import { award } from '../achievements/achievements';
import { addItem } from './inventory';
import { ITEMS, isCollectible } from './items';
import { LOYALTY, levelOf, regular } from './street';

export const HAGGLE = { base: 0.4, perLevel: 0.08, off: [0.1, 0.2] as [number, number], penalty: 0.1 };
export const LIFT = { odds: 0.4, crackdown: 0.2, heat: 10, caughtHeat: 20, fine: 2 };

const hKey = (g: string, u: string, id: string, now: number) => `haggle:${g}:${u}:${id}:${dayKey(now)}`;
/** Today's haggled change for this player and item: positive = off, negative = over. 0 if they haven't haggled. */
export const haggled = (db: Db, g: string, u: string, id: string, now: number): number => Number(db.meta(hKey(g, u, id, now)) ?? 0);

export function haggle(db: Db, rng: Rng, g: string, u: string, id: string, now = Date.now()): { ok: boolean; off: number } {
  const it = ITEMS[id];
  if (!it || !regular(it) || isCollectible(id)) throw new GameError('haggle.no', 'Marquez doesn\'t haggle over that.');
  if (barredUntil(db, g, u, now) > now) throw new GameError('haggle.barred', 'Marquez won\'t talk to you today. Not after what happened.');
  if (db.meta(hKey(g, u, id, now)) != null) throw new GameError('haggle.again', `You already haggled over the ${it.name} today. Try again tomorrow.`);
  const lvl = LOYALTY.findIndex((l) => l.id === levelOf(db, g, u).id);
  const ok = rng.next() < HAGGLE.base + HAGGLE.perLevel * Math.max(0, lvl);
  const off = ok ? Math.round((HAGGLE.off[0] + rng.next() * (HAGGLE.off[1] - HAGGLE.off[0])) * 100) / 100 : -HAGGLE.penalty;
  db.setMeta(hKey(g, u, id, now), String(off));
  if (ok && off >= 0.19) award(db, g, u, 'silver_tongue', now);
  return { ok, off };
}

const barKey = (g: string, u: string) => `shoplift.barred:${g}:${u}`;
export const barredUntil = (db: Db, g: string, u: string, now: number): number => { const t = Number(db.meta(barKey(g, u)) ?? 0); return t > now ? t : 0; };

export function shoplift(db: Db, rng: Rng, g: string, u: string, id: string, price: Cents, now = Date.now()): { ok: boolean; fine: Cents } {
  const it = ITEMS[id];
  if (!it || !regular(it) || isCollectible(id) || it.unlock) throw new GameError('lift.no', 'You can\'t lift that. Not without someone noticing.');
  if (db.meta(`shoplift.day:${g}:${u}`) === dayKey(now)) throw new GameError('lift.again', 'You already tried your luck today. Marquez is watching the door.');
  if (barredUntil(db, g, u, now)) throw new GameError('lift.barred', 'You\'re barred from Marquez\'s shop until midnight.');
  const stock = db.get<{ stock: number }>('SELECT stock FROM shop_stock WHERE guild_id = ? AND item = ?', g, id)?.stock ?? 0;
  if (stock < 1) throw new GameError('lift.empty', `There's no ${it.name} on the shelf to lift.`);
  db.setMeta(`shoplift.day:${g}:${u}`, dayKey(now));
  const odds = LIFT.odds - (crackdownOn(db, g, now) ? LIFT.crackdown : 0);
  if (rng.next() < odds) {
    db.run('UPDATE shop_stock SET stock = stock - 1 WHERE guild_id = ? AND item = ?', g, id);
    addItem(db, g, u, id, 1);
    addHeat(db, g, u, LIFT.heat, now);
    award(db, g, u, 'five_finger_discount', now);
    return { ok: true, fine: 0 };
  }
  const w = wallet(g, u), fine = Math.min(price * LIFT.fine, Math.max(0, balance(db, w)));
  if (fine > 0) transfer(db, { from: w, to: RESERVE, cents: fine, reason: 'shoplift.fine', guildId: g, actorId: u, now, note: { item: id } });
  addHeat(db, g, u, LIFT.caughtHeat, now);
  db.setMeta(barKey(g, u), String(tomorrow(now)));
  // Marquez remembers: a step of loyalty spending comes off
  db.run('UPDATE shop_loyalty SET spent = MAX(0, spent - ?) WHERE guild_id = ? AND user_id = ?', price * 10, g, u);
  award(db, g, u, 'sticky_fingers', now);
  return { ok: false, fine };
}
