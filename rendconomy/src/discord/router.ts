// Turns /slash commands, r! messages, button presses and typed answers into the same plain calls,
// and turns the results into Discord messages. Every interaction always gets a response, so Discord
// never shows "This interaction failed".
import { roomAfter, roomBefore, type Before } from '../room/hooks';
import { withCatchUp } from '../commands/room';
import { isParty, partyGuest } from '../birthday/birthday';
import {
  ActionRowBuilder, ApplicationCommandOptionType, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type StringSelectMenuInteraction, MessageFlags, PermissionFlagsBits, type PermissionsBitField,
  type APIEmbed, type APIMessageTopLevelComponent, ComponentType, type ButtonInteraction, type ChatInputCommandInteraction, type Message, type RESTPostAPIChatInputApplicationCommandsJSONBody,
  LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, type ModalSubmitInteraction,
} from 'discord.js';
import { commands, find, suggest } from '../commands';
import { errandOfCommand, errandProgress } from '../social/errands';
import { checkMillionaire } from '../achievements/listeners';
import { pixOne, pixText } from './emoji';
import { flattenList, swapControls, toCard, wantsCard } from './card';
import { handlers } from '../commands/sessions';
import type { Args, Button, Command, Ctx, Modal, Reply, ReplyObject, SessionReply } from '../commands/types';
import type { BotConfig } from '../config';
import type { Db } from '../core/db';
import { isGameError } from '../core/errors';
import type { Rng } from '../core/rng';
import { runInRequest } from '../core/request';
import * as sessions from '../core/sessions';
import { markActive } from '../city/state';
import { COLORS } from './style';
import { subscriptions, timerForCode } from '../reminders/reminders';
import { withRunButtons } from '../commands/runbuttons';

export interface Deps { db: Db; config: BotConfig; rng: Rng; ping?: () => number; botId?: () => string | undefined; avatarOf?: (id: string) => string | null; onChat?: (ctx: Ctx, msg: Message) => Promise<void> }

const errorReply = (e: unknown, where: string): ReplyObject => {
  if (isGameError(e)) return { embeds: [{ color: COLORS.error, description: e.message }], ephemeral: true };
  console.error(`[${where}]`, e);
  return { content: 'An internal error occurred. It has been logged.', ephemeral: true };
};

/** A cooldown error gets a 🔔 Remind me button (Global Reminders), unless that reminder is already on. */
function remindMe(ctx: Ctx, e: unknown, reply: ReplyObject): ReplyObject {
  if (!isGameError(e) || !ctx.guildId) return reply;
  const t = timerForCode(e.code);
  if (!t || subscriptions(ctx.db, ctx.guildId, ctx.user.id).includes(t.id)) return reply;
  try { return withRunButtons(ctx, reply, [{ label: 'Remind me', emoji: '🔔', line: `remind ${t.id} on quiet` }]); } catch { return reply; }
}

/** Runs a command and always returns something to show: the reply, or a message for the player. */
export async function execute(cmd: Command, ctx: Ctx, args: Args): Promise<ReplyObject> {
  try {
    if (cmd.guildOnly && !ctx.guildId) return { content: 'This command is only available in a server.', ephemeral: true };
    ctx.db.setMeta('commands_run', Number(ctx.db.meta('commands_run') ?? 0) + 1);
    let before: Before = { catchUp: null };
    const reply = await runInRequest(requestOf(ctx), async () => {
      // Read the Room: Out of Office ends here if this earns; the Catch-Up is read before the command changes things
      try { before = roomBefore(ctx.db, ctx.guildId, ctx.user.id, cmd.name, ctx.now, ctx.notes); } catch { /* never break a command over this */ }
      const r = await cmd.run(ctx, args);
      try { roomAfter(ctx.db, ctx.guildId, ctx.user.id, cmd.name, ctx.now, ctx.notes); } catch { /* same */ }
      // a command that worked can count toward today's errands (fishing, the casino, City Hall...)
      const errand = errandOfCommand(cmd.name, String(Object.values(args)[0] ?? '').trim().split(/\s+/)[0]!.toLowerCase());
      if (errand && ctx.guildId) errandProgress(ctx.db, ctx.guildId, ctx.user.id, errand, 1, ctx.now);
      return r;
    });
    afterAny(ctx);
    const out = withNotes(withBig(normalize(reply), ctx.big), ctx.notes);
    return before.catchUp ? withCatchUp(ctx, out, before.catchUp) : out;
  } catch (e) {
    return remindMe(ctx, e, errorReply(e, `command ${cmd.name}`));
  }
}

