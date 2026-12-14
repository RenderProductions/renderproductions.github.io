import { nameOf, receipt, type ReceiptLine } from '../social/receipts';
import { awardHere } from '../achievements/achievements';
import { GameError } from '../core/errors';
import { balance } from '../core/ledger';
import { format, parseAmount } from '../core/money';
import * as sessions from '../core/sessions';
import { discordTime } from '../core/time';
import { embed } from '../discord/style';
import { LOANS, activeLoans, bailout as toddBailout, between, createLoan, forgive as forgiveLoan, overdue, payLoan, repayTodd, toddDebt } from '../loans/loans';
import { load as loadMarket } from '../market/market';
import { netWorth } from '../social/worth';
import { player as ensurePlayer } from '../core/economy';
import { economy } from '../config';
import { me } from './shared';
import { collect as collectLoan, collectTerms, collectableAt } from '../loans/collect';
import { emojiOr } from '../discord/emoji';
import { moodFooter } from '../core/bank';
import type { Command, Ctx, SessionReply } from './types';

const userArg = (v: unknown, what = 'a player'): string => {
  const id = String(v ?? '');
  if (!/^\d{5,22}$/.test(id)) throw new GameError('loan.target', `Name ${what}, for example @someone.`);
  return id;
};

export const bailout: Command = {
  name: 'bailout', aliases: ['todd'], description: "Borrow ⬡500 from TODD when you're broke (you owe ⬡600)", system: 'social', guildOnly: true,
  run(ctx) {
    const { guildId, wallet } = me(ctx);
    const paid = toddBailout(ctx.db, guildId, ctx.user.id, netWorth(ctx.db, loadMarket(ctx.db), guildId, ctx.user.id), ctx.now);
    return { embeds: [embed('social', 'TODD Loans', [
      `TODD: "OH?! BROKE?? DON'T worry, TODD's GOT you!!!"`,
      `**+${format(paid)}**. You now owe TODD **${format(toddDebt(ctx.db, guildId, ctx.user.id))}**.`,
      `Repay with \`${ctx.config.prefix}repay <amount>\`. No gambling or gifts until TODD is repaid.`,
      `Balance: ${format(balance(ctx.db, wallet))}`,
      ((f) => f ? `-# ${f}` : null)(moodFooter(ctx.db, ctx.now, 'todd'))
    ])] };
  }
};

export const repay: Command = {
  name: 'repay', aliases: ['payoff'], description: 'Pay TODD back', system: 'social', guildOnly: true,
  options: [{ name: 'polygons', type: 'string', description: 'How much, or "all"', required: true }],
  run(ctx, args) {
    const { guildId, wallet } = me(ctx);
    const debt = toddDebt(ctx.db, guildId, ctx.user.id);
    const cents = parseAmount(args.polygons, { all: Math.min(debt, balance(ctx.db, wallet)) });
    const r = repayTodd(ctx.db, guildId, ctx.user.id, cents, ctx.now);
    receipt(ctx.db, guildId, ctx.user.id, 'Payment to TODD', [['Paid', format(r.paid), '-'], ['Still owed', r.left ? format(r.left) : 'Nothing'], ['Balance', format(balance(ctx.db, wallet))]]);
    if (r.left === 0) awardHere('debt_free');
    return { embeds: [embed('social', 'TODD Loans', [
      `Repaid ${format(r.paid)}.`,
      r.left ? `Still owed to TODD: **${format(r.left)}**.` : 'TODD: "PAID IN FULL?! ...I\'ll allow it." You owe TODD nothing.',
      `Balance: ${format(balance(ctx.db, wallet))}`
    ])] };
  }
};

interface LoanRequest { borrowerId: string; borrowerName: string; lenderId: string; cents: number; rate: number }

