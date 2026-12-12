// Backstage achievements: the site's secrets (December 2026). The site's /secrets.js finds them in the browser and
// sends each one here as `__secret achieve <id>`; `__secret status` says which the account already holds. The bot
// can't see the site, so these pay no Polys (achievements.ts pays()); the reward is Behind the Curtain, its title
// and the Static paint. Round Trip is the one the bot checks: it needs Soon, Friend (r!404) first.
import { award, has } from '../achievements/achievements';
import { ACHIEVEMENTS, BY_ID } from '../achievements/list';
import type { Db } from '../core/db';

export const SECRET_IDS: readonly string[] = ACHIEVEMENTS.filter((a) => a.cat === 'backstage').map((a) => a.id);
/** What each needs the account to hold already (the bot's own part of the secret). */
const NEEDS: Readonly<Record<string, string>> = { bs_round_trip: 'soon_friend' };

export function secretStatus(db: Db, userId: string): { achievements: string[] } {
  return { achievements: SECRET_IDS.filter((id) => has(db, userId, id)) };
}

export function secretAchieve(db: Db, guildId: string, userId: string, id: string, now = Date.now()): string {
  if (!SECRET_IDS.includes(id) || !BY_ID[id]) return 'Unknown achievement.';
  const need = NEEDS[id];
  if (need && !has(db, userId, need)) return 'Not yet.';
  return award(db, guildId, userId, id, now) || 'Already unlocked.';
}
