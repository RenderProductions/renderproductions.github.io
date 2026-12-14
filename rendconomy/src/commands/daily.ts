import { BIRTHDAY, isBash } from '../birthday/birthday';
import { petBuff } from '../social/pets';
import { line } from '../discord/flavor';
import { economy } from '../config';
import { GameError } from '../core/errors';
import { payFromReserve } from '../core/economy';
import { emit } from '../core/events';
import { balance } from '../core/ledger';
import { format } from '../core/money';
import { checkDaily, dayKey, discordTime, restFreeFrom } from '../core/time';
import { embed } from '../discord/style';
import { addItem, useEffect } from '../shop/inventory';
import { ITEMS } from '../shop/items';
import { me } from './shared';
import { hint } from '../core/hints';
import type { Command } from './types';
import { decreeOn } from '../city/state';
import { standingOf } from '../room/standing';
import { addVoucher, DAILY_CHOICE } from '../room/voucher';

/** Daily streaks (An Update Sized Update): +5% a day in a row, up to +50%, and a gift at milestones. */
export const STREAK = { perDay: 0.05, max: 0.5, gifts: { 7: ['mystery', 1], 14: ['coffee', 3], 30: ['title', 1] } as Record<number, [string, number]>, every: 30, everyGift: ['mystery', 3] as [string, number] };
export function streakGift(streak: number): [string, number] | null {
  return STREAK.gifts[streak] ?? (streak > 30 && streak % STREAK.every === 0 ? STREAK.everyGift : null);
}
const nextGift = (streak: number): [number, [string, number]] => {
  for (let d = streak + 1; d < streak + 400; d++) { const g = streakGift(d); if (g) return [d, g]; }
  return [streak + STREAK.every, STREAK.everyGift];
};