export const loan: Command = {
  name: 'loan', aliases: ['borrow'], description: 'Ask another player for a loan (they accept or decline)', system: 'social', guildOnly: true,
  options: [
    { name: 'lender', type: 'user', description: 'Who you are asking', required: true },
    { name: 'polygons', type: 'string', description: 'How much', required: true },
    { name: 'rate', type: 'string', description: `Interest per day, 0 to ${LOANS.maxRate}% (default 5)` }
  ],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const lender = userArg(args.lender, 'a lender');
    if (lender === ctx.user.id) throw new GameError('loan.self', 'You cannot borrow from yourself.');
    // the bot can't press Accept, and nobody's money would back the loan: an instant no
    if (ctx.botId && lender === ctx.botId) throw new GameError('loan.house', `The house doesn't lend. If you're broke, TODD runs bailouts: \`${ctx.config.prefix}bailout\`. Otherwise, ask a player.`);
    const cents = parseAmount(args.polygons);
    const rate = args.rate === undefined || args.rate === '' ? 5 : Number(String(args.rate).replace('%', ''));
    if (!Number.isFinite(rate) || rate < 0 || rate > LOANS.maxRate) throw new GameError('loan.rate', `The rate must be between 0 and ${LOANS.maxRate}% a day.`);
    if (between(ctx.db, guildId, lender, ctx.user.id, ctx.now)) throw new GameError('loan.exists', 'There is already an active loan between you two.');
    const s = sessions.create<LoanRequest>(ctx.db, { kind: 'loan', guildId, channelId: ctx.channelId, userId: lender,
      state: { borrowerId: ctx.user.id, borrowerName: ctx.user.name, lenderId: lender, cents, rate }, ttlMs: LOANS.requestMs, now: ctx.now });
    const due = ctx.now + LOANS.termMs;
    const owedAtDue = Math.round(cents * Math.pow(1 + rate / 100, 7));
    return {
      content: `<@${lender}>`,
      embeds: [embed('social', 'Loan request', [
        `<@${ctx.user.id}> asks to borrow **${format(cents)}** at **${rate}%** a day.`,
        `If it runs the full week, ${format(owedAtDue)} is owed, due ${discordTime(due)}.`,
        `After that, half of the borrower's earnings go to the lender until it is repaid.`
      ], { footer: { text: 'The request expires in 10 minutes.' } })],
      buttons: [[{ label: 'Accept', id: sessions.buttonId(s.id, 'yes'), style: 'success' }, { label: 'Decline', id: sessions.buttonId(s.id, 'no'), style: 'danger' }]],
      session: s.id
    };
  }
};

export function onLoanButton(ctx: Ctx, s: sessions.Session<LoanRequest>, value: string): SessionReply {
  const st = s.state;
  if (ctx.user.id !== st.lenderId) return { notice: 'Only the player asked can answer this request.' };
  if (!sessions.end(ctx.db, s.id)) return { update: { buttons: [] } };
  if (value !== 'yes') return { update: { embeds: [embed('social', 'Loan declined', [`<@${st.lenderId}> declined the request from <@${st.borrowerId}>.`])], buttons: [], content: '' } };
  const g = s.guild_id!;
  ensurePlayer(ctx.db, g, st.lenderId, economy.startingCash, ctx.now);
  const l = createLoan(ctx.db, g, st.lenderId, st.borrowerId, st.cents, st.rate, ctx.now);
  if (st.rate >= LOANS.maxRate) awardHere('loan_shark', st.lenderId);
  const terms = (sign: '+' | '-'): ReceiptLine[] => [['Amount', format(st.cents), sign], ['Interest', `${st.rate}% a day`], ['Due', new Date(l.due_at).toUTCString().replace(' GMT', ' UTC')]];
  receipt(ctx.db, g, st.borrowerId, `Loan received from ${nameOf(ctx.db, st.lenderId)}`, [...terms('+'), ['Repay with', `${ctx.config.prefix}payback`]]);
  receipt(ctx.db, g, st.lenderId, `Loan given to ${st.borrowerName}`, terms('-'));
  return { update: { content: '', embeds: [embed('social', 'Loan issued', [
    `<@${st.lenderId}> lent <@${st.borrowerId}> **${format(st.cents)}** at ${st.rate}% a day.`,
    `Due ${discordTime(l.due_at)}. Repay with \`${ctx.config.prefix}payback @lender <amount>\`.`
  ])], buttons: [] } };
}

export const loans: Command = {
  name: 'loans', aliases: ['debts'], description: 'Your loans, or: pay, forgive, collect', system: 'social', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank to see them, or "pay <amount>", "forgive @player", "collect @player"' }],
  run(ctx) {
    const { guildId } = me(ctx);
    const owe = activeLoans(ctx.db, guildId, { borrower: ctx.user.id }, ctx.now);
    const lent = activeLoans(ctx.db, guildId, { lender: ctx.user.id }, ctx.now);
    const todd = toddDebt(ctx.db, guildId, ctx.user.id);
    const line = (l: typeof owe[number], who: string) => `${who} · **${format(l.owed)}** at ${l.rate}% · ${overdue(l, ctx.now) ? '**overdue**' : `due ${discordTime(l.due_at)}`}`;
    return { embeds: [embed('social', 'Loans', [
      todd ? `Owed to TODD: **${format(todd)}**` : null,
      '**You owe**', ...(owe.length ? owe.map((l) => line(l, `<@${l.lender_id}>`)) : ['Nothing.']),
      '', '**You are owed**', ...(lent.length ? lent.map((l) => line(l, `<@${l.borrower_id}>`)) : ['Nothing.'])
    ])] };
  }
};

