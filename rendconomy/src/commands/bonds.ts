// r!bonds: city bonds (An Update Sized Update). The mayor issues them; anyone buys during the sale.
import { format } from '../core/money';
import * as sessions from '../core/sessions';
import { discordTime } from '../core/time';
import { embed } from '../discord/style';
import { BOND, bondsOf, buyBonds, heldOf, issueBond, onSale, payback, settleBonds } from '../city/bonds';
import { cityBalance } from '../city/city';
import { GameError } from '../core/errors';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

function view(ctx: Ctx, g: string, line?: string): ReplyObject {
  settleBonds(ctx.db, g, ctx.now);
  const P = ctx.config.prefix;
  const b = onSale(ctx.db, g, ctx.now);
  const held = heldOf(ctx.db, g, ctx.user.id);
  const past = bondsOf(ctx.db, g).filter((x) => x.status === 'repaid' || x.status === 'defaulted').slice(0, 3);
  const s = b ? sessions.create(ctx.db, { kind: 'bonds', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: { id: b.id }, ttlMs: 15 * 60_000, now: ctx.now }) : null;
  return { card: true, ...(s ? { session: s.id, buttons: [[{ label: 'Buy bonds…', emoji: '🏛️', id: sessions.buttonId(s.id, 'open'), style: 'success' as const, disabled: b!.sold >= b!.units }]] } : {}),
    embeds: [embed('property', '🏛️ City bonds', [
      line ?? null, line ? '' : null,
      b ? `**On sale now:** ${b.units - b.sold} of ${b.units} units left at ${format(BOND.unit)} each${b.purpose ? `, to pay for *${b.purpose}*` : ''}.\nEach pays back **${format(payback(b))}** (${b.rate_bp / 100}%) ${discordTime(b.matures_at)}. The sale ends ${discordTime(b.sale_until)}.`
        : 'No bonds on sale right now. The mayor or the city treasurer can issue them.',
      `-# The city treasury has ${format(cityBalance(ctx.db, g))}. Bonds are repaid from it: if it comes up short, holders share what's there. The Reserve doesn't cover them.`,
      held.length ? `\n**Yours:** ${held.map((h) => `${h.units} units of issue #${h.bond_id} (${format(h.units * payback(h))} ${discordTime(h.matures_at)})`).join(' · ')}` : null,
      past.length ? `\n**The city's record:** ${past.map((x) => `#${x.id} ${x.status === 'repaid' ? 'repaid' : '**defaulted**'}`).join(' · ')}` : null,
      `-# The mayor: \`${P}bonds issue <units> <7|14> <what it's for>\` (${Object.entries(BOND.terms).map(([d, bp]) => `${d} days at ${bp / 100}%`).join(', ')})`
    ])] };
}

export function onBondsButton(ctx: Ctx, s: sessions.Session<{ id: number }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Open your own with \`${ctx.config.prefix}bonds\`.` };
  if (value === 'open') return { modal: { id: sessions.buttonId(s.id, 'buy'), title: 'Buy city bonds', fields: [{ id: 'units', label: `How many units? (${format(BOND.unit)} each)`, placeholder: '10', max: 4 }] } };
  let line: string;
  try {
    const r = buyBonds(ctx.db, s.guild_id!, ctx.user.id, Math.floor(Number(String(ctx.form?.units ?? '').replace(/[,\s]/g, ''))), ctx.now);
    line = `🏛️ Bought ${r.cost / BOND.unit} units for **${format(r.cost)}**. They pay back ${format((r.cost / BOND.unit) * payback(r.bond))} ${discordTime(r.bond.matures_at)}.`;
  } catch (e) { if (!(e instanceof GameError)) throw e; line = e.message; }
  sessions.end(ctx.db, s.id);
  return { update: view(ctx, s.guild_id!, line) };
}

export const bonds: Command = {
  name: 'bonds', aliases: ['bond', 'citybonds'], description: 'City bonds: lend the city Polygons and get them back with interest (the mayor issues them)', system: 'property', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank to see them, or (the mayor) "issue <units> <7|14> <what it\'s for>"' }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const m = /^issue\s+(\d+)\s+(\d+)\s*(.*)$/i.exec(String(args.action ?? '').trim());
    if (m) {
      const b = issueBond(ctx.db, guildId, ctx.user.id, Number(m[1]), Number(m[2]), m[3] ?? '', ctx.now);
      return view(ctx, guildId, `🏛️ **Bond issue #${b.id}** is on sale: ${b.units} units at ${b.rate_bp / 100}%. Everyone can buy with \`${ctx.config.prefix}bonds\` for two days.`);
    }
    return view(ctx, guildId);
  }
};
