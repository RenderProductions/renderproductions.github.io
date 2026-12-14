import { goalLine, goalProgress, pinnedGoal } from '../room/goal';
import { FALLBACK, emoji, emojiOr, type EmojiKey } from '../discord/emoji';
import { RCX, buyRcx, isRcx, rcxChange, rcxOf, rcxPrice, sellRcx } from '../market/rcx';
import { nameOf, receipt } from '../social/receipts';
import { balance, wallet } from '../core/ledger';
import { format, parseCount } from '../core/money';
import { embed } from '../discord/style';
import { houseBalance, isHouse } from './house';
import { current, load, quote } from '../market/market';
import { affordable, buy as buyShares, pendingDividends, portfolio as positions, sell as sellShares, sharesOf, tradableQuote } from '../market/trading';
import { economy } from '../config';
import { payFromReserve } from '../core/economy';
import { payOwed } from '../market/treasury';
import { companyOwed } from '../companies/dividends';
import { GameError } from '../core/errors';
import { emit } from '../core/events';
import { guildOf, me } from './shared';
import { buyShares as buyCompanyShares, change, fairValue, getCompany, holding as companyHolding, sellShares as sellCompanyShares, spark } from '../companies/companies';
import { TICKERS } from '../market/market';
import { hint } from '../core/hints';
import type { Ctx } from './types';

/** A public player company, if that's what the ticker is (house tickers win). */
function playerCompany(t: string, ctx: Ctx) {
  const id = t.trim().toUpperCase();
  if (TICKERS.includes(id)) return null;
  const c = getCompany(ctx.db, id);
  return c && c.status === 'public' ? c : null;
}
import { netWorth, savingsTotal, worthLines, type WorthLine } from '../social/worth';
import { timedUntil } from '../shop/inventory';
import type { Command, ReplyObject, SessionReply } from './types';
import * as sessions from '../core/sessions';
import { hasPerk } from '../work/career';
import { order } from './schemes';

const pct = (n: number) => `${emoji(n >= 0 ? 'up' : 'down')} ${Math.abs(n).toFixed(2)}%`;
const plain = (s: unknown) => String(s ?? '').replace(/\*\*/g, '');

export const market: Command = {
  name: 'market',
  aliases: ['stocks', 'm'],
  description: 'Stock prices, or: chart, compare, dividends, order, broker, short, cover, event',
  system: 'market',
  options: [{ name: 'action', type: 'string', description: 'Blank for prices, or e.g. "chart RRM", "order", "short BNW 10", "dividends", "event"' }],
  run(ctx) {
    const m = current(ctx.db);
    const lines = m.companies.map((c) => {
      const q = quote(m, c.id)!;
      const status = q.status !== 'ok' && q.statusText ? `\n-# ${plain(q.statusText)}` : '';
      return `**${q.id}** · ${q.name}\n${format(q.priceCents)}  ${pct(q.change)}  ${q.spark}${status}`;
    });
    return {
      embeds: [embed('market', 'The market', [
        plain(m.market.text),
        m.crashText && plain(m.crashText),
        m.boostText && plain(m.boostText),
        '',
        ...lines,
        `**${RCX.id}** · ${RCX.name}\n${format(rcxPrice(m))}  ${pct(rcxChange(m))}  -# all five in one: \`${ctx.config.prefix}buy RCX 10\``
      ], { footer: { text: 'Change is over the last 24 hours. Prices update every 5 minutes.' } })]
    };
  }
};

