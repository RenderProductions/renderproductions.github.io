// Player companies: found one, grow it through levels, take it public, keep it afloat.
//   pending -> waiting for approval (the founding cost already sits in the treasury; refunded if rejected)
//   private -> levels up from its treasury, pays upkeep, earns from employees' shifts
//   public  -> listed after its IPO; anyone but the owner can trade its shares
//   dead    -> its share price hit 0, (private) it missed upkeep 3 days running, or its owner closed it
// The treasury is a ledger account ('company:<TICKER>'), so every Polygon in and out is on the books.
// Also: hostile takeovers and mergers (Heists & Schemes).
import { addMoment, compact } from '../core/moments';
import { addInbox } from '../social/inbox';
import { discordTime } from '../core/time';
import { award } from '../achievements/achievements';
import { awayFor } from '../room/away';
import { notifyPlayer } from '../room/notify';
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, ensureEscrow, escrow, transfer, wallet } from '../core/ledger';
import { format, polygons, type Cents } from '../core/money';
import { DAY } from '../core/time';
import { cityLog, frozenUntil, investigated } from '../city/state';

export const LEVELS = [
  { name: 'Startup', cost: polygons(2500), upkeep: polygons(25), value: 0, payMult: 1.0 },
  { name: 'Small Business', cost: polygons(5000), upkeep: polygons(50), value: 0, payMult: 1.1 },
  { name: 'Firm', cost: polygons(12_000), upkeep: polygons(100), value: polygons(15_000), payMult: 1.2 },
  { name: 'Corporation', cost: polygons(30_000), upkeep: polygons(200), value: polygons(40_000), payMult: 1.35 },
  { name: 'Conglomerate', cost: polygons(75_000), upkeep: polygons(400), value: polygons(100_000), payMult: 1.5 }
];
export const CO = { ipoLevel: 3, listingFee: polygons(2000), totalShares: 1000, float: 400, historyLength: 288, salaryMaxPct: 0.1, revenueShare: 0.5, privateStrikes: 7, strikeWarnings: [1, 5], impact: 0.5 };
/** Refined Everything!: closing your own company, and selling it to another player. */
/** Refined Everything!: like the house companies, a public player company's shift pay follows its share price,
 *  against its IPO price. Kept between a quarter and 3x so a pump (or a crash) can't run away with it. */
export const PAY_PRICE = { min: 0.25, max: 3 };
export const ipoPrice = (db: Db, c: Company): number => Number(db.meta(`co.ipo_price:${c.ticker}`)) || c.history[0] || c.price;
export function payFactor(db: Db, c: Company): number {
  if (c.status !== 'public' || !(c.price > 0)) return 1;
  return Math.min(PAY_PRICE.max, Math.max(PAY_PRICE.min, c.price / ipoPrice(db, c)));
}
export const CLOSE = { fee: 0.1, refoundMs: 7 * DAY, saleMs: DAY };
export const TAKEOVER = { stake: 0.5, premium: 0.25, poisonPill: 0.1, bidMs: DAY, mergeMs: DAY, shieldMs: 7 * DAY, breakFee: 0.2 };

export interface Company { ticker: string; name: string; owner_id: string; owner_name: string | null; owner_guild: string; status: string; level: number; price: number; offering_left: number; strikes: number; created_at: number; approved_at: number | null; ipo_at: number | null; died_at: number | null; last_upkeep: number | null; last_salary: number | null; history: number[]; note: string | null; div_rate?: number; div_index?: number; blurb?: string | null; color?: string | null; flavor?: string | null }
type Row = Omit<Company, 'history'> & { history: string };

export const treasuryId = (t: string): string => `company:${t}`;
const parse = (r: Row | undefined): Company | null => (r ? { ...r, history: JSON.parse(r.history) as number[] } : null);
export const getCompany = (db: Db, t: string): Company | null => parse(db.get<Row>('SELECT * FROM companies WHERE ticker = ?', String(t ?? '').toUpperCase()));
export const listCompanies = (db: Db, statuses: string[]): Company[] => db.all<Row>(`SELECT * FROM companies WHERE status IN (${statuses.map(() => '?').join(', ')}) ORDER BY ticker`, ...statuses).map((r) => parse(r)!);
export const ownedBy = (db: Db, userId: string): Company | null => parse(db.get<Row>("SELECT * FROM companies WHERE owner_id = ? AND status IN ('pending', 'private', 'public')", userId));
export const alive = (c: Company | null): c is Company => !!c && (c.status === 'private' || c.status === 'public');
export const levelOf = (c: Company) => LEVELS[c.level - 1]!;
export const treasury = (db: Db, c: Company): Cents => balance(db, treasuryId(c.ticker));
export const worthOf = (db: Db, c: Company): Cents => treasury(db, c) + levelOf(c).value;
export const fairValue = (db: Db, c: Company, treasuryOverride?: Cents): number =>
  ((treasuryOverride ?? treasury(db, c)) + levelOf(c).value) / 100 / CO.totalShares * Math.max(0, 1 - 0.5 * c.strikes);
