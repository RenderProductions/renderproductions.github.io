// The Bank of Render Vision's moods, its rate, and what companies owe it (December 2026).
//
// The mood comes from how much of the economy's money sits in the vault rather than in players' wallets and
// savings. A flush Bank pays a little more and lends cheaply; a Bank in crisis pays less, charges more, and
// Marquez (who banks there) raises his prices. Every server shares one Bank, so everyone shares its mood.
//
// Company loans: when a company's treasury can't buy its shares back, the Bank covers the rest as a loan.
// The debt grows by the Bank's rate each day and is paid back from half of the company's revenue.
import type { Db } from './db';
import { RESERVE, balance, transfer } from './ledger';
import { format, type Cents } from './money';
import { DAY } from './time';

export type Mood = 'flush' | 'steady' | 'tight' | 'crisis';
export interface MoodInfo {
  name: string; emoji: string;
  /** The vault's share of all the money (vault + wallets + savings) at or above which this mood holds. */
  min: number;
  /** The Bank's rate: daily interest on company debt. */
  rate: number;
  /** Multiplies what players earn (before the Bank's slice). */
  pay: number;
  /** Multiplies Marquez's prices. */
  prices: number;
  /** Multiplies savings interest. */
  savings: number;
  /** TODD's markup on a bailout. */
  todd: number;
  line: string;
}
export const MOODS: Record<Mood, MoodInfo> = {
  flush: { name: 'Flush', emoji: '🟢', min: 0.4, rate: 0.005, pay: 1.05, prices: 1, savings: 1, todd: 0.1, line: 'The vault is overflowing. Payouts are up 5% and borrowing is cheap.' },
  steady: { name: 'Steady', emoji: '🔵', min: 0.2, rate: 0.01, pay: 1, prices: 1, savings: 1, todd: 0.2, line: 'Business as usual.' },
  tight: { name: 'Tight', emoji: '🟡', min: 0.1, rate: 0.02, pay: 1, prices: 1.1, savings: 1.25, todd: 0.3, line: 'Money is tight. Marquez\'s prices are up 10%, and savings pay a quarter more to tempt deposits.' },
  crisis: { name: 'Crisis', emoji: '🔴', min: 0, rate: 0.03, pay: 0.95, prices: 1.2, savings: 1.5, todd: 0.4, line: 'The vault is nearly bare. Payouts are down 5%, Marquez\'s prices are up 20%, savings pay half again more, and TODD is charging 40%.' }
};
const ORDER: Mood[] = ['flush', 'steady', 'tight', 'crisis'];

/** Off in tests unless a test turns it on (like Main Street's moving prices). */
export const BANK_MOODS = { on: true };

export interface BankState { mood: Mood; share: number; vault: Cents; held: Cents; info: MoodInfo }
const cache = new WeakMap<Db, { at: number; s: BankState }>();

/** The vault, the money players hold, and the mood that makes. Cached for a minute. */
export function bankState(db: Db, now = Date.now()): BankState {
  const c = cache.get(db);
  if (c && now - c.at < 60_000 && now >= c.at) return c.s;
  const vault = balance(db, RESERVE);
  const held = db.get<{ n: number }>(`SELECT COALESCE(SUM(balance), 0) AS n FROM accounts WHERE kind IN ('wallet', 'savings')`)?.n ?? 0;
  const share = vault + held > 0 ? vault / (vault + held) : 1;
  const mood = ORDER.find((m) => share >= MOODS[m].min) ?? 'crisis';
  const s = { mood, share, vault, held, info: MOODS[mood] };
  cache.set(db, { at: now, s });
  return s;
}
/** The mood's effect, or no effect while moods are off. */
export function moodNow(db: Db, now = Date.now()): MoodInfo {
  return BANK_MOODS.on ? bankState(db, now).info : MOODS.steady;
}
export const clearBankCache = (db: Db): void => { cache.delete(db); };

// ---------------------------------------------------------------- company debt

const debtKey = (t: string): string => `bank.debt:${t}`;
const debtAt = (t: string): string => `bank.debt_at:${t}`;

/** What a company owes the Bank right now (interest added up to now, not saved). */
export function debtOf(db: Db, ticker: string, now = Date.now()): Cents {
  const owed = Number(db.meta(debtKey(ticker)) ?? 0);
  if (owed <= 0) return 0;
  const since = Number(db.meta(debtAt(ticker)) ?? now);
  const days = Math.max(0, now - since) / DAY;
  return Math.round(owed * Math.pow(1 + moodNow(db, now).rate, days));
}
function setDebt(db: Db, ticker: string, cents: Cents, now: number): void {
  db.setMeta(debtKey(ticker), String(Math.max(0, Math.round(cents))));
  db.setMeta(debtAt(ticker), String(now));
}
/** Every company that owes the Bank, biggest first. */
export function debts(db: Db, now = Date.now()): { ticker: string; owed: Cents }[] {
  return db.all<{ key: string }>(`SELECT key FROM meta WHERE key LIKE 'bank.debt:%'`)
    .map((r) => { const t = r.key.slice('bank.debt:'.length); return { ticker: t, owed: debtOf(db, t, now) }; })
    .filter((d) => d.owed > 0).sort((a, b) => b.owed - a.owed);
}