export const buy: Command = {
  name: 'buy',
  description: 'Buy shares in a company',
  system: 'market',
  guildOnly: true,
  options: [
    { name: 'ticker', type: 'string', description: 'Company ticker, e.g. RRM', required: true },
    { name: 'shares', type: 'string', description: 'Number of shares, or "max"', required: true }
  ],
  run(ctx, args) {
    const m = current(ctx.db);
    const { wallet, guildId } = me(ctx);
    if (isRcx(String(args.ticker ?? ''))) {   // the index fund: a slice of all five house companies
      const units = parseCount(args.shares, { all: affordable(balance(ctx.db, wallet), rcxPrice(m)) });
      const r = buyRcx(ctx.db, m, guildId, ctx.user.id, units, ctx.now);
      receipt(ctx.db, guildId, ctx.user.id, `Bought ${units} RCX`, [['Fund', RCX.name], ['Units', String(units)], ['Price per unit', format(r.price)], ['Total cost', format(r.cost), '-'], ['You now hold', `${r.held} RCX`], ['Balance', format(balance(ctx.db, wallet))]]);
      return { embeds: [embed('market', `📈 Bought ${units} RCX`, [`${units} × ${format(r.price)} = **${format(r.cost)}**`, `A fifth went to each of ${TICKERS.join(', ')}. RCX held: ${r.held}`, `Balance: ${format(balance(ctx.db, wallet))}`])] };
    }
    const pc = playerCompany(String(args.ticker ?? ''), ctx);
    if (pc) {
      const qty = parseCount(args.shares, { all: affordable(balance(ctx.db, wallet), Math.ceil(pc.price * 100 * 1.5)) });
      const r = buyCompanyShares(ctx.db, guildId, ctx.user.id, pc, qty, ctx.now);
      hint(ctx, 'buy');
      receipt(ctx.db, guildId, ctx.user.id, `Bought ${qty} ${pc.ticker}`, [['Company', `${pc.name} (${pc.ticker})`], ['Shares', String(qty)], ['Price per share', format(r.priceCents)], ['Total cost', format(r.cost), '-'], ['You now own', `${r.held} ${pc.ticker}`], ['Balance', format(balance(ctx.db, wallet))]]);
      return { embeds: [embed('market', `📈 Bought ${qty} ${pc.ticker}`, [`${qty} × ${format(r.priceCents)} = **${format(r.cost)}**`, `Shares of ${pc.ticker} held: ${r.held}`, `Balance: ${format(balance(ctx.db, wallet))}`])] };
    }
    const q = tradableQuote(m, String(args.ticker ?? ''));
    const max = affordable(balance(ctx.db, wallet), q.priceCents);
    const qty = parseCount(args.shares, { all: max, max: undefined });
    const r = buyShares(ctx.db, m, { guildId, userId: ctx.user.id, ticker: q.id, qty, now: ctx.now });
    hint(ctx, 'buy');
    receipt(ctx.db, guildId, ctx.user.id, `Bought ${r.qty} ${q.id}`, [['Company', `${q.name} (${q.id})`], ['Shares', String(r.qty)], ['Price per share', format(r.priceCents)], ['Total cost', format(r.totalCents), '-'], ['You now own', `${r.shares} ${q.id}`], ['Balance', format(r.cash)]]);
    return {
      embeds: [embed('market', `📈 Bought ${r.qty} ${q.id}`, [
        `${r.qty} × ${format(r.priceCents)} = **${format(r.totalCents)}**`,
        `Shares of ${q.id} held: ${r.shares}`,
        `Balance: ${format(r.cash)}`
      ])]
    };
  }
};

