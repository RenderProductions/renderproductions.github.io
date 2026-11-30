// Suggestion forums (Nov 30): moderators pick a forum, and every new post there gets the market's up and down arrows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { find } from '../src/commands';
import type { Ctx } from '../src/commands/types';
import { suggestionForum } from '../src/commands/suggestions';
import { botConfig } from '../src/config';
import { seededRng } from '../src/core/rng';
import { execute } from '../src/discord/router';
import { setCustomEmojis } from '../src/discord/emoji';
import { voteOnSuggestion } from '../src/discord/suggestions';

const G = 'g1', FORUM = '123456789012345678';
function setup() {
  const db = freshDb();
  const ctx = (isMod: boolean): Ctx => ({ db, config: botConfig(), rng: seededRng(1), now: Date.now(), guildId: G, channelId: 'c', user: { id: 'u', name: 'u' }, isOwner: false, isMod, notes: [] });
  const run = (forum: string, isMod = true) => execute(find('suggestions')!, ctx(isMod), forum ? { forum } : {});
  return { db, run };
}
const text = (r: unknown) => JSON.stringify(r);

test('moderators set the forum by mention or ID, and turn it off', async () => {
  const { db, run } = setup();
  assert.match(text(await run('')), /Off/);
  assert.match(text(await run(`<#${FORUM}>`, false)), /restricted to moderators/);
  assert.equal(suggestionForum(db, G), null);
  assert.match(text(await run(`<#${FORUM}>`)), new RegExp(`<#${FORUM}>`));
  assert.equal(suggestionForum(db, G), FORUM);
  await run('987654321098765432'); assert.equal(suggestionForum(db, G), '987654321098765432');
  assert.match(text(await run('general')), /Mention the forum/);
  await run('off'); assert.equal(suggestionForum(db, G), null);
});

test('a new post in the suggestion forum gets up then down; anything else is left alone', async () => {
  const { db, run } = setup();
  await run(`<#${FORUM}>`);
  setCustomEmojis([{ name: 'rc_up', id: '1' }, { name: 'rc_down', id: '2' }]);
  const post = (parentId: string) => {
    const reacted: string[] = [];
    const thread = { guildId: G, parentId, fetchStarterMessage: async () => ({ react: async (e: string) => { reacted.push(e); } }) };
    return { thread: thread as never, reacted };
  };
  const p = post(FORUM);
  assert.equal(await voteOnSuggestion(db, p.thread, true), true);
  assert.deepEqual(p.reacted, ['<:rc_up:1>', '<:rc_down:2>'], 'up first, so it sits on the left');
  const other = post('555555555555555555');
  assert.equal(await voteOnSuggestion(db, other.thread, true), false);
  const old = post(FORUM);
  assert.equal(await voteOnSuggestion(db, old.thread, false), false, 'a post the bot only just saw (not new) is skipped');
  assert.deepEqual([...other.reacted, ...old.reacted], []);
});
