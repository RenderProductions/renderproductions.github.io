import { goalLine, goalProgress, pinnedGoal } from '../room/goal';
import { itemE } from '../discord/icons';
import { eotwCount, shiftStreak } from '../work/career';
import { emojiOr } from '../discord/emoji';
import { keyFor } from '../city/powers';
import { unlocked } from '../achievements/achievements';
import { ACHIEVEMENTS } from '../achievements/list';
import { GameError } from '../core/errors';
import { balance, wallet } from '../core/ledger';
import { format } from '../core/money';
import { load as loadMarket } from '../market/market';
import { BANNERS, FRAMES, NAMES, PAINTS, PRESETS, getStyle, setStyle, styleColor } from '../profile/styles';
import { LOOT } from '../crates/crates';
import { COLLECTIBLES, anyItem } from '../shop/items';
import { count } from '../shop/inventory';
import { netWorth } from '../social/worth';
import { COMPANIES, rankName } from '../work/jobs';
import { COLORS } from '../discord/style';
import { guildOf, me } from './shared';
import { houseProfile, isHouse } from './house';
import type { Command } from './types';
import { trophyOf } from '../fishing/docks';
import { SPECIES, fmtLb } from '../fishing/fishing';
import { setSlipMode, slipMode } from '../room/payslip';

const SITE = 'https://renderproductions.github.io/profile/';