export const sell: Command = {
  name: 'sell',
  description: 'Sell shares you hold',
  system: 'market',
  guildOnly: true,
  options: [
    { name: 'ticker', type: 'string', description: 'Company ticker, e.g. RRM', required: true },
    { name: 'shares', type: 'string', description: 'Number of shares, or "all"', required: true }
  ],
  run(ctx, args) {
    const m = current(ctx.db);
    const { guildId } = me(ctx);
    if (isRcx(String(args.ticker ?? ''))) {
      const units = parseCount(args.shares, { all: rcxOf(ctx.db, guildId, ctx.user.id).units });
      const r = sellRcx(ctx.db, m, guildId, ctx.user.id, units, ctx.now);
      receipt(ctx.db, guildId, ctx.user.id, `Sold ${units} RCX`, [['Fund', RCX.name], ['Units', String(units)], ['Price per unit', format(r.price)], ['You received', format(r.proceeds), '+'], ['You still hold', `${r.held} RCX`]]);
      return { embeds: [embed('market', `📉 Sold ${units} RCX`, [`${units} × ${format(r.price)} = **${format(r.proceeds)}**`, `${r.gain >= 0 ? 'Gain' : 'Loss'}: ${format(Math.abs(r.gain))} · RCX held: ${r.held}`])] };
    }
    const pc = playerCompany(String(args.ticker ?? ''), ctx);
    if (pc) {
      const qty = parseCount(args.shares, { all: companyHolding(ctx.db, guildId, ctx.user.id, pc.ticker) });
      const r = sellCompanyShares(ctx.db, guildId, ctx.user.id, pc, qty, ctx.now);
      receipt(ctx.db, guildId, ctx.user.id, `Sold ${qty} ${pc.ticker}`, [['Company', `${pc.name} (${pc.ticker})`], ['Shares', String(qty)], ['Price per share', format(r.priceCents)], ['You received', format(r.proceeds), '+'], ['You still own', `${r.held} ${pc.ticker}`]]);
      return { embeds: [embed('market', `📉 Sold ${qty} ${pc.ticker}`, [`${qty} × ${format(r.priceCents)} = **${format(r.proceeds)}**`, `Shares of ${pc.ticker} held: ${r.held}`])] };
    }
    const q = tradableQuote(m, String(args.ticker ?? ''));
    const owned = sharesOf(ctx.db, m, guildId, ctx.user.id, q.id);
    const qty = parseCount(args.shares, { all: owned });
    const r = sellShares(ctx.db, m, { guildId, userId: ctx.user.id, ticker: q.id, qty, now: ctx.now });
    const cost = (r.sold ?? []).reduce((s, l) => s + l.qty * l.price_cents, 0);
    const gain = r.totalCents - cost;
    receipt(ctx.db, guildId, ctx.user.id, `Sold ${r.qty} ${q.id}`, [['Company', `${q.name} (${q.id})`], ['Shares', String(r.qty)], ['Price per share', format(r.priceCents)], ['You received', format(r.totalCents), '+'],
      cost > 0 && [gain >= 0 ? 'Gain' : 'Loss', format(Math.abs(gain))], ['You still own', `${r.shares} ${q.id}`], ['Balance', format(r.cash)]]);
    return {
      embeds: [embed('market', `${gain >= 0 ? '💰' : '📉'} Sold ${r.qty} ${q.id}`, [
        `${r.qty} × ${format(r.priceCents)} = **${format(r.totalCents)}**`,
        cost > 0 && `${gain >= 0 ? 'Gain' : 'Loss'} against purchase price: ${format(Math.abs(gain))}`,
        `Shares of ${q.id} held: ${r.shares}`,
        `Balance: ${format(r.cash)}`
      ])]
    };
  }
};

