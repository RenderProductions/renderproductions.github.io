// Casino Night (December 2026): the player-owned Casino and the weekend tournament.
//
// The Casino is a city building, one per server. Its owner takes a slice of every bet anyone else places at the
// Rend-Sino in that server (0.5% a level), paid by the Reserve, so the house still keeps most of its edge.
//
// The weekend tournament runs while the mayor's election votes (Friday to Sunday 9 PM Eastern): pay the entry fee,
// and your net result at the casino (what came back minus what you bet) is your score. The pool goes to the top
// three; the house cut goes to the Casino's owner, or the Reserve if nobody has built one.
import { award } from '../achievements/achievements';
import type { Db } from '../core/db';
import { payFromReserve } from '../core/economy';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import { format, polygons, type Cents } from '../core/money';
import { closesAt, phaseOf, weekOf } from '../city/state';
import { economy } from '../config';
import { addInbox } from '../social/inbox';

export const HOUSE = { slice: [0, 0.005, 0.01, 0.015], payAt: polygons(1) };

/** The server's finished Casino, if there is one. */
export function casinoOf(db: Db, g: string, now = Date.now()): { owner_id: string; level: number; lot: number } | null {
  return db.get<{ owner_id: string; level: number; lot: number }>("SELECT owner_id, level, lot FROM estates WHERE guild_id = ? AND kind = 'casino' AND status = 'owned' AND build_until <= ? LIMIT 1", g, now) ?? null;
}

/** Every bet at the Rend-Sino: the Casino owner's slice (not on their own bets). Small slices add up before paying. */
export function houseSlice(db: Db, g: string, bettor: string, bet: Cents, now = Date.now()): void {
  const c = casinoOf(db, g, now);
  if (!c || c.owner_id === bettor) return;
  const owed = Number(db.meta(`casino.owed:${g}`) ?? 0) + bet * (HOUSE.slice[c.level] ?? 0);
  if (owed < HOUSE.payAt) { db.setMeta(`casino.owed:${g}`, String(owed)); return; }
  const cents = Math.floor(owed);
  const paid = payFromReserve(db, economy.reserveStart, { to: wallet(g, c.owner_id), cents, reason: 'casino.house', guildId: g, now });
  db.setMeta(`casino.owed:${g}`, String(owed - (paid > 0 ? cents : 0)));
  if (paid > 0) db.setMeta(`casino.earned:${g}:${c.owner_id}`, String(Number(db.meta(`casino.earned:${g}:${c.owner_id}`) ?? 0) + paid));
}
export const houseEarned = (db: Db, g: string, u: string): Cents => Number(db.meta(`casino.earned:${g}:${u}`) ?? 0);

// ---------------------------------------------------------------- the weekend tournament
export const TOURNEY = { entry: polygons(500), minWager: polygons(2_500), houseCut: 0.1, split: [0.6, 0.3, 0.1] };
const pool = (week: string, g: string) => `escrow:tourney:${g}:${week}`;
export const tourneyLive = (now: number): boolean => phaseOf(now).phase === 'voting';
export const tourneyWeek = (now: number): string => weekOf(now);

export function joinTourney(db: Db, g: string, u: string, now = Date.now()): { week: string; entrants: number } {
  const week = tourneyWeek(now);
  if (now >= closesAt(week)) throw new GameError('tourney.closed', 'This weekend\'s tournament is over. The next one opens on Friday.');
  if (db.get('SELECT 1 FROM tourney WHERE guild_id = ? AND week = ? AND user_id = ?', g, week, u)) throw new GameError('tourney.in', 'You\'re already in this weekend\'s tournament.');
  if (balance(db, wallet(g, u)) < TOURNEY.entry) throw new GameError('funds.short', `The entry fee is ${format(TOURNEY.entry)}.`);
  ensureAccount(db, pool(week, g), 'escrow', g, null, now);
  transfer(db, { from: wallet(g, u), to: pool(week, g), cents: TOURNEY.entry, reason: 'tourney.entry', guildId: g, actorId: u, now });
  db.run('INSERT INTO tourney (guild_id, week, user_id, joined_at) VALUES (?, ?, ?, ?)', g, week, u, now);
  return { week, entrants: db.get<{ n: number }>('SELECT COUNT(*) n FROM tourney WHERE guild_id = ? AND week = ?', g, week)!.n };
}

