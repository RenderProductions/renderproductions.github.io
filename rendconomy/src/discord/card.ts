// Cards: Discord's newer message layout (Components V2), used for panels with a dropdown. Instead of an embed with
// rows of controls hanging under it, everything sits in one container: the embed's color down the edge, its
// thumbnail in the corner, its text, a divider, then the dropdowns and buttons inside the card.
// A message sent as a card stays a card (Discord can't turn it back into an embed), so edits to a card are cards too.
import { ComponentType, SeparatorSpacingSize, type APIEmbed, type APIMessageTopLevelComponent, type APIComponentInContainer, type APIActionRowComponent, type APIComponentInMessageActionRow } from 'discord.js';
import type { Button } from '../commands/types';

const LIMIT = 4000;   // Discord counts every character of text on a card together

type Row = APIActionRowComponent<APIComponentInMessageActionRow>;
type Pix = (text: string, max: number) => string;

/** Does this reply carry a dropdown? (Only those become cards.) */
export const hasDropdown = (buttons?: Button[][]): boolean => !!buttons?.some((r) => r.some((b) => !!b.options));

const divider = (): APIComponentInContainer => ({ type: ComponentType.Separator, divider: true, spacing: SeparatorSpacingSize.Small });

/** An embed's text in the order a card shows it. Inline fields with one-line values sit one per line, "**Name:** value". */
function embedText(e: APIEmbed): { top: string; rest: string; foot: string } {
  const head = [e.author?.name ? `-# ${e.author.name}` : '', e.title ? `### ${e.url ? `[${e.title}](${e.url})` : e.title}` : ''].filter(Boolean).join('\n');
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
export function toCard(content: string | undefined, embeds: APIEmbed[], controls: Row[], pix: Pix): APIMessageTopLevelComponent[] {
  const take = budget(pix);
  const out: APIMessageTopLevelComponent[] = [];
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
