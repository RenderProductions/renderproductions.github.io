// Economy setup on top of the ledger: funding the Reserve once, and creating players.
import type { Db } from './db';
import { RESERVE, ensureAccount, ensureWallet, mint, transfer, balance } from './ledger';
import type { Cents } from './money';
import { dayKey } from './time';
import { moodNow } from './bank';

/** Funds the Reserve the first time the database is used. Safe to call on every start. */
export function ensureReserve(db: Db, startCents: Cents, now = Date.now()): void {
  db.tx(() => {
    ensureAccount(db, RESERVE, 'reserve', null, null, now);
    if (db.meta('reserve.funded') !== null) return;
    mint(db, startCents, 'reserve.fund', { now });
    db.setMeta('reserve.funded', now);
  });
}

export interface Player {
  guild_id: string;
  user_id: string;
  joined_at: number;
  daily_day: string | null;
  daily_streak: number;
  frozen: number;
  job: string | null;
  hired_at: number | null;
  quit_at: number | null;
  name: string | null;
  title: string | null;
}

/** Called once when a player's account is created in a server (inside the same transaction). */
type NewPlayerHook = (db: Db, guildId: string, userId: string, now: number) => void;
const newPlayerHooks: NewPlayerHook[] = [];
export const onNewPlayer = (fn: NewPlayerHook): void => { newPlayerHooks.push(fn); };

/**
 * Gets a player in a server, creating them (with a wallet and their starting Polygons, paid from
 * the Reserve) the first time. Returns the player and whether they're new.
 */
export function player(db: Db, guildId: string, userId: string, startingCash: Cents, now = Date.now()): { player: Player; isNew: boolean } {
  return db.tx(() => {
    const existing = db.get<Player>('SELECT * FROM players WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (existing) return { player: existing, isNew: false };
    db.run('INSERT INTO players (guild_id, user_id, joined_at) VALUES (?, ?, ?)', guildId, userId, now);
    const w = ensureWallet(db, guildId, userId, now);
    if (startingCash > 0 && balance(db, RESERVE) >= startingCash) {
      transfer(db, { from: RESERVE, to: w, cents: startingCash, reason: 'start', guildId, actorId: userId, now });
    }
    for (const fn of newPlayerHooks) fn(db, guildId, userId, now);
    return { player: db.get<Player>('SELECT * FROM players WHERE guild_id = ? AND user_id = ?', guildId, userId)!, isNew: true };
  });
}

// ---------------------------------------------------------------- paying out (the Bank of Render Vision)
// Payouts used to come out of the Reserve and shrank when it ran low. Since the Bank of Render Vision
// (December 2026), what players earn is new money: it's minted into the Bank, and the player gets it
// minus the Bank's slice. The Bank keeps the slice, so it fills as the economy works.

/**
 * The Bank's share. slice: of everything a player earns. marquez: Marquez keeps this share of his sales
 * (the rest goes to the Bank). site: cash-outs from the site's games (File Tycoon, Iso-Chess) are taken
 * in brackets, like a tax: each part of the cash-out above a line pays that line's rate.
 */
export const BANK = {
  slice: 0.1,
  marquez: 0.6,
  site: [[1_000_000, 0.1], [10_000_000, 0.2], [100_000_000, 0.35], [Infinity, 0.5]] as [Cents, number][]
};

/**
 * Payouts the Bank doesn't take a slice of: selling something back (a building, a collectible), loans and
 * refunds, interest it pays itself, dividends (treasuries pay those untouched too), and anything from the
 * Underground (Mr. Glaz doesn't use banks).
 */
export const UNSLICED = new Set(['estate.sell', 'estate.teardown', 'estate.condemned', 'todd.bailout', 'museum.donation', 'short.profit',
  'dividends', 'dividends.boost', 'achievement.restart', 'savings.interest']);
const sliced = (reason: string): boolean => !UNSLICED.has(reason) && !reason.startsWith('ug.');

/** What the Bank takes from a site cash-out of this size (in brackets). */
export function siteSlice(cents: Cents): Cents {
  let taken = 0, from = 0;
  for (const [upTo, rate] of BANK.site) {
    if (cents <= from) break;
    taken += (Math.min(cents, upTo) - from) * rate;
    from = upTo;
  }
  return Math.round(taken);
}

/**
 * The Bank's slice of a site cash-out, counting everything this player cashed out from the site's games
 * today (Eastern): splitting a big cash-out into small ones doesn't dodge the higher brackets.
 */
export function siteCut(db: Db, userId: string, gross: Cents, now: number): Cents {
  const key = `site.cashed:${userId}:${dayKey(now)}`;
  const before = Number(db.meta(key) ?? 0);
  db.setMeta(key, String(before + gross));
  return siteSlice(before + gross) - siteSlice(before);
}

/** The share of a payout that reaches the player (the rest is the Bank's slice). Kept for previews. */
export function payoutFactor(_db?: Db, _fullSize?: Cents): number { return 1 - BANK.slice; }

export interface Payout { to: string; cents: Cents; reason: string; guildId?: string | null; actorId?: string | null; note?: Record<string, unknown>; now?: number }

/**
 * Pays a player (or a crew bank, a treasury, a pot): the amount is minted into the Bank of Render Vision,
 * which keeps its slice of anything paid to a wallet and passes on the rest. `slice` overrides the
 * Bank's share in cents (site cash-outs). Returns what was actually paid. (`_fullSize` is from when
 * payouts shrank with the Reserve; it's ignored.)
 */
export function payFromReserve(db: Db, _fullSize: Cents, p: Payout, opts: { slice?: Cents } = {}): Cents {
  return db.tx(() => {
    if (p.cents <= 0) return 0;
    // the Bank's mood moves what players earn (not site cash-outs, not sales or loans)
    if (opts.slice === undefined && p.to.startsWith('wallet:') && sliced(p.reason)) { const m = moodNow(db, p.now); if (m.pay !== 1) p = { ...p, cents: Math.max(1, Math.round(p.cents * m.pay)) }; }
    const cut = opts.slice !== undefined ? Math.min(p.cents, Math.max(0, opts.slice)) : p.to.startsWith('wallet:') && sliced(p.reason) ? Math.floor(p.cents * BANK.slice) : 0;
    const paid = p.cents - cut;
    mint(db, p.cents, 'bank.earn', { now: p.now, note: { for: p.reason, slice: cut } });
    if (paid > 0) {
      transfer(db, { from: RESERVE, ...p, cents: paid });
      for (const fn of payoutHooks) fn(db, p, paid);
    }
    return paid;
  });
}

/** Runs after every Reserve payout (loans use it to garnish earnings for overdue debts). */
type PayoutHook = (db: Db, p: Payout, paid: Cents) => void;
const payoutHooks: PayoutHook[] = [];
export const onPayout = (fn: PayoutHook): void => { payoutHooks.push(fn); };
