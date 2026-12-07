// Every reason the code writes to the ledger has a name for players (r!history, City Hall's files), so nobody
// sees a data name like "poker.buyin" (December 2026 sweep).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REASONS, reasonLabel } from '../src/commands/shared';

const SRC = path.join(__dirname, '..', '..', 'src');
const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : []);

test('every ledger reason in the code has a player-facing label', () => {
  const found = new Set<string>();
  for (const f of files(SRC)) {
    const src = fs.readFileSync(f, 'utf8');
    // reason: 'x', reason: a ? 'x' : 'y', and reason = 'x' defaults
    for (const m of src.matchAll(/reason\s*[:=]\s*([^,}\n]+)/g)) for (const l of m[1]!.replace(/[!=]==?\s*'[^']*'/g, '').matchAll(/'([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*)'/g)) found.add(l[1]!);
  }
  // built at run time: contract.<status>
  for (const s of ['filled', 'expired', 'cancelled']) found.add(`contract.${s}`);
  const notLedger = new Set(['city.reason', 'mod.reason']);   // error codes and event names that happen to match
  const missing = [...found].filter((r) => !notLedger.has(r) && !REASONS[r]);
  assert.deepEqual(missing, [], `give these a label in REASONS (commands/shared.ts): ${missing.join(', ')}`);
  assert.ok(found.size > 150);
});

test('labels read like words, even for a reason nobody labeled yet', () => {
  assert.equal(reasonLabel('poker.buyin'), 'Poker Buy-In');
  assert.equal(reasonLabel('rft'), 'File Tycoon Payout');
  assert.equal(reasonLabel('something.brand_new'), 'Something brand new');
});
