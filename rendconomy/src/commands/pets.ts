// r!pet (Loose Ends): adopt a pet, feed it, pet it, play with it, and watch its boost grow as it levels.
import { format } from '../core/money';
import * as sessions from '../core/sessions';
import { embed } from '../discord/style';
import { GameError } from '../core/errors';
import { PET, PETS, adopt, careFactor, feed, levelMult, petIt, petOf, play, rehome, rename, runAways, xpFor, type Buff, type Care, type Pet } from '../social/pets';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

const BUFF: Record<Buff, (n: number) => string> = {
  shift: (n) => `+${pct(n)} shift pay`, chat: (n) => `+${pct(n)} chat pay`, daily: (n) => `+${pct(n)} daily allowance`,
  fishing: (n) => `+${pct(n)} fishing luck`, heist: (n) => `+${pct(n)} heist odds`
};
function pct(n: number): string { return `${Math.round(n * 1000) / 10}%`; }
const bar = (n: number): string => { const f = Math.round(Math.max(0, Math.min(100, n)) / 10); return '▰'.repeat(f) + '▱'.repeat(10 - f); };
const buffs = (p: Pet, mult: number): string => (Object.entries(p.k.buffs) as [Buff, number][]).map(([b, n]) => BUFF[b](n * mult)).join(', ');

