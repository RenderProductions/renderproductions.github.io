import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import fs from 'node:fs';
import { setCustomEmojis, EMOJI_DIR } from '../src/discord/emoji';
import { PATCH_NOTES_FILE, EDIT_WINDOW_MS, allUpdates, editsDue, entryHash, forgetPost, markEdited, pendingFor, rememberPost, vanished, findUpdate, livePending, newestUpdate, pendingUpdates, readAllUpdates, readNewestUpdate, toMarkdown, updateEmbed } from '../src/site/updates';

test('the real patch notes page parses into an update', () => {
  assert.ok(fs.existsSync(PATCH_NOTES_FILE), 'the bot finds patch-notes/index.html in the repo');
  const u = readNewestUpdate()!;
  assert.ok(u.id && u.title && u.sections.length > 0, JSON.stringify(u).slice(0, 200));
  const e = updateEmbed(u);
  const size = (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.fields ?? []).reduce((s, f) => s + f.name.length + f.value.length, 0) + (e.footer?.text.length ?? 0);
  assert.ok(size <= 6000, `within Discord's 6,000 characters (${size})`);
  for (const f of e.fields ?? []) assert.ok(f.value.length <= 1024 && f.name.length <= 256);
  assert.match(e.url!, /patch-notes\/#/);
});

test('HTML becomes Discord markdown', () => {
  assert.equal(toMarkdown('<span class="tag new">NEW</span><span><strong>Fishing</strong> with <code>r!fish</code> &amp; more</span>'), '🆕 **Fishing** with `r!fish` & more');
  const u = newestUpdate(`<article class="log release" id="x"><div class="label"><span class="tag live">LATEST</span><span>Dec 2026</span></div><h2>Big One</h2><p>Intro.</p><h3>A</h3><ul><li>one</li><li>two</li></ul><p>Thanks.</p></article><article class="log" id="old"><h2>Old</h2></article>`)!;
  assert.deepEqual([u.id, u.title, u.date, u.intro, u.outro], ['x', 'Big One', 'Dec 2026', 'Intro.', 'Thanks.']);
  assert.deepEqual(u.sections, [{ heading: 'A', items: ['one', 'two'] }]);
});

test('update posts use the bot\'s own emojis once they are uploaded, and flag hotfixes', () => {
  const html = '<article class="log release" id="x"><div class="label"><span class="tag live">LATEST</span><span class="tag fix">HOTFIX</span><span>November 2026</span></div><h2>Fix</h2><p>Intro.</p>'
    + '<h3>A</h3><ul><li><span class="tag fix">FIXED</span><span>One</span></li><li><span class="tag removed">REMOVED</span><span>Two</span></li></ul></article>';
  let u = newestUpdate(html)!;
  assert.equal(u.hotfix, true);
  assert.equal(u.date, 'November 2026');
  assert.deepEqual(u.sections[0]!.items, ['🩹 One', '🗑️ Two'], 'standard emojis until uploaded');
  assert.match(updateEmbed(u).description!, /^🔥 \*\*Hotfix\*\*/);
  assert.deepEqual(setCustomEmojis([{ name: 'rc_fixed', id: '123' }, { name: 'rc_hotfix', id: '456' }, { name: 'something_else', id: '9' }]), ['fixed', 'hotfix']);
  u = newestUpdate(html)!;
  assert.deepEqual(u.sections[0]!.items, ['<:rc_fixed:123> One', '🗑️ Two']);
  assert.match(updateEmbed(u).description!, /^<:rc_hotfix:456> \*\*Hotfix\*\*/);
});

test('an emoji image on the patch notes page becomes the bot\'s emoji in the post', () => {
  assert.equal(toMarkdown('<img class="emoji" data-emoji="hotfix" src="/bot/emojis/rc_hotfix.png" alt=""><strong>Hotfix:</strong> quick'), '<:rc_hotfix:456> **Hotfix:** quick');
  assert.equal(toMarkdown('<img class="emoji" data-emoji="nope" src="x.png">Text'), 'Text', 'unknown names are dropped');
});

test('restarts post every entry added since the last post, oldest first; /announce finds entries by name', () => {
  const page = ['c', 'b', 'a'].map((id) => `<article class="log release" id="${id}"><h2>Entry ${id.toUpperCase()}</h2><p>x</p></article>`).join('');
  const all = allUpdates(page);
  assert.deepEqual(all.map((e) => e.id), ['c', 'b', 'a']);
  assert.deepEqual(pendingUpdates(all, 'a').map((e) => e.id), ['b', 'c'], 'both new ones, oldest first');
  assert.deepEqual(pendingUpdates(all, 'c'), [], 'nothing new');
  assert.deepEqual(pendingUpdates(all, null).map((e) => e.id), ['c'], 'a fresh bot posts only the newest');
  assert.deepEqual(pendingUpdates(all, 'gone').map((e) => e.id), ['c']);
  assert.equal(findUpdate(all, 'entry b')!.id, 'b');
  assert.equal(findUpdate(all, '')!.id, 'c');
  assert.equal(findUpdate(all, 'nope'), null);
  // the real page: the next restart posts Animation Expansion, Glossy Makeover, farming, Polygon Holidays, The Loose Ends, Center Stage, Redeem Yourself, then Hold the Line
  const real = readAllUpdates();
  assert.deepEqual(pendingUpdates(real, 'rendconomy').map((e) => e.id), ['animation-expansion', 'glossy-makeover', 'plants-in-this-economy', 'polygon-holidays', 'the-loose-ends', 'center-stage', 'redeem-yourself', 'hold-the-line', 'connections-pt-2', 'off-the-clock', 'patrons-of-the-reserve', 'business-numbers-working', 'iso-chess-the-march', 'room-to-grow', 'make-it-stop', 'late-night-november-16', 'no-questions-asked', 'farm-handiness', 'oh-my-god-2-in-1', 'room-for-one-more', 'the-wiki', 'refined-everything', 'story-of-varandia', 'in-the-green', 'under-new-management', 'one-command-many-helpers', 'the-fishy-deep', 'main-street', 'pick-one', 'site-care', 'did-you-mean', 'financial-support', 'happy-birthday-to-me', 'priceless', 'wowza-a-refresh', 'whos-got-time-to-type','i-finally-got-to-finishing-all-the-emojis','2026-12-01-patch','2026-12-02-patch','data-transparency','2026-12-03-patch','2026-12-04-patch','2026-12-04-patch-2','2026-12-05-patch','2026-12-05-update','2026-12-06-patch','2026-12-06-casino','2026-12-06-patch-2','2026-12-07-loose-ends','2026-12-07-loose-ends-patch-1','2026-12-07-loose-ends-patch-2','2026-12-07-bank-of-render-vision','2026-12-08-patch', '2026-12-09-the-play-hub', '2026-12-09-hatty-hunt', '2026-12-09-hatty-hunt-the-descent', '2026-12-09-hatty-hunt-holy-orders', '2026-12-09-patch', '2026-12-09-patch-2', '2026-12-12-patch', '2026-12-12-patch-2', '2026-12-13-patch', 'read-the-room', '2026-12-15-patch', '2026-12-15-patch-2', '2026-12-16-patch', '2026-12-16-patch-2']);
  assert.equal(findUpdate(real, 'animation')!.id, 'animation-expansion');
});

test('a plain CHANGED tag (class="tag") becomes the changed emoji too', () => {
  assert.equal(toMarkdown('<span class="tag">CHANGED</span><span>Balance and portfolio are one view</span>'), '🔧 Balance and portfolio are one view');
});

test('a section full of custom emojis carries on in a second field instead of being cut off', () => {
  setCustomEmojis(fs.readdirSync(EMOJI_DIR).filter((f) => /^rc_.*\.png$/.test(f)).map((f, i) => ({ name: f.slice(0, -4), id: String(1_400_000_000_000_000_000n + BigInt(i)) })));
  try {
    const e = updateEmbed(findUpdate(readAllUpdates(), 'polygon holidays')!);
    const fields = e.fields ?? [];
    assert.ok(fields.every((f) => f.value.length <= 1024), 'every field fits');
    assert.ok(!fields.some((f) => /and more on the patch notes/.test(f.value)), 'nothing cut off');
    assert.ok(fields.some((f) => f.name === '\u200b'), 'a long section carried on');
    assert.ok(JSON.stringify(e).length < 6000, 'the embed fits');
    assert.match(fields.map((f) => f.value).join('\n'), /<:rc_advent:\d+>/);
  } finally { setCustomEmojis([]); }
});

test('a Quick Add entry is flagged like a hotfix', () => {
  const html = '<article class="log release" id="q"><div class="label"><span class="tag live">LATEST</span><span class="tag quick">QUICK ADD</span><span>November 2026</span></div><h2>Small thing</h2><p>Intro.</p>'
    + '<h3>NEW</h3><ul><li><span class="tag new">NEW</span><span>A thing</span></li></ul></article>';
  const u = newestUpdate(html)!;
  assert.equal(u.quick, true);
  assert.equal(u.hotfix, false);
  assert.match(updateEmbed(u).description!, /^(⚡|<:rc_quickadd:\d+>) \*\*Quick Add\*\*/);
});

test('the live check posts new entries, and nothing from a page that is behind', () => {
  const e = (id: string) => ({ id, title: id, date: '', intro: '', sections: [], outro: '' });
  const page = [e('c'), e('b'), e('a')];
  assert.deepEqual(livePending(page, 'a').map((x) => x.id), ['b', 'c'], 'oldest first');
  assert.deepEqual(livePending(page, 'c'), [], 'already posted');
  assert.deepEqual(livePending(page, 'd'), [], 'the page is behind (still publishing): never re-post its newest');
  assert.deepEqual(livePending([], 'a'), [], 'the site could not be reached');
  assert.deepEqual(livePending(page, null).map((x) => x.id), ['c'], 'a fresh bot posts only the newest');
});

test('a note changed after it was posted gets its post edited (once per change, for 24 hours)', () => {
  const db = freshDb();
  const e = (id: string, item: string) => ({ id, title: id, date: '', intro: '', sections: [{ heading: 'Fixed', items: [item] }], outro: '' });
  const t0 = Date.UTC(2026, 11, 12);
  rememberPost(db, e('a', 'Fixed one thing.'), { channelId: 'c1', messageId: 'm1' }, t0);
  assert.deepEqual(editsDue(db, [e('a', 'Fixed one thing.')], t0 + 60_000), [], 'unchanged: nothing to edit');
  const fixed = e('a', 'Fixed two things.');
  assert.notEqual(entryHash(fixed), entryHash(e('a', 'Fixed one thing.')));
  assert.deepEqual(editsDue(db, [fixed], t0 + 60_000).map((x) => [x.u.id, x.ref.messageId]), [['a', 'm1']], 'changed: edit post m1');
  markEdited(db, fixed);
  assert.deepEqual(editsDue(db, [fixed], t0 + 120_000), [], 'edited once');
  assert.deepEqual(editsDue(db, [e('a', 'Fixed three things.')], t0 + EDIT_WINDOW_MS + 1), [], 'too old to edit');
  assert.deepEqual(editsDue(db, [e('never-posted', 'x')], t0), [], 'only posts the bot remembers');
});

test('a note folded into another or renamed is never posted twice, and its post goes', () => {
  const db = freshDb();
  const e = (id: string) => ({ id, title: id, date: '', intro: '', sections: [], outro: '' });
  const t0 = Date.UTC(2026, 11, 12, 22);
  const older = ['f', 'g', 'h', 'i'].map(e);
  // #2 and #3 were posted; then #3 was folded into #2 (gone from the page) and the bookmark still says #3
  rememberPost(db, e('p2'), { channelId: 'c', messageId: 'm2' }, t0);
  rememberPost(db, e('p3'), { channelId: 'c', messageId: 'm3' }, t0 + 60_000);
  const page = [e('p2'), ...older];
  assert.deepEqual(pendingFor(db, page, 'p3', true), [], 'live: nothing to post');
  assert.deepEqual(pendingFor(db, page, 'p3', false), [], 'restart: #2 is not posted again');
  assert.deepEqual(pendingFor(db, [e('p4'), ...page], 'p3', true).map((x) => x.id), ['p4'], 'the next note still posts');
  assert.deepEqual(vanished(db, page, t0 + 120_000).map((x) => [x.id, x.ref.messageId]), [['p3', 'm3']], "#3's post is deleted");
  forgetPost(db, 'p3');
  assert.deepEqual(vanished(db, page, t0 + 180_000), [], 'once');
  assert.deepEqual(vanished(db, [e('p2')], t0 + 120_000), [], 'a page that did not load properly deletes nothing');
  // a bookmark the page doesn't have, and nothing posted on it: live waits, a restart posts only the newest
  const fresh = freshDb();
  assert.deepEqual(pendingFor(fresh, page, 'zzz', true), []);
  assert.deepEqual(pendingFor(fresh, page, 'zzz', false).map((x) => x.id), ['p2']);
  assert.deepEqual(pendingFor(fresh, page, 'g', true).map((x) => x.id), ['f', 'p2']);
});
