// Wires player companies into the rest of the bot: the daily cycle on market ticks, and net worth.
import { format } from '../core/money';
import { onTick } from '../market/market';
import { addWorthPart } from '../social/worth';
import { companySharesValue, companiesTick, getCompany, holdingsOf } from './companies';
import { settleWorkers } from './workers';
import { expireContracts } from './contracts';

let installed = false;
export function installCompanies(): void {
  if (installed) return;
  installed = true;
  onTick((db, _m, now, rng) => {
    companiesTick(db, now, () => rng.next());
    expireContracts(db, now);   // contracts past their end give back what's left
    // NPC workers: a day's wages, work and moods, for every open company with staff
    for (const r of db.all<{ ticker: string }>('SELECT DISTINCT ticker FROM workers')) {
      const c = getCompany(db, r.ticker);
      if (c && (c.status === 'private' || c.status === 'public')) settleWorkers(db, c, () => rng.next(), now);
    }
  });
  addWorthPart((db, _m, g, u) => [{ label: 'Player company shares', emoji: 'company', cents: companySharesValue(db, g, u),
    // each company on its own line, like the house stocks (December 3rd, 2026 Patch)
    details: holdingsOf(db, g, u).flatMap((h) => { const c = getCompany(db, h.ticker); if (!c || c.status !== 'public') return [];
      const p = Math.round(c.price * 100); return [`**${h.ticker}** · ${h.shares} × ${format(p)} = ${format(p * h.shares)}`]; }) }]);
}