export const sharesHeld = (db: Db, t: string): number => db.get<{ n: number }>('SELECT COALESCE(SUM(shares), 0) AS n FROM company_holdings WHERE ticker = ?', t)!.n;
export const holding = (db: Db, g: string, u: string, t: string): number => db.get<{ shares: number }>('SELECT shares FROM company_holdings WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, u, t)?.shares ?? 0;
export const holdingsOf = (db: Db, g: string, u: string) => db.all<{ ticker: string; shares: number }>('SELECT ticker, shares FROM company_holdings WHERE guild_id = ? AND user_id = ? AND shares > 0 ORDER BY ticker', g, u);
export const employees = (db: Db, t: string): number => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM players WHERE job = ?', t)!.n;
export const change = (c: Company): number => (c.history.length && c.history[0] ? ((c.price - c.history[0]) / Math.abs(c.history[0])) * 100 : 0);
/** Sets a holding, first adding what its shares earned in dividends since it last changed (see companies/dividends.ts). */
const setHolding = (db: Db, g: string, u: string, t: string, n: number) => {
  const idx = db.get<{ div_index: number }>('SELECT div_index FROM companies WHERE ticker = ?', t)?.div_index ?? 0;
  const h = db.get<{ shares: number; div_index: number }>('SELECT shares, div_index FROM company_holdings WHERE guild_id = ? AND user_id = ? AND ticker = ?', g, u, t);
  const earned = h ? Math.max(0, (idx - h.div_index) * h.shares) : 0;
  db.run(`INSERT INTO company_holdings (guild_id, user_id, ticker, shares, div_index, div_owed) VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT (guild_id, user_id, ticker) DO UPDATE SET shares = excluded.shares, div_index = excluded.div_index, div_owed = div_owed + ?`, g, u, t, n, idx, earned);
};
function update(db: Db, t: string, f: Partial<Company>): void {
  const keys = Object.keys(f) as (keyof Company)[];
  db.run(`UPDATE companies SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ticker = ?`, ...keys.map((k) => (k === 'history' ? JSON.stringify(f[k]) : (f[k] as string | number | null))), t);
}

export const cleanName = (name: string): string => String(name ?? '').replace(/[*_~`|>\\@\n\r]/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- lifecycle

export function found(db: Db, g: string, u: string, uname: string, ticker: string, name: string, houseTickers: readonly string[], now = Date.now()): Company {
  if (ownedBy(db, u)) throw new GameError('co.have', 'You already run a company.');
  const wait = Number(db.meta(`co.closed:${u}`) ?? 0) + CLOSE.refoundMs;
  if (wait > now) throw new GameError('co.wait', `You closed a company recently. You can found another ${discordTime(wait)}.`);
  if (!/^[A-Z]{2,5}$/.test(ticker)) throw new GameError('co.ticker', 'Tickers are 2 to 5 letters, for example MEOW.');
  if (houseTickers.includes(ticker)) throw new GameError('co.taken', `${ticker} is already a listed company.`);
  const taken = db.get<{ status: string }>("SELECT status FROM companies WHERE ticker = ? AND status != 'rejected'", ticker);
  if (taken) throw new GameError('co.taken', `${ticker} is taken${taken.status === 'dead' ? ' (by a company that went under)' : ''}.`);
  if (name.length < 3 || name.length > 32) throw new GameError('co.name', 'Company names are 3 to 32 characters.');
  return db.tx(() => {
    db.run("DELETE FROM companies WHERE ticker = ? AND status = 'rejected'", ticker);
    ensureAccount(db, treasuryId(ticker), 'company', null, ticker, now);
    transfer(db, { from: wallet(g, u), to: treasuryId(ticker), cents: LEVELS[0]!.cost, reason: 'company.found', guildId: g, actorId: u, now, note: { ticker } });
    db.run("INSERT INTO companies (ticker, name, owner_id, owner_name, owner_guild, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)", ticker, name, u, uname, g, now);
    award(db, g, u, 'founder', now);
    return getCompany(db, ticker)!;
  });
}

// ---------------------------------------------------------------- news (the company's Exchange page shows it)
/** Adds a headline to a company's news (the latest 40 are kept). `move` is the price change in percent, if any. */
export function addNews(db: Db, ticker: string, kind: string, headline: string, move: number | null = null, now = Date.now()): void {
  db.run('INSERT INTO company_news (ticker, at, kind, headline, move) VALUES (?, ?, ?, ?, ?)', ticker, now, kind, headline, move === null ? null : Math.round(move * 100) / 100);
  db.run('DELETE FROM company_news WHERE ticker = ? AND id NOT IN (SELECT id FROM company_news WHERE ticker = ? ORDER BY id DESC LIMIT 40)', ticker, ticker);
}
export const newsOf = (db: Db, ticker: string, limit = 15) =>
  db.all<{ at: number; kind: string; headline: string; move: number | null }>('SELECT at, kind, headline, move FROM company_news WHERE ticker = ? ORDER BY id DESC LIMIT ?', ticker, limit);
const pctMove = (from: number, to: number): number => (from ? ((to - from) / Math.abs(from)) * 100 : 0);

export function approve(db: Db, t: string, now = Date.now()): void {
  update(db, t, { status: 'private', approved_at: now, last_upkeep: now });
  const c = getCompany(db, t);
  if (c) addNews(db, t, 'founded', `${c.name} opens for business, run by ${c.owner_name ?? 'its founder'}.`, null, now);
}

export function reject(db: Db, c: Company, reason: string, now = Date.now()): void {
  db.tx(() => {
    const left = treasury(db, c);
    if (left > 0) transfer(db, { from: treasuryId(c.ticker), to: wallet(c.owner_guild, c.owner_id), cents: left, reason: 'company.refund', guildId: c.owner_guild, now });
    update(db, c.ticker, { status: 'rejected', note: reason || null });
  });
}

export function invest(db: Db, c: Company, g: string, u: string, cents: Cents, now = Date.now()): void {
  transfer(db, { from: wallet(g, u), to: treasuryId(c.ticker), cents, reason: 'company.invest', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
  if (cents >= polygons(100)) addNews(db, c.ticker, 'invest', `The CEO puts ${format(cents)} into ${c.name}.`, null, now);
}

export function upgrade(db: Db, c: Company, now = Date.now()): Company {
  const next = LEVELS[c.level];
  if (!next) throw new GameError('co.max', `${c.name} is already a ${levelOf(c).name}, the top level.`);
  if (treasury(db, c) < next.cost) throw new GameError('co.funds', `Reaching ${next.name} costs ${format(next.cost)} from the treasury, which holds ${format(treasury(db, c))}.`);
  return db.tx(() => {
    transfer(db, { from: treasuryId(c.ticker), to: RESERVE, cents: next.cost, reason: 'company.upgrade', now, note: { ticker: c.ticker } });
    update(db, c.ticker, { level: c.level + 1 });
    addNews(db, c.ticker, 'upgrade', `${c.name} grows into a ${next.name}.`, null, now);
    if (c.level + 1 === LEVELS.length) award(db, c.owner_guild, c.owner_id, 'conglomerate', now);
    return getCompany(db, c.ticker)!;
  });
}

export function ipo(db: Db, c: Company, now = Date.now()): number {
  if (c.status !== 'private') throw new GameError('co.ipo', 'Only private companies can go public.');
  if (c.level < CO.ipoLevel) throw new GameError('co.ipo', `A company must be a ${LEVELS[CO.ipoLevel - 1]!.name} to go public.`);
  if (treasury(db, c) < CO.listingFee) throw new GameError('co.funds', `Listing costs ${format(CO.listingFee)} from the treasury.`);
  return db.tx(() => {
    transfer(db, { from: treasuryId(c.ticker), to: RESERVE, cents: CO.listingFee, reason: 'company.listing', now, note: { ticker: c.ticker } });
    const price = Math.max(0.01, Math.round(fairValue(db, c) * 100) / 100);
    update(db, c.ticker, { status: 'public', price, offering_left: CO.float, ipo_at: now, history: [price] });
    db.setMeta(`co.ipo_price:${c.ticker}`, String(price));
    award(db, c.owner_guild, c.owner_id, 'going_public', now);
    addMoment(`🔔 ${c.ticker} just went public at ⬡${price.toFixed(2)}`, now);
    addNews(db, c.ticker, 'ipo', `${c.name} goes public at ⬡${price.toFixed(2)} a share.`, null, now);
    return price;
  });
}

/** Open delivery contracts end when a company closes or merges: what's set aside goes back to its treasury first. */
export function cancelContracts(db: Db, ticker: string, now: number): void {
  for (const k of db.all<{ id: number; guild_id: string }>("SELECT id, guild_id FROM contracts WHERE ticker = ? AND status = 'open'", ticker)) {
    const left = balance(db, `contract:${k.id}`);
    if (left > 0) transfer(db, { from: `contract:${k.id}`, to: treasuryId(ticker), cents: left, reason: 'contract.cancelled', guildId: k.guild_id, now });
    db.run("UPDATE contracts SET status = 'cancelled' WHERE id = ?", k.id);
  }
}

export function die(db: Db, c: Company, reason: string, now = Date.now()): void {
  db.tx(() => {
    cancelContracts(db, c.ticker, now);
    const left = treasury(db, c);
    if (left > 0) transfer(db, { from: treasuryId(c.ticker), to: RESERVE, cents: left, reason: 'company.closed', now, note: { ticker: c.ticker } });
    update(db, c.ticker, { status: 'dead', price: 0, died_at: now, note: reason });
    addNews(db, c.ticker, 'closed', `${c.name} closes. ${reason}.`.replace(/\.\.$/, '.'), c.status === 'public' ? -100 : null, now);
    db.run('DELETE FROM workers WHERE ticker = ?', c.ticker);   // NPC staff go home
    db.run('DELETE FROM company_holdings WHERE ticker = ?', c.ticker);
    db.run('UPDATE players SET job = NULL WHERE job = ?', c.ticker);
    cancelBid(db, c.ticker, now);   // a bidder gets their premium back (it used to be left in escrow)
    db.setMeta(`merger:${c.ticker}`, 'null');
    db.setMeta(`sale:${c.ticker}`, 'null');
  });
}

/** What closing costs and pays: shareholders are bought out at the share price (treasury first, then the
 *  owner's wallet), then the owner gets what's left of the treasury minus the closing fee. */
export function closeQuote(db: Db, c: Company): { buyout: Cents; holders: number; fromTreasury: Cents; fromOwner: Cents; fee: Cents; payout: Cents } {
  const rows = c.status === 'public' ? db.all<{ shares: number }>('SELECT shares FROM company_holdings WHERE ticker = ? AND shares > 0', c.ticker) : [];
  const buyout = rows.reduce((s, h) => s + Math.round(c.price * 100) * h.shares, 0);
  const t = treasury(db, c);
  const fromTreasury = Math.min(t, buyout), fromOwner = buyout - fromTreasury, left = t - fromTreasury;
  const fee = Math.ceil(left * CLOSE.fee);
  return { buyout, holders: rows.length, fromTreasury, fromOwner, fee, payout: left - fee };
}

/** The owner shuts their company down for good. Returns the quote it closed on. */
export function closeCompany(db: Db, c: Company, now = Date.now()): ReturnType<typeof closeQuote> {
  if (c.status !== 'private' && c.status !== 'public') throw new GameError('co.close', c.status === 'pending' ? 'Your company is still waiting for approval. If you change your mind, ask a moderator to reject it: you get everything back.' : 'That company is already closed.');
  if (bidOn(db, c.ticker)) throw new GameError('co.close', 'There is a takeover bid on your company. Fight it off or let it finish first.');
  return db.tx(() => {
    cancelContracts(db, c.ticker, now);
    const q = closeQuote(db, c);
    const owner = wallet(c.owner_guild, c.owner_id);
    if (q.fromOwner > balance(db, owner)) throw new GameError('funds.short', `Buying out your shareholders costs ${format(q.buyout)}. The treasury covers ${format(q.fromTreasury)}, so you need ${format(q.fromOwner)} in your wallet.`);
    for (const h of db.all<{ guild_id: string; user_id: string; shares: number }>('SELECT guild_id, user_id, shares FROM company_holdings WHERE ticker = ? AND shares > 0', c.ticker)) {
      let pay = Math.round(c.price * 100) * h.shares;
      const ft = Math.min(pay, treasury(db, c));
      if (ft > 0) transfer(db, { from: treasuryId(c.ticker), to: wallet(h.guild_id, h.user_id), cents: ft, reason: 'company.buyout', guildId: h.guild_id, now, note: { ticker: c.ticker } });
      pay -= ft;
      if (pay > 0) transfer(db, { from: owner, to: wallet(h.guild_id, h.user_id), cents: pay, reason: 'company.buyout', guildId: h.guild_id, actorId: c.owner_id, now, note: { ticker: c.ticker } });
      addInbox(db, h.user_id, h.guild_id, `${c.ticker} closed`, `${c.name} was closed by its owner. Your ${h.shares} shares were bought out at ${format(Math.round(c.price * 100))} each: ${format(Math.round(c.price * 100) * h.shares)}.`, now);
    }
    if (q.fee > 0) transfer(db, { from: treasuryId(c.ticker), to: RESERVE, cents: q.fee, reason: 'company.close.fee', now, note: { ticker: c.ticker } });
    if (q.payout > 0) transfer(db, { from: treasuryId(c.ticker), to: owner, cents: q.payout, reason: 'company.close', guildId: c.owner_guild, actorId: c.owner_id, now, note: { ticker: c.ticker } });
    for (const e of db.all<{ guild_id: string; user_id: string }>('SELECT guild_id, user_id FROM players WHERE job = ?', c.ticker)) {
      addInbox(db, e.user_id, e.guild_id, `${c.ticker} closed`, `${c.name} closed its doors, so you're out of a job. Find a new one with r!apply.`, now);
    }
    die(db, c, 'Closed by its owner', now);
    db.setMeta(`co.closed:${c.owner_id}`, String(now));
    return q;
  });
}