/** Checks that depend on where a player stands overall, after anything they do: net worth can cross ⬡1,000,000
 *  from a casino win, a gift, a trade or a company growing, not just from the few events that used to check it. */
function afterAny(ctx: Ctx): void {
  if (!ctx.guildId) return;
  try { runInRequest(requestOf(ctx), () => checkMillionaire(ctx.guildId!, ctx.user.id)); } catch { /* never break a reply over this */ }
  try { if (ctx.db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', ctx.guildId, ctx.user.id)) markActive(ctx.db, ctx.guildId, ctx.user.id, ctx.now); if (isParty(ctx.now)) partyGuest(ctx.db, ctx.guildId, ctx.user.id, ctx.now); } catch { /* same */ }
}

const requestOf = (ctx: Ctx) => ({ db: ctx.db, guildId: ctx.guildId, userId: ctx.user.id, now: ctx.now, notes: ctx.notes });

/** Puts notes from listeners (e.g. achievements) on a button's reply. */
function notesOnSession(r: SessionReply, notes: string[]): SessionReply {
  if (!notes.length) return r;
  if (r.followUp) return { ...r, followUp: withNotes(r.followUp, notes) };
  return { ...r, followUp: { content: notes.join('\n') } };
}

/** Runs a session's button handler and always returns something. */
export function press(ctx: Ctx, customId: string): SessionReply {
  const ref = sessions.parseButtonId(customId);
  if (!ref) return { notice: 'This button is no longer active.' };
  const s = sessions.get(ctx.db, ref.sessionId, ctx.now);
  if (!s) return { update: { buttons: [] }, notice: 'This has expired.' };
  const h = handlers[s.kind];
  if (!h) return { update: { buttons: [] } };
  try {
    const r = runInRequest(requestOf(ctx), () => h.onButton(ctx, s, ref.value));
    afterAny(ctx);
    if (ctx.big) { if (r.update?.embeds?.length) r.update = withBig(r.update, ctx.big); else if (r.followUp) r.followUp = withBig(r.followUp, ctx.big); }
    return notesOnSession(r, ctx.notes);
  } catch (e) {
    const r = errorReply(e, `button ${s.kind}`);
    return { notice: r.embeds?.[0]?.description ?? r.content };
  }
}

/** Offers a typed message to any session waiting in that channel. Returns the reply, or null. */
export function typedAnswer(ctx: Ctx, text: string): { reply: ReplyObject; session: sessions.Session } | null {
  if (!ctx.channelId) return null;
  for (const s of sessions.inChannel(ctx.db, ctx.channelId, ctx.user.id, ctx.now)) {
    const h = handlers[s.kind];
    if (!h?.onText) continue;
    try {
      const reply = runInRequest(requestOf(ctx), () => h.onText!(ctx, s, text));
      if (reply) return { reply: withNotes(reply, ctx.notes), session: s };
    } catch (e) {
      return { reply: errorReply(e, `answer ${s.kind}`), session: s };
    }
  }
  return null;
}

/** Puts a big-digit heading at the top of the reply's card (a casino win). */
const withBig = (r: ReplyObject, big?: string): ReplyObject => {
  const e = r.embeds?.[0];
  if (!big || !e) return r;
  return { ...r, embeds: [{ ...e, description: `## ${big}\n${e.description ?? ''}`.trim() }, ...r.embeds!.slice(1)] };
};

const normalize = (r: Reply): ReplyObject => (typeof r === 'string' ? { content: r } : r);

function withNotes(r: ReplyObject, notes: string[]): ReplyObject {
  if (!notes.length) return r;
  const text = notes.join('\n');
  const first = r.embeds?.[0];
  // a small embed of their own: footers can't show bold text or the bot's emojis (achievement rarity gems)
  if (first) return { ...r, embeds: [...r.embeds!, { color: 0xffe600, description: text.slice(0, 4096) }].slice(0, 10) };
  return { ...r, content: r.content ? `${r.content}\n-# ${text}` : text };
}

/**
 * Reads "r!name a b c" into a command and its arguments, matched to the options in order.
 * The last string option takes the rest of the line. Returns null if it isn't a command.
 */
export function parsePrefix(content: string, prefix: string): { cmd: Command; args: Args } | { unknown: string } | null {
  if (!content.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const body = content.slice(prefix.length).trim();
  const [name, ...words] = body.split(/\s+/);
  if (!name) return null;
  const cmd = find(name);
  if (!cmd) return { unknown: name };
  const args: Args = {};
  const opts = cmd.options ?? [];
  // the last text option takes the rest of the message as written, line breaks and all (a company description
  // can have paragraphs and lists); other runs of spaces still collapse to one
  const restAfter = (n: number): string => { let r = body; for (let k = 0; k <= n; k++) r = r.replace(/^\S+[^\S\n]*\n?[^\S\n]*/, ''); return r.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').trim(); };
  opts.forEach((o, i) => {
    const isLastString = o.type === 'string' && i === opts.length - 1;
    const raw = isLastString ? restAfter(i) : words[i];
    if (raw === undefined || raw === '') return;
    if (o.type === 'user') args[o.name] = /^<@!?(\d+)>$/.exec(raw)?.[1] ?? raw;
    else if (o.type === 'integer') args[o.name] = Number.isInteger(Number(raw)) ? Number(raw) : raw;
    else args[o.name] = raw;
  });
  // a helper: "company close confirm" runs closecompany with "confirm"
  const sub = cmd.helpers?.[String(words[0] ?? '').toLowerCase()];
  if (sub) return parsePrefix(`${prefix}${sub} ${words.slice(1).join(' ')}`, prefix);
  return { cmd, args };
}

/** "Did you mean `r!vip spin`?" for a mistyped command, or null when nothing is close. */
export function didYouMean(content: string, prefix: string): string | null {
  const [name, ...rest] = content.slice(prefix.length).trim().split(/\s+/);
  const word = name ? suggest(name) : undefined;
  if (!word) return null;
  const line = [word, ...rest].join(' ').slice(0, 120).replace(/`/g, "'");
  return `Did you mean \`${prefix}${line}\`?`;
}

// ---------------------------------------------------------------- Discord payloads

const STYLES = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger } as const;

const emojiOf = (raw: string) => { const e = pixOne(raw); const m = /^<(a?):(\w+):(\d+)>$/.exec(e); return m ? { id: m[3]!, name: m[2]!, animated: !!m[1] } : { name: e }; };   // the bot's own emoji, or a standard one
function rows(buttons: Button[][]) {
  return buttons.filter((r) => r.length).slice(0, 5).map((r) => {
    const sel = r[0]!.options;
    if (sel) {   // a dropdown takes the whole row
      const menu = new StringSelectMenuBuilder().setCustomId(r[0]!.id).setPlaceholder((r[0]!.placeholder ?? r[0]!.label).slice(0, 150)).setDisabled(!!r[0]!.disabled)
        .addOptions(sel.slice(0, 25).map((o) => ({ label: o.label.slice(0, 100), value: o.value.slice(0, 100), ...(o.description ? { description: o.description.slice(0, 100) } : {}), ...(o.emoji ? { emoji: emojiOf(o.emoji) } : {}), default: !!o.default })));
      return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    }
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
      r.slice(0, 5).map((b) => {
        const btn = new ButtonBuilder().setCustomId(b.id).setStyle(STYLES[b.style ?? 'secondary']).setDisabled(!!b.disabled);
        if (b.label) btn.setLabel(b.label.slice(0, 80));
        if (b.emoji) btn.setEmoji(emojiOf(b.emoji));
        return btn;
      })
    );
  });
}

/** The message an edit lands on: is it a card (see card.ts), and what's on it now. */
type Target = { flags: { has(f: number): boolean }; components: { toJSON(): unknown }[] } | null | undefined;
const isCard = (m: Target): boolean => !!m?.flags.has(MessageFlags.IsComponentsV2);

/** A ReplyObject as a Discord message payload. Fields left out stay as they are when editing.
 *  New messages with a dropdown become cards; an edit keeps whatever the message already is (`target`). */
function payload(r: ReplyObject, target?: Target, ephemeral = false) {
  const out: { content?: string; embeds?: ReplyObject['embeds']; components?: (ReturnType<typeof rows>[number] | APIMessageTopLevelComponent)[]; flags?: number; allowedMentions: { parse: []; repliedUser: boolean } } =
    { allowedMentions: { parse: [], repliedUser: false } };
  const card = target === undefined ? wantsCard(r) : isCard(target);
  if (!card) {
    r = flattenList(r);
    if (r.content !== undefined) out.content = pixText(r.content, 2000);
    if (r.embeds !== undefined) out.embeds = r.embeds.map(pixEmbed);
    if (r.buttons !== undefined) out.components = rows(r.buttons);
    if (ephemeral) out.flags = MessageFlags.Ephemeral;
    return out;
  }
  out.flags = MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0);
  const now = (target?.components ?? []).map((c) => c.toJSON() as APIMessageTopLevelComponent);
  const controls = r.buttons !== undefined ? rows(r.buttons).map((row) => row.toJSON()) : null;
  if (r.content !== undefined || r.embeds !== undefined) {
    // new text: build the card again (keeping the controls it has unless the reply brings new ones)
    const keep = controls ?? cardControls(now);
    out.components = toCard(r.content, r.embeds ?? [], keep, pixText, r.list ?? [], (b) => rows([[b]])[0]!.toJSON().components[0] as never);
  } else if (controls) out.components = swapControls(now, controls);
  return out;
}
/** The dropdowns and buttons inside a card. */
function cardControls(components: APIMessageTopLevelComponent[]) {
  const box = [...components].reverse().find((c) => c.type === ComponentType.Container) as { components: { type: number }[] } | undefined;
  return (box?.components ?? []).filter((c) => c.type === ComponentType.ActionRow) as ReturnType<ReturnType<typeof rows>[number]['toJSON']>[];
}

/** An embed with its standard emojis as the bot's art (see pixText). Footers can't show custom emojis. */
function pixEmbed(e: APIEmbed): APIEmbed {
  const out: APIEmbed = { ...e };
  if (e.title) out.title = pixText(e.title, 256);
  if (e.description) out.description = pixText(e.description, 4096);
  if (e.author?.name) out.author = { ...e.author, name: pixText(e.author.name, 256) };
  if (e.fields) out.fields = e.fields.map((f) => ({ ...f, name: pixText(f.name, 256), value: pixText(f.value, 1024) }));
  const size = (x: APIEmbed) => (x.title ?? '').length + (x.description ?? '').length + (x.author?.name ?? '').length + (x.footer?.text ?? '').length
    + (x.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0);
  return size(out) > 6000 ? e : out;
}

function ctxFor(deps: Deps, guildId: string | null, channelId: string | null, user: { id: string; username: string; globalName?: string | null }, perms?: Readonly<PermissionsBitField> | null): Ctx {
  const isOwner = deps.config.ownerIds.includes(user.id);
  return {
    isMod: isOwner || !!perms?.has(PermissionFlagsBits.ManageGuild),
    db: deps.db, config: deps.config, rng: deps.rng, now: Date.now(), guildId, channelId,
    user: { id: user.id, name: user.globalName || user.username },
    isOwner,
    notes: [],
    ping: deps.ping?.(),
    botId: deps.botId?.(),
    avatarOf: deps.avatarOf
  };
}

/** After sending: remember which message holds a session's buttons, and run any delayed edit. */
function afterSend(deps: Deps, r: ReplyObject, msg: { id: string; channelId: string }, edit: (p: ReplyObject) => Promise<unknown>): void {
  if (r.session) sessions.attachMessage(deps.db, r.session, msg.id, msg.channelId);
  if (r.live) {
    const live = r.live;
    const timer = setInterval(() => {
      let next: ReplyObject | null = null;
      try { next = live.next(); } catch (e) { console.error('[live]', e); }
      if (!next) { clearInterval(timer); return; }
      edit(next).catch(() => clearInterval(timer));
    }, live.everyMs);
    timer.unref();
  }
  if (r.later) {
    const later = r.later;
    setTimeout(() => {
      // Only if the session is still waiting (a fast typed answer may already have ended it)
      if (r.session && !sessions.get(deps.db, r.session)) return;
      edit(later.edit).catch((e: unknown) => console.error('[later edit]', e));
    }, later.ms).unref();
  }
}

async function clearButtons(msg: Message, sessionMessageId: string | null): Promise<void> {
  if (!sessionMessageId) return;
  try {
    const m = await msg.channel.messages.fetch(sessionMessageId);
    // a card keeps its text; only its dropdowns and buttons go
    if (isCard(m)) await m.edit({ components: swapControls(m.components.map((c) => c.toJSON() as APIMessageTopLevelComponent), []), flags: MessageFlags.IsComponentsV2 });
    else if (m.components.length) await m.edit({ components: [] });
  } catch { /* deleted or no access: nothing to clear */ }
}

export async function onMessage(deps: Deps, msg: Message): Promise<void> {
  if (msg.author.bot) return;
  const ctx = ctxFor(deps, msg.guildId, msg.channelId, msg.author, msg.member?.permissions);
  const parsed = parsePrefix(msg.content, deps.config.prefix);

  if (!parsed) {
    // Not a command: maybe a typed answer to a task waiting in this channel
    const t = typedAnswer(ctx, msg.content);
    if (!t) { if (deps.onChat && msg.guildId) await deps.onChat(ctx, msg); return; }
    await clearButtons(msg, t.session.message_id);
    const sent = await msg.reply(payload(t.reply));
    afterSend(deps, t.reply, sent, (p) => sent.edit(payload(p, sent)));
    return;
  }
  if ('unknown' in parsed) {
    // a typo of a real command gets a nudge; anything else stays quiet
    const hint = didYouMean(msg.content, deps.config.prefix);
    if (hint) await msg.reply({ content: hint, allowedMentions: { parse: [], repliedUser: false } }).catch(() => { /* can't post here */ });
    return;
  }
  const reply = await execute(parsed.cmd, ctx, parsed.args);
  if (reply.deleteTrigger) msg.delete().catch(() => { /* no Manage Messages */ });
  if (reply.dm) msg.author.send({ content: reply.dm, allowedMentions: { parse: [] } }).catch(() => { /* DMs closed */ });
  if (reply.silent) return;
  const sent = await msg.reply(payload(firstOf(reply)));
  revealThen(deps, reply, sent, (p) => sent.edit(payload(p, sent)));
}

/** What to send first: the teaser if there is one, else the reply. */
// a teaser is sent as a card when the reply it turns into will be one (a message can't change type later)
const firstOf = (r: ReplyObject): ReplyObject => (r.teaser ? { content: r.content, embeds: r.teaser.embeds, card: wantsCard({ ...r, teaser: undefined }) } : r);
/** Plays a teaser's frames, then swaps in the real reply and carries on as usual. Discord allows about
 *  five edits in five seconds per channel, so animations stay short. */
export function revealThen(deps: Deps, r: ReplyObject, msg: { id: string; channelId: string }, edit: (p: ReplyObject) => Promise<unknown>): void {
  if (!r.teaser) return afterSend(deps, r, msg, edit);
  const final = { ...r, teaser: undefined };
  const steps = [...(r.teaser.frames ?? []).map((f) => ({ show: { content: r.content, embeds: f.embeds } as ReplyObject, ms: f.ms })), { show: final, ms: 0 }];
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms).unref());
  (async () => {
    let ms = r.teaser!.ms;
    for (const s of steps) {
      await wait(ms);
      await edit(s.show).catch((e: unknown) => { if (s.show === final) throw e; });   // a dropped frame is fine; the result is not
      ms = s.ms;
    }
    afterSend(deps, final, msg, edit);
  })().catch((e: unknown) => console.error('[reveal]', e));
}

