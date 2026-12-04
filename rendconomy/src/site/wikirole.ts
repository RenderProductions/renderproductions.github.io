// Who may edit the wiki on the site: the wiki roles in The Render Room (HOME_GUILD_ID). Names are matched loosely:
// "Wiki Contributor" / "Wiki: Contributor", and "Wiki Owner" / "Wiki: Administrator" / "Wiki Admin" for approving.
// The Worker asks with "__wikirole" (see background.ts) and remembers the answer for a few minutes.
// Bot owners (OWNER_IDS) count as Wiki Owners even without the role.
import type { Client } from 'discord.js';
import type { BotConfig } from '../config';

export interface WikiAccess { contributor: boolean; owner: boolean }

/** From a member's role names. An owner can always contribute too. */
export function wikiAccess(roleNames: string[], isBotOwner: boolean): WikiAccess {
  const names = roleNames.map((r) => r.toLowerCase().replace(/[^a-z]/g, ''));
  const owner = isBotOwner || names.some((n) => n === 'wikiowner' || n === 'wikiadministrator' || n === 'wikiadmin');
  return { owner, contributor: owner || names.includes('wikicontributor') };
}

/** Looks the player up in The Render Room (one member at a time, so no member list intent is needed). */
export async function wikiRoleOf(client: Client, config: BotConfig, userId: string): Promise<WikiAccess> {
  const guild = config.homeGuildId ? client.guilds.cache.get(config.homeGuildId) : undefined;
  const member = guild ? await guild.members.fetch(userId).catch(() => null) : null;
  return wikiAccess(member ? member.roles.cache.map((r) => r.name) : [], config.ownerIds.includes(userId));
}

export type WikiBadge = 'admin' | 'contributor' | null;
/** What a profile shows: "Wiki Admin" for owners/administrators, "Wiki Contributor" for contributors. */
export const wikiBadge = (a: WikiAccess): WikiBadge => (a.owner ? 'admin' : a.contributor ? 'contributor' : null);

/** Keeps every player's wiki badge for their profile, checked every 10 minutes (one member lookup each, a little
 *  apart). Returns the lookup the profile snapshot uses. */
export function startWikiBadges(client: Client, config: BotConfig, players: () => string[]): (id: string) => WikiBadge {
  const badges = new Map<string, WikiBadge>();
  let busy = false;
  const refresh = async () => {
    if (busy) return;
    busy = true;
    try {
      const guild = config.homeGuildId ? client.guilds.cache.get(config.homeGuildId) : undefined;
      for (const id of players()) {
        const member = guild ? await guild.members.fetch({ user: id, force: true }).catch(() => null) : null;
        const b = wikiBadge(wikiAccess(member ? member.roles.cache.map((r) => r.name) : [], config.ownerIds.includes(id)));
        if (b) badges.set(id, b); else badges.delete(id);
        await new Promise((r) => setTimeout(r, 250));
      }
    } catch (e) { console.error('[wiki badges]', e); }
    busy = false;
  };
  void refresh();
  setInterval(() => void refresh(), 10 * 60_000).unref();
  return (id) => badges.get(id) ?? null;
}