/** The Bank lent a company this much (it covered a sale the treasury couldn't). Returns the headline. */
export function lendToCompany(db: Db, ticker: string, cents: Cents, now = Date.now()): string {
  const owed = debtOf(db, ticker, now) + cents;
  setDebt(db, ticker, owed, now);
  return `${ticker} borrows ${format(cents)} from the Bank of Render Vision to buy back shares. It now owes ${format(owed)}.`;
}

/**
 * A company earned revenue into its treasury: half of it goes toward its debt, if it has one.
 * Returns what was repaid.
 */
export function repayFromRevenue(db: Db, ticker: string, treasury: string, revenue: Cents, now = Date.now()): Cents {
  const owed = debtOf(db, ticker, now);
  if (owed <= 0) return 0;
  const pay = Math.min(owed, Math.floor(revenue * 0.5), balance(db, treasury));
  if (pay <= 0) { setDebt(db, ticker, owed, now); return 0; }
  transfer(db, { from: treasury, to: RESERVE, cents: pay, reason: 'bank.repay', now, note: { ticker } });
  setDebt(db, ticker, owed - pay, now);
  return pay;
}

// ---------------------------------------------------------------- Read the Room: the Bank, explained

type Touch = 'pay' | 'prices' | 'savings' | 'todd';
const pct = (x: number): number => Math.round(Math.abs(x) * 100);

/** What a mood changes from a Steady bank, one line each (empty when it changes nothing). */
export function moodEffects(m: MoodInfo): string[] {
  const s = MOODS.steady, out: string[] = [];
  if (m.pay !== s.pay) out.push(`Payouts are ${pct(m.pay - 1)}% ${m.pay > 1 ? 'higher' : 'lower'} (shifts, gigs, daily, errands and every other payout).`);
  if (m.prices !== s.prices) out.push(`Marquez's prices are up ${pct(m.prices - 1)}%.`);
  if (m.savings !== s.savings) out.push(`Savings pay ${pct(m.savings - 1)}% more interest.`);
  if (m.todd !== s.todd) out.push(`TODD charges ${pct(m.todd)}% on a bailout (${pct(s.todd)}% normally).`);
  if (m.rate !== s.rate) out.push(`Company loans cost ${(m.rate * 100).toFixed(1).replace(/\.0$/, '')}% a day (${(s.rate * 100).toFixed(1).replace(/\.0$/, '')}% normally).`);
  return out;
}

/** One footer line for a payslip, receipt, savings statement or bailout the mood changed, or null. */
export function moodFooter(db: Db, now: number, touch: Touch): string | null {
  const m = moodNow(db, now), s = MOODS.steady;
  if (m[touch] === s[touch]) return null;
  const what = touch === 'pay' ? `payouts are ${pct(m.pay - 1)}% ${m.pay > 1 ? 'higher' : 'lower'} today`
    : touch === 'prices' ? `Marquez's prices are up ${pct(m.prices - 1)}% today`
    : touch === 'savings' ? `savings pay ${pct(m.savings - 1)}% more interest today`
    : `TODD charges ${pct(m.todd)}% today (${pct(s.todd)}% normally)`;
  return `${m.emoji} The Bank is ${m.name}: ${what}.`;
}

/** The mood since the last check, if it changed (for the news and the updates channel). Remembers the new one. */
export function moodChange(db: Db, now = Date.now()): { from: Mood; to: Mood } | null {
  if (!BANK_MOODS.on) return null;
  const to = bankState(db, now).mood, from = db.meta('bank.mood') as Mood | null;
  if (from === to) return null;
  db.setMeta('bank.mood', to);
  return from && MOODS[from] ? { from, to } : null;   // the first check only remembers
}

/** The news post for a mood change. */
export function moodNews(c: { from: Mood; to: Mood }): string {
  const m = MOODS[c.to], fx = moodEffects(m);
  return [`🏦 **The Bank of Render Vision is now ${m.name}** ${m.emoji} (it was ${MOODS[c.from].name}).`, m.line,
    fx.length ? fx.map((x) => `▫️ ${x}`).join('\n') : '▫️ Pay, prices, savings and TODD are back to their usual levels.'].join('\n');
}
