// The Play Hub (activity/) keeps its own copy of the bot's emoji list, because Discord only lets the Activity
// load its own files. The copy has to match bot/emojis/pix.json, or some emojis stay plain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('activity/pix.json matches bot/emojis/pix.json', () => {
  const root = join(__dirname, '..', '..', '..');
  const a = JSON.parse(readFileSync(join(root, 'activity', 'pix.json'), 'utf8'));
  const b = JSON.parse(readFileSync(join(root, 'bot', 'emojis', 'pix.json'), 'utf8'));
  assert.deepEqual(a, b, 'copy bot/emojis/pix.json to activity/pix.json');
});
