// The Catch-Up (Read the Room): a player's first command after 24 hours or more away opens with one card on what
// happened: money that came in, dividends waiting, buildings that need repair, the pet, new inbox notes (orders
// filled, broker reports), trade offers, savings that finished and the mayor's decrees. Five lines at most, with a
// Show all button. Everything is read from what the bot already keeps; buildings are settled first, as on a look.
import type { Db } from '../core/db';
import { wallet } from '../core/ledger';
import { format } from '../core/money';
import { DAY } from '../core/time';
import { lotsOf, ownedBy, repairCost } from '../estate/estate';
import { load as loadMarket } from '../market/market';
import { pendingDividends } from '../market/trading';
import { petOf } from '../social/pets';
import { room } from './state';

export const CATCHUP = { afterMs: DAY, shown: 5, repairBelow: 75 };

/** Settles a server's buildings and sends what happened to inboxes (set by the property commands). */
let settleServer: (db: Db, guildId: string, now: number) => void = () => {};
export const setCatchUpSettler = (fn: typeof settleServer): void => { settleServer = fn; };

export interface CatchUp { since: number; lines: string[]; repair: { n: number; cost: number } | null }

const INCOME: [string, string[]][] = [
  ['rent', ['estate.rent']], ['dividends', ['dividends', 'dividends.boost']], ['gifts', ['gift']], ['trades', ['trade']], ['interest', ['savings.interest']]
];

/** What happened since the player was last here, or null if it hasn't been a day (or they're new here). */
export function catchUpOf(db: Db, g: string, u: string, now = Date.now(), cmd = ''): CatchUp | null {
  const since = room(db, g, u).seen_at;
  if (!since || now - since < CATCHUP.afterMs) return null;
  const lines: string[] = [];
  const w = wallet(g, u);

  // buildings: settle first (as a look would), so their rent is in the ledger below, then check their condition
  let repair: CatchUp['repair'] = null;
  // (r!property settles and shows its own news, so the card leaves buildings to it)
  if (cmd !== 'property' && cmd !== 'landmark') try {
    settleServer(db, g, now);
    const mine = ownedBy(lotsOf(db, g, now), u).filter((l) => l.condition < CATCHUP.repairBelow);
    if (mine.length) repair = { n: mine.length, cost: mine.reduce((s, l) => s + repairCost(l), 0) };
  } catch { /* no city here */ }
  // money that came in on its own
  const parts: string[] = [];
  for (const [label, reasons] of INCOME) {
    const c = db.get<{ c: number }>(`SELECT COALESCE(SUM(cents), 0) AS c FROM ledger WHERE to_id = ? AND at > ? AND reason IN (${reasons.map(() => '?').join(',')})`, w, since, ...reasons)!.c;
    if (c > 0) parts.push(`${label} ${format(c)}`);
  }
  if (parts.length) lines.push(`💰 **Came in while you were away:** ${parts.join(', ')}.`);
  const m = loadMarket(db);
  if (m) {
    const owed = Math.floor(pendingDividends(db, m, g, u).total * 100);
    if (owed >= 1) lines.push(`📈 **Dividends waiting:** ${format(owed)}. Collect them with \`r!dividends\`.`);
  }
  if (repair) lines.push(`🏚️ **${repair.n === 1 ? '1 building is' : `${repair.n} buildings are`} below ${CATCHUP.repairBelow}% condition.** Repairing ${repair.n === 1 ? 'it' : 'them all'} costs ${format(repair.cost)}.`);
  const pet = petOf(db, g, u, now);
  if (pet && !pet.ranOff && pet.care < 50) lines.push(`${pet.k.emoji} **${pet.name} needs you:** ${Math.round(pet.full)}% fed, ${Math.round(pet.mood)}% happy. \`r!pet feed\`, then \`r!pet play\`.`);
  const notes = db.all<{ title: string }>('SELECT title FROM inbox WHERE user_id = ? AND (guild_id = ? OR guild_id IS NULL) AND created > ? AND read = 0 ORDER BY id DESC', u, g, since);
  if (notes.length) {
    const titles = [...new Set(notes.map((n) => n.title.replace(/[*`]/g, '')))].slice(0, 3);
    lines.push(`✉️ **${notes.length === 1 ? '1 new note' : `${notes.length} new notes`} in your inbox:** ${titles.join(', ')}${notes.length > titles.length ? ', and more' : ''}. \`r!inbox\``);
  }
  const offers = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM trades WHERE guild_id = ? AND to_id = ? AND status = \'open\' AND expires > ?', g, u, now)!.n;
  if (offers) lines.push(`🤝 **${offers === 1 ? '1 trade offer is' : `${offers} trade offers are`} waiting for your answer.** \`r!trade\``);
  const done = db.all<{ amount: number; rate_bp: number }>('SELECT amount, rate_bp FROM savings WHERE guild_id = ? AND user_id = ? AND ends_at > ? AND ends_at <= ?', g, u, since, now);
  if (done.length) lines.push(`🏦 **${done.length === 1 ? 'A savings plan' : `${done.length} savings plans`} finished:** ${format(done.reduce((s, a) => s + a.amount + Math.floor(a.amount * a.rate_bp / 10000), 0))} with interest. \`r!savings\` pays it out.`);
  const decrees = db.all<{ detail: string }>('SELECT detail FROM city_log WHERE guild_id = ? AND action = \'decree\' AND at > ? ORDER BY at DESC', g, Math.max(since, now - 7 * DAY));
  if (decrees.length) lines.push(`🏛️ **The mayor issued ${decrees.length === 1 ? 'a decree' : `${decrees.length} decrees`}:** "${decrees[0]!.detail.replace(/[*`@]/g, '').slice(0, 120)}"${decrees.length > 1 ? ' (the latest)' : ''}. \`r!mayor\``);
  if (!lines.length) return null;
  return { since, lines, repair };
}
