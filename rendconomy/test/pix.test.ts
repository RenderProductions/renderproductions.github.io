// The auto-pixel layer (the emoji deep dive, Nov 29): one map from standard emojis to the bot's art, shared with the
// site, and every emoji in the code covered by it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EMOJI_DIR, PIX, pixOne, pixText, setCustomEmojis } from '../src/discord/emoji';

const SRC = path.join(__dirname, '..', '..', 'src');
// Not covered on purpose: TODD's eerie reactions stay stock, and 🐠 stands in for several fish that each have their own art.
const UNMAPPED = new Set(['🫥', '📡', '🐠']);

test('every emoji in the map has art, and the site uses the same map', () => {
  for (const [e, name] of Object.entries(PIX)) assert.ok(fs.existsSync(path.join(EMOJI_DIR, `rc_${name}.png`)), `${e} → rc_${name}.png is missing`);
  const rv = fs.readFileSync(path.join(EMOJI_DIR, '..', '..', 'rv.js'), 'utf8');
  const block = /var PIX = \{([\s\S]*?)\n {2}\};/.exec(rv)?.[1] ?? '';
  const site = Object.fromEntries([...block.matchAll(/'([^']+)': '([a-z0-9_]+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(site, PIX, 'rv.js is out of date: run python3 tools/sync-pix.py');
});

test('every standard emoji in the code has pixel art', () => {
  const missing: string[] = [];
  const walk = (d: string): void => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) {
        for (const m of fs.readFileSync(p, 'utf8').matchAll(/\p{Extended_Pictographic}(?:‍\p{Extended_Pictographic})*/gu)) {
          const k = m[0].replace(/️/g, '');
          if (!PIX[k] && !UNMAPPED.has(k)) missing.push(`${k} in ${path.relative(SRC, p)}`);
        }
      }
    }
  };
  walk(SRC);
  assert.deepEqual([...new Set(missing)], [], 'draw these (tools/emoji-art) and add them to bot/emojis/pix.json');
});

test('pixText swaps emojis for the art, outside code, within the limit', () => {
  assert.equal(pixText('🛡️ Shielded'), '🛡️ Shielded', 'nothing changes before the art is loaded');
  setCustomEmojis([{ name: 'rc_shield', id: '1' }, { name: 'rc_sq_green', id: '1234567890123456789' }, { name: 'rc_farmhand', id: '3' }]);
  assert.equal(pixText('🛡️ Shielded'), '<:rc_shield:1> Shielded');
  assert.equal(pixText('🛡 and 🧑‍🌾'), '<:rc_shield:1> and <:rc_farmhand:3>');
  assert.equal(pixText('see `🛡️` and ```\n🛡️\n``` 🛡️'), 'see `🛡️` and ```\n🛡️\n``` <:rc_shield:1>');
  assert.equal(pixText('🐠 no art loaded'), '🐠 no art loaded');
  const grid = '🟩'.repeat(100);
  assert.equal(pixText(grid, 2000), grid, 'a grid that would pass the limit keeps its standard emojis');
  assert.equal(pixOne('🛡️'), '<:rc_shield:1>');
  assert.equal(pixOne('🐠'), '🐠');
});

test('webhook posts get standard emojis back (webhooks can\'t show the bot\'s own)', async () => {
  const { unpix, unpixDeep } = await import('../src/discord/emoji');
  assert.equal(unpix('<:rc_snowday:1> Snow Day · <:rc_fishing:2> Fish Frenzy'), '❄️ Snow Day · 🎣 Fish Frenzy');
  assert.deepEqual(unpixDeep({ embeds: [{ description: '<:rc_shield:3> ok' }] }), { embeds: [{ description: '🛡 ok' }] });
});