// ---------------------------------------------------------------- selling a company to another player

export interface Sale { to: string; guild: string; price: Cents; until: number }
export function saleOf(db: Db, t: string, now = Date.now()): Sale | null {
  try { const s = JSON.parse(db.meta(`sale:${t}`) ?? 'null') as Sale | null; return s && s.until > now ? s : null; } catch { return null; }
}
/** Any open offer made to this player (they can only answer one at a time anyway). */
export function saleFor(db: Db, u: string, now = Date.now()): { c: Company; s: Sale } | null {
  for (const c of listCompanies(db, ['private', 'public'])) { const s = saleOf(db, c.ticker, now); if (s && s.to === u) return { c, s }; }
  return null;
}
export function offerSale(db: Db, c: Company, g: string, to: string, price: Cents, now = Date.now()): Sale {
  if (!alive(c)) throw new GameError('co.sell', 'Only an approved company can be sold.');
  if (to === c.owner_id) throw new GameError('co.sell', 'You already own it.');
  if (bidOn(db, c.ticker)) throw new GameError('co.sell', 'There is a takeover bid on your company. It can\'t change hands until that\'s settled.');
  if (ownedBy(db, to)) throw new GameError('co.sell', 'They already run a company (one per player).');
  const s: Sale = { to, guild: g, price, until: now + CLOSE.saleMs };
  db.setMeta(`sale:${c.ticker}`, JSON.stringify(s));
  return s;
}
export function cancelSale(db: Db, t: string): void { db.setMeta(`sale:${t}`, 'null'); }
/** The buyer says yes: they pay the owner, and the company (treasury, level, staff and all) is theirs. */
export function acceptSale(db: Db, c: Company, g: string, u: string, uname: string, now = Date.now()): Sale {
  const s = saleOf(db, c.ticker, now);
  if (!s || s.to !== u || s.guild !== g) throw new GameError('co.sell', 'That offer is gone.');
  if (!alive(c)) throw new GameError('co.sell', 'That company has closed.');
  if (bidOn(db, c.ticker)) throw new GameError('co.sell', 'There is a takeover bid on it now. The sale is off until that\'s settled.');
  if (ownedBy(db, u)) throw new GameError('co.sell', 'You already run a company (one per player).');
  const held = holding(db, g, u, c.ticker);
  if (held) throw new GameError('co.sell', `Owners can't hold their own shares. Sell your ${held} shares of ${c.ticker} first.`);
  if (balance(db, wallet(g, u)) < s.price) throw new GameError('funds.short', `It costs ${format(s.price)}. You have ${format(balance(db, wallet(g, u)))}.`);
  return db.tx(() => {
    if (s.price > 0) transfer(db, { from: wallet(g, u), to: wallet(c.owner_guild, c.owner_id), cents: s.price, reason: 'company.sale', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
    db.run('UPDATE players SET job = NULL WHERE guild_id = ? AND user_id = ? AND job = ?', g, u, c.ticker);
    update(db, c.ticker, { owner_id: u, owner_guild: g, owner_name: uname, last_salary: null });
    addNews(db, c.ticker, 'sold', `${c.owner_name ?? 'The owner'} sells ${c.name} to ${uname}.`, null, now);
    cancelSale(db, c.ticker);
    db.setMeta(`merger:${c.ticker}`, 'null');
    return s;
  });
}

export function salary(db: Db, c: Company, cents: Cents, now = Date.now()): void {
  const t = treasury(db, c);
  if (c.last_salary && now - c.last_salary < DAY) throw new GameError('co.salary', 'A salary can be taken once a day.');
  if (cents > Math.floor(t * CO.salaryMaxPct)) throw new GameError('co.salary', `At most ${Math.round(CO.salaryMaxPct * 100)}% of the treasury a day: ${format(Math.floor(t * CO.salaryMaxPct))}.`);
  db.tx(() => {
    transfer(db, { from: treasuryId(c.ticker), to: wallet(c.owner_guild, c.owner_id), cents, reason: 'company.salary', guildId: c.owner_guild, actorId: c.owner_id, now });
    const price = c.status === 'public' ? Math.max(0.01, c.price * (1 - 0.5 * cents / t)) : c.price;
    update(db, c.ticker, { last_salary: now, ...(c.status === 'public' ? { price } : {}) });
    addNews(db, c.ticker, 'salary', `The CEO pays themselves ${format(cents)} from ${c.name}'s treasury.`, c.status === 'public' ? pctMove(c.price, price) : null, now);
  });
}

/** Employees' shifts add to the treasury (paid from the Reserve, like the shift itself). */
export function addRevenue(db: Db, ticker: string, cents: Cents, now = Date.now()): void {
  if (cents > 0 && balance(db, RESERVE) >= cents) transfer(db, { from: RESERVE, to: treasuryId(ticker), cents, reason: 'company.revenue', now });
}

// ---------------------------------------------------------------- shares (fill at the average price across the move)

/** Under New Management: a frozen company (or a market holiday) can't be traded. */
function tradingOpen(db: Db, g: string, c: Company, now: number): void {
  const until = frozenUntil(db, g, c.ticker, now);
  if (until > now) throw new GameError('co.frozen', `🏛️ City Hall froze trading in ${c.ticker} until ${discordTime(until)}.`);
}

export function buyShares(db: Db, g: string, u: string, c: Company, n: number, now = Date.now()): { cost: Cents; priceCents: Cents; held: number } {
  if (c.status !== 'public') throw new GameError('co.notpublic', `${c.ticker} is not publicly traded.`);
  if (c.owner_id === u) throw new GameError('co.own', 'You cannot own shares of your own company.');
  tradingOpen(db, g, c, now);
  const available = CO.float - sharesHeld(db, c.ticker);
  if (n > available) throw new GameError('co.available', available ? `Only ${available} shares of ${c.ticker} are available.` : `Every public share of ${c.ticker} is owned right now.`);
  const price = c.price * (1 + CO.impact * n / CO.float);
  const priceCents = Math.ceil(((c.price + price) / 2) * 100);
  const cost = n * priceCents;
  return db.tx(() => {
    const fromOffering = Math.min(n, c.offering_left);
    if (fromOffering) transfer(db, { from: wallet(g, u), to: treasuryId(c.ticker), cents: fromOffering * priceCents, reason: 'company.shares.buy', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
    if (n - fromOffering) transfer(db, { from: wallet(g, u), to: RESERVE, cents: (n - fromOffering) * priceCents, reason: 'company.shares.buy', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
    const held = holding(db, g, u, c.ticker) + n;
    setHolding(db, g, u, c.ticker, held);
    update(db, c.ticker, { offering_left: c.offering_left - fromOffering, price });
    if (investigated(db, g, u, now)) cityLog(db, g, u, 'trade', `<@${u}> bought ${n} ${c.ticker} at ${format(priceCents)}`, cost, now);
    return { cost, priceCents, held };
  });
}

export function sellShares(db: Db, g: string, u: string, c: Company, n: number, now = Date.now()): { proceeds: Cents; priceCents: Cents; held: number } {
  const owned = holding(db, g, u, c.ticker);
  if (n > owned) throw new GameError('co.short', `You hold ${owned} shares of ${c.ticker}.`);
  tradingOpen(db, g, c, now);
  if (Math.round(c.price * 100) <= 0) throw new GameError('co.worthless', `${c.ticker} has no value at present.`);
  const price = Math.max(0.01, c.price * (1 - CO.impact * n / CO.float));
  const priceCents = Math.floor(((c.price + price) / 2) * 100);
  const proceeds = n * priceCents;
  if (balance(db, RESERVE) < proceeds) throw new GameError('reserve.empty', 'The Bank cannot buy these shares back right now.');
  return db.tx(() => {
    transfer(db, { from: RESERVE, to: wallet(g, u), cents: proceeds, reason: 'company.shares.sell', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
    setHolding(db, g, u, c.ticker, owned - n);
    update(db, c.ticker, { price });
    if (investigated(db, g, u, now)) cityLog(db, g, u, 'trade', `<@${u}> sold ${n} ${c.ticker} at ${format(priceCents)}`, proceeds, now);
    return { proceeds, priceCents, held: owned - n };
  });
}

/** Player-company shares in net worth. */
export const companySharesValue = (db: Db, g: string, u: string): Cents =>
  holdingsOf(db, g, u).reduce((s, h) => { const c = getCompany(db, h.ticker); return s + (c && c.status === 'public' ? Math.round(c.price * 100) * h.shares : 0); }, 0);

// ---------------------------------------------------------------- the owner's page: a description and a color

export const PROFILE = { blurbMax: 500, minContrast: 4.5 };
const PAGE_BG = [5, 7, 11];   // the darkest page background, so any color that passes reads on all of them

const lum = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** How readable a color is on the page background (1 to 21; text needs 4.5). */
export function contrast(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (lum(rgb) + 0.05) / (lum(PAGE_BG) + 0.05);
}

/** Plain text with a little formatting (the page escapes it all): no mentions, no links, no stray markup. */
export function cleanBlurb(text: string): string {
  return String(text ?? '').replace(/\r/g, '').replace(/<[@#&!]?[\w:]*>|@everyone|@here/gi, '').replace(/https?:\/\/\S+/gi, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+/g, ' ').trim();
}

export function setBlurb(db: Db, c: Company, text: string | null): string | null {
  const b = text === null ? null : cleanBlurb(text);
  if (b !== null && !b) throw new GameError('co.blurb', 'Write something to describe your company (links and mentions are removed).');
  if (b && b.length > PROFILE.blurbMax) throw new GameError('co.blurb', `A description can be at most ${PROFILE.blurbMax} characters (that one is ${b.length}).`);
  update(db, c.ticker, { blurb: b });
  return b;
}

export function setColor(db: Db, c: Company, input: string | null): string | null {
  if (input === null) { update(db, c.ticker, { color: null }); return null; }
  let hex = String(input).trim().toLowerCase().replace(/^#?/, '#');
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = '#' + hex.slice(1).split('').map((x) => x + x).join('');
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new GameError('co.color', 'Give a hex color like `#ff9f1c` (or `reset`).');
  const k = contrast(hex);
  if (k < PROFILE.minContrast) throw new GameError('co.color', `${hex} is too dark to read on the page (contrast ${k.toFixed(1)}, needs ${PROFILE.minContrast}). Try a lighter shade.`);
  update(db, c.ticker, { color: hex });
  return hex;
}

/** The kind of shifts a player company's staff work: one house company's tasks, or a mix of all of them. */
export const FLAVORS: Record<string, { name: string; style: string | null; desc: string }> = {
  moderation: { name: 'Moderation', style: 'RRM', desc: 'mod queues, raids and ban appeals' },
  kitchen: { name: 'Kitchen', style: 'NACH', desc: 'orders, plating and rush hour' },
  construction: { name: 'Construction', style: 'BLU', desc: 'build steps, bricks and measuring' },
  accounting: { name: 'Accounting', style: 'BNW', desc: 'sums, audits and fraud' },
  playtesting: { name: 'Playtesting', style: 'BSTG', desc: 'glitches, patch notes and speedruns' },
  mix: { name: 'A bit of everything', style: null, desc: 'a different kind of task every shift' }
};
const STYLES = ['RRM', 'NACH', 'BLU', 'BNW', 'BSTG'];
/** Which house company's tasks a shift at this player company uses (a mix picks one each shift). */
export function styleFor(c: Pick<Company, 'ticker' | 'flavor'>, pick: <T>(xs: T[]) => T): string {
  const f = c.flavor ? FLAVORS[c.flavor] : undefined;
  if (f) return f.style ?? pick(STYLES);
  return STYLES[[...c.ticker].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 5]!;   // not picked yet: what it always was
}
export function setFlavor(db: Db, c: Company, flavor: string): string {
  const k = String(flavor ?? '').trim().toLowerCase();
  const id = FLAVORS[k] ? k : Object.keys(FLAVORS).find((x) => FLAVORS[x]!.name.toLowerCase() === k || FLAVORS[x]!.style?.toLowerCase() === k);
  if (!id) throw new GameError('co.flavor', `Pick one of: ${Object.keys(FLAVORS).join(', ')}.`);
  update(db, c.ticker, { flavor: id });
  return id;
}

// ---------------------------------------------------------------- the daily cycle (run every market tick)

const warnOwner = (db: Db, c: Company, text: string, now: number): void => notifyPlayer(db, c.owner_guild, c.owner_id, text, `${c.ticker} upkeep`, now);

export function companiesTick(db: Db, now: number, random: () => number): { ticker: string; type: 'missed' | 'dead' }[] {
  const events: { ticker: string; type: 'missed' | 'dead' }[] = [];
  for (const c of listCompanies(db, ['private', 'public'])) {
    let strikes = c.strikes, last = c.last_upkeep ?? now, price = c.price, days = 0;
    while (now >= last + DAY && days < 7) {
      const due = levelOf(c).upkeep;
      if (treasury(db, c) >= due) { transfer(db, { from: treasuryId(c.ticker), to: RESERVE, cents: due, reason: 'company.upkeep', now, note: { ticker: c.ticker } }); strikes = 0; }
      // Out of Office (Read the Room): a private company's missed-upkeep count waits while its owner is away
      else if (c.status === 'private' && awayFor(db, c.owner_guild, c.owner_id, last, last + DAY)) { /* no strike */ }
      else {
        strikes++; events.push({ ticker: c.ticker, type: 'missed' });
        const was = price;
        if (c.status === 'public') price -= Math.max(price * 0.4, 0.5);
        addNews(db, c.ticker, 'missed', `${c.name} can't pay its upkeep${strikes > 1 ? ` (${strikes} days running)` : ''}.`, c.status === 'public' ? pctMove(was, Math.max(0, price)) : null, last + DAY);
      }
      last += DAY; days++;
    }
    if (days === 7 && now >= last + DAY) last = now;
    if (c.status === 'private') {
      update(db, c.ticker, { strikes, last_upkeep: last });
      // a warning on the first missed day and two days before the end (Read the Room: 7 days instead of 3)
      for (const n of CO.strikeWarnings) if (c.strikes < n && strikes >= n && strikes < CO.privateStrikes) warnOwner(db, c, `**${c.name} (${c.ticker}) has missed its upkeep ${n === 1 ? 'today' : `${n} days in a row`}.** A private company closes after ${CO.privateStrikes} missed days. Put Polygons in its treasury with \`r!company invest <amount>\` to keep it open.`, now);
      if (strikes >= CO.privateStrikes) { die(db, c, `Missed upkeep ${CO.privateStrikes} days in a row`, now); events.push({ ticker: c.ticker, type: 'dead' }); }
      continue;
    }
    const fair = fairValue(db, { ...c, strikes });
    if (price > 0) price += (fair - price) * 0.03 + price * (random() - 0.5) * 2 * (0.012 / Math.sqrt(c.level - 1 || 1));
    price = Math.round(price * 100) / 100;
    if (price <= 0) { update(db, c.ticker, { strikes, last_upkeep: last }); die(db, c, 'Share price hit 0', now); events.push({ ticker: c.ticker, type: 'dead' }); continue; }
    update(db, c.ticker, { strikes, last_upkeep: last, price, history: c.history.concat(price).slice(-CO.historyLength) });
  }
  takeoversTick(db, now);
  return events;
}

// ---------------------------------------------------------------- takeovers and mergers

export interface Bid { ticker: string; bidder_id: string; bidder_guild: string; premium: Cents; ends_at: number }
export const bidOn = (db: Db, t: string): Bid | null => db.get<Bid>('SELECT * FROM takeovers WHERE ticker = ?', t) ?? null;
/** After fighting off a bid, a company can't be bid on for a week (otherwise a bidder could just keep bidding). */
export function shieldedUntil(db: Db, t: string, now = Date.now()): number | null {
  const until = Number(db.meta(`takeover.shield:${t}`) ?? 0);
  return until > now ? until : null;
}

export function startBid(db: Db, g: string, u: string, c: Company, now = Date.now()): Bid {
  if (c.status !== 'public') throw new GameError('to.public', 'Only publicly traded companies can be taken over.');
  if (c.owner_id === u) throw new GameError('to.own', 'You already own it.');
  if (ownedBy(db, u)) throw new GameError('to.owner', 'You already run a company.');
  if (bidOn(db, c.ticker)) throw new GameError('to.bid', 'There is already a takeover bid on this company.');
  const shield = shieldedUntil(db, c.ticker, now);
  if (shield) throw new GameError('to.shield', `${c.name} fought off a takeover recently. It can't be bid on again until ${discordTime(shield)}.`);
  const need = Math.ceil(CO.float * TAKEOVER.stake);
  const have = holding(db, g, u, c.ticker);
  if (have < need) throw new GameError('to.stake', `A takeover needs ${need} of the ${CO.float} public shares. You hold ${have}.`);
  const premium = Math.round(worthOf(db, c) * TAKEOVER.premium);
  return db.tx(() => {
    transfer(db, { from: wallet(g, u), to: ensureEscrow(db, g, u, now), cents: premium, reason: 'takeover.premium', guildId: g, actorId: u, now, note: { ticker: c.ticker } });
    db.run('INSERT INTO takeovers (ticker, bidder_id, bidder_guild, premium, ends_at) VALUES (?, ?, ?, ?, ?)', c.ticker, u, g, premium, now + TAKEOVER.bidMs);
    return bidOn(db, c.ticker)!;
  });
}

/** The takeover goes through: the bidder owns it, their shares fold in, the old owner gets the premium. */
export function completeBid(db: Db, b: Bid, now = Date.now()): void {
  const c = getCompany(db, b.ticker);
  db.tx(() => {
    db.run('DELETE FROM takeovers WHERE ticker = ?', b.ticker);
    if (!alive(c)) { transfer(db, { from: escrow(b.bidder_guild, b.bidder_id), to: wallet(b.bidder_guild, b.bidder_id), cents: b.premium, reason: 'takeover.refund', now }); return; }
    transfer(db, { from: escrow(b.bidder_guild, b.bidder_id), to: wallet(c.owner_guild, c.owner_id), cents: b.premium, reason: 'takeover.premium.paid', guildId: c.owner_guild, now, note: { ticker: c.ticker } });
    db.run('DELETE FROM company_holdings WHERE guild_id = ? AND user_id = ? AND ticker = ?', b.bidder_guild, b.bidder_id, b.ticker);
    db.run('UPDATE companies SET owner_id = ?, owner_guild = ? WHERE ticker = ?', b.bidder_id, b.bidder_guild, b.ticker);
    addNews(db, b.ticker, 'takeover', `${c.name} falls to a hostile takeover.`, null, now);
    award(db, b.bidder_guild, b.bidder_id, 'hostile', now);
  });
}

/**
 * The owner fights it off: a tenth of the company's worth from their pocket. The bidder gets their premium back
 * minus a break fee (a fifth of it, paid to the owner), and the company is shielded from takeovers for a week.
 */
export function poisonPill(db: Db, c: Company, now = Date.now()): { cost: Cents; fee: Cents; shield: number } {
  const b = bidOn(db, c.ticker);
  if (!b) throw new GameError('to.none', 'There is no takeover bid on your company.');
  const cost = Math.round(worthOf(db, c) * TAKEOVER.poisonPill);
  const fee = Math.round(b.premium * TAKEOVER.breakFee);
  const shield = now + TAKEOVER.shieldMs;
  return db.tx(() => {
    transfer(db, { from: wallet(c.owner_guild, c.owner_id), to: RESERVE, cents: cost, reason: 'takeover.poisonpill', guildId: c.owner_guild, now });
    if (fee > 0) transfer(db, { from: escrow(b.bidder_guild, b.bidder_id), to: wallet(c.owner_guild, c.owner_id), cents: fee, reason: 'takeover.breakfee', guildId: c.owner_guild, now, note: { ticker: c.ticker } });
    transfer(db, { from: escrow(b.bidder_guild, b.bidder_id), to: wallet(b.bidder_guild, b.bidder_id), cents: b.premium - fee, reason: 'takeover.refund', now });
    db.run('DELETE FROM takeovers WHERE ticker = ?', c.ticker);
    db.setMeta(`takeover.shield:${c.ticker}`, String(shield));
    addNews(db, c.ticker, 'shield', `${c.name} swallows a poison pill and fights off a takeover.`, null, now);
    award(db, c.owner_guild, c.owner_id, 'poison_pill', now);
    return { cost, fee, shield };
  });
}

/** Calls a bid off: the bidder gets the whole premium back. Optionally shields the company afterwards. */
export function cancelBid(db: Db, ticker: string, now = Date.now(), shieldMs = 0): { bid: Bid | null; shield: number | null } {
  return db.tx(() => {
    const b = bidOn(db, ticker);
    if (b) {
      transfer(db, { from: escrow(b.bidder_guild, b.bidder_id), to: wallet(b.bidder_guild, b.bidder_id), cents: Math.min(b.premium, balance(db, escrow(b.bidder_guild, b.bidder_id))), reason: 'takeover.refund', now });
      db.run('DELETE FROM takeovers WHERE ticker = ?', ticker);
    }
    const shield = shieldMs > 0 ? now + shieldMs : null;
    if (shield) db.setMeta(`takeover.shield:${ticker}`, String(Math.max(shield, Number(db.meta(`takeover.shield:${ticker}`) ?? 0))));
    return { bid: b, shield };
  });
}

function takeoversTick(db: Db, now: number): void {
  for (const b of db.all<Bid>('SELECT * FROM takeovers WHERE ends_at <= ?', now)) completeBid(db, b, now);
}

export function proposeMerger(db: Db, from: Company, into: Company, now = Date.now()): void {
  db.setMeta(`merger:${into.ticker}`, JSON.stringify({ from: from.ticker, until: now + TAKEOVER.mergeMs }));
}
export function mergerFor(db: Db, ticker: string, now = Date.now()): string | null {
  try { const p = JSON.parse(db.meta(`merger:${ticker}`) ?? 'null') as { from: string; until: number } | null; return p && p.until > now ? p.from : null; } catch { return null; }
}

/** The bigger company absorbs the other: treasuries combine, the higher level stays, the smaller one's
 *  shareholders are bought out at its price (from the combined treasury), and its employees move over. */
export function merge(db: Db, a: Company, b: Company, now = Date.now()): Company {
  const [big, small] = worthOf(db, a) >= worthOf(db, b) ? [a, b] : [b, a];
  return db.tx(() => {
    cancelContracts(db, small.ticker, now);
    const st = treasury(db, small);
    if (st > 0) transfer(db, { from: treasuryId(small.ticker), to: treasuryId(big.ticker), cents: st, reason: 'company.merge', now });
    for (const h of db.all<{ guild_id: string; user_id: string; shares: number }>('SELECT guild_id, user_id, shares FROM company_holdings WHERE ticker = ? AND shares > 0', small.ticker)) {
      const pay = Math.min(treasury(db, big), Math.round(small.price * 100) * h.shares);
      if (pay > 0) transfer(db, { from: treasuryId(big.ticker), to: wallet(h.guild_id, h.user_id), cents: pay, reason: 'company.buyout', guildId: h.guild_id, now });
    }
    db.run('DELETE FROM company_holdings WHERE ticker = ?', small.ticker);
    db.run('UPDATE players SET job = ? WHERE job = ?', big.ticker, small.ticker);
    update(db, big.ticker, { level: Math.max(big.level, small.level) });
    update(db, small.ticker, { status: 'dead', price: 0, died_at: now, note: `Merged into ${big.ticker}` });
    addNews(db, big.ticker, 'merger', `${small.name} merges into ${big.name}.`, null, now);
    addNews(db, small.ticker, 'merger', `${small.name} merges into ${big.name}.`, null, now);
    db.setMeta(`merger:${a.ticker}`, 'null'); db.setMeta(`merger:${b.ticker}`, 'null');
    award(db, a.owner_guild, a.owner_id, 'merger', now);
    award(db, b.owner_guild, b.owner_id, 'merger', now);
    return getCompany(db, big.ticker)!;
  });
}

export function spark(history: number[]): string {
  const bars = '▁▂▃▄▅▆▇█';
  const h = history.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 24)) === 0).slice(-24);
  if (h.length < 2) return '';
  const min = Math.min(...h), max = Math.max(...h), range = max - min || 1;
  return h.map((v) => bars[Math.round(((v - min) / range) * 7)]).join('');
}

// ---------------------------------------------------------------- announcements (NachoBellGrande1065's idea, Dec 2026)
// A CEO can announce things, like the house companies' news: it goes on the company's news (its page on the site),
// to the market news channel, and to the inbox of everyone holding its shares.
export const ANNOUNCE = { max: 280, cooldownMs: 4 * 60 * 60_000 };
let announcer: (c: Company, text: string) => void = () => {};
export const setAnnouncer = (fn: (c: Company, text: string) => void): void => { announcer = fn; };

export function announce(db: Db, c: Company, userId: string, text: string, now = Date.now()): { text: string; holders: number } {
  if (c.owner_id !== userId) throw new GameError('co.owner', 'Only the CEO can make announcements.');
  if (!alive(c)) throw new GameError('co.pending', 'The company must be approved first.');
  const t = cleanBlurb(text).replace(/\s*\n+\s*/g, ' ').replace(/^(#+|-#|>)\s*/, '').trim();
  if (!t) throw new GameError('co.announce', 'What\'s the announcement? (Links and mentions are removed.)');
  if (t.length > ANNOUNCE.max) throw new GameError('co.announce', `An announcement can be at most ${ANNOUNCE.max} characters (that one is ${t.length}).`);
  const last = Number(db.meta(`co.announce:${c.ticker}`) ?? 0);
  if (now - last < ANNOUNCE.cooldownMs) throw new GameError('co.announce', `${c.name} made an announcement recently. The next one can go out ${discordTime(last + ANNOUNCE.cooldownMs, 'R')}.`);
  db.setMeta(`co.announce:${c.ticker}`, String(now));
  addNews(db, c.ticker, 'announce', t, null, now);
  const holders = db.all<{ guild_id: string; user_id: string }>('SELECT guild_id, user_id FROM company_holdings WHERE ticker = ? AND shares > 0 AND user_id != ?', c.ticker, c.owner_id);
  for (const h of holders) addInbox(db, h.user_id, h.guild_id, `📣 ${c.name} (${c.ticker})`, t, now);
  announcer(c, t);
  return { text: t, holders: holders.length };
}
