import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentType } from 'discord.js';
import { hasDropdown, linked, swapControls, toCard } from '../src/discord/card';

const pix = (t: string) => t;
const row = (id: string) => ({ type: ComponentType.ActionRow, components: [{ type: ComponentType.StringSelect, custom_id: id, options: [{ label: 'A', value: 'a' }] }] }) as never;
const texts = (c: unknown): string[] => JSON.stringify(c).match(/"content":"((?:[^"\\]|\\.)*)"/g)?.map((m) => JSON.parse(m.slice(10))) ?? [];

test('Cards: only replies with a dropdown become cards', () => {
  assert.equal(hasDropdown([[{ id: 'x', label: 'Go' }]]), false);
  assert.equal(hasDropdown([[{ id: 'x', label: 'Go' }], [{ id: 's', label: 'Pick', options: [{ label: 'A', value: 'a' }] }]]), true);
  assert.equal(hasDropdown(undefined), false);
});

test('Cards: an embed becomes one card with its color, thumbnail, text, footer and the controls inside', () => {
  const [card] = toCard(undefined, [{
    color: 0x3ddc84, title: 'Your inventory', description: 'Pick something to use.', thumbnail: { url: 'https://cdn.example/rc_bag.png' },
    fields: [{ name: 'Polys', value: '⬡500', inline: true }, { name: 'Bank', value: '⬡2,000', inline: true }, { name: 'Ready to use', value: '🎣 Rod\n🍀 Charm' }],
    footer: { text: 'Page 1 of 2' }
  }], [row('inv')], pix) as { type: number; accent_color: number; components: { type: number; accessory?: { media: { url: string } } }[] }[];
  assert.equal(card!.type, ComponentType.Container);
  assert.equal(card!.accent_color, 0x3ddc84);
  const kinds = card!.components.map((c) => c.type);
  assert.deepEqual(kinds, [ComponentType.Section, ComponentType.TextDisplay, ComponentType.TextDisplay, ComponentType.Separator, ComponentType.ActionRow]);
  assert.equal(card!.components[0]!.accessory!.media.url, 'https://cdn.example/rc_bag.png');
  assert.deepEqual(texts(card), ['### Your inventory\nPick something to use.', '**Polys:** ⬡500\n**Bank:** ⬡2,000\n\n**Ready to use**\n🎣 Rod\n🍀 Charm', '-# Page 1 of 2']);
});

test('Cards: never more than 4,000 characters of text, and content goes above the card', () => {
  const out = toCard('Hello!', [{ description: 'x'.repeat(3000), fields: [{ name: 'Big', value: 'y'.repeat(1024) }, { name: 'Bigger', value: 'z'.repeat(1024) }] }], [], pix);
  assert.equal((out[0] as { type: number }).type, ComponentType.TextDisplay);
  const total = texts(out).join('').length;
  assert.ok(total <= 4000, `${total} characters`);
});

test('Cards: swapping controls keeps the text and replaces (or clears) the dropdowns', () => {
  const card = toCard(undefined, [{ title: 'Remind', description: 'What should I remind you about?' }], [row('a')], pix);
  const swapped = swapControls(card, [row('b')]) as { components: { type: number; components?: { custom_id: string }[] }[] }[];
  const inside = swapped[0]!.components;
  assert.deepEqual(inside.map((c) => c.type), [ComponentType.TextDisplay, ComponentType.Separator, ComponentType.ActionRow]);
  assert.equal(inside[2]!.components![0]!.custom_id, 'b');
  const cleared = swapControls(card, []) as { components: { type: number }[] }[];
  assert.deepEqual(cleared[0]!.components.map((c) => c.type), [ComponentType.TextDisplay], 'the divider above the controls goes with them');
  assert.deepEqual(texts(cleared), ['### Remind\nWhat should I remind you about?']);
});

test('a linked title keeps its emoji outside the link, so Discord still makes it a link', () => {
  assert.equal(linked('<:rc_toolbox:1576520451558088764> Odd job', 'https://x.test/'), '<:rc_toolbox:1576520451558088764> [Odd job](https://x.test/)');
  assert.equal(linked('Balance', 'https://x.test/'), '[Balance](https://x.test/)');
  assert.equal(linked('Ruby [rare] <:a:1>', 'https://x.test/'), '[Ruby rare](https://x.test/)');
  assert.equal(linked('🧰 Odd job', 'https://x.test/'), '🧰 [Odd job](https://x.test/)', 'standard emojis become custom ones later, so they stay out too');
  assert.equal(linked('Sold for ⬡500 🎉', 'https://x.test/'), '[Sold for ⬡500](https://x.test/)');
});