/** Your money in one place: cash, savings, shares and net worth. r!bal, r!balance, r!portfolio and r!pf. */
export const money: Command = {
  name: 'balance',
  aliases: ['bal', 'portfolio', 'pf', 'wallet'],
  description: 'Your Polygons, savings, shares and net worth, or another player\'s',
  system: 'wallet',
  guildOnly: true,
  options: [{ name: 'player', type: 'user', description: 'Whose to show (default: yours)' }],
  run(ctx, args) {
    const m = load(ctx.db); // balance still works while the market is offline
    if (isHouse(ctx, args.player)) return houseBalance(ctx);   // easter egg: the bot's own books
    const other = typeof args.player === 'string' && args.player !== ctx.user.id ? args.player : null;
    let guildId: string, userId: string;
    if (other) {
      guildId = guildOf(ctx); userId = other;
      if (!ctx.db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', guildId, other)) throw new GameError('player.none', `That player has no account in this server. Accounts open with ${format(economy.startingCash)} on first use.`);
    } else ({ guildId } = me(ctx), userId = ctx.user.id);
    const P = ctx.config.prefix;
    const cash = balance(ctx.db, wallet(guildId, userId));
    const saved = savingsTotal(ctx.db, guildId, userId);
    const list = m ? positions(ctx.db, m, guildId, userId) : [];
    const stocks = list.reduce((s, p) => s + p.valueCents, 0), cost = list.reduce((s, p) => s + p.costCents, 0);
    const extra = worthLines(ctx.db, m, guildId, userId);
    const plus = extra.filter((l) => l.cents > 0), minus = extra.filter((l) => l.cents < 0);
    const worth = netWorth(ctx.db, m, guildId, userId);
    const gain = (d: number) => `${emoji(d >= 0 ? 'up' : 'down')} ${format(Math.abs(d))}`;
    const icon = (k: string) => (k in FALLBACK ? emoji(k as EmojiKey) : emojiOr(k, '•'));
    const row = (l: WorthLine) => `${icon(l.emoji)} ${l.label}: **${l.cents < 0 ? '−' : ''}${format(Math.abs(l.cents))}**${l.note ? `\n-# ${l.note}` : ''}${(l.details ?? []).map((d) => `\n-# ${d}`).join('')}`;
    const holdings = list.map((p) => `-# **${p.quote.id}** · ${p.shares} × ${format(p.quote.priceCents)} = ${format(p.valueCents)}${p.costCents > 0 ? ` · ${gain(p.valueCents - p.costCents)}` : ''}`);
    const owed = minus.reduce((s, l) => s - l.cents, 0);
    const why = worth < 0 ? `In debt: ${other ? 'they owe' : 'you owe'} **${format(owed)}**, ${format(-worth)} more than everything ${other ? 'they have' : 'you have'} (${format(worth + owed)}).`
      : minus.length ? `${other ? 'They' : 'You'}'d be worth **${format(worth + owed)}** without the debts.` : null;
    const fix = minus.some((l) => l.label === 'Owed to TODD') ? `\`${P}repay\` pays TODD back` : minus.some((l) => l.label === 'Loans to repay') ? `\`${P}payback\` repays a loan, \`${P}loans\` lists them` : null;
    return {
      embeds: [embed('wallet', other ? 'Balance' : `Balance: ${ctx.user.name}`, [
        other ? `<@${other}>` : null,
        '**What you have**',
        `${emoji('polygon')} Polys: **${format(cash)}**`,
        saved > 0 ? `${emoji('savings')} Savings: **${format(saved)}**` : null,
        list.length ? `${emoji('stonks')} Shares: **${format(stocks)}**${cost > 0 ? ` · ${gain(stocks - cost)} since you bought` : ''}` : null,
        ...holdings,
        ...plus.map(row),
        ...(minus.length ? ['', '**What you owe**', ...minus.map(row)] : []),
        '',
        `${emoji('reserve')} **Net worth: ${worth < 0 ? '−' : ''}${format(Math.abs(worth))}**`,
        why ? `-# ${why}${!other && fix ? ` ${fix}.` : ''}` : null,
        !other && !list.length && !minus.length ? `-# No shares yet. See what's trading with \`${P}market\`.` : null,
        !m ? '-# The market is offline, so shares aren\'t counted right now.' : null
      ].map((l) => (other && typeof l === 'string' ? l.replace(/^\*\*What you (have|owe)\*\*$/, (_, w) => `**What they ${w}**`) : l)),
      // Read the Room: the pinned Next Goal, under the balance
      (() => { const g = pinnedGoal(ctx.db, userId); return g ? { footer: { text: `🏆 Next goal: ${goalLine(g)}${g.need ? ` (${goalProgress(g)})` : ''}` } } : {}; })())]
    };
  }
};

export const dividends: Command = {
  name: 'dividends',
  aliases: ['div', 'divs'],
  description: 'Collect what your shares have earned',
  system: 'market',
  guildOnly: true,
  run(ctx) {
    const m = current(ctx.db);
    const { wallet, guildId } = me(ctx);
    return ctx.db.tx(() => {
      const p = pendingDividends(ctx.db, m, guildId, ctx.user.id);
      // anything earned before company treasuries is owed by the Bank of Render Vision
      const legacyCents = Math.floor(p.legacy * 100 + 1e-9);
      ctx.db.run('UPDATE players SET div_pending = ? WHERE guild_id = ? AND user_id = ?', Math.max(0, p.legacy - legacyCents / 100), guildId, ctx.user.id);
      const legacy = legacyCents > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: legacyCents, reason: 'dividends', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      // the rest comes from each company's treasury, house and player alike
      const owedRows = [...Object.entries(p.owed).map(([ticker, owed]) => ({ table: 'holdings' as const, ticker, owed })), ...companyOwed(ctx.db, guildId, ctx.user.id)];
      const byCompany = payOwed(ctx.db, guildId, ctx.user.id, owedRows, ctx.now);
      const base = legacy + Object.values(byCompany).reduce((a, b) => a + b, 0);
      // the Dividend Booster's extra half comes from the Bank of Render Vision
      const boosted = timedUntil(ctx.db, guildId, ctx.user.id, 'divBoost', ctx.now) > 0;
      const bonus = boosted && base > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: Math.round(base * 0.5), reason: 'dividends.boost', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      const paid = base + bonus;
      if (paid > 0) emit('dividends.claimed', { guildId, userId: ctx.user.id, cents: paid });
      // a company whose treasury couldn't pay everything still owes the rest
      const stillOwed = owedRows.map((o) => ({ ticker: o.ticker, left: o.owed - (byCompany[o.ticker] ?? 0) / 100 })).filter((o) => o.left >= 0.01);
      const lines = m.companies.map((c) => {
        const held = sharesOf(ctx.db, m, guildId, ctx.user.id, c.id);
        const text = plain((m.divText as Record<string, string> | undefined)?.[c.id] ?? '');
        return held > 0 ? `**${c.id}** · ${held} shares${text ? ` · ${text}` : ''}` : null;
      }).filter(Boolean) as string[];
      return { embeds: [embed('market', 'Dividends', [
        paid > 0 ? `**${format(paid)}** has been collected.` : 'No dividends are due.',
        bonus > 0 ? `Dividend Booster: +${format(bonus)}.` : null,
        ...stillOwed.map((o) => `${o.ticker}'s treasury is short: **${format(Math.round(o.left * 100))}** is still owed to you.`),
        '',
        ...(lines.length ? lines : ['No shares held. Shares earn dividends from the moment they are bought.']),
        '',
        `Balance: ${format(balance(ctx.db, wallet))}`
      ], { footer: { text: 'Dividends accumulate until collected and are paid from each company\'s treasury.' } })] };
    });
  }
};

export const chart: Command = {
  name: 'chart', aliases: ['graph'],
  description: 'A price chart for a company (last 24 hours)',
  system: 'market',
  options: [{ name: 'ticker', type: 'string', description: 'Company ticker, e.g. RRM', required: true }],
  run(ctx, args) {
    const m = current(ctx.db);
    const t = String(args.ticker ?? '').trim().toUpperCase();
    const q = quote(m, t);
    if (!q) {
      // a player company: its own 24 hours, and the full chart on its page on the site
      const c = getCompany(ctx.db, t);
      if (c && c.status === 'public') {
        const h = c.history.length ? c.history : [c.price];
        const ch = change(c), fair = fairValue(ctx.db, c);
        return { embeds: [embed('market', `${c.name} (${c.ticker})`, [
          `**${format(Math.round(c.price * 100))}**  ${emoji(ch >= 0 ? 'up' : 'down')} ${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`,
          spark(h),
          `24h high **${format(Math.round(Math.max(...h) * 100))}** · low **${format(Math.round(Math.min(...h) * 100))}**`,
          `A share is really worth about **${format(Math.round(fair * 100))}**; the price drifts toward it.`,
          `-# Player company · the full chart is on its page (click the title)`
        ], { footer: { text: 'Last 24 hours' } })] };
      }
      if (c && c.status === 'private') throw new GameError('stock.private', `${c.name} (${c.ticker}) is a private company, so it has no share price yet.`);
      throw new GameError('stock.unknown', `There is no company with the ticker ${t}. Tickers: ${m.companies.map((c) => c.id).join(', ')}, or a public player company.`);
    }
    const url = (m.charts as Record<string, string> | undefined)?.[t];
    return { ...orderButton(ctx, t), embeds: [embed('market', `${q.name} (${t})`, [`**${format(q.priceCents)}**  ${pct(q.change)}`, q.spark, q.status !== 'ok' ? plain(q.statusText) : null, analystTake(ctx, t, q.priceCents)],
      url ? { image: { url }, footer: { text: 'Last 24 hours · prices update every 5 minutes' } } : { footer: { text: 'Last 24 hours' } })] };
  }
};

/** A BNW perk: what an analyst makes of the price (the stock's real worth against its price, and the mood). */
function analystTake(ctx: Ctx, t: string, priceCents: number): string | null {
  if (!ctx.guildId || !hasPerk(ctx.db, ctx.guildId, ctx.user.id, 'BNW')) return null;
  const state = (() => { try { return JSON.parse(ctx.db.meta('market.state') ?? 'null') as { co?: Record<string, { lnFair?: number; mood?: { trend?: number } }> } | null; } catch { return null; } })();
  const s = state?.co?.[t];
  if (!s || typeof s.lnFair !== 'number' || priceCents <= 0) return null;
  const r = Math.exp(s.lnFair) / (priceCents / 100), trend = s.mood?.trend ?? 0;
  const view = r > 1.2 ? 'looks like a bargain' : r < 0.8 ? 'looks overpriced' : 'is about where it should be';
  return `-# 📊 BNW analyst: ${t} ${view}${trend > 0.05 ? ', and the mood is good' : trend < -0.05 ? ', and the mood is sour' : ''}.`;
}

/** A "Set order…" button under a chart: a form for a limit or stop order on that stock. */
function orderButton(ctx: Ctx, t: string): Partial<ReplyObject> {
  if (!ctx.guildId) return {};
  const s = sessions.create(ctx.db, { kind: 'chartorder', guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { t }, ttlMs: 15 * 60_000, now: ctx.now });
  return { session: s.id, buttons: [[{ label: 'Set order…', emoji: emoji('stonks'), id: sessions.buttonId(s.id, 'open'), style: 'secondary' }]] };
}
export function onChartOrderButton(ctx: Ctx, s: sessions.Session<{ t: string }>, value: string): SessionReply {
  const t = s.state.t;
  if (value === 'open') return { modal: { id: sessions.buttonId(s.id, 'save'), title: `An order for ${t}`, fields: [
    { id: 'kind', label: 'What kind of order?', style: 'select', options: [
      { label: 'Buy when it\'s at or under a price', value: 'buy', description: 'The money is set aside until it fills' },
      { label: 'Sell when it\'s at or over a price', value: 'sell', description: 'Take profit' },
      { label: 'Sell if it falls under a price', value: 'stop', description: 'A stop: cut your losses' }] },
    { id: 'qty', label: 'How many shares?', placeholder: '10 (or "all" to sell everything)', max: 8 },
    { id: 'price', label: 'At what price?', placeholder: '150', max: 12 }] } };
  const f = ctx.form ?? {};
  const kind = f.kind === 'stop' ? 'stop' : f.kind === 'sell' ? 'sell' : 'buy';
  const line = `${kind === 'buy' ? 'buy' : 'sell'} ${t} ${String(f.qty ?? '').trim() || '1'} ${kind === 'stop' ? 'below' : 'at'} ${String(f.price ?? '').trim()}`;
  return { followUp: order.run(ctx, { action: line }) as ReplyObject };
}
