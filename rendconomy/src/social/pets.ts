// Loose Ends: pets. One at a time. A pet gives a passive boost as long as it's looked after: it gets hungry and it
// wants attention, and a pet that's starving or lonely gives less. Feeding, petting and playing all earn it XP, and
// every level makes its boost bigger. Leave it hungry for three days and it runs off. Then there are the pets that
// are a little less normal.
import { awayOverlap } from '../room/away';
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, transfer, wallet } from '../core/ledger';
import { polygons, type Cents } from '../core/money';
import { DAY, HOUR } from '../core/time';
import { award } from '../achievements/achievements';
import { addInbox } from './inbox';

export type Buff = 'shift' | 'chat' | 'daily' | 'fishing' | 'heist';
export interface PetKind { name: string; emoji: string; cost: Cents; food: Cents; buffs: Partial<Record<Buff, number>>; blurb: string; hunger?: number; needy?: number; maxLevel?: number; noNeeds?: boolean }
export const PETS: Record<string, PetKind> = {
  petrock: { name: 'Pet Rock', emoji: '🪨', cost: polygons(500), food: 0, buffs: { shift: 0.01 }, noNeeds: true, maxLevel: 3, blurb: 'Never eats. Never leaves. Doesn\'t do much else either.' },
  hamster: { name: 'Hamster', emoji: '🐹', cost: polygons(1_500), food: polygons(25), buffs: { daily: 0.1 }, blurb: 'Bigger daily allowance. Keeps the wheel spinning.' },
  dog: { name: 'Dog', emoji: '🐕', cost: polygons(2_500), food: polygons(40), buffs: { shift: 0.04 }, blurb: 'A good boy. Bigger shift pay.' },
  cat: { name: 'Cat', emoji: '🐈', cost: polygons(2_500), food: polygons(40), buffs: { fishing: 0.04 }, blurb: 'Better luck fishing. Wants a cut of the catch.' },
  parrot: { name: 'Parrot', emoji: '🦜', cost: polygons(4_000), food: polygons(40), buffs: { chat: 0.08 }, blurb: 'More pay for chatting. Repeats everything you say.' },
  raccoon: { name: 'Raccoon', emoji: '🦝', cost: polygons(5_000), food: polygons(30), buffs: { heist: 0.02 }, blurb: 'Better heist odds. Eats out of the trash, so food is cheap.' },
  polarbear: { name: 'Polar Bear', emoji: '🐻‍❄️', cost: polygons(40_000), food: polygons(150), buffs: { heist: 0.04, shift: 0.03 }, hunger: 1.5, blurb: 'Better heist odds and shift pay. Nobody argues with you. Eats a lot.' },
  catgirl: { name: 'Catgirl', emoji: '😺', cost: polygons(75_000), food: polygons(120), buffs: { shift: 0.05, chat: 0.1 }, needy: 2, blurb: 'Bigger shift pay and chat pay. Needs a lot of attention. A lot.' }
};
export const PET = {
  hungerPerHour: 2, moodPerHour: 1.5, feed: 40, pet: 15, play: 30, playHunger: 10,
  petCooldown: HOUR, playCooldown: 4 * HOUR, runAway: 3 * DAY,
  xp: { feed: 10, pet: 5, play: 15 }, maxLevel: 10, perLevel: 0.2, nameMax: 24
};
export const xpFor = (level: number): number => 50 * level;

export interface PetRow { guild_id: string; user_id: string; kind: string; name: string; xp: number; level: number; full: number; mood: number; at: number; petted_at: number; played_at: number; adopted_at: number }
export interface Pet extends PetRow { k: PetKind; care: number; ranOff: boolean }

