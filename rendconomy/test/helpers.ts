import { open } from '../src/core/db';
import { BANK, ensureReserve } from '../src/core/economy';
import { BANK_MOODS } from '../src/core/bank';
import { polygons } from '../src/core/money';
import { TUNING as STREET } from '../src/shop/street';

// Main Street's moving prices (demand, sales, loyalty) are off in tests unless a test turns them on.
STREET.prices = false;
// The Bank of Render Vision's slice and Marquez's share are off too, so older tests keep their round numbers;
// test/bank.test.ts turns them on and checks them.
export const BANK_REAL = { slice: BANK.slice, marquez: BANK.marquez };
BANK.slice = 0; BANK.marquez = 0;
BANK_MOODS.on = false;

/** A fresh in-memory database with a funded Reserve. */
export function freshDb(reserve = polygons(25_000_000)) {
  const db = open(':memory:', { log: () => {} });
  ensureReserve(db, reserve, 0);
  return db;
}

/** A fixed instant from an Eastern wall-clock time, e.g. eastern('2026-11-13T23:59', -5). */
export const eastern = (local: string, offsetHours: number): number =>
  Date.parse(`${local}:00${offsetHours < 0 ? '-' : '+'}${String(Math.abs(offsetHours)).padStart(2, '0')}:00`);
