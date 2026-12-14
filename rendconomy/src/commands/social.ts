import { line } from '../discord/flavor';
import { anyItem, findItem } from '../shop/items';
import { addItem, count, takeItem } from '../shop/inventory';
import { itemE } from '../discord/icons';
import { profile } from './profile';
import { nameOf, receipt } from '../social/receipts';
import { economy } from '../config';
import { player as ensurePlayer } from '../core/economy';
import { GameError } from '../core/errors';
import { emit } from '../core/events';
import { RESERVE, balance, storeAccount, transfer, wallet } from '../core/ledger';
import { emojiOr } from '../discord/emoji';
import { format, parseAmount, polygons } from '../core/money';
import * as sessions from '../core/sessions';
import { dayKey, discordTime, nextReset } from '../core/time';
import { embed } from '../discord/style';
import { load as loadMarket } from '../market/market';
import { SAVINGS, close, collect, deposit, interestOf, list, savingsCap } from '../social/savings';
import { moodFooter } from '../core/bank';
import { netWorth } from '../social/worth';
import { awardHere } from '../achievements/achievements';
import { charges, useEffect } from '../shop/inventory';
import { hasPerk } from '../work/career';
import { addInbox } from './../social/inbox';
import { activeLoans, overdue, toddDebt } from '../loans/loans';
import { guildOf, me } from './shared';
import type { Button, Command, Ctx, ReplyObject, SessionReply } from './types';

// ---------------------------------------------------------------- gift

export const GIFT = { fee: 0.05, min: polygons(1), perDay: polygons(5000) };

/** Polygons this player has gifted since 12 AM Eastern. */
function giftedToday(ctx: Ctx, guildId: string): number {
  const since = nextReset(ctx.now) - 24 * 3600_000 - 2 * 3600_000; // generous lower bound; filtered by day below
  const rows = ctx.db.all<{ cents: number; at: number }>("SELECT cents, at FROM ledger WHERE from_id = ? AND reason = 'gift' AND at >= ?", wallet(guildId, ctx.user.id), since);
  const today = dayKey(ctx.now);
  return rows.filter((r) => dayKey(r.at) === today).reduce((s, r) => s + r.cents, 0);
}