export async function onSlash(deps: Deps, i: ChatInputCommandInteraction): Promise<void> {
  let cmd = find(i.commandName);
  let args: Args = {};
  if (i.commandName === MOD_SLASH) {
    // /mod <line>: a moderator command, parsed like a prefix message
    const parsed = parsePrefix(`!${i.options.getString('command') ?? ''}`, '!');
    if (!parsed || 'unknown' in parsed || parsed.cmd.system !== 'admin') { await i.reply({ content: 'That isn\'t a moderator command. Try `/mod give @player 500`.', flags: MessageFlags.Ephemeral }); return; }
    cmd = parsed.cmd; args = parsed.args;
  } else if (cmd && !cmd.hidden) for (const o of cmd.options ?? []) {
    if (o.type === 'user') args[o.name] = i.options.getUser(o.name)?.id;
    else if (o.type === 'integer') args[o.name] = i.options.getInteger(o.name) ?? undefined;
    else args[o.name] = i.options.getString(o.name) ?? undefined;
  }
  if (!cmd || cmd.hidden) { await i.reply({ content: 'This command is no longer available.', flags: MessageFlags.Ephemeral }); return; }
  if (cmd.helpers) {
    // /company action:close details:confirm → the closecompany command, parsed like the prefix version
    const line = (cmd.options ?? []).map((o) => args[o.name]).filter((v) => v !== undefined && v !== '').map((v) => (/^\d{15,22}$/.test(String(v)) ? `<@${v}>` : String(v))).join(' ');
    const sub = cmd.helpers[line.split(/\s+/)[0]?.toLowerCase() ?? ''];
    if (sub) {
      const parsed = parsePrefix(`!${sub} ${line.split(/\s+/).slice(1).join(' ')}`, '!');
      if (parsed && 'cmd' in parsed) { cmd = parsed.cmd; args = parsed.args; }
    }
  }
  const reply = await execute(cmd, ctxFor(deps, i.guildId, i.channelId, i.user, i.memberPermissions), args);
  const res = await i.reply({ ...payload(firstOf(reply), undefined, !!reply.ephemeral), withResponse: true });
  const sent = res.resource?.message;
  if (sent) revealThen(deps, reply, sent, (p) => i.editReply(payload(p, sent)));
}

