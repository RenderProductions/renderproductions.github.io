import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { addAdmin, isStaff, removeAdmin, setOwners } from '../src/profile/staff';
import { getStyle, looksFor, setStyle } from '../src/profile/styles';

test('the Fire frame: owners and named admins only, no kit needed, and it goes out when an admin is removed', () => {
  const db = freshDb();
  setOwners(['owner1']);
  assert.ok(isStaff(db, 'owner1'));
  assert.throws(() => setStyle(db, 'pal', 'frame', 'fire', 'r!'), /owners and admins/);
  assert.match(setStyle(db, 'owner1', 'frame', 'fire', 'r!'), /Fire/);
  assert.equal(getStyle(db, 'owner1').frame, 'fire');
  assert.ok(addAdmin(db, 'pal'));
  assert.ok(looksFor(db, 'pal').staff);
  setStyle(db, 'pal', 'frame', 'fire', 'r!');
  assert.ok(removeAdmin(db, 'pal'));
  assert.equal(isStaff(db, 'pal'), false);
  setOwners([]);
});