export const gift: Command = {
  name: 'gift',
  aliases: ['send', 'tip'],
  description: 'Send Polygons (5% fee, up to ⬡5,000 a day) or an item to another player',
  system: 'social',
  guildOnly: true,
  options: [
    { name: 'player', type: 'user', description: 'Who receives it', required: true },
    { name: 'polygons', type: 'string', description: 'How much they receive, or an item (and how many): coffee 3', required: true },
    { name: 'note', type: 'string', description: 'A message to go with it' }
  ],
  run(ctx, args) {
    const { wallet: from, guildId } = me(ctx);
    const to = String(args.player ?? '');
    if (!/^\d{5,22}$/.test(to)) throw new GameError('gift.target', `Name a player, for example \`${ctx.config.prefix}gift @someone 100\`.`);
    if (to === ctx.user.id) throw new GameError('gift.self', 'You cannot send a gift to yourself.');
    if (ctx.botId && to === ctx.botId) { awardHere('tip_the_house'); throw new GameError('gift.house', `The house does not accept gifts. To give to the Bank of Render Vision, use \`${ctx.config.prefix}bank donate <amount>\`.`); }
    if (toddDebt(ctx.db, guildId, ctx.user.id) > 0) throw new GameError('gift.todd', `TODD: "Giving away MY Polygons? Pay me back first." (\`${ctx.config.prefix}repay\`)`);
    if (activeLoans(ctx.db, guildId, { borrower: ctx.user.id }, ctx.now).some((l) => overdue(l, ctx.now))) throw new GameError('gift.overdue', 'You have an overdue loan. Repay it before sending gifts.');
    // "r!gift @ana coffee 3": an item instead of Polygons (An Update Sized Update)
    const raw = String(args.polygons ?? '').trim();
    if (raw && !/^[⬡$]?[\d.,]+[kmb]?$/i.test(raw)) return giftItem(ctx, guildId, to, `${raw} ${String(args.note ?? '')}`.trim());
    const cents = parseAmount(args.polygons, { min: GIFT.min });
    const sent = giftedToday(ctx, guildId);
    if (sent + cents > GIFT.perDay) throw new GameError('gift.limit', `The daily gift limit is ${format(GIFT.perDay)}. Remaining today: ${format(Math.max(0, GIFT.perDay - sent))}.`);
    const wrapped = charges(ctx.db, guildId, ctx.user.id, 'wrap') > 0;
    const half = hasPerk(ctx.db, guildId, ctx.user.id, 'RRM');   // a Render Room perk: half the fee
    const fee = wrapped ? 0 : Math.max(1, Math.round(cents * GIFT.fee * (half ? 0.5 : 1)));
    if (balance(ctx.db, from) < cents + fee) throw new GameError('funds.short', `A gift of ${format(cents)} costs ${format(cents + fee)} including the ${GIFT.fee * 100}% fee. The balance is ${format(balance(ctx.db, from))}.`);
    const note = String(args.note ?? '').trim().slice(0, 200);
    ctx.db.tx(() => {
      ensurePlayer(ctx.db, guildId, to, economy.startingCash, ctx.now);
      transfer(ctx.db, { from, to: wallet(guildId, to), cents, reason: 'gift', guildId, actorId: ctx.user.id, now: ctx.now, note: note ? { note } : undefined });
      if (fee > 0) transfer(ctx.db, { from, to: RESERVE, cents: fee, reason: 'gift.fee', guildId, actorId: ctx.user.id, now: ctx.now });
      if (wrapped) useEffect(ctx.db, guildId, ctx.user.id, 'wrap');
    });
    emit('gift.sent', { guildId, fromId: ctx.user.id, toId: to, cents });
    receipt(ctx.db, guildId, ctx.user.id, `Gift to ${nameOf(ctx.db, to)}`, [['Sent', format(cents), '-'], ['Fee', wrapped ? 'None (Gift Wrap)' : format(fee), '-'], note ? ['Note', note] : null, ['Balance', format(balance(ctx.db, from))]]);
    receipt(ctx.db, guildId, to, `Gift from ${ctx.user.name}`, [['Received', format(cents), '+'], note ? ['Note', note] : null, ['Balance', format(balance(ctx.db, wallet(guildId, to)))]]);
    return { embeds: [embed('social', '🎁 Gift sent', [
      `<@${to}> received **${format(cents)}**. *${line(ctx.rng, 'gift')}*`,
      wrapped ? 'Gift Wrap: no fee.' : `Fee: ${format(fee)}${half ? ' (half, a Render Room perk)' : ''}`,
      note && `Note: ${note}`,
      `Balance: ${format(balance(ctx.db, from))}`
    ])], ...(note ? {} : (() => {   // no note? a button to write one, sent to their inbox
      const s = sessions.create(ctx.db, { kind: 'giftnote', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { to, cents }, ttlMs: 10 * 60_000, now: ctx.now });
      return { session: s.id, buttons: [[{ label: 'Add a note', emoji: '✉️', id: sessions.buttonId(s.id, 'open'), style: 'secondary' as const }]] };
    })()) };
  }
};

