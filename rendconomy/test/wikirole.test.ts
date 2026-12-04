import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wikiAccess } from '../src/site/wikirole';

test('Wiki roles: contributor, owner, bot owner, and neither', () => {
  assert.deepEqual(wikiAccess(['Member', 'Wiki Contributor'], false), { owner: false, contributor: true });
  assert.deepEqual(wikiAccess(['wiki owner '], false), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki: Administrator'], false), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki: Contributor'], false), { owner: false, contributor: true });
  assert.deepEqual(wikiAccess([], true), { owner: true, contributor: true });
  assert.deepEqual(wikiAccess(['Wiki Fan', 'Contributor'], false), { owner: false, contributor: false });
});
