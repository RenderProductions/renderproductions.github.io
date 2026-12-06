// Wires Under New Management into the rest of the bot: a chat-pay public work. (Taxes, rent works, Happy Hour,
// frozen companies and decrees are read straight from city/state.ts where they apply.)
import { holidayNow } from './powers';
import { addChatBoost } from '../social/chatter';
import { workBonus } from './state';
import { bondsWorth, settleBonds } from './bonds';
import { onTick } from '../market/market';
import { addWorthPart } from '../social/worth';

let installed = false;
export function installCity(): void {
  if (installed) return;
  installed = true;
  addChatBoost((db, guildId, now) => 1 + workBonus(db, guildId, 'chat', now));
  addChatBoost((db, guildId, now) => (holidayNow(db, guildId, now) ? 2 : 1));   // a City Holiday
  // city bonds: close finished sales and repay what's due, every market tick
  onTick((db, _m, now) => { for (const r of db.all<{ guild_id: string }>("SELECT DISTINCT guild_id FROM bonds WHERE status IN ('selling', 'active')")) settleBonds(db, r.guild_id, now); });
  addWorthPart((db, _m, g, u) => [{ label: 'City bonds', emoji: 'loan', cents: bondsWorth(db, g, u) }]);
}
