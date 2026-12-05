import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import { RESERVE, transfer, wallet } from '../src/core/ledger';
import { player } from '../src/core/economy';
import { polygons } from '../src/core/money';
import { approve, cleanBlurb, contrast, found, getCompany, setBlurb, setColor } from '../src/companies/companies';
import { companiesSnapshot } from '../src/site/publish';

const setup = () => {
  const db = freshDb();
  player(db, 'g', 'o', 0);
  transfer(db, { from: RESERVE, to: wallet('g', 'o'), cents: polygons(10_000), reason: 't' });
  found(db, 'g', 'o', 'Owner', 'MEOW', 'Cat Corp', ['RRM']);
  approve(db, 'MEOW');
  return db;
};

test('a company description is cleaned, capped and published', () => {
  const db = setup();
  const c = getCompany(db, 'MEOW')!;
  assert.equal(cleanBlurb('Hi <@123> @everyone see https://evil.example now'), 'Hi see now');
  assert.equal(setBlurb(db, c, 'We **purr**.\n\n\n\n- naps\n- snacks'), 'We **purr**.\n\n- naps\n- snacks');
  assert.throws(() => setBlurb(db, c, 'x'.repeat(501)), /at most 500/);
  assert.throws(() => setBlurb(db, c, '<@1> https://a.b'), /Write something/);
  const snap = companiesSnapshot(db) as { companies: { ticker: string; blurb: string | null; color: string | null }[] };
  assert.equal(snap.companies.find((x) => x.ticker === 'MEOW')!.blurb, 'We **purr**.\n\n- naps\n- snacks');
  setBlurb(db, c, null);
  assert.equal(getCompany(db, 'MEOW')!.blurb, null);
});

test('a page color must be a readable hex', () => {
  const db = setup();
  const c = getCompany(db, 'MEOW')!;
  assert.equal(setColor(db, c, 'F9C'), '#ff99cc');
  assert.equal(getCompany(db, 'MEOW')!.color, '#ff99cc');
  assert.throws(() => setColor(db, c, '#202020'), /too dark/);
  assert.throws(() => setColor(db, c, 'red; background:url(x)'), /hex color/);
  assert.ok(contrast('#3ddc84') > 4.5 && contrast('#000000') < 1.1);
  assert.equal(setColor(db, c, null), null);
});
