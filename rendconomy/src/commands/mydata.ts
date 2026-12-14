// /mydata (the data transparency announcement, Dec 2): shows a player everything the bot keeps about them, and
// what each part is for. It reads the database's own list of tables, so a new feature can't add data without it
// showing up here (an unnamed table still appears, under its own name).
import type { Db } from '../core/db';
import { balance, wallet } from '../core/ledger';
import { format } from '../core/money';
import { SITE, embed } from '../discord/style';
import { subscriptions } from '../reminders/reminders';
import { me } from './shared';
import type { Command, Ctx } from './types';

/** What each table holds, in a player's words, and which group it belongs to. */
const NAMES: Record<string, [group: string, label: string]> = {
  players: ['You', 'Your player record (name, job, daily streak)'], accounts: ['Money', 'Wallet and accounts'], savings: ['Money', 'Savings deposits'],
  loans: ['Money', 'Loans'], ledger: ['Money', 'Transactions (your history)'], lottery: ['Money', 'Lottery tickets'],
  holdings: ['Market', 'Shares you own'], company_holdings: ['Market', 'Player-company shares'], orders: ['Market', 'Limit and stop orders'],
  shorts: ['Market', 'Short positions'], brokers: ['Market', 'Your broker'], companies: ['Market', 'Companies you founded'],
  inventory: ['Items', 'Items'], collectible_since: ['Items', 'When your collectibles arrived (for Mr. Glaz)'], shop_buys: ['Items', 'Weekly-limit purchases'],
  shop_loyalty: ['Items', "Marquez's loyalty card"], shop_wish: ['Items', 'Wishlist'], store_shelf: ['Items', 'Your store\'s shelf'], store_totals: ['Items', 'Store sales'],
  museum_donations: ['Items', 'Museum donations'], hot_loot: ['Items', 'Hot loot'], effects: ['Items', 'Active item effects'], trades: ['Items', 'Trade offers'],
  careers: ['Work and play', 'Job history'], work_week: ['Work and play', 'Shifts this week (Employee of the Week)'], eotw: ['Work and play', 'Employee of the Week wins'], errands: ['Work and play', 'Today\'s errands'], errand_streaks: ['Work and play', 'Errand streak'], room: ['Work and play', 'Tour progress, last seen, and Out of Office days'], away: ['Work and play', 'Times you were Out of Office'], bond_holdings: ['Money', 'City bonds you hold'], rcx: ['Money', 'RCX index fund'], crew_members: ['Social', 'Your crew'], crew_invites: ['Social', 'Crew invites'], leases: ['Property', 'Buildings you lease out or rent'], item_gifts: ['Social', 'Item gifts sent today'], poker_seats: ['Work and play', 'Chips at a poker table'], poker_tables: ['Work and play', 'Poker tables you host'], tourney: ['Work and play', 'Weekend tournament entries'], casino: ['Work and play', 'Rend-Sino stats (VIP, streaks, bans)'], gambling: ['Work and play', 'Gambling totals'],
  farms: ['Farm and fishing', 'Your farm'], farm_plots: ['Farm and fishing', 'Farm plots'], fish_bag: ['Farm and fishing', 'Fish in your bag'],
  fish_records: ['Farm and fishing', 'Fishing records'], fish_trophies: ['Farm and fishing', 'Trophies'], fishdex: ['Farm and fishing', 'Fishdex entries'], fish_tourney: ['Farm and fishing', 'Tournament entries'],
  estates: ['City', 'Buildings on the map'], estates_old: ['City', 'Old lots (before the city)'], lots: ['Market', 'Share purchases (for your average price)'], freight: ['City', 'Freight trains'],
  landmark_donors: ['City', 'Landmark donations'], pets: ['Social', 'Your pet'], votes: ['City', 'Mayor votes you cast'], impeach_votes: ['City', 'Impeachment votes'], candidates: ['City', 'Times you ran for mayor'], mayors: ['City', 'Terms as mayor'],
  underground: ['Underground', 'Heat and runs'],
  holiday_doors: ['Events', 'Advent doors opened'], santa: ['Events', 'Secret Santa'], birthday_cake: ['Events', 'Birthday cake slices'], birthday_capsule: ['Events', 'Time capsule line'],
  achievements: ['You', 'Achievements'], inbox: ['You', 'Inbox messages'], activity: ['You', 'Days you played (decides who can run for mayor)'], sessions: ['You', 'Open buttons and menus (they expire)'],
  progress: ['You', 'Progress counters for achievements and hints (all servers)'], wiki_votes: ['You', 'Wiki Featured-page votes (all servers)'],
  chat_pay: ['You', 'Chat pay: the time of your last paid message and a one-way fingerprint of it, never the text']
};
const ORDER = ['You', 'Money', 'Market', 'Items', 'Work and play', 'Farm and fishing', 'City', 'Underground', 'Events', 'Other'];
const USER_COLS = ['user_id', 'owner_id', 'lender_id', 'borrower_id', 'from_id', 'to_id', 'voter_id'];

