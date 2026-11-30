// Votes on new posts in a server's suggestion forum (see commands/suggestions.ts).
import type { AnyThreadChannel, Message } from 'discord.js';
import type { Db } from '../core/db';
import { suggestionForum } from '../commands/suggestions';
import { emojiOr } from './emoji';

/** A forum post was made: if it's in the server's suggestion forum, react ▲ then ▼ to its opening message. */
export async function voteOnSuggestion(db: Db, thread: AnyThreadChannel, newlyCreated: boolean): Promise<boolean> {
  if (!newlyCreated || !thread.guildId || !thread.parentId || thread.parentId !== suggestionForum(db, thread.guildId)) return false;
  // the opening message can land a moment after the post itself
  let first: Message | null = null;
  for (let i = 0; i < 4 && !first; i++) {
    first = await thread.fetchStarterMessage().catch(() => null);
    if (!first) await new Promise((r) => setTimeout(r, 1500));
  }
  if (!first) return false;
  await first.react(emojiOr('up', '⬆️'));
  await first.react(emojiOr('down', '⬇️'));
  return true;
}
