import { BIRTHDAY, isBash } from '../birthday/birthday';
import { petBuff } from '../social/pets';
import { line } from '../discord/flavor';
import { economy } from '../config';
import { GameError } from '../core/errors';
import { payFromReserve } from '../core/economy';
import { emit } from '../core/events';
import { balance } from '../core/ledger';
import { format } from '../core/money';
import { checkDaily, dayKey, discordTime } from '../core/time';
import { embed } from '../discord/style';
import { addItem, useEffect } from '../shop/inventory';
import { ITEMS } from '../shop/items';
import { me } from './shared';
import { hint } from '../core/hints';
import type { Command } from './types';
import { decreeOn } from '../city/state';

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
  run(ctx) {
    return ctx.db.tx(() => {
      const { player, wallet, guildId } = me(ctx);
      const check = checkDaily(player.daily_day, player.daily_streak, ctx.now);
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

      const twice = useEffect(ctx.db, guildId, ctx.user.id, 'dailyDouble') || decreeOn(ctx.db, guildId, 'doubledaily', ctx.now); // TODD's Floppy Disk, or the mayor's decree
      const paid = payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: economy.dailyAmount * (twice ? 2 : 1), reason: 'daily', guildId, actorId: ctx.user.id, now: ctx.now });
      // the streak: a bonus on top, and a gift on milestone days
      const pct = Math.min(STREAK.max, Math.max(0, check.streak - 1) * STREAK.perDay);
      const bonus = pct > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: Math.round(economy.dailyAmount * pct), reason: 'daily.streak', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      const petX = petBuff(ctx.db, guildId, ctx.user.id, 'daily', ctx.now);   // Loose Ends: a pet
      const petPaid = petX > 0 ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: Math.round(economy.dailyAmount * petX), reason: 'pet.daily', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      const gift = streakGift(check.streak);
      if (gift) addItem(ctx.db, guildId, ctx.user.id, gift[0], gift[1]);
      const [nextDay, nextG] = nextGift(check.streak);
      const bday = isBash(ctx.now) ? payFromReserve(ctx.db, economy.reserveStart, { to: wallet, cents: BIRTHDAY.bashDaily, reason: 'birthday.daily', guildId, actorId: ctx.user.id, now: ctx.now }) : 0;
      emit('daily.claimed', { guildId, userId: ctx.user.id, streak: check.streak, cents: paid });
      hint(ctx, 'daily');
      return {
        embeds: [embed('wallet', '🌅 Daily allowance', [
          `*${line(ctx.rng, 'dailyHello')}* **${format(paid)}** has been deposited.`,
          twice && 'DAILY_X2.BAT: this allowance is doubled.',
          petPaid > 0 && `🐾 Your pet: **+${format(petPaid)}**.`,
          bday > 0 && `🎉 Birthday Bash: **+${format(bday)}** birthday bonus.`,
          paid < economy.dailyAmount * (twice ? 2 : 1) && `-# ${format(economy.dailyAmount * (twice ? 2 : 1) - paid)} went to the Bank of Render Vision.`,
          `Balance: **${format(balance(ctx.db, wallet))}**`,
          `${check.streak >= 7 ? '🔥' : '📅'} Streak: **${check.streak} ${check.streak === 1 ? 'day' : 'days'}**${bonus ? ` · streak bonus **+${format(bonus)}** (+${Math.round(pct * 100)}%)` : ' · come back tomorrow for a bonus'}`,
          `-# ${'●'.repeat(Math.min(7, ((check.streak - 1) % 7) + 1))}${'○'.repeat(7 - Math.min(7, ((check.streak - 1) % 7) + 1))}`,
          gift ? `🎁 **Day ${check.streak} gift:** ${gift[1]} × ${ITEMS[gift[0]]?.emoji ?? '🎁'} ${ITEMS[gift[0]]?.name ?? gift[0]}, in your inventory.` : `-# Next gift at ${nextDay} days: ${nextG[1]} × ${ITEMS[nextG[0]]?.name ?? nextG[0]}. Miss a day and the streak starts over.`,
          `Next allowance: ${discordTime(check.resetsAt)}`
        ])]
      };
    });
  }
};