export const daily: Command = {
  name: 'daily', aliases: ['d'],
  description: 'Collect your daily allowance (resets at 12 AM Eastern)',
  system: 'wallet',
  guildOnly: true,
  options: [{ name: 'take', type: 'string', description: 'cash (default), voucher (20% more at Marquez\'s) or bundle (Lures and seeds)' }],
  run(ctx, args) {
    const want = String(args?.take ?? '').trim().toLowerCase();
    const take = /^(v|voucher|vouchers|marquez|credit)$/.test(want) ? 'voucher' : /^(b|bundle|bait|seeds|kit)$/.test(want) ? 'bundle' : 'cash';
    if (want && take === 'cash' && !/^(c|cash|money|polygons)$/.test(want)) throw new GameError('daily.take', `Take your daily as \`cash\`, a \`voucher\` (20% more, spent at Marquez's) or a \`bundle\` (Lures and seeds): \`${ctx.config.prefix}daily voucher\`.`);
    return ctx.db.tx(() => {
      const { player, wallet, guildId } = me(ctx);
      const restKey = `rest:${guildId}:${ctx.user.id}`;   // Read the Room: one rest day a week keeps the streak
      const lastRest = ctx.db.meta(restKey) ?? null;
      const check = checkDaily(player.daily_day, player.daily_streak, ctx.now, lastRest);
      if (!check.ready) {
        throw new GameError('daily.claimed', `Today's allowance has already been collected. The next is available ${discordTime(check.resetsAt)}.`);
      }
      // Marks today as claimed only if it isn't already, so a double click can't claim twice
      const today = dayKey(ctx.now);
      const r = ctx.db.run(
        'UPDATE players SET daily_day = ?, daily_streak = ? WHERE guild_id = ? AND user_id = ? AND (daily_day IS NULL OR daily_day <> ?)',
        today, check.streak, guildId, ctx.user.id, today
      );
      if (r.changes !== 1) throw new GameError('daily.claimed', "Today's allowance has already been collected.");
      if (check.rested) ctx.db.setMeta(restKey, check.rested);

      const twice = useEffect(ctx.db, guildId, ctx.user.id, 'dailyDouble') || decreeOn(ctx.db, guildId, 'doubledaily', ctx.now); // TODD's Floppy Disk, or the mayor's decree
      // Read the Room: the daily grows with standing, and can be taken as a Marquez voucher or a bundle instead of cash
      const tier = standingOf(ctx.db, guildId, ctx.user.id, ctx.now);
      const base = tier.daily;
      let paid = 0, taken = '';
      if (take === 'voucher') {
        const v = Math.round(base * (twice ? 2 : 1) * DAILY_CHOICE.voucher);
        addVoucher(ctx.db, guildId, ctx.user.id, v);
        taken = `🏷️ **A ${format(v)} Marquez voucher** is yours instead of cash. It comes off your next purchases at his counter.`;
      } else if (take === 'bundle') {
        const lures = tier.n * (twice ? 2 : 1), seeds = DAILY_CHOICE.seedsPerTier * tier.n * (twice ? 2 : 1);
        addItem(ctx.db, guildId, ctx.user.id, 'lure', lures);
        addItem(ctx.db, guildId, ctx.user.id, `seed_${DAILY_CHOICE.seed}`, seeds);
        taken = `🎣 **A bundle instead of cash:** ${lures} × ${ITEMS.lure?.name ?? 'Lure'} and ${seeds} × ${ITEMS[`seed_${DAILY_CHOICE.seed}`]?.name ?? 'seeds'}, in your inventory.`;
      } else {
        paid = payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: base * (twice ? 2 : 1), reason: 'daily', guildId, actorId: ctx.user.id, now: ctx.now });
      }
      // the streak: a bonus on top, and a gift on milestone days
      const pct = Math.min(STREAK.max, Math.max(0, check.streak - 1) * STREAK.perDay);
      const bonus = pct > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: Math.round(base * pct), reason: 'daily.streak', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      const petX = petBuff(ctx.db, guildId, ctx.user.id, 'daily', ctx.now);   // Loose Ends: a pet
      const petPaid = petX > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: Math.round(base * petX), reason: 'pet.daily', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      const gift = streakGift(check.streak);
      if (gift) addItem(ctx.db, guildId, ctx.user.id, gift[0], gift[1]);
      const [nextDay, nextG] = nextGift(check.streak);
      const bday = isBash(ctx.now) ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: BIRTHDAY.bashDaily, reason: 'birthday.daily', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      emit('daily.claimed', { guildId, userId: ctx.user.id, streak: check.streak, cents: paid });
      hint(ctx, 'daily');
      return {
        embeds: [embed('wallet', '🌅 Daily allowance', [
          taken ? `*${line(ctx.rng, 'dailyHello')}* ${taken}` : `*${line(ctx.rng, 'dailyHello')}* **${format(paid)}** has been deposited.`,
          twice && 'DAILY_X2.BAT: this allowance is doubled.',
          petPaid > 0 && `🐾 Your pet: **+${format(petPaid)}**.`,
          bday > 0 && `🎉 Birthday Bash: **+${format(bday)}** birthday bonus.`,
          !taken && paid < base * (twice ? 2 : 1) && `-# ${format(base * (twice ? 2 : 1) - paid)} went to the Bank of Render Vision.`,
          tier.n > 1 && `-# Your standing is **${tier.name}** (${tier.n} of 5), so your daily is ${format(base)}.`,
          `Balance: **${format(balance(ctx.db, wallet))}**`,
          check.rested && `📅 Yesterday was your rest day, so the streak carries on. It paid nothing. The next rest day is free from ${((k) => k ? new Date(`${k}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : 'today')(restFreeFrom(check.rested, dayKey(ctx.now)))} on.`,
          `${check.streak >= 7 ? '🔥' : '📅'} Streak: **${check.streak} ${check.streak === 1 ? 'day' : 'days'}**${bonus ? ` · streak bonus **+${format(bonus)}** (+${Math.round(pct * 100)}%)` : ' · come back tomorrow for a bonus'}`,
          `-# ${'●'.repeat(Math.min(7, ((check.streak - 1) % 7) + 1))}${'○'.repeat(7 - Math.min(7, ((check.streak - 1) % 7) + 1))}`,
          gift ? `🎁 **Day ${check.streak} gift:** ${gift[1]} × ${ITEMS[gift[0]]?.emoji ?? '🎁'} ${ITEMS[gift[0]]?.name ?? gift[0]}, in your inventory.` : `-# Next gift at ${nextDay} days: ${nextG[1]} × ${ITEMS[nextG[0]]?.name ?? nextG[0]}. Miss one day and it counts as your rest day (one a week); miss two and the streak starts over.`,
          `Next allowance: ${discordTime(check.resetsAt)}`,
          !taken && check.streak <= 3 && `-# Tomorrow you can take it as a voucher worth 20% more at Marquez's (\`${ctx.config.prefix}daily voucher\`) or as Lures and seeds (\`${ctx.config.prefix}daily bundle\`).`
        ])]
      };
    });
  }
};
