// r!crate: your crates and keys, buying keys from Marquez, opening crates, what's inside, and looking at one item.
import { withRunButtons } from './runbuttons';
import { GameError } from '../core/errors';
import { format } from '../core/money';
import { itemE, rarityE } from '../discord/icons';
import { embed } from '../discord/style';
import { RARITY } from '../achievements/list';
import { CRATES, EFFECTS, LOOT, SERIES, cratesLive, dropping, foundThisWeek, fullName, isUnusual, lootValue, parseUnique, rankOf, strangeCount, tierOf, type Series } from '../crates/crates';
import { buyKeys, openCrate, ownedLoot, prettyDate } from '../crates/unbox';
import { count } from '../shop/inventory';
import { anyItem } from '../shop/items';
import { me } from './shared';
import type { Command, Ctx } from './types';

const label = (id: string) => { const it = anyItem(id); return it ? `${itemE(id, it.emoji)} ${it.name}` : id; };
const pct = (w: number) => `${Math.round((w / CRATES.odds.reduce((s, [, x]) => s + x, 0)) * 1000) / 10}%`;
const findSeries = (text: string): Series | undefined => { const t = text.toLowerCase().replace(/\s*crate$/, '').trim(); return t ? SERIES.find((s) => s.id === t || s.name.toLowerCase().startsWith(t) || String(s.number) === t.replace(/^#/, '')) : undefined; };
const P = (ctx: Ctx) => ctx.config.prefix;

function overview(ctx: Ctx, guildId: string) {
  const keys = count(ctx.db, guildId, ctx.user.id, CRATES.key);
  const mine = SERIES.map((s) => [s, count(ctx.db, guildId, ctx.user.id, s.item)] as const).filter(([, n]) => n > 0);
  const now = dropping(ctx.now);
  const found = foundThisWeek(ctx.db, guildId, ctx.user.id, ctx.now);
  const reply = { embeds: [embed('casino', '🔑 Crates', [
    mine.length ? mine.map(([s, n]) => `${itemE(s.item, s.emoji)} **${n} × ${s.name}** · Series #${s.number}`).join('\n') : 'No crates yet.',
    `🔑 **${keys} key${keys === 1 ? '' : 's'}** · ${format(CRATES.keyPrice)} each from Marquez: \`${P(ctx)}crate key\``,
    '',
    now ? `${now.emoji} **The ${now.name} is dropping** until ${prettyDate(now.until)}: from shifts, gigs, fishing, harvests, heists and your daily. You've found **${found} of ${CRATES.weeklyCap}** this week.`
      : '-# No crate is dropping right now. Each series drops during its own event, then never again.',
    `-# \`${P(ctx)}crate open\` · \`${P(ctx)}crate loot\` to see what's inside · \`${P(ctx)}crate inspect <item>\``
  ])] };
  const btns = [
    ...(mine.length && keys ? [{ label: 'Open one', emoji: '🔑', line: 'crate open' }] : []),
    { label: 'Buy a key', emoji: '🛒', line: 'crate key' }, { label: "What's inside", emoji: '📜', line: 'crate loot' }
  ];
  return withRunButtons(ctx, reply, btns);
}

function lootTable(ctx: Ctx, s: Series) {
  const lines: string[] = [`Series #${s.number} · ${s.season} · drops ${prettyDate(s.from)} to ${prettyDate(s.until)}`, ''];
  for (const [tier, w] of CRATES.odds) {
    const ids = tier === 'mythic' ? [] : s.loot.filter((id) => LOOT[id]!.tier === tier);
    lines.push(`${rarityE(tier)} **${RARITY[tier].label}** · ${pct(w)}`);
    lines.push(tier === 'mythic'
      ? `-# ★ **Unusual**: any cosmetic above, with an effect on your site profile (${s.effects.map((e) => EFFECTS[e]!.name).join(', ')}).`
      : `-# ${ids.map((id) => `${itemE(id, LOOT[id]!.emoji)} ${LOOT[id]!.name}${LOOT[id]!.kind === 'rod' ? ' (Strange)' : ''}`).join(' · ')}`);
  }
  lines.push('', `-# Strange rods count every fish they land and climb ranks. Everything here can be traded, and Mr. Glaz buys it.`);
  return { embeds: [embed('casino', `${s.emoji} ${s.name}`, lines)] };
}

function inspect(ctx: Ctx, guildId: string, text: string) {
  const id = ownedLoot(ctx.db, guildId, ctx.user.id, text);
  if (!id) throw new GameError('crate.inspect', `You don't have a crate item called "${text}". Name it, or give its number: \`${P(ctx)}crate inspect No. 12\`.`);
  const u = parseUnique(id), it = anyItem(id)!, tier = tierOf(id)!;
  const lines = [`${rarityE(tier)} ${RARITY[tier].label}${u ? ` · No. ${u.serial}` : ''}`, '', u ? u.base.desc : LOOT[id]!.desc];
  if (u && isUnusual(u)) lines.push('', `★ **Unusual effect:** ${EFFECTS[u.effect!]!.emoji} ${EFFECTS[u.effect!]!.name}. Show it: \`${P(ctx)}profile effect ${u.serial}\`.`);
  if (u && !isUnusual(u)) { const n = strangeCount(ctx.db, u.serial); lines.push('', `**Fish landed:** ${n.toLocaleString('en-US')} · rank **${rankOf(n)}**`); }
  lines.push('', `-# Mr. Glaz would pay ${format(Math.round(lootValue(id) * 1.25))} for it (once you've had it a week).`);
  return { embeds: [embed('casino', `${itemE(id, it.emoji)} ${fullName(ctx.db, id)}`, lines)] };
}

export const crate: Command = {
  name: 'crate', aliases: ['crates', 'unbox', 'keys'], description: 'Your crates and keys: open a crate, buy keys from Marquez, see what\'s inside', system: 'casino', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank for your crates, or: open [crate], key [how many], loot [crate], inspect <item>' }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const raw = String(args.action ?? '').trim();
    const [verb = '', ...rest] = raw.split(/\s+/);
    const v = verb.toLowerCase(), more = rest.join(' ');
    if (!cratesLive(ctx.now) && !SERIES.some((s) => count(ctx.db, guildId, ctx.user.id, s.item) > 0)) {
      return { embeds: [embed('casino', '🔑 Crates', [`Marquez is expecting a delivery. Something about **${prettyDate(SERIES[0]!.from)}**.`, '-# He won\'t say more.'])] };
    }
    if (v === 'key' || v === 'keys' || v === 'buy') {
      const n = more ? Number(more.replace(/[^\d]/g, '')) : 1;
      const cost = buyKeys(ctx.db, guildId, ctx.user.id, n, ctx.now);
      const have = count(ctx.db, guildId, ctx.user.id, CRATES.key);
      const line = n === 1 ? 'Marquez takes a key off the ring behind the counter. "Good luck, friend."' : 'Marquez counts the keys out one by one. "Don\'t spend it all in one place, friend."';
      return withRunButtons(ctx, { embeds: [embed('wallet', `🔑 ${n} crate key${n === 1 ? '' : 's'}`, [line, `-# −${format(cost)}. You have ${have} key${have === 1 ? '' : 's'}.`])] },
        SERIES.some((s) => count(ctx.db, guildId, ctx.user.id, s.item) > 0) ? [{ label: 'Open a crate', emoji: '🔑', line: 'crate open' }] : []);
    }
    if (v === 'open' || v === 'unbox') {
      const which = more ? findSeries(more) : undefined;
      if (more && !which) throw new GameError('crate.which', `There's no crate called "${more}". Your crates: \`${P(ctx)}crate\`.`);
      const o = openCrate(ctx.db, guildId, ctx.user.id, ctx.now, which);
      const it = anyItem(o.item)!;
      const u = parseUnique(o.item);
      const big = o.tier === 'legendary' || o.tier === 'mythic';
      const lines = [
        `You turn the key in the ${o.series.name}...`,
        `-# ${o.reel.map((l) => `${itemE(l.id, l.emoji)} ${l.name}`).join(' · ')} · ...`,
        '',
        `${rarityE(o.tier)} **${RARITY[o.tier].label}!** ${itemE(o.item, it.emoji)} **${fullName(ctx.db, o.item)}**`,
        u?.effect ? `★ Unusual effect: **${EFFECTS[u.effect]!.emoji} ${EFFECTS[u.effect]!.name}**. Show it on your profile: \`${P(ctx)}profile effect ${u.serial}\`.` : null,
        u && !u.effect ? `It's Strange: it counts every fish it lands. It fishes like a ${['Bamboo', 'Fiberglass', 'Carbon'][u.base.rodTier!]} Rod.` : null,
        !u && it ? `-# ${LOOT[o.item]!.desc}` : null,
        LOOT[o.loot.id]?.look && !u ? `-# Wear it: \`${P(ctx)}profile ${LOOT[o.loot.id]!.kind === 'paint' ? 'theme' : LOOT[o.loot.id]!.kind} ${LOOT[o.loot.id]!.look}\`` : null,
        big ? '\n🎉 That one\'s going in the city\'s news.' : null
      ];
      const left = count(ctx.db, guildId, ctx.user.id, o.series.item), keys = count(ctx.db, guildId, ctx.user.id, CRATES.key);
      lines.push(`-# ${left} ${o.series.name}${left === 1 ? '' : 's'} and ${keys} key${keys === 1 ? '' : 's'} left.`);
      return withRunButtons(ctx, { embeds: [embed('casino', `${o.series.emoji} ${o.series.name}`, lines)] },
        left && keys ? [{ label: 'Open another', emoji: '🔑', line: `crate open ${o.series.id}` }] : left ? [{ label: 'Buy a key', emoji: '🛒', line: 'crate key' }] : []);
    }
    if (v === 'loot' || v === 'inside' || v === 'odds') {
      const s = more ? findSeries(more) : dropping(ctx.now) ?? SERIES[SERIES.length - 1]!;
      if (!s) throw new GameError('crate.which', `There's no crate called "${more}".`);
      return lootTable(ctx, s);
    }
    if (v === 'inspect' || v === 'look' || v === 'info') {
      if (!more) throw new GameError('crate.inspect', `\`${P(ctx)}crate inspect <item>\`, like \`${P(ctx)}crate inspect strange sweetheart bamboo rod\` or \`No. 12\`.`);
      return inspect(ctx, guildId, more);
    }
    if (v) throw new GameError('crate.verb', `\`${P(ctx)}crate\`, \`${P(ctx)}crate open\`, \`${P(ctx)}crate key [how many]\`, \`${P(ctx)}crate loot\` or \`${P(ctx)}crate inspect <item>\`.`);
    return overview(ctx, guildId);
  }
};

export { label as crateLabel };