/** A form (modal) for Discord: a labelled text box or dropdown per field. */
function modalOf(m: Modal): ModalBuilder {
  return new ModalBuilder().setCustomId(m.id).setTitle(m.title.slice(0, 45)).addLabelComponents(...m.fields.slice(0, 5).map((f) => {
    const label = new LabelBuilder().setLabel(f.label.slice(0, 45));
    if (f.hint) label.setDescription(f.hint.slice(0, 100));
    if (f.style === 'select') {
      const sel = new StringSelectMenuBuilder().setCustomId(f.id).setRequired(f.required ?? true)
        .addOptions((f.options ?? []).slice(0, 25).map((o) => ({ label: o.label.slice(0, 100), value: o.value, ...(o.description ? { description: o.description.slice(0, 100) } : {}), ...(o.default ? { default: true } : {}), ...(o.emoji ? { emoji: emojiOf(o.emoji) } : {}) })));
      if (f.placeholder) sel.setPlaceholder(f.placeholder.slice(0, 150));
      return label.setStringSelectMenuComponent(sel);
    }
    const box = new TextInputBuilder().setCustomId(f.id).setStyle(f.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(f.required ?? true);
    if (f.placeholder) box.setPlaceholder(f.placeholder.slice(0, 100));
    if (f.value) box.setValue(f.value.slice(0, f.max ?? 4000));
    if (f.min !== undefined) box.setMinLength(f.min);
    if (f.max !== undefined) box.setMaxLength(f.max);
    return label.setTextInputComponent(box);
  }));
}

/** A submitted form: handled like a button press on its session, with what was typed in ctx.form. */
export async function onModal(deps: Deps, i: ModalSubmitInteraction): Promise<void> {
  const ctx = ctxFor(deps, i.guildId, i.channelId, i.user, i.memberPermissions);
  ctx.form = {};
  for (const [k, f] of i.fields.fields) {   // a text box has a value, a dropdown the values picked
    if ('values' in f && Array.isArray(f.values)) ctx.form[k] = String(f.values[0] ?? '');
    else if ('value' in f) ctx.form[k] = String(f.value ?? '');
  }
  const r = press(ctx, i.customId);
  if (r.update && i.isFromMessage()) await i.update(payload(r.update, i.message));
  else if (r.notice && !r.followUp) { await i.reply({ content: r.notice, flags: MessageFlags.Ephemeral }); return; }
  else if (i.isFromMessage()) await i.deferUpdate();
  else await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (r.notice) await i.followUp({ content: r.notice, flags: MessageFlags.Ephemeral });
  if (r.followUp) {
    const sent = await i.followUp(payload(r.followUp, undefined, !!r.followUp.ephemeral));
    afterSend(deps, r.followUp, sent, (p) => sent.edit(payload(p, sent)));
  }
}

export async function onButton(deps: Deps, i: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  if (i.isButton() && i.customId === 'updates:role') return toggleUpdateRole(deps, i);
  // a dropdown presses its id with the picked value on the end
  const id = i.isStringSelectMenu() ? `${i.customId}:${i.values[0] ?? ''}` : i.customId;
  const r = press(ctxFor(deps, i.guildId, i.channelId, i.user, i.memberPermissions), id);
  if (r.modal) { await i.showModal(modalOf(r.modal)); return; }   // a form has to be the first answer to a press
  if (r.update) {
    await i.update(payload(r.update, i.message));
    if (r.update.live || r.update.later) afterSend(deps, r.update, i.message, (p) => i.editReply(payload(p, i.message)));   // e.g. reels that keep spinning
  } else if (r.notice && !r.followUp) { await i.reply({ content: r.notice, flags: MessageFlags.Ephemeral }); return; }
  else await i.deferUpdate();
  if (r.notice) await i.followUp({ content: r.notice, flags: MessageFlags.Ephemeral });
  if (r.followUp) {
    const sent = await i.followUp(payload(r.followUp, undefined, !!r.followUp.ephemeral));
    afterSend(deps, r.followUp, sent, (p) => sent.edit(payload(p, sent)));
  }
}

const TYPES = { string: ApplicationCommandOptionType.String, integer: ApplicationCommandOptionType.Integer, user: ApplicationCommandOptionType.User } as const;

/** The slash command definitions Discord needs. */
/**
 * Discord allows 100 slash commands. The moderator commands share one instead: /mod <command line>, run exactly
 * like the r! version (r!give @Ana 500 → /mod give @Ana 500). They still work with the prefix as before.
 */
export const MOD_SLASH = 'mod';
export function slashBody(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const mod = {
    name: MOD_SLASH, description: 'Moderator commands, typed like the r! version: give @player 500, freeze @player, wipe...', dm_permission: false,
    default_member_permissions: String(PermissionFlagsBits.ManageGuild),
    options: [{ name: 'command', description: 'The command and what follows it, e.g. "give @Ana 500"', type: TYPES.string, required: true }]
  };
  return [...commands.filter((c) => !c.hidden && !c.helperOf && c.system !== 'admin').map((c) => ({
    name: c.name,
    description: c.description.slice(0, 100),
    dm_permission: !c.guildOnly,
    options: (c.options ?? []).map((o) => ({ name: o.name, description: o.description.slice(0, 100), type: TYPES[o.type], required: !!o.required }))
  })), mod] as RESTPostAPIChatInputApplicationCommandsJSONBody[];
}

/** The "Get update pings" button on update posts: gives or takes the updates role. */
async function toggleUpdateRole(deps: Deps, i: ButtonInteraction): Promise<void> {
  const roleId = deps.config.updatesRoleId;
  const member = i.guild ? await i.guild.members.fetch(i.user.id).catch(() => null) : null;
  if (!roleId || !member) { await i.reply({ content: 'Update pings are not set up here.', flags: MessageFlags.Ephemeral }); return; }
  try {
    if (member.roles.cache.has(roleId)) { await member.roles.remove(roleId); await i.reply({ content: 'You will no longer be pinged for updates.', flags: MessageFlags.Ephemeral }); }
    else { await member.roles.add(roleId); await i.reply({ content: 'You will be pinged when an update goes live.', flags: MessageFlags.Ephemeral }); }
  } catch {
    await i.reply({ content: 'The bot cannot manage that role. A moderator needs to give the bot Manage Roles, above the updates role.', flags: MessageFlags.Ephemeral });
  }
}

/** For test/bug-sweep.ts: the exact payloads Discord would get. */
export const forSweep = { payload, modalOf };
