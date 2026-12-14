// A note to one player about something that happened without them (a company's missed upkeep, Out of Office
// ending): always in their inbox, and by DM where the bot is running (wired in index.ts; off in tests).
import type { Db } from '../core/db';
import { addInbox } from '../social/inbox';

type Dm = (guildId: string, userId: string, text: string) => void;
let dm: Dm = () => {};
export const setPlayerDm = (fn: Dm): void => { dm = fn; };

export function notifyPlayer(db: Db, guildId: string, userId: string, text: string, title: string, now = Date.now()): void {
  addInbox(db, userId, guildId, title, text.replace(/<a?:\w+:\d+>\s*/g, ''), now);
  try { dm(guildId, userId, text); } catch { /* DMs closed */ }
}
