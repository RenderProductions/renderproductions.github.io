import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentType } from 'discord.js';
import { flattenList, toCard, wantsCard } from '../src/discord/card';

const btn = (id: string) => ({ label: 'Buy 1', id });
const acc = (b: { label: string; id: string }) => ({ type: ComponentType.Button, style: 3, label: b.label, custom_id: b.id }) as never;
const count = (cs: { components?: unknown[]; accessory?: unknown }[]): number => cs.reduce((n, c) => n + 1 + (c.accessory ? 1 : 0) + (Array.isArray(c.components) ? count(c.components as never) : 0), 0);

test('every message with buttons is a card now; plain text stays plain', () => {
  assert.equal(wantsCard({ embeds: [{ title: 'x' }] }), false);
  assert.equal(wantsCard({ embeds: [{ title: 'x' }], buttons: [[btn('a')]] }), true);
  assert.equal(wantsCard({ embeds: [{ title: 'x' }], buttons: [] }), false);
  assert.equal(wantsCard({ embeds: [{ title: 'x' }], card: true }), true);
});

test('a list sits beside its buttons on a card, and falls back to text past Discord\'s 40 components', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ text: `item ${i}`, button: btn(`b${i}`) }));
  const card = toCard(undefined, [{ title: 'Shop', description: 'hi' }], [], (t) => t, rows, acc);
  const inside = (card[0] as { components: { type: number }[] }).components;
  assert.equal(inside.filter((c) => c.type === ComponentType.Section).length, 8);
  assert.ok(count(card as never) <= 40);
  const big = toCard(undefined, [{ title: 'Shop' }], [], (t) => t, Array.from({ length: 20 }, (_, i) => ({ text: `item ${i}`, button: btn(`b${i}`) })), acc);
  assert.equal((big[0] as { components: { type: number }[] }).components.filter((c) => c.type === ComponentType.Section).length, 0, 'too many: plain text');
  assert.ok(count(big as never) <= 40);
});

test('where cards can\'t go, a list becomes lines and rows of buttons above the last row', () => {
  const r = flattenList({ embeds: [{ title: 'Shop', description: 'top' }], buttons: [[btn('nav')]], list: [{ text: 'a', button: btn('x') }, { text: 'b' }] });
  assert.equal(r.embeds![0]!.description, 'top\n\na\nb');
  assert.deepEqual(r.buttons!.map((row) => row.map((b) => b.id)), [['x'], ['nav']]);
  assert.equal(r.list, undefined);
});
