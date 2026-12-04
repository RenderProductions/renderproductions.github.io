import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wikiAccess, wikiBadge } from '../src/site/wikirole';
import { profilesSnapshot } from '../src/site/publish';
import { freshDb } from './helpers';

test('Wiki roles: contributor, owner, bot owner, and neither', () => {
  assert.deepEqual(wikiAccess(['Member', 'Wiki Contributor'], false), { owner: false, contributor: true });
  assert.deepEqual(wikiAccess(['wiki owner '], false), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki: Administrator'], false), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki: Contributor'], false), { owner: false, contributor: true });
  assert.deepEqual(wikiAccess([], true), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki Fan', 'Contributor'], false), { owner: false, contributor: false });
});

test('Wiki badges: admin over contributor, and on the published profile', () => {
  assert.equal(wikiBadge({ owner: true, contributor: true }), 'admin');
  assert.equal(wikiBadge({ owner: false, contributor: true }), 'contributor');
  assert.equal(wikiBadge({ owner: false, contributor: false }), null);
  const db = freshDb();
  db.run("INSERT INTO players (guild_id, user_id, joined_at) VALUES ('g', 'u1', 1), ('g', 'u2', 1), ('g', 'u3', 1)");
  const snap = profilesSnapshot(db, { wiki: (id) => (id === 'u1' ? 'contributor' : id === 'u2' ? 'admin' : null) }) as { users: Record<string, { wiki?: string }> };
  assert.equal(snap.users.u1!.wiki, 'contributor');
  assert.equal(snap.users.u2!.wiki, 'admin');
  assert.equal(snap.users.u3!.wiki, undefined);
});