/** Counts a bet and what came back toward the score, if the player entered and the tournament is on. */
export function tourneyRecord(db: Db, g: string, u: string, wagered: Cents, paid: Cents, now = Date.now()): void {
  if (!tourneyLive(now)) return;
  db.run('UPDATE tourney SET wagered = wagered + ?, paid = paid + ? WHERE guild_id = ? AND week = ? AND user_id = ?', wagered, paid, g, tourneyWeek(now), u);
}

export function standings(db: Db, g: string, week: string) {
  return db.all<{ user_id: string; wagered: number; paid: number; net: number }>('SELECT user_id, wagered, paid, paid - wagered AS net FROM tourney WHERE guild_id = ? AND week = ? ORDER BY (wagered >= ?) DESC, net DESC, joined_at', g, week, TOURNEY.minWager)
    .map((r) => ({ ...r, qualified: r.wagered >= TOURNEY.minWager }));
}
export const potOf = (db: Db, g: string, week: string): Cents => db.get<{ n: number }>('SELECT COUNT(*) n FROM tourney WHERE guild_id = ? AND week = ?', g, week)!.n * TOURNEY.entry;

/** After Sunday 9 PM: pays the top three (or refunds everyone if nobody qualified). Runs on the market tick. */
export function settleTourneys(db: Db, now = Date.now()): void {
  for (const r of db.all<{ guild_id: string; week: string }>('SELECT DISTINCT guild_id, week FROM tourney')) {
    if (now < closesAt(r.week) || db.meta(`tourney.done:${r.guild_id}:${r.week}`)) continue;
    db.tx(() => {
      const acct = pool(r.week, r.guild_id), total = balance(db, acct);
      const rows = standings(db, r.guild_id, r.week), winners = rows.filter((x) => x.qualified).slice(0, 3);
      if (!winners.length) {
        for (const x of rows) { transfer(db, { from: acct, to: wallet(r.guild_id, x.user_id), cents: TOURNEY.entry, reason: 'tourney.refund', guildId: r.guild_id, now }); addInbox(db, x.user_id, r.guild_id, '🏆 Tournament', `Nobody bet the ${format(TOURNEY.minWager)} it takes to place this weekend, so your ${format(TOURNEY.entry)} entry came back.`, now); }
      } else {
        const cut = Math.floor(total * TOURNEY.houseCut), prizes = total - cut;
        const shares = TOURNEY.split.slice(0, winners.length), sum = shares.reduce((a, b) => a + b, 0);
        let left = prizes;
        winners.forEach((w, i) => {
          const amt = i === winners.length - 1 ? left : Math.floor(prizes * shares[i]! / sum);
          left -= amt;
          transfer(db, { from: acct, to: wallet(r.guild_id, w.user_id), cents: amt, reason: 'tourney.prize', guildId: r.guild_id, now, note: { place: i + 1 } });
          addInbox(db, w.user_id, r.guild_id, '🏆 Tournament', `You placed **#${i + 1}** in the weekend tournament (net ${w.net >= 0 ? '+' : ''}${format(w.net)}) and won **${format(amt)}**.`, now);
          if (i === 0) award(db, r.guild_id, w.user_id, 'champion', now);
        });
        const house = casinoOf(db, r.guild_id, now);
        const rest = balance(db, acct);
        if (rest > 0) transfer(db, { from: acct, to: house ? wallet(r.guild_id, house.owner_id) : RESERVE, cents: rest, reason: 'tourney.house', guildId: r.guild_id, now });
        for (const x of rows.filter((y) => !winners.some((w) => w.user_id === y.user_id))) addInbox(db, x.user_id, r.guild_id, '🏆 Tournament', `The weekend tournament is over. You finished net ${x.net >= 0 ? '+' : ''}${format(x.net)}${x.qualified ? '' : ` (it takes ${format(TOURNEY.minWager)} in bets to place)`}.`, now);
      }
      db.setMeta(`tourney.done:${r.guild_id}:${r.week}`, String(now));
    });
  }
}
