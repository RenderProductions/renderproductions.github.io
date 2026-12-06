// r!errands: today's three errands, how far along they are, and the streak (An Update Sized Update).
import { format } from '../core/money';
import { discordTime, nextReset } from '../core/time';
import { embed } from '../discord/style';
import { ERRAND, errandPay, errandStreak, todays } from '../social/errands';
import { me } from './shared';
import type { Command } from './types';

const bar = (n: number, of: number) => '▰'.repeat(n) + '▱'.repeat(Math.max(0, of - n));

export const errands: Command = {
  name: 'errands', aliases: ['todo', 'chore', 'chores', 'dailies'], description: 'Today\'s three errands: finish them all for a bonus and an errand streak', system: 'wallet', guildOnly: true,
  run(ctx) {
    const { guildId } = me(ctx);
    const t = todays(ctx.db, guildId, ctx.user.id, ctx.now);
    const streak = errandStreak(ctx.db, guildId, ctx.user.id, ctx.now);
    const next = t.done ? streak : streak + 1;
    return { card: true,
      embeds: [embed('wallet', '📋 Today\'s errands', [
        t.done ? `**All done for today.** New errands ${discordTime(nextReset(ctx.now))}.` : `Finish all three for **${format(errandPay(next))}**${next >= 2 ? ` (a ${next}-day streak)` : ''}. New errands ${discordTime(nextReset(ctx.now))}.`,
        streak ? `-# 🔥 Errand streak: ${streak} ${streak === 1 ? 'day' : 'days'} · +${Math.round(ERRAND.streakStep * 100)}% a day, up to +${ERRAND.streakMax * 100}% · a Mystery box every 7 days` : '-# Do them on back-to-back days for a streak: +10% a day, and a Mystery box every 7 days.'
      ])],
      list: t.list.map((e) => {
        const n = t.progress[e.id] ?? 0, done = n >= e.n;
        return { text: `${done ? '✅' : e.emoji} ${done ? `~~${e.text}~~` : `**${e.text}**`}${e.n > 1 ? `  ${bar(n, e.n)} ${n}/${e.n}` : ''}` };
      }) };
  }
};