export const ITEM_GIFTS = { perDay: 10 };
/** Gifting an item: "coffee", "coffee 3", "mystery all". No fee; up to 10 item gifts a day. */
function giftItem(ctx: Ctx, guildId: string, to: string, text: string): ReplyObject {
  const m = /^(.*?)(?:\s+(\d+|all))?$/i.exec(text.trim())!;
  const id = findItem(m[1]!);
  if (!id || !anyItem(id)) throw new GameError('gift.item', `There's no item called "${m[1]}". Give Polygons with a number (\`${ctx.config.prefix}gift @player 100\`) or an item by name (\`${ctx.config.prefix}gift @player coffee 2\`).`);
  const it = anyItem(id)!, have = count(ctx.db, guildId, ctx.user.id, id);
  if (!have) throw new GameError('gift.none', `You don't have any ${it.name}.`);
  const qty = !m[2] ? 1 : /^all$/i.test(m[2]) ? have : Number(m[2]);
  if (qty < 1 || qty > have) throw new GameError('gift.short', `You have ${have} × ${it.name}.`);
  const day = dayKey(ctx.now);
  const sentToday = ctx.db.get<{ n: number }>('SELECT n FROM item_gifts WHERE guild_id = ? AND user_id = ? AND day = ?', guildId, ctx.user.id, day)?.n ?? 0;
  if (sentToday >= ITEM_GIFTS.perDay) throw new GameError('gift.limit', `That's ${ITEM_GIFTS.perDay} item gifts today. More tomorrow.`);
  ctx.db.tx(() => {
    ensurePlayer(ctx.db, guildId, to, economy.startingCash, ctx.now);
    takeItem(ctx.db, guildId, ctx.user.id, id, qty);
    addItem(ctx.db, guildId, to, id, qty);
    ctx.db.run('INSERT INTO item_gifts (guild_id, user_id, day, n) VALUES (?, ?, ?, 1) ON CONFLICT(guild_id, user_id, day) DO UPDATE SET n = n + 1', guildId, ctx.user.id, day);
  });
  emit('gift.sent', { guildId, fromId: ctx.user.id, toId: to, cents: 0 });
  addInbox(ctx.db, to, guildId, `🎁 A gift from ${ctx.user.name}`, `${qty} × ${it.name}, in your inventory.`, ctx.now);
  const s = sessions.create(ctx.db, { kind: 'giftnote', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { to, cents: 0 }, ttlMs: 10 * 60_000, now: ctx.now });
  return { embeds: [embed('social', '🎁 Gift sent', [`<@${to}> received **${qty} × ${itemE(id, it.emoji)} ${it.name}**. *${line(ctx.rng, 'gift')}*`, `-# Item gifts have no fee · ${ITEM_GIFTS.perDay - sentToday - 1} more today`])],
    session: s.id, buttons: [[{ label: 'Add a note', emoji: '✉️', id: sessions.buttonId(s.id, 'open'), style: 'secondary' }]] };
}

