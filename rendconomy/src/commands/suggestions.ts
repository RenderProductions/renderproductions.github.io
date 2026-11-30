// Suggestion forums (players' idea, Nov 30): moderators pick a forum channel and the bot votes it open on every new
// post with the market's arrows (rc_up, rc_down), so players can upvote and downvote ideas.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { embed } from '../discord/style';
import type { Command } from './types';

const KEY = (g: string) => `suggest.forum:${g}`;
export const suggestionForum = (db: Db, guildId: string): string | null => db.meta(KEY(guildId)) || null;

export const suggestions: Command = {
  name: 'suggestions', aliases: ['suggest', 'suggestforum'], description: 'Moderators: the forum where new posts get up and down votes, or off', system: 'admin', guildOnly: true,
  options: [{ name: 'forum', type: 'string', description: '#forum, its ID, or off' }],
  run(ctx, args) {
    const g = ctx.guildId!;
    const v = String(args.forum ?? '').trim();
    if (v && !ctx.isMod) throw new GameError('mod.only', 'This command is restricted to moderators (Manage Server).');
    if (/^off$/i.test(v)) ctx.db.setMeta(KEY(g), '');
    else if (v) {
      const id = /^<#(\d{17,20})>$/.exec(v)?.[1] ?? /^\d{17,20}$/.exec(v)?.[0];
      if (!id) throw new GameError('suggest.forum', 'Mention the forum (`#suggestions`) or paste its ID, or say `off`.');
      ctx.db.setMeta(KEY(g), id);
    }
    const f = suggestionForum(ctx.db, g);
    return { embeds: [embed('admin', 'Suggestions', [f
      ? `New posts in <#${f}> get an up and a down vote. The bot needs View Channel, Read Message History and Add Reactions there.`
      : `Off. Turn it on with \`${ctx.config.prefix}suggestions #forum\`.`])] };
  }
};