/** A pet as it is now (hunger and mood fall since it was last looked at). */
export function petOf(db: Db, g: string, u: string, now = Date.now()): Pet | null {
  const r = db.get<PetRow>('SELECT * FROM pets WHERE guild_id = ? AND user_id = ?', g, u);
  if (!r) return null;
  const k = PETS[r.kind];
  if (!k) return null;
  // time spent Out of Office doesn't count (Read the Room): the pet waits, fed and happy as it was
  const elapsed = Math.max(0, now - r.at - awayOverlap(db, g, u, r.at, now));
  const hrs = elapsed / HOUR;
  const full = k.noNeeds ? 100 : Math.max(0, r.full - hrs * PET.hungerPerHour * (k.hunger ?? 1));
  const mood = k.noNeeds ? 100 : Math.max(0, r.mood - hrs * PET.moodPerHour * (k.needy ?? 1));
  // how long it took to hit empty, and whether it has been empty long enough to leave
  const toEmpty = k.noNeeds ? Infinity : (r.full / (PET.hungerPerHour * (k.hunger ?? 1))) * HOUR;
  const care = Math.min(full, mood);
  return { ...r, full, mood, k, care, ranOff: elapsed - toEmpty >= PET.runAway };
}
function save(db: Db, p: Pet, now: number): void {
  db.run('UPDATE pets SET full = ?, mood = ?, at = ?, xp = ?, level = ?, petted_at = ?, played_at = ?, name = ? WHERE guild_id = ? AND user_id = ?',
    p.full, p.mood, now, p.xp, p.level, p.petted_at, p.played_at, p.name, p.guild_id, p.user_id);
}

/** How much of its boost a pet gives: all of it while it's at least half fed and half happy, less below that. */
export const careFactor = (p: Pet): number => (p.care >= 50 ? 1 : p.care / 50);
export const levelMult = (level: number): number => 1 + PET.perLevel * (level - 1);
/** A player's boost of one kind from their pet (0 if none). */
export function petBuff(db: Db, g: string, u: string, b: Buff, now = Date.now()): number {
  const p = petOf(db, g, u, now);
  if (!p || p.ranOff) return 0;
  const base = p.k.buffs[b] ?? 0;
  return base * levelMult(p.level) * careFactor(p);
}

/** Pets left hungry for three days run off (checked when looked at, and on the tick). Returns those that left. */
export function runAways(db: Db, now = Date.now()): Pet[] {
  const gone: Pet[] = [];
  for (const r of db.all<{ guild_id: string; user_id: string }>('SELECT guild_id, user_id FROM pets')) {
    const p = petOf(db, r.guild_id, r.user_id, now);
    if (!p?.ranOff) continue;
    db.run('DELETE FROM pets WHERE guild_id = ? AND user_id = ?', r.guild_id, r.user_id);
    addInbox(db, r.user_id, r.guild_id, `${p.k.emoji} ${p.name} ran off`, `Nobody fed **${p.name}** for three days, so ${p.name} went looking for someone who would. \`r!pet\` to adopt again.`, now);
    gone.push(p);
  }
  return gone;
}

function mine(db: Db, g: string, u: string, now: number): Pet {
  runAways(db, now);
  const p = petOf(db, g, u, now);
  if (!p) throw new GameError('pet.none', 'You don\'t have a pet. Adopt one first.');
  return p;
}
/** Adds XP; returns the new level if it went up. */
function grow(db: Db, p: Pet, xp: number, now: number): number | null {
  const max = p.k.maxLevel ?? PET.maxLevel;
  if (p.level >= max) return null;
  p.xp += xp;
  let up: number | null = null;
  while (p.level < max && p.xp >= xpFor(p.level)) { p.xp -= xpFor(p.level); p.level++; up = p.level; }
  if (p.level >= max) p.xp = 0;
  if (up && p.level >= PET.maxLevel) award(db, p.guild_id, p.user_id, 'best_friend', now);
  return up;
}