export const profile: Command = {
  name: 'profile', aliases: ['p', 'me', 'card'], description: 'Your profile (or another player\'s), and customizing it', system: 'social', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: '@player to view, or: color, theme, banner, frame, name, effect, pin, reset, private on|off, payslips short|full' }],
  run(ctx, args) {
    const raw = String(args.action ?? '').trim();
    const [verb, ...rest] = raw.split(/\s+/);
    const v = (verb ?? '').toLowerCase();
    if (['color', 'colour', 'theme', 'banner', 'frame', 'pin', 'reset', 'name', 'effect', 'unusual'].includes(v)) {
      const { guildId } = me(ctx);
      const value = rest.join(' ');
      if (v === 'pin' && value && value !== 'none') {
        const pinnable = [...Object.keys(COLLECTIBLES), ...Object.values(LOOT).filter((l) => l.kind === 'collectible').map((l) => l.id)];   // crate collectibles pin too
        const id = pinnable.find((c) => c === value || anyItem(c)!.name.toLowerCase().includes(value.toLowerCase()));
        // looks follow a player everywhere, so a collectible from any server can be pinned
        const owns = id && (count(ctx.db, guildId, ctx.user.id, id) || ctx.db.get('SELECT 1 FROM inventory WHERE user_id = ? AND item = ? AND qty > 0', ctx.user.id, id));
        if (!owns) throw new GameError('profile.pin', 'Pin a collectible you own.');
        return { content: setStyle(ctx.db, ctx.user.id, 'pin', id, ctx.config.prefix), ephemeral: true };
      }
      try { return { content: setStyle(ctx.db, ctx.user.id, v === 'colour' ? 'color' : v === 'unusual' ? 'effect' : v, value, ctx.config.prefix), ephemeral: true }; }
      catch (e) { throw new GameError('profile.style', (e as Error).message); }
    }
    if (v === 'private') {
      const on = (rest[0] ?? 'on').toLowerCase() !== 'off';
      ctx.db.setMeta(`private:${ctx.user.id}`, on ? '1' : '0');
      return { content: on ? 'Your profile is now hidden from the site.' : 'Your profile is now shown on the site.', ephemeral: true };
    }
    if (v === 'payslips' || v === 'payslip') {   // Read the Room: short payslips, or the full slip every time
      const { guildId } = me(ctx);
      const want = (rest[0] ?? '').toLowerCase();
      if (want !== 'short' && want !== 'full') {
        return { content: `Your payslips are **${slipMode(ctx.db, guildId, ctx.user.id)}**. Use \`${ctx.config.prefix}profile payslips short\` for one line with a Breakdown button, or \`${ctx.config.prefix}profile payslips full\` for every bonus on its own line.`, ephemeral: true };
      }
      setSlipMode(ctx.db, guildId, ctx.user.id, want);
      return { content: want === 'full' ? 'Payslips set to **Full**: every bonus, and the Bank\'s slice, on its own line.' : 'Payslips set to **Short**: one line, with the full slip behind the Breakdown button.', ephemeral: true };
    }
    if (v === 'looks' || v === 'styles') {
      return { content: [`**Themes:** ${Object.entries(PRESETS).map(([k, x]) => `${k} (${x.label})`).join(', ')}`, `**Paints:** ${Object.entries(PAINTS).map(([k, x]) => `${x.emoji} ${k}`).join(', ')}`,
        `**Banners:** ${Object.keys(BANNERS).join(', ')}`, `**Frames:** ${Object.keys(FRAMES).join(', ')}`, `**Name colors:** ${Object.entries(NAMES).map(([k, x]) => `${k} (${x.label})`).join(', ')}`,
        `**Unusual effects:** \`${ctx.config.prefix}profile effect <No.>\` shows one of your Unusuals (it puts on what it's attached to too).`].join('\n'), ephemeral: true };
    }
    const guildId = guildOf(ctx);
    const target = /^<@!?(\d+)>$/.exec(raw)?.[1] ?? (/^\d{5,22}$/.test(raw) ? raw : ctx.user.id);
    if (isHouse(ctx, target)) return houseProfile(ctx);   // easter egg: the house's profile
    if (target === ctx.user.id) me(ctx);
    const p = ctx.db.get<{ name: string | null; title: string | null; job: string | null }>('SELECT name, title, job FROM players WHERE guild_id = ? AND user_id = ?', guildId, target);
    if (!p) throw new GameError('player.none', 'That player has no account in this server.');
    const m = loadMarket(ctx.db);
    const career = p.job ? ctx.db.get<{ rank: number }>('SELECT rank FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', guildId, target, p.job) : undefined;
    const shifts = ctx.db.get<{ s: number }>('SELECT COALESCE(SUM(shifts), 0) AS s FROM careers WHERE guild_id = ? AND user_id = ?', guildId, target)!.s;
    const best = ctx.db.get<{ b: number }>('SELECT COALESCE(MAX(biggest), 0) AS b FROM gambling WHERE guild_id = ? AND user_id = ?', guildId, target)!.b;
    const ach = unlocked(ctx.db, target);
    const cols = Object.keys(COLLECTIBLES).filter((id) => count(ctx.db, guildId, target, id) > 0);
    const st = getStyle(ctx.db, target);
    const name = target === ctx.user.id ? ctx.user.name : p.name ?? 'Player';
    const face = ctx.avatarOf?.(target);   // the card shows their avatar beside the name (An Update Sized Update)
    const crowns = eotwCount(ctx.db, guildId, target), streak = shiftStreak(ctx.db, guildId, target, ctx.now);
    return { card: true, embeds: [{
      color: styleColor(ctx.db, target, COLORS.social),
      title: `${name}${p.title ? ` · *${p.title}*` : ''}`,
      url: `${SITE}?id=${target}`,
      ...(face ? { thumbnail: { url: face } } : {}),
      description: [
        `**Net worth:** ${format(netWorth(ctx.db, m, guildId, target))} · Polys ${format(balance(ctx.db, wallet(guildId, target)))}`,
        p.job ? `**Job:** ${rankName(p.job, career?.rank ?? 0)} at ${COMPANIES[p.job]?.name ?? p.job}` : '**Job:** none',
        `**Shifts worked:** ${shifts}${streak >= 2 ? ` · 🔥 ${streak}-day streak` : ''}${crowns ? ` · 🏅 Employee of the Week ×${crowns}` : ''} · **Best Rend-Sino hit:** ${format(best)}`,
        `**Achievements:** ${ach.length} of ${ACHIEVEMENTS.length}`,
        (() => { const g = pinnedGoal(ctx.db, target); return g ? `🏆 **Next goal:** ${goalLine(g)}${g.need ? ` *${goalProgress(g)}*` : ''}` : target === ctx.user.id ? `🏆 **Next goal:** none pinned yet. \`${ctx.config.prefix}goal\` picks three.` : null; })(),
        (() => { const k = keyFor(ctx.db, guildId, target); return k ? `${emojiOr('key_city', '🔑')} **Key to the City:** ${k.title}` : null; })(),
        cols.length ? `**Collectibles:** ${cols.map((c) => COLLECTIBLES[c]!.emoji).join(' ')}` : null,
        st.pin && (COLLECTIBLES[st.pin] || LOOT[st.pin]) ? `**Pinned:** ${itemE(st.pin, anyItem(st.pin)!.emoji)} ${anyItem(st.pin)!.name}` : null,
        (() => { const t = trophyOf(ctx.db, guildId, target); return t ? `**On the wall:** ${itemE(`fish_${t.species}`, SPECIES[t.species]?.emoji ?? '🐟')} a ${fmtLb(t.lb)} ${SPECIES[t.species]?.name ?? 'fish'}` : null; })()
      ].filter(Boolean).join('\n'),
      footer: { text: target === ctx.user.id ? 'Customize your look on your profile page: open the title link' : 'View the full profile on the site' }
    }] };
  }
};
