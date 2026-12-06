// Cards: Discord's newer message layout (Components V2), used for every message with buttons or a dropdown. Instead of an embed with
// rows of controls hanging under it, everything sits in one container: the embed's color down the edge, its
// thumbnail in the corner, its text, a divider, then the dropdowns and buttons inside the card.
// A message sent as a card stays a card (Discord can't turn it back into an embed), so edits to a card are cards too.
import { ComponentType, SeparatorSpacingSize, type APIEmbed, type APIMessageTopLevelComponent, type APIComponentInContainer, type APIActionRowComponent, type APIComponentInMessageActionRow } from 'discord.js';
import type { Button, ListRow, ReplyObject } from '../commands/types';

const LIMIT = 4000;   // Discord counts every character of text on a card together

type Row = APIActionRowComponent<APIComponentInMessageActionRow>;
type Pix = (text: string, max: number) => string;

/** Does this reply carry a dropdown? (Those become cards, and so do replies that ask to.) */
export const hasDropdown = (buttons?: Button[][]): boolean => !!buttons?.some((r) => r.some((b) => !!b.options));
/** Every new message with buttons or a dropdown is a card now (Components V2), as is any reply that asks to be. */
export const wantsCard = (r: ReplyObject): boolean => !!r.buttons?.some((row) => row.length) || !!r.card || !!r.list?.length;

const MAX_COMPONENTS = 40;   // Discord counts every component on a message, nested ones too

/** Where a card can't be used: the list's text goes under the last embed and its buttons into rows (5 at most). */
export function flattenList(r: ReplyObject): ReplyObject {
  if (!r.list?.length) return r;
  const { list, ...rest } = r;
  const embeds = (rest.embeds ?? []).map((e) => ({ ...e }));
  const text = list.map((x) => x.text).join('\n');
  if (embeds.length) { const e = embeds[embeds.length - 1]!; e.description = [e.description, text].filter(Boolean).join('\n\n'); }
  else rest.content = [rest.content, text].filter(Boolean).join('\n');
  const rows = [...(rest.buttons ?? [])];
  const loose = list.map((x) => x.button).filter((b): b is Button => !!b);
  for (let i = 0; i < loose.length && rows.length < 5; i += 5) rows.splice(Math.max(0, rows.length - 1), 0, loose.slice(i, i + 5));   // above the nav row
  return { ...rest, embeds, buttons: rows };
}

type Accessory = Extract<APIComponentInContainer, { type: ComponentType.Section }>['accessory'];
/** Counts a card's components the way Discord does. */
const countOf = (cs: { components?: unknown[]; accessory?: unknown }[]): number =>
  cs.reduce((n, c) => n + 1 + (c.accessory ? 1 : 0) + (Array.isArray(c.components) ? countOf(c.components as { components?: unknown[] }[]) : 0), 0);

const divider = (): APIComponentInContainer => ({ type: ComponentType.Separator, divider: true, spacing: SeparatorSpacingSize.Small });

/** A title as a link. Discord won't make a link out of text with a custom emoji in it (it shows the raw
 *  markdown instead), and the bot's standard emojis become custom ones on the way out (pixText), so every emoji
 *  at the front stays outside the link, and any others are left out of it. */
const EMOJI = String.raw`(?:<a?:\w+:\d+>|(?:\p{Extended_Pictographic}|[\u2600-\u27BF\u2B00-\u2BFF])\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)`;
const LEAD = new RegExp(`^((?:${EMOJI}\\s*)*)([\\s\\S]*)$`, 'u');
const ANY = new RegExp(EMOJI, 'gu');
const KEEP = '⬡⬢◆▲▼★☆';   // symbols that stay text (pixText leaves them alone)
export function linked(title: string, url: string): string {
  const [, emoji = '', rest = title] = LEAD.exec(title) ?? [];
  const text = rest.replace(ANY, (m) => KEEP.includes(m) ? m : '').replace(/[[\]]/g, '').replace(/\s{2,}/g, ' ').trim();
  return text ? `${emoji}[${text}](${url})` : title;
}

