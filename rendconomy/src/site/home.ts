// The Play hub's home screen on the site: everything a player wants at a glance, in one look. Read-only:
// crops are looked ahead without saving (like the farm reminders), so opening the site changes nothing.
import type { Db } from '../core/db';
import type { Player } from '../core/economy';
import { balance } from '../core/ledger';
import { format } from '../core/money';
import { checkDaily } from '../core/time';
import { plotCount, plotsOf, readyEstimate, simulate, weatherLog } from '../farming/farming';
import { bagOf } from '../fishing/fishing';
import { count, items } from '../shop/inventory';
import { ITEMS, isCollectible } from '../shop/items';
import { crewBank, crewOf, membersOf } from '../social/crews';
import { unread } from '../social/inbox';
import { PET, PETS, petOf } from '../social/pets';
import { DISTRICTS, turfOf, warsOf } from '../social/turf';
import { emojiOr } from '../discord/emoji';

export interface Home {
  wallet: string;
  daily: { ready: boolean; at: number; streak: number };
  pet: { kind: string; name: string; level: number; full: number; mood: number; rock: boolean; petAt: number; playAt: number } | null;
  shelter: { id: string; name: string; cost: string }[];
  farm: { plots: number; ready: number; growing: number; wilted: number; next: number | null; hand: boolean };
  inbox: number;
  crew: { name: string; bank: string; members: number; leader: boolean; turf: string[]; war: { where: string; ends: number; us: number; them: number } | null } | null;
  items: { id: string; name: string; qty: number; emoji: string; use: boolean }[];
  fish: number;
}

export function homeStatus(db: Db, g: string, u: string, player: Player, wallet: string, now: number): Home {
  const d = checkDaily(player.daily_day, player.daily_streak, now, db.meta(`rest:${g}:${u}`) ?? null);
  const p = petOf(db, g, u, now);
  const handUntil = db.get<{ farmhand_until: number | null }>('SELECT farmhand_until FROM farms WHERE guild_id = ? AND user_id = ?', g, u)?.farmhand_until ?? 0;
  const env = { hand: handUntil > now, greenhouse: count(db, g, u, 'greenhouse') > 0, scarecrow: count(db, g, u, 'scarecrow') > 0, weather: weatherLog(db) };
  const farm = { plots: plotCount(db, g, u), ready: 0, growing: 0, wilted: 0, next: null as number | null, hand: env.hand };
  for (const pl of plotsOf(db, g, u)) {
    const r = simulate(pl, env, now);
    if (r.gone) continue;
    if (r.plot.wilted) farm.wilted++;
    else if (r.plot.ready_at !== null) farm.ready++;
    else { farm.growing++; const at = readyEstimate(r.plot, now); if (at && (farm.next === null || at < farm.next)) farm.next = at; }
  }
  const c = crewOf(db, g, u);
  const war = c ? warsOf(db, g).find((w) => w.attacker === c.id || w.defender === c.id) : undefined;
  return {
    wallet: format(balance(db, wallet)),
    daily: { ready: d.ready, at: d.resetsAt, streak: player.daily_streak },
    pet: p && !p.ranOff ? { kind: p.kind, name: p.name, level: p.level, full: Math.round(p.full), mood: Math.round(p.mood), rock: !!p.k.noNeeds,
      petAt: p.petted_at + PET.petCooldown, playAt: p.played_at + PET.playCooldown } : null,
    shelter: Object.entries(PETS).map(([id, k]) => ({ id, name: k.name, cost: format(k.cost) })),
    farm,
    inbox: unread(db, u),
    crew: c ? { name: c.name, bank: format(crewBank(db, c)), members: membersOf(db, c.id).length, leader: c.leader_id === u,
      turf: turfOf(db, g).filter((t) => t.crew_id === c.id).map((t) => DISTRICTS[t.district].name),
      war: war ? { where: DISTRICTS[war.district].name, ends: war.ends_at, us: war.attacker === c.id ? war.a_pts : war.d_pts, them: war.attacker === c.id ? war.d_pts : war.a_pts } : null } : null,
    items: items(db, g, u).filter((i) => ITEMS[i.item]).map((i) => {
      const it = ITEMS[i.item]!;
      return { id: i.item, name: it.name, qty: i.qty, emoji: emojiOr(i.item, it.emoji), use: !it.passive && !it.unlock && !isCollectible(i.item) };
    }),
    fish: bagOf(db, g, u).length
  };
}