function shelf(ctx: Ctx, g: string, line?: string): ReplyObject {
  const s = sessions.create(ctx.db, { kind: 'pet', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
  return { card: true, session: s.id,
    embeds: [embed('social', '🐾 The pet shelter', [line ?? null, line ? '' : null,
      'One pet at a time. A pet gives a boost as long as it\'s fed and happy, and the boost grows every time it levels up (feeding, petting and playing all count). Leave it hungry for three days and it runs off.'])],
    list: Object.entries(PETS).map(([id, k]) => ({
      text: `${k.emoji} **${k.name}** · ${format(k.cost)} · ${(Object.entries(k.buffs) as [Buff, number][]).map(([b, n]) => BUFF[b](n)).join(', ')}\n-# ${k.blurb}${k.food ? ` Food: ${format(k.food)}.` : ''}`,
      button: { label: 'Adopt', id: sessions.buttonId(s.id, `adopt:${id}`), style: 'success' as const } })) };
}

function view(ctx: Ctx, g: string, line?: string): ReplyObject {
  runAways(ctx.db, ctx.now);
  const p = petOf(ctx.db, g, ctx.user.id, ctx.now);
  if (!p) return shelf(ctx, g, line);
  const s = sessions.create(ctx.db, { kind: 'pet', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
  const max = p.k.maxLevel ?? PET.maxLevel, cf = careFactor(p);
  const mood = p.care >= 80 ? 'is thriving' : p.care >= 50 ? 'is doing fine' : p.full < p.mood ? 'is hungry' : 'feels ignored';
  return { card: true, session: s.id,
    embeds: [embed('social', `${p.k.emoji} ${p.name}`, [line ?? null, line ? '' : null,
      `**${p.k.name}** · level **${p.level}**${p.level >= max ? ' (max)' : ` · ${p.xp}/${xpFor(p.level)} XP`}`,
      ...(p.k.noNeeds ? ['🪨 Doesn\'t need anything. Ever.'] : [`🍖 Fed  \`${bar(p.full)}\` ${Math.round(p.full)}%`, `💕 Happy \`${bar(p.mood)}\` ${Math.round(p.mood)}%`]),
      '',
      `**Boost:** ${buffs(p, levelMult(p.level) * cf)}${cf < 1 ? ` (it ${mood}: only ${Math.round(cf * 100)}% of its ${buffs(p, levelMult(p.level))})` : ''}`,
      `-# ${p.name} ${mood}.${p.k.food ? ` Food costs ${format(p.k.food)}.` : ''} Petting every hour, playing every 4 hours. \`${ctx.config.prefix}pet name <name>\` to rename.`])],
    buttons: [[
      ...(p.k.noNeeds ? [] : [{ label: 'Feed', emoji: '🍖', id: sessions.buttonId(s.id, 'feed'), style: 'success' as const }]),
      { label: 'Pet', emoji: '💕', id: sessions.buttonId(s.id, 'pet'), style: 'primary' },
      { label: 'Play', emoji: '🎾', id: sessions.buttonId(s.id, 'play'), style: 'primary' },
      { label: 'Rehome…', id: sessions.buttonId(s.id, 'rehome'), style: 'danger' }]] };
}

const cared = (ctx: Ctx, g: string, c: Care): ReplyObject => view(ctx, g, c.line + (c.up ? `\n🎉 **${c.pet.name} reached level ${c.up}!** Its boost is now ${buffs(c.pet, levelMult(c.up))}.` : ''));

export function onPetButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Open your own with \`${ctx.config.prefix}pet\`.` };
  const g = s.guild_id!;
  const [k, a] = value.split(':');
  if (k === 'adopt') {
    const kind = PETS[a ?? ''];
    if (!kind) return { notice: 'That pet isn\'t here any more.' };
    return { modal: { id: sessions.buttonId(s.id, `named:${a}`), title: `Adopt a ${kind.name} (${format(kind.cost)})`, fields: [{ id: 'name', label: 'Name it', placeholder: kind.name, required: false, max: PET.nameMax }] } };
  }
  if (k === 'rehome') return { modal: { id: sessions.buttonId(s.id, 'rehomed'), title: 'Rehome your pet?', fields: [{ id: 'sure', label: 'Type REHOME to give it up (no refund)', max: 10 }] } };
  try {
    if (k === 'named') { const p = ctx.db.tx(() => adopt(ctx.db, g, ctx.user.id, a ?? '', ctx.form?.name ?? null, ctx.now)); return { update: view(ctx, g, `${p.k.emoji} Welcome home, **${p.name}**!`) }; }
    if (k === 'rehomed') {
      if ((ctx.form?.sure ?? '').trim().toUpperCase() !== 'REHOME') return { notice: 'Nothing changed.' };
      const p = rehome(ctx.db, g, ctx.user.id, ctx.now); return { update: shelf(ctx, g, `${p.k.emoji} ${p.name} went to a new home.`) };
    }
    if (k === 'feed') return { update: cared(ctx, g, ctx.db.tx(() => feed(ctx.db, g, ctx.user.id, ctx.now))) };
    if (k === 'pet') return { update: cared(ctx, g, petIt(ctx.db, g, ctx.user.id, ctx.now)) };
    if (k === 'play') return { update: cared(ctx, g, play(ctx.db, g, ctx.user.id, ctx.now)) };
  } catch (e) { if (e instanceof GameError) return { notice: e.message }; throw e; }
  return { update: view(ctx, g) };
}

export const pet: Command = {
  name: 'pet', aliases: ['pets', 'mypet'], system: 'wallet', guildOnly: true,
  description: 'Your pet: adopt one, feed it, pet it and play with it (a looked-after pet gives a boost that grows as it levels)',
  options: [{ name: 'action', type: 'string', description: 'Blank, or: feed, pet, play, adopt <pet> [name], name <name>, shelter, rehome' }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const [verb = '', rest = ''] = String(args.action ?? '').trim().split(/\s+(.*)/s) as [string, string?];
    const v = verb.toLowerCase();
    if (v === 'feed') return cared(ctx, g, ctx.db.tx(() => feed(ctx.db, g, ctx.user.id, ctx.now)));
    if (v === 'pet' || v === 'pat') return cared(ctx, g, petIt(ctx.db, g, ctx.user.id, ctx.now));
    if (v === 'play') return cared(ctx, g, play(ctx.db, g, ctx.user.id, ctx.now));
    if (v === 'shelter' || v === 'shop' || (v === 'adopt' && !rest)) return shelf(ctx, g);
    if (v === 'adopt') {
      const [kindRaw = '', name = ''] = rest.split(/\s+(.*)/s) as [string, string?];
      const t = kindRaw.toLowerCase().replace(/[^a-z]/g, '');
      const kind = Object.keys(PETS).find((id) => id === t || PETS[id]!.name.toLowerCase().replace(/[^a-z]/g, '') === t || (t === 'bear' && id === 'polarbear') || (t === 'rock' && id === 'petrock'))
        ?? (/^polar/i.test(rest) ? 'polarbear' : /^pet\s*rock/i.test(rest) ? 'petrock' : null);
      if (!kind) throw new GameError('pet.kind', `Which pet? ${Object.values(PETS).map((x) => x.name).join(', ')}.`);
      const nm = /^(polar|pet)\s+\S+\s*/i.test(rest) ? rest.replace(/^\S+\s+\S+\s*/, '') : name;
      const p = ctx.db.tx(() => adopt(ctx.db, g, ctx.user.id, kind, nm || null, ctx.now));
      return view(ctx, g, `${p.k.emoji} Welcome home, **${p.name}**!`);
    }
    if (v === 'name' || v === 'rename') { const p = rename(ctx.db, g, ctx.user.id, rest, ctx.now); return view(ctx, g, `${p.k.emoji} Your ${p.k.name} is called **${p.name}** now.`); }
    if (v === 'rehome' || v === 'release') {
      if (!/^confirm$/i.test(rest.trim())) throw new GameError('pet.confirm', `That gives your pet up for good (no refund). \`${ctx.config.prefix}pet rehome confirm\` if you're sure.`);
      const p = rehome(ctx.db, g, ctx.user.id, ctx.now); return shelf(ctx, g, `${p.k.emoji} ${p.name} went to a new home.`);
    }
    return view(ctx, g);
  }
};
