// Promises Fulfilled!: r!haggle and r!shoplift (also r!shop haggle / r!shop shoplift).
import { format } from '../core/money';
import { GameError } from '../core/errors';
import { emojiOr } from '../discord/emoji';
import { itemE } from '../discord/icons';
import { embed } from '../discord/style';
import { HAGGLE, LIFT, haggle, shoplift } from '../shop/haggle';
import { ITEMS, findItem } from '../shop/items';
import { quote, restock } from '../shop/shop';
import { me } from './shared';
import type { Command } from './types';

const pick = (raw: unknown): string => {
  const id = findItem(String(raw ?? '').trim());
  if (!id) throw new GameError('item.unknown', 'Which item? Name one of Marquez\'s, like `coffee`.');
  return id;
};

export const haggleCmd: Command = {
  name: 'haggle', aliases: ['bargain', 'negotiate'], description: 'Haggle with Marquez over one item: once a day each', system: 'wallet', guildOnly: true,
  options: [{ name: 'item', type: 'string', description: 'The item to haggle over', required: true }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const id = pick(args.item), it = ITEMS[id]!;
    restock(ctx.db, ctx.rng, g, ctx.now);
    const before = quote(ctx.db, g, id, ctx.user.id, ctx.now).each;
    const r = ctx.db.tx(() => haggle(ctx.db, ctx.rng, g, ctx.user.id, id, ctx.now));
    const after = quote(ctx.db, g, id, ctx.user.id, ctx.now).each;
    return { embeds: [embed('wallet', `${emojiOr('marquez', '🏪')} Haggling over the ${it.name}`, r.ok
      ? [`Marquez rubs his chin. "For you, friend? **${Math.round(r.off * 100)}% off.**"`, '', `${itemE(id, it.emoji)} ${it.name}: ~~${format(before)}~~ **${format(after)}** for you, until midnight.`]
      : ['Marquez shakes his head. "That\'s a fair price, friend. Today it\'s a little more."', '', `${itemE(id, it.emoji)} ${it.name}: **${format(after)}** for you today (${Math.round(HAGGLE.penalty * 100)}% over). Try again tomorrow.`])] };
  }
};

export const shopliftCmd: Command = {
  name: 'shoplift', aliases: ['lift', 'steal', 'pocket'], description: 'Try to lift one item off Marquez\'s shelf. Once a day. Risky', system: 'wallet', guildOnly: true,
  options: [{ name: 'item', type: 'string', description: 'The item to lift', required: true }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const id = pick(args.item), it = ITEMS[id]!;
    restock(ctx.db, ctx.rng, g, ctx.now);
    const price = quote(ctx.db, g, id, null, ctx.now).each;
    const r = ctx.db.tx(() => shoplift(ctx.db, ctx.rng, g, ctx.user.id, id, price, ctx.now));
    return { embeds: [embed(r.ok ? 'underground' : 'admin', r.ok ? `${itemE(id, it.emoji)} Five-finger discount` : '🚨 Caught red-handed', r.ok
      ? [`The ${it.name} slips into your pocket. Marquez is busy with the register. Nobody saw. Probably.`, '', `-# +${LIFT.heat} Heat.`]
      : [`Marquez puts a hand on your shoulder. "Put it back, friend." TODD is already there.`, '', `**${format(r.fine)}** fine, +${LIFT.caughtHeat} Heat, and you're barred from the shop until midnight.`])] };
  }
};
