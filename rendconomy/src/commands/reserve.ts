import { awardHere, bump } from '../achievements/achievements';
import { GameError } from '../core/errors';
import { BANK } from '../core/economy';
import { MOODS, bankState, debts, moodEffects } from '../core/bank';
import { RESERVE, balance, transfer } from '../core/ledger';
import { format, parseAmount, polygons } from '../core/money';
import { embed } from '../discord/style';
import { activeLoans, overdue, toddDebt } from '../loans/loans';
import { me } from './shared';
import type { Command, Ctx } from './types';

export const DONATE = { min: polygons(10), patron: 1_000, pillar: 25_000 };

/** The biggest givers to the Reserve, across every server. */
function patrons(ctx: Ctx, n = 5): { user: string; cents: number }[] {
  return ctx.db.all<{ user: string; cents: number }>(
    "SELECT actor_id AS user, SUM(cents) AS cents FROM ledger WHERE reason = 'reserve.donate' AND to_id = ? GROUP BY actor_id ORDER BY cents DESC LIMIT ?", RESERVE, n);
}

function thanks(ctx: Ctx, cents: number): string {
  const p = cents / 100;
  if (p >= 10_000) return ctx.rng.pick(['TODD stares at the number for a long time. "...Okay. Okay. Respect."', 'Somewhere, TODD stands up and slow-claps. Alone. In the dark.', 'A slip of paper comes back out of the deposit slot. It says **NOTED.** and nothing else. — W.']);
  if (p >= 1_000) return ctx.rng.pick(['TODD: "Huh. You\'re not as bad as I thought."', 'Marquez takes off his hat for a moment. "That\'s good of you, friend."']);
  return ctx.rng.pick(['Marquez nods. "Every little bit, friend."', 'Marquez drops it in the jar by the register. "Much obliged, friend."', '"Thank you kindly," Marquez says.']);
}

function donate(ctx: Ctx, amount: string) {
  const { wallet, guildId } = me(ctx);
  const P = ctx.config.prefix;
  if (toddDebt(ctx.db, guildId, ctx.user.id) > 0) throw new GameError('donate.todd', `TODD: "Donating MY Polygons back to the house? Pay ME first." (\`${P}repay\`)`);
  if (activeLoans(ctx.db, guildId, { borrower: ctx.user.id }, ctx.now).some((l) => overdue(l, ctx.now))) throw new GameError('donate.overdue', 'You have an overdue loan. Repay it before donating.');
  const have = balance(ctx.db, wallet);
  const cents = parseAmount(amount, { all: have, min: DONATE.min });
  if (cents > have) throw new GameError('donate.funds', `You have ${format(have)}.`);
  transfer(ctx.db, { from: wallet, to: RESERVE, cents, reason: 'reserve.donate', guildId, actorId: ctx.user.id, now: ctx.now });
  const total = bump(ctx.db, ctx.user.id, 'reserve_donated', Math.floor(cents / 100));
  if (total >= DONATE.patron) awardHere('patron');
  if (total >= DONATE.pillar) awardHere('pillar_of_the_economy');
  const left = balance(ctx.db, RESERVE);
  return {
    embeds: [embed('reserve', 'Donation received', [
      `You gave **${format(cents)}** to the Bank of Render Vision.`,
      `*${thanks(ctx, cents)}*`,
      '',
      `The Bank now holds **${format(left)}**.`,
      `-# You've given ${format(polygons(total))} in all · Your balance: ${format(balance(ctx.db, wallet))}`
    ])]
  };
}

// The owner is never seen. Now and then a notice is pinned to the vault door.
const NOTICES = ['EVERY POLYGON COUNTS. I COUNT THEM.', 'NO LOITERING IN THE VAULT.', 'THE HAT STAYS ON.', 'DEPOSITS WELCOME. WITHDRAWALS... WE\'LL SEE.',
  'WHAT A WONDERFUL DAY TO BE SOLVENT.', 'THE BANK NEVER SLEEPS. NEITHER DO I.', 'IF YOU CAN READ THIS, YOU ARE STANDING TOO CLOSE.', 'TEN PERCENT. ALWAYS TEN PERCENT.'];

export const reserve: Command = {
  name: 'bank', aliases: ['reserve', 'vault', 'bankofrendervision', 'borv'],
  description: 'The Bank of Render Vision: every Polygon earned passes through it. "donate <amount>" to give to it',
  system: 'reserve',
  options: [{ name: 'action', type: 'string', description: '"donate <amount>" to give Polygons to the Bank' }],
  run(ctx, args) {
    const action = String(args.action ?? '').trim();
    const m = /^(?:donate|give|fund|tip)\s+(.+)$/i.exec(action);
    if (m) return donate(ctx, m[1]!);
    if (/^(donate|give|fund|tip)$/i.test(action)) throw new GameError('donate.amount', `How much? \`${ctx.config.prefix}bank donate 500\``);
    const left = balance(ctx.db, RESERVE);
    const top = patrons(ctx);
    const st = bankState(ctx.db, ctx.now), owed = debts(ctx.db, ctx.now);
    const order = ['flush', 'steady', 'tight', 'crisis'] as const, next = order[Math.min(3, order.indexOf(st.mood) + 1)]!;
    const P = ctx.config.prefix;
    const site = BANK.site.map(([upTo, rate]) => `${Math.round(rate * 100)}%${Number.isFinite(upTo) ? ` to ${format(upTo).replace(/\.00$/, '')}` : ' above that'}`).join(', ');
    return {
      embeds: [embed('reserve', '🏦 The Bank of Render Vision', [
        `**${format(left)}** in the vault`,
        `${st.info.emoji} **${st.info.name}**: ${st.info.line}`,
        `-# The vault holds ${Math.round(st.share * 100)}% of all the money (the rest is in wallets and savings).${st.mood === 'crisis' ? '' : ` Below ${Math.round(MOODS[st.mood].min * 100)}% it turns ${MOODS[next].name}.`}`,
        '', '**What the mood is changing**', ...((fx) => fx.length ? fx.map((x) => `▫️ ${x}`) : ['▫️ Nothing right now: pay, Marquez\'s prices, savings and TODD are all at their usual levels.'])(moodEffects(st.info)), '',
        `📈 **The Bank's rate:** ${(st.info.rate * 100).toFixed(1).replace(/\.0$/, '')}% a day on company loans · TODD charges ${Math.round(st.info.todd * 100)}%`,
        ...(owed.length ? ['', '**Companies in debt to the Bank**', ...owed.slice(0, 5).map((d) => `▫️ **${d.ticker}** owes ${format(d.owed)}`), '-# Half of a company\'s revenue goes to its debt until it\'s paid.'] : []),
        '',
        `Every Polygon anyone earns passes through here first, and the Bank keeps **${Math.round(BANK.slice * 100)}%**. Marquez banks here too: the Bank gets ${Math.round((1 - BANK.marquez) * 100)}% of every sale at his shop.`,
        `On cash-outs from the site's games (File Tycoon, Iso-Chess), the slice grows the more you cash out in a day: ${site}.`,
        '-# Selling things back, loans, interest and dividends aren\'t touched. Neither is anything from the Underground.',
        top.length ? '' : null,
        top.length ? '**Patrons of the Bank**' : null,
        ...top.map((t, i) => `${['🥇', '🥈', '🥉'][i] ?? '▫️'} <@${t.user}> · ${format(t.cents)}`),
        '',
        `📝 *A notice on the vault door:* **${ctx.rng.pick(NOTICES)}** — W.`,
        `-# Donate: \`${P}bank donate <amount>\` · Lock Polygons away for interest: \`${P}savings\``
      ])]
    };
  }
};