export const payback: Command = {
  name: 'payback', description: 'Repay a loan from another player', system: 'social', guildOnly: true,
  options: [{ name: 'lender', type: 'user', description: 'Who you owe', required: true }, { name: 'polygons', type: 'string', description: 'How much, or "all"', required: true }],
  run(ctx, args) {
    const { guildId, wallet } = me(ctx);
    const lender = userArg(args.lender, 'the lender');
    const l = activeLoans(ctx.db, guildId, { borrower: ctx.user.id, lender }, ctx.now)[0];
    if (!l) throw new GameError('loan.none', 'You have no active loan from that player.');
    const cents = parseAmount(args.polygons, { all: Math.min(l.owed, balance(ctx.db, wallet)) });
    const paid = payLoan(ctx.db, l, cents, ctx.now);
    const left = l.owed - paid;
    const owed: ReceiptLine = ['Still owed', left > 0 ? format(left) : 'Nothing: repaid in full'];
    receipt(ctx.db, guildId, ctx.user.id, `Loan payment to ${nameOf(ctx.db, lender)}`, [['Paid', format(paid), '-'], owed, ['Balance', format(balance(ctx.db, wallet))]]);
    receipt(ctx.db, guildId, lender, `Loan payment from ${ctx.user.name}`, [['Paid to you', format(paid), '+'], owed]);
    return { embeds: [embed('social', 'Loan repayment', [`Paid <@${lender}> ${format(paid)}.`, left > 0 ? `Still owed: **${format(left)}**.` : 'The loan is repaid in full.', `Balance: ${format(balance(ctx.db, wallet))}`])] };
  }
};

export const forgive: Command = {
  name: 'forgive', description: 'Cancel what a borrower owes you', system: 'social', guildOnly: true,
  options: [{ name: 'borrower', type: 'user', description: 'Who owes you', required: true }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const borrower = userArg(args.borrower, 'the borrower');
    const l = activeLoans(ctx.db, guildId, { borrower, lender: ctx.user.id }, ctx.now)[0];
    if (!l) throw new GameError('loan.none', 'That player has no active loan from you.');
    forgiveLoan(ctx.db, l, ctx.now);
    receipt(ctx.db, guildId, ctx.user.id, `You forgave ${nameOf(ctx.db, borrower)}'s loan`, [['Forgiven', format(l.owed)]]);
    receipt(ctx.db, guildId, borrower, `${ctx.user.name} forgave your loan`, [['Forgiven', format(l.owed)], ['You owe them', 'Nothing']]);
    awardHere('merciful');
    return { embeds: [embed('social', 'Loan forgiven', [`<@${borrower}> no longer owes you ${format(l.owed)}.`])] };
  }
};

// Collections (NachoBellGrande1065's idea): three days after an overdue loan's due date, the lender takes it from
// what the borrower owns.
export const collect: Command = {
  name: 'collect', aliases: ['seize', 'repo'], description: 'Make an overdue borrower pay from what they own (3 days after the due date)', system: 'social', guildOnly: true,
  options: [{ name: 'borrower', type: 'user', description: 'Who owes you', required: true }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const borrower = userArg(args.borrower, 'the borrower');
    const l = activeLoans(ctx.db, guildId, { borrower, lender: ctx.user.id }, ctx.now)[0];
    if (!l) throw new GameError('loan.none', 'That player has no active loan from you.');
    if (!overdue(l, ctx.now)) throw new GameError('collect.early', `Their loan isn't due until ${discordTime(l.due_at)}. If they don't pay by then, you can collect ${discordTime(collectableAt(ctx.db, l, ctx.now))}.`);
    if (ctx.now < collectableAt(ctx.db, l, ctx.now)) throw new GameError('collect.grace', `Their loan is overdue, and half of what they earn already goes to you. They get until ${discordTime(collectableAt(ctx.db, l, ctx.now))} to pay before you can collect.`);
    const m = loadMarket(ctx.db);
    const r = collectLoan(ctx.db, m, l, ctx.now);
    if (r.toLender <= 0) return { embeds: [embed('social', `${emojiOr('todd', '🖥️')} Nothing to collect`, [`TODD went through everything <@${borrower}> owns that he's allowed to take. There's nothing there. They still owe you **${format(l.owed)}**, and half of anything they earn still goes to you.`])] };
    receipt(ctx.db, guildId, ctx.user.id, `Collected from ${nameOf(ctx.db, borrower)}`, [['Paid to you', format(r.toLender), '+'], ['Still owed', r.left > 0 ? format(r.left) : 'Nothing: paid in full']]);
    receipt(ctx.db, guildId, borrower, `${ctx.user.name} collected on your overdue loan`, [['To them', format(r.toLender), '-'], ['Collection fee', format(r.fee), '-'], ['Taken', r.took.join(', ').slice(0, 1000) || 'Polys'], ['Still owed', r.left > 0 ? format(r.left) : 'Nothing']]);
    awardHere('repo_man');
    return { embeds: [embed('social', `${emojiOr('todd', '🖥️')} Collected`, [
      `TODD shows up at <@${borrower}>'s door with a clipboard. He takes **${r.took.join(', ')}**.`,
      `You get **${format(r.toLender)}**. The city keeps a ${Math.round(collectTerms(ctx.db, guildId, ctx.now).fee * 100)}% collection fee (**${format(r.fee)}**).`,
      r.left > 0 ? `They still owe you **${format(r.left)}**. Buildings, companies and collectibles are off-limits, so that's all there was. Half of whatever they earn still goes to you.` : 'The loan is **paid in full**.'
    ])] };
  }
};