/** An embed's text in the order a card shows it. Inline fields with one-line values sit one per line, "**Name:** value". */
function embedText(e: APIEmbed): { top: string; rest: string; foot: string } {
  const head = [e.author?.name ? `-# ${e.author.name}` : '', e.title ? `### ${e.url ? linked(e.title, e.url) : e.title}` : ''].filter(Boolean).join('\n');
  const top = [head, e.description ?? ''].filter(Boolean).join('\n');
  const parts: string[] = [];
  let compact: string[] = [];
  const flush = () => { if (compact.length) { parts.push(compact.join('\n')); compact = []; } };
  for (const f of e.fields ?? []) {
    const name = f.name.replace(/^​$/, '').trim(), value = f.value.trim();
    if (f.inline && !value.includes('\n')) { compact.push(name ? `**${name}:** ${value}` : value); continue; }
    flush();
    parts.push(name ? `**${name}**\n${value}` : value);
  }
  flush();
  return { top, rest: parts.join('\n\n'), foot: e.footer?.text ? `-# ${e.footer.text}` : '' };
}

/** Fits the card's text under Discord's limit, swapping in the bot's emoji art where there's room. */
function budget(pix: Pix) {
  let left = LIMIT;
  return (text: string): string => {
    if (!text || left <= 0) return '';
    const raw = text.length > left ? text.slice(0, Math.max(0, left - 1)) + '…' : text;
    const out = pix(raw, left);
    left -= out.length;
    return out;
  };
}

/** A reply as cards: its content on top, one card per embed, the controls inside the last card. */
export function toCard(content: string | undefined, embeds: APIEmbed[], controls: Row[], pix: Pix, items: ListRow[] = [], button?: (b: Button) => Accessory): APIMessageTopLevelComponent[] {
  const take = budget(pix);
  const out: APIMessageTopLevelComponent[] = [];
  const listRows = items;
  if (content) { const t = take(content); if (t) out.push({ type: ComponentType.TextDisplay, content: t }); }
  const list = embeds.length ? embeds : [{} as APIEmbed];
  list.forEach((e, i) => {
    const inside: APIComponentInContainer[] = [];
    const { top, rest, foot } = embedText(e);
    const topText = take(top);
    if (e.thumbnail?.url && topText) {
      inside.push({ type: ComponentType.Section, components: [{ type: ComponentType.TextDisplay, content: topText }], accessory: { type: ComponentType.Thumbnail, media: { url: e.thumbnail.url } } });
    } else if (topText) inside.push({ type: ComponentType.TextDisplay, content: topText });
    const restText = take(rest);
    if (restText) inside.push({ type: ComponentType.TextDisplay, content: restText });
    if (i === list.length - 1) {
      // the list: one section per row with its button beside it, unless that would pass Discord's component limit
      const rows = listRows;
      const room = MAX_COMPONENTS - countOf(out as never) - countOf(inside as never) - countOf(controls as never) - 4;   // the container, two dividers, the footer
      if (rows.length && button && rows.length * 3 <= room) {
        inside.push(divider());
        for (const row of rows) {
          const t = take(row.text);
          if (!t) continue;
          inside.push(row.button ? { type: ComponentType.Section, components: [{ type: ComponentType.TextDisplay, content: t }], accessory: button(row.button) } : { type: ComponentType.TextDisplay, content: t });
        }
      } else if (rows.length) { const t = take(rows.map((r) => r.text).join('\n')); if (t) inside.push({ type: ComponentType.TextDisplay, content: t }); }
    }
    if (e.image?.url) inside.push({ type: ComponentType.MediaGallery, items: [{ media: { url: e.image.url } }] });
    const footText = take(foot);
    if (footText) inside.push({ type: ComponentType.TextDisplay, content: footText });
    if (i === list.length - 1 && controls.length) { if (inside.length) inside.push(divider()); inside.push(...controls); }
    if (!inside.length) inside.push({ type: ComponentType.TextDisplay, content: '​' });
    out.push({ type: ComponentType.Container, ...(typeof e.color === 'number' ? { accent_color: e.color } : {}), components: inside });
  });
  return out;
}

/** An existing card with new controls (or none): the text stays as it is. */
export function swapControls(existing: APIMessageTopLevelComponent[], controls: Row[]): APIMessageTopLevelComponent[] {
  const out = existing.filter((c) => c.type !== ComponentType.ActionRow).map((c) => ({ ...c })) as APIMessageTopLevelComponent[];
  const last = [...out].reverse().find((c) => c.type === ComponentType.Container) as { components: APIComponentInContainer[] } | undefined;
  if (!last) return controls.length ? [...out, ...controls] : out;
  const inside: APIComponentInContainer[] = last.components.filter((c) => c.type !== ComponentType.ActionRow);
  while (inside.length && inside[inside.length - 1]!.type === ComponentType.Separator) inside.pop();   // the divider above the old controls
  if (controls.length) inside.push(divider(), ...controls);
  last.components = inside.length ? inside : [{ type: ComponentType.TextDisplay, content: '​' }];
  return out;
}
