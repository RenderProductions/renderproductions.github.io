// The bot's staff: its owners (OWNER_IDS) and the admins they name with r!botadmin. Being staff only unlocks
// cosmetics (the Fire frame); it gives no powers.
import type { Db } from '../core/db';

let owners: string[] = [];
export const setOwners = (ids: readonly string[]): void => { owners = [...ids]; };
export const isOwnerId = (id: string): boolean => owners.includes(id);

const KEY = 'staff.admins';
export const admins = (db: Db): string[] => { try { const v = JSON.parse(db.meta(KEY) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
export const isStaff = (db: Db, id: string): boolean => owners.includes(id) || admins(db).includes(id);

export function addAdmin(db: Db, id: string): boolean {
  const list = admins(db);
  if (list.includes(id)) return false;
  db.setMeta(KEY, JSON.stringify([...list, id]));
  return true;
}
export function removeAdmin(db: Db, id: string): boolean {
  const list = admins(db);
  if (!list.includes(id)) return false;
  db.setMeta(KEY, JSON.stringify(list.filter((x) => x !== id)));
  return true;
}