export function adopt(db: Db, g: string, u: string, kind: string, name: string | null, now = Date.now()): Pet {
  runAways(db, now);
  const k = PETS[kind];
  if (!k) throw new GameError('pet.kind', `There's no pet called that. Try: ${Object.values(PETS).map((x) => x.name).join(', ')}.`);
  if (petOf(db, g, u, now)) throw new GameError('pet.have', 'You already have a pet. One at a time (rehome yours first).');
  const nm = (name ?? '').replace(/[`*_~|<>@#]/g, '').trim().slice(0, PET.nameMax) || k.name;
  if (balance(db, wallet(g, u)) < k.cost) throw new GameError('funds.short', `Adopting a ${k.name} costs ${(k.cost / 100).toLocaleString('en-US')} Polygons.`);
  transfer(db, { from: wallet(g, u), to: RESERVE, cents: k.cost, reason: 'pet.adopt', guildId: g, actorId: u, now, note: { pet: kind } });
  db.run('INSERT INTO pets (guild_id, user_id, kind, name, full, mood, at, adopted_at) VALUES (?, ?, ?, ?, 100, 100, ?, ?)', g, u, kind, nm, now, now);
  award(db, g, u, 'new_friend', now);
  if (kind === 'petrock') award(db, g, u, 'it_has_eyes', now);
  return petOf(db, g, u, now)!;
}

export interface Care { pet: Pet; line: string; up: number | null }
export function feed(db: Db, g: string, u: string, now = Date.now()): Care {
  const p = mine(db, g, u, now);
  if (p.k.noNeeds) return { pet: p, line: `${p.name} doesn't eat. ${p.name} is a rock.`, up: null };
  if (p.full >= 90) throw new GameError('pet.full', `${p.name} is full. Try again later.`);
  if (balance(db, wallet(g, u)) < p.k.food) throw new GameError('funds.short', `Food for ${p.name} costs ${(p.k.food / 100).toLocaleString('en-US')} Polygons.`);
  transfer(db, { from: wallet(g, u), to: RESERVE, cents: p.k.food, reason: 'pet.food', guildId: g, actorId: u, now });
  p.full = Math.min(100, p.full + PET.feed);
  const up = grow(db, p, PET.xp.feed, now); save(db, p, now);
  return { pet: p, line: `🍖 You fed **${p.name}**.`, up };
}
export function petIt(db: Db, g: string, u: string, now = Date.now()): Care {
  const p = mine(db, g, u, now);
  if (now - p.petted_at < PET.petCooldown) throw new GameError('pet.cooldown', `${p.name} was just petted. Again in ${Math.ceil((p.petted_at + PET.petCooldown - now) / 60_000)} minutes.`);
  p.mood = Math.min(100, p.mood + PET.pet); p.petted_at = now;
  const up = grow(db, p, PET.xp.pet, now); save(db, p, now);
  return { pet: p, line: p.k.noNeeds ? `💕 You petted **${p.name}**. It's a rock, but it appreciated it.` : `💕 You petted **${p.name}**.`, up };
}
export function play(db: Db, g: string, u: string, now = Date.now()): Care {
  const p = mine(db, g, u, now);
  if (now - p.played_at < PET.playCooldown) throw new GameError('pet.cooldown', `${p.name} is worn out. Play again in ${Math.ceil((p.played_at + PET.playCooldown - now) / 60_000)} minutes.`);
  p.mood = Math.min(100, p.mood + PET.play); p.played_at = now;
  if (!p.k.noNeeds) p.full = Math.max(0, p.full - PET.playHunger);
  const up = grow(db, p, PET.xp.play, now); save(db, p, now);
  return { pet: p, line: p.k.noNeeds ? `🎾 You threw a ball at **${p.name}**. It didn't move.` : `🎾 You played with **${p.name}**.`, up };
}
export function rename(db: Db, g: string, u: string, name: string, now = Date.now()): Pet {
  const p = mine(db, g, u, now);
  const nm = name.replace(/[`*_~|<>@#]/g, '').trim().slice(0, PET.nameMax);
  if (!nm) throw new GameError('pet.name', 'Give it a name.');
  p.name = nm; save(db, p, now);
  return p;
}
/** Gives the pet up (no refund). */
export function rehome(db: Db, g: string, u: string, now = Date.now()): Pet {
  const p = mine(db, g, u, now);
  db.run('DELETE FROM pets WHERE guild_id = ? AND user_id = ?', g, u);
  return p;
}
