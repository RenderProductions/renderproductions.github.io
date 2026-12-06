// r!crew: your crew, its members and bank, and the buttons to run it (An Update Sized Update).
import { GameError } from '../core/errors';
import { format, parseAmount } from '../core/money';
import * as sessions from '../core/sessions';
import { embed } from '../discord/style';
import { CREW, createCrew, crewBank, crewOf, deposit, invite, invitesOf, join, kick, leave, membersOf, topCrews, withdraw } from '../social/crews';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

const target = (raw: string): string | null => /^<@!?(\d{5,22})>$|^(\d{5,22})$/.exec(raw.trim())?.slice(1).find(Boolean) ?? null;

function view(ctx: Ctx, g: string, line?: string): ReplyObject {
  const c = crewOf(ctx.db, g, ctx.user.id);
  const s = sessions.create(ctx.db, { kind: 'crew', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
  const P = ctx.config.prefix;
  if (!c) {
    const inv = invitesOf(ctx.db, g, ctx.user.id);
    return { card: true, session: s.id,
      embeds: [embed('social', '🦹 Crews', [line ?? null, line ? '' : null,
        'A crew is a heist crew that lasts: a name, up to 8 members and a shared crew bank. Pull a heist with everyone from one crew for **+5% odds**, and a clean job puts **10% of the haul** in the crew bank on top.',
        `-# Starting one costs ${format(CREW.cost)}. Leaders invite with \`${P}crew invite @player\`.`])],
      list: inv.map((x) => ({ text: `✉️ An invite to **${x.name}** · ${membersOf(ctx.db, x.id).length} members · ${x.won} clean jobs`, button: { label: 'Join', id: sessions.buttonId(s.id, `join:${x.id}`), style: 'success' as const } })),
      buttons: [[{ label: 'Start a crew…', emoji: '🦹', id: sessions.buttonId(s.id, 'new'), style: 'primary' }, { label: 'Top crews', id: sessions.buttonId(s.id, 'top'), style: 'secondary' }]] };
  }
  const lead = c.leader_id === ctx.user.id, members = membersOf(ctx.db, c.id);
  return { card: true, session: s.id,
    embeds: [embed('social', `🦹 ${c.name}`, [line ?? null, line ? '' : null,
      `**Crew bank:** ${format(crewBank(ctx.db, c))} · **Jobs:** ${c.jobs} (${c.won} clean)`,
      `**Members (${members.length}/${CREW.maxMembers}):** ${members.map((m) => `<@${m.user_id}>${m.user_id === c.leader_id ? ' 👑' : ''}`).join(', ')}`,
      `-# Heists where everyone is from ${c.name}: +5% odds, and 10% of a clean haul goes to the crew bank.${lead ? ` Leader: \`${P}crew invite @player\`, \`${P}crew kick @player\`.` : ''}`])],
    buttons: [[
      { label: 'Deposit…', id: sessions.buttonId(s.id, 'dep'), style: 'success' },
      ...(lead ? [{ label: 'Pay out…', id: sessions.buttonId(s.id, 'wd'), style: 'secondary' as const }] : []),
      { label: 'Top crews', id: sessions.buttonId(s.id, 'top'), style: 'secondary' },
      { label: members.length === 1 ? 'Close the crew' : 'Leave', id: sessions.buttonId(s.id, 'leave'), style: 'danger' }]] };
}

export function onCrewButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Open your own with \`${ctx.config.prefix}crew\`.` };
  const g = s.guild_id!;
  const [k, a] = value.split(':');
  if (k === 'new') return { modal: { id: sessions.buttonId(s.id, 'newsave'), title: 'Start a crew', fields: [{ id: 'name', label: `Crew name (costs ${format(CREW.cost)})`, placeholder: 'The Nacho Bandits', min: CREW.nameMin, max: CREW.nameMax }] } };
  if (k === 'dep') return { modal: { id: sessions.buttonId(s.id, 'depsave'), title: 'Deposit in the crew bank', fields: [{ id: 'amount', label: 'How much?', placeholder: '500', max: 12 }] } };
  if (k === 'wd') return { modal: { id: sessions.buttonId(s.id, 'wdsave'), title: 'Pay out from the crew bank', fields: [{ id: 'amount', label: 'How much?', placeholder: '500', max: 12 }, { id: 'to', label: 'To (a member\'s ID, or blank for you)', required: false, max: 25 }] } };
  if (k === 'top') {
    const top = topCrews(ctx.db, g);
    return { followUp: { ephemeral: true, embeds: [embed('social', '🦹 Top crews', top.length ? top.map((c, i) => `\`${i + 1}.\` **${c.name}** · ${c.won} clean jobs · ${format(c.bank)} in the bank · ${c.size} members`) : ['No crews yet.'])] } };
  }
  let line: string;
  try {
    if (k === 'newsave') line = `🦹 **${createCrew(ctx.db, g, ctx.user.id, ctx.form?.name ?? '', ctx.now).name}** is open for business.`;
    else if (k === 'join') line = `🦹 Welcome to **${join(ctx.db, g, ctx.user.id, Number(a), ctx.now).name}**.`;
    else if (k === 'depsave') { const n = parseAmount(ctx.form?.amount ?? ''); line = `Deposited **${format(n)}** in ${deposit(ctx.db, g, ctx.user.id, n, ctx.now).name}'s bank.`; }
    else if (k === 'wdsave') { const n = parseAmount(ctx.form?.amount ?? ''); const to = target(ctx.form?.to ?? '') ?? ctx.user.id; withdraw(ctx.db, g, ctx.user.id, n, to, ctx.now); line = `Paid **${format(n)}** from the crew bank to <@${to}>.`; }
    else if (k === 'leave') { const r = leave(ctx.db, g, ctx.user.id, ctx.now); line = r.closed ? `${r.crew.name} is closed.${r.bank ? ` Its bank (${format(r.bank)}) came to you.` : ''}` : `You left ${r.crew.name}.`; }
    else return {};
  } catch (e) { if (!(e instanceof GameError)) throw e; line = e.message; }
  sessions.end(ctx.db, s.id);
  return { update: view(ctx, g, line) };
}

export const crew: Command = {
  name: 'crew', aliases: ['crews', 'gang'], description: 'Your heist crew: members, the crew bank, invites (crews pulling a heist together get better odds)', system: 'casino', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank, or: invite @player, kick @player, top' }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const [verb, rest = ''] = String(args.action ?? '').trim().split(/\s+(.*)/s) as [string, string?];
    const who = target(rest);
    if (/^invite$/i.test(verb) && who) { const c = invite(ctx.db, guildId, ctx.user.id, who, ctx.now); return view(ctx, guildId, `✉️ <@${who}> is invited to ${c.name}.`); }
    if (/^kick$/i.test(verb) && who) { const c = kick(ctx.db, guildId, ctx.user.id, who); return view(ctx, guildId, `<@${who}> is out of ${c.name}.`); }
    if ((verb === 'invite' || verb === 'kick') && !who) throw new GameError('crew.who', `Name a player: \`${ctx.config.prefix}crew ${verb} @player\`.`);
    return view(ctx, guildId);
  }
};
