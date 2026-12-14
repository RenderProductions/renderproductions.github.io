// Player company dividends. The CEO sets a rate (a day, as a share of the price, up to 2%, the cap for every company since Read the Room); while the market
// is open each public company's dividend index grows by price x rate, the same as the house companies'. Holders'
// earnings are worked out whenever their holding changes (setHolding) or they collect, and paid from the company's
// treasury. If the treasury can't cover a day of dividends, they pause and the CEO hears about it.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { format } from '../core/money';
import { addInbox } from '../social/inbox';
import { addNews, getCompany, listCompanies, sharesHeld, treasury, type Company } from './companies';

export const MAX_RATE = 0.02;   // Read the Room: was 3%
const OPEN_MS_PER_DAY = 18 * 3_600_000;   // the market is open 3 AM to 9 PM Eastern (engine.js OPEN_HOUR / CLOSE_HOUR)
const MAX_ACCRUE_MS = 15 * 60_000;        // a late tick adds at most this much (as the engine does)
const AT = 'co.div.at';

/** The CEO sets the dividend rate (percent a day, 0 to stop). */
export function setDividend(db: Db, c: Company, userId: string, percent: number): string {
  if (c.owner_id !== userId) throw new GameError('co.owner', 'Only the CEO can set the dividend.');
  if (c.status !== 'public') throw new GameError('co.public', 'Only public companies pay dividends: they need shareholders to pay.');
  if (!Number.isFinite(percent) || percent < 0 || percent > MAX_RATE * 100) throw new GameError('co.div', `The dividend can be 0% to ${MAX_RATE * 100}% of the share price a day.`);
  const rate = Math.round(percent * 100) / 10000;
  const held = sharesHeld(db, c.ticker), perDay = Math.round(held * c.price * rate * 100);
  if (rate > 0 && perDay > treasury(db, c)) throw new GameError('co.div', `At ${percent}% the treasury pays ${format(perDay)} a day and holds ${format(treasury(db, c))}. Invest more first, or pick a lower rate.`);
  db.run('UPDATE companies SET div_rate = ? WHERE ticker = ?', rate, c.ticker);
  if (rate !== (c.div_rate ?? 0)) addNews(db, c.ticker, 'dividend', rate ? `${c.name} now pays ${percent}% of its share price a day.` : `${c.name} stops paying dividends.`);
  return rate ? `${c.ticker} now pays **${percent}%** of its share price a day (${format(Math.round(c.price * rate * 100))} a share, ${format(perDay)} a day to shareholders right now).` : `${c.ticker} has stopped paying dividends.`;
}

/** Runs after each market tick: grows every paying company's dividend index, and pauses any the treasury can't cover. */
export function accrue(db: Db, open: boolean, now = Date.now()): void {
  const last = Number(db.meta(AT) ?? 0) || now;
  db.setMeta(AT, String(now));
  if (!open) return;
  const ms = Math.min(Math.max(0, now - last), MAX_ACCRUE_MS);
  for (const c of listCompanies(db, ['public'])) {
    if (!c.div_rate) continue;
    const held = sharesHeld(db, c.ticker), perDay = Math.round(held * c.price * c.div_rate * 100);
    if (held > 0 && perDay > treasury(db, c)) {
      db.run('UPDATE companies SET div_rate = 0 WHERE ticker = ?', c.ticker);
      addNews(db, c.ticker, 'dividend', `${c.name}'s treasury runs short: dividends paused.`, null, now);
      addInbox(db, c.owner_id, c.owner_guild, `${c.ticker} dividends paused`, `${c.name}'s treasury can't cover a day of dividends (${format(perDay)}), so they're paused. Invest in the treasury and set them again with \`r!company dividend\`.`);
      continue;
    }
    if (ms > 0) db.run('UPDATE companies SET div_index = div_index + ? WHERE ticker = ?', c.price * c.div_rate * (ms / OPEN_MS_PER_DAY), c.ticker);
  }
}

/** Works out what every player company holding of this player has earned, and returns what's owed. */
export function companyOwed(db: Db, g: string, u: string): { table: 'company_holdings'; ticker: string; owed: number }[] {
  const rows = db.all<{ ticker: string; shares: number; div_index: number }>('SELECT ticker, shares, div_index FROM company_holdings WHERE guild_id = ? AND user_id = ?', g, u);
  for (const h of rows) {
    const idx = getCompany(db, h.ticker)?.div_index ?? 0;
    const earned = Math.max(0, (idx - h.div_index) * h.shares);
    db.run('UPDATE company_holdings SET div_index = ?, div_owed = div_owed + ? WHERE guild_id = ? AND user_id = ? AND ticker = ?', idx, earned, g, u, h.ticker);
  }
  return db.all<{ ticker: string; div_owed: number }>('SELECT ticker, div_owed FROM company_holdings WHERE guild_id = ? AND user_id = ? AND div_owed > 0', g, u)
    .map((r) => ({ table: 'company_holdings' as const, ticker: r.ticker, owed: r.div_owed }));
}