/** "Add a note" under a sent gift: a form, then the note goes to their inbox. */
export function onGiftNoteButton(ctx: Ctx, s: sessions.Session<{ to: string; cents: number }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'Only the sender can add a note.' };
  if (value === 'open') return { modal: { id: sessions.buttonId(s.id, 'save'), title: 'A note with your gift', fields: [{ id: 'note', label: 'Your note', style: 'paragraph', placeholder: 'Happy birthday! Don\'t spend it all on BSTG.', max: 200 }] } };
  const note = String(ctx.form?.note ?? '').replace(/<[@#&!]?[\w:]*>|@everyone|@here/gi, '').trim().slice(0, 200);
  if (!note) return { notice: 'The note was empty.' };
  sessions.end(ctx.db, s.id);
  addInbox(ctx.db, s.state.to, s.guild_id, `✉️ A note from ${ctx.user.name}`, s.state.cents ? `With the ${format(s.state.cents)} they sent you: "${note}"` : `With their gift: "${note}"`, ctx.now);
  return { update: { buttons: [] }, followUp: { content: `✉️ Your note is on its way to <@${s.state.to}>'s inbox:\n> ${note}`, ephemeral: true } };
}

// ---------------------------------------------------------------- leaderboard

type Board = 'worth' | 'cash' | 'shifts';
const BOARDS: Record<Board, { label: string; show: (v: number) => string }> = {
  worth: { label: 'Net worth', show: format },
  cash: { label: 'Polys', show: format },
  shifts: { label: 'Shifts worked', show: (v) => `${v.toLocaleString('en-US')} ${v === 1 ? 'shift' : 'shifts'}` }
};
const ALIAS: Record<string, Board> = { networth: 'worth', net: 'worth', nw: 'worth', polygons: 'cash', polys: 'cash', poly: 'cash', money: 'cash', balance: 'cash', work: 'shifts', jobs: 'shifts' };

function scores(ctx: Ctx, guildId: string, board: Board): { id: string; name: string; v: number }[] {
  const players = ctx.db.all<{ user_id: string; name: string | null }>('SELECT user_id, name FROM players WHERE guild_id = ?', guildId);
  // Marquez is on the Polygons board too: his share of every sale (the Bank of Render Vision)
  if (board === 'cash') return [...players.map((p) => ({ id: p.user_id, name: p.name ?? 'Unknown', v: balance(ctx.db, wallet(guildId, p.user_id)) })),
    ...(balance(ctx.db, storeAccount(guildId)) > 0 ? [{ id: 'marquez', name: `${emojiOr('marquez', '🏪')} Marquez's General Store`, v: balance(ctx.db, storeAccount(guildId)) }] : [])];
  if (board === 'shifts') {
    const s = new Map(ctx.db.all<{ user_id: string; n: number }>('SELECT user_id, SUM(shifts) AS n FROM careers WHERE guild_id = ? GROUP BY user_id', guildId).map((r) => [r.user_id, r.n]));
    return players.map((p) => ({ id: p.user_id, name: p.name ?? 'Unknown', v: s.get(p.user_id) ?? 0 }));
  }
  const m = loadMarket(ctx.db);
  return players.map((p) => ({ id: p.user_id, name: p.name ?? 'Unknown', v: netWorth(ctx.db, m, guildId, p.user_id) }));
}

function boardView(ctx: Ctx, guildId: string, board: Board, sessionId: string): ReplyObject {
  const b = BOARDS[board];
  const ranked = scores(ctx, guildId, board).sort((x, y) => y.v - x.v);
  const lines = ranked.slice(0, 10).map((r, i) => `\`${String(i + 1).padStart(2, ' ')}.\` ${r.id === ctx.user.id ? `**${r.name} (you)**` : r.name} · ${b.show(r.v)}`);
  // the top 8 sit beside a Profile button each (a card holds 40 parts); 9 and 10 are plain lines under them
  const top = ranked.slice(0, 8);
  const mine = ranked.findIndex((r) => r.id === ctx.user.id);
  const buttons: Button[][] = [(Object.keys(BOARDS) as Board[]).map((k) => ({ label: BOARDS[k].label, id: sessions.buttonId(sessionId, k), style: k === board ? 'primary' : 'secondary' }))];
  return {
    card: true,
    embeds: [embed('social', `Leaderboard: ${b.label}`, [
      lines.length ? null : 'No players yet.'
    ])],
    list: [...top.map((r, i) => (/^\d+$/.test(r.id) ? { text: lines[i]!, button: { label: 'Profile', id: sessions.buttonId(sessionId, `who:${r.id}`), style: 'secondary' as const } } : { text: lines[i]! })),
      ...lines.slice(8).map((text) => ({ text })),
      ...(mine >= 10 ? [{ text: `-# Your position: #${mine + 1} of ${ranked.length} · ${b.show(ranked[mine]!.v)}` }] : [])],
    buttons, session: sessionId
  };
}

export const leaderboard: Command = {
  name: 'leaderboard',
  aliases: ['lb', 'top', 'rich'],
  description: 'The top 10 in this server: net worth, Polygons or shifts',
  system: 'social',
  guildOnly: true,
  options: [{ name: 'board', type: 'string', description: 'worth, polys or shifts' }],
  run(ctx, args) {
    const guildId = guildOf(ctx);
    me(ctx);
    const raw = String(args.board ?? 'worth').trim().toLowerCase();
    const board = (ALIAS[raw] ?? raw) as Board;
    if (!BOARDS[board]) throw new GameError('lb.board', 'Choose a board: worth, polys or shifts.');
    const s = sessions.create(ctx.db, { kind: 'leaderboard', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
    return boardView(ctx, guildId, board, s.id);
  }
};

export function onLeaderboardButton(ctx: Ctx, s: sessions.Session, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Use \`${ctx.config.prefix}leaderboard\` to open your own.` };
  if (value.startsWith('who:')) return { followUp: { ...(profile.run(ctx, { action: `<@${value.slice(4)}>` }) as ReplyObject), ephemeral: true } };   // a peek at their profile, just for you
  if (!(value in BOARDS)) return {};
  const { session: _s, ...view } = boardView(ctx, s.guild_id!, value as Board, s.id);
  return { update: view };
}

// ---------------------------------------------------------------- savings

export const savings: Command = {
  name: 'savings',
  aliases: ['save', 'piggybank'],
  description: 'Lock Polygons away for 3, 7 or 14 days and get them back with interest',
  system: 'social',
  guildOnly: true,
  options: [{ name: 'action', type: 'string', description: '"deposit <amount> <3|7|14>" or "withdraw <#>"' }],
  run(ctx, args) {
    const { wallet: w, guildId } = me(ctx);
    const paid = collect(ctx.db, guildId, ctx.user.id, ctx.now);
    const [verb, a, b] = String(args.action ?? '').trim().toLowerCase().split(/\s+/);
    const head: string[] = paid.map((r) => `A ${r.account.days}-day account has matured: ${format(r.account.amount)} returned with ${format(r.interest)} interest.`);

    if (verb === 'deposit' || verb === 'd') {
      const cents = parseAmount(a, { all: balance(ctx.db, w), min: SAVINGS.min });
      const days = Number(b);
      const acct = deposit(ctx.db, guildId, ctx.user.id, cents, days, ctx.now);
      head.push(`Deposited **${format(cents)}** for ${days} days at ${acct.rate_bp / 100}%. It returns **${format(cents + interestOf(acct))}** ${discordTime(acct.ends_at)}.`);
    } else if (verb === 'withdraw' || verb === 'w') {
      const acct = list(ctx.db, guildId, ctx.user.id).find((x) => x.id === Number(String(a ?? '').replace('#', '')));
      if (!acct) throw new GameError('savings.none', 'No savings account has that number. Use the numbers shown in the list.');
      const r = close(ctx.db, acct, ctx.now);
      head.push(r.early ? `Account #${acct.id} closed early. ${format(acct.amount)} returned, without interest.` : `Account #${acct.id} matured: ${format(acct.amount)} returned with ${format(r.interest)} interest.`);
    } else if (verb) {
      throw new GameError('savings.action', `Use \`${ctx.config.prefix}savings deposit <amount> <3|7|14>\` or \`${ctx.config.prefix}savings withdraw <#>\`.`);
    }

    const accts = list(ctx.db, guildId, ctx.user.id);
    const plans = Object.entries(SAVINGS.plans).map(([d, bp]) => `${d} days: ${bp / 100}%`).join(' · ');
    return { embeds: [embed('social', 'Savings', [
      ...head, head.length ? '' : null,
      ...(accts.length ? accts.map((x) => `**#${x.id}** · ${format(x.amount)} for ${x.days} days at ${x.rate_bp / 100}% · returns ${format(x.amount + interestOf(x))} ${discordTime(x.ends_at)}`) : ['No savings accounts open.']),
      '',
      `Plans: ${plans}`,
      `-# You can save up to ${format(savingsCap(ctx.db, guildId, ctx.user.id, ctx.now))} at your standing. Money above ${format(SAVINGS.fullRateUpTo)} in one account earns half the rate.`,
      `Polys: ${format(balance(ctx.db, w))}`,
      ((f) => f ? `-# ${f}` : null)(moodFooter(ctx.db, ctx.now, 'savings'))
    ], { footer: { text: `${ctx.config.prefix}savings deposit <amount> <days> · ${ctx.config.prefix}savings withdraw <#> closes early, without interest` } })] };
  }
};