/** Every table with rows about this player in this server: [table, rows]. */
export function dataOf(db: Db, g: string, u: string): [string, number][] {
  const out: [string, number][] = [];
  for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")) {
    const cols = db.all<{ name: string }>(`PRAGMA table_info(${name})`).map((c) => c.name);
    const who = USER_COLS.filter((c) => cols.includes(c));
    if (!who.length) continue;
    const gcol = cols.includes('guild_id') ? 'guild_id' : cols.includes('owner_guild') ? 'owner_guild' : null;
    const ids = name === 'accounts' || name === 'ledger' ? [u, wallet(g, u)] : [u];   // money moves between account ids
    const whoSql = who.map((c) => `${c} IN (${ids.map(() => '?').join(', ')})`).join(' OR ');
    const n = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${name} WHERE (${whoSql})${gcol && name !== 'ledger' ? ` AND (${gcol} = ? OR ${gcol} IS NULL)` : ''}`,
      ...who.flatMap(() => ids), ...(gcol && name !== 'ledger' ? [g] : []))?.n ?? 0;
    if (n) out.push([name, n]);
  }
  return out;
}

export const mydata: Command = {
  name: 'mydata', aliases: ['data', 'whatdoyouknow', 'privacy'], description: 'Everything the bot keeps about you, and what it\'s for', system: 'general', guildOnly: true,
  run(ctx: Ctx) {
    const { guildId: g } = me(ctx);
    const u = ctx.user.id, P = ctx.config.prefix;
    const groups = new Map<string, string[]>();
    for (const [table, n] of dataOf(ctx.db, g, u)) {
      if (table === 'activity' || table === 'accounts') continue;   // shown at the top
      const [group, label] = NAMES[table] ?? ['Other', table.replace(/_/g, ' ')];
      const list = groups.get(group) ?? [];
      list.push(`${label}: ${n}`);
      groups.set(group, list);
    }
    const days = ctx.db.get<{ n: number; first: string | null; last: string | null }>('SELECT COUNT(*) AS n, MIN(day) AS first, MAX(day) AS last FROM activity WHERE guild_id = ? AND user_id = ?', g, u);
    const settings = [
      `Profile: ${ctx.db.meta(`private:${u}`) === '1' ? 'private' : 'public'} (\`${P}profile private\` / \`public\`)`,
      `Receipts by DM: ${ctx.db.meta(`receipts.off:${u}`) === '1' ? 'off' : 'on'} (\`${P}receipts\`)`,
      `Reminders by DM: ${subscriptions(ctx.db, g, u).join(', ') || 'none'} (\`${P}remind\`)`
    ];
    const blocks = ORDER.filter((x) => groups.has(x)).map((x) => `**${x}**\n${groups.get(x)!.map((l) => `- ${l}`).join('\n')}`);
    const lines = [
      `This is everything the bot keeps about you in this server, counted from its database. It's your game, kept so it can run.`, '',
      `**Your Discord ID:** ${u} · **Wallet:** ${format(balance(ctx.db, wallet(g, u)))}`,
      days?.n ? `**Days played here:** ${days.n} (first ${days.first}, last ${days.last})` : null, '',
      ...blocks.flatMap((b) => [b, '']),
      '**Your settings**', ...settings.map((s) => `- ${s}`), '',
      '**Not kept:** your messages, your email, your payment details. Nothing is sold.',
      `-# The site keeps your Varandia characters and Linked Roles access. Delete or reset: message a moderator in The Render Room. Full policy: ${SITE}/bot/privacy/`
    ].filter((x) => x !== null) as string[];
    while (lines.join('\n').length > 4000) lines.splice(lines.length - 8, 1);   // never past Discord's limit
    return { embeds: [embed('general', '📂 Your data', lines)], ephemeral: true };
  }
};
