// Suggestion forums (players' idea, Nov 30): moderators pick a forum channel and the bot votes it open on every new
// post with the market's arrows (rc_up, rc_down), so players can upvote and downvote ideas.
import type { Db } from '../core/db';
import { GameError } from '../core/errors';
import { embed } from '../discord/style';
import type { Command, Ctx, SessionReply } from './types';
import * as sessions from '../core/sessions';
import { me } from './shared';

/** Posts a suggestion to the forum (set by the bot at startup: it needs the Discord client). */
let postSuggestion: (guildId: string, forumId: string, title: string, body: string, userId: string) => void = () => {};
export const setSuggestionPoster = (fn: typeof postSuggestion): void => { postSuggestion = fn; };

const KEY = (g: string) => `suggest.forum:${g}`;
export const suggestionForum = (db: Db, guildId: string): string | null => db.meta(KEY(guildId)) || null;

export const suggestions: Command = {
  name: 'suggestions', aliases: ['suggestforum'], description: 'Moderators: the forum where new posts get up and down votes, or off', system: 'admin', guildOnly: true,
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

/** Players: a form for a suggestion (a title and the idea), posted to the server's suggestion forum. */
export const suggest: Command = {
  name: 'suggest', aliases: ['idea', 'pitch'], description: 'Suggest something: a form, posted to the suggestion forum', system: 'social', guildOnly: true,
  run(ctx) {
    const { guildId } = me(ctx);
    const f = suggestionForum(ctx.db, guildId);
    if (!f) throw new GameError('suggest.off', 'This server has no suggestion forum yet. A moderator can set one with `' + ctx.config.prefix + 'suggestions #forum`.');
    const s = sessions.create(ctx.db, { kind: 'suggest', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { f }, ttlMs: 15 * 60_000, now: ctx.now });
    return { card: true, session: s.id, embeds: [embed('social', '💡 Suggest something', [`Got an idea? Write it up and it goes to <#${f}>, where everyone can vote on it.`])],
      buttons: [[{ label: 'Write a suggestion…', emoji: '💡', id: sessions.buttonId(s.id, 'open'), style: 'success' }]] };
  }
};
export function onSuggestButton(ctx: Ctx, s: sessions.Session<{ f: string }>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Write your own with \`${ctx.config.prefix}suggest\`.` };
  if (value === 'open') return { modal: { id: sessions.buttonId(s.id, 'save'), title: 'Suggest something', fields: [
    { id: 'title', label: 'Title', placeholder: 'A fishing tournament every Friday', max: 90 },
    { id: 'idea', label: 'The idea', style: 'paragraph', placeholder: 'What it is, and why it would be fun.', min: 10, max: 1500 }] } };
  const clean = (x: string) => String(x ?? '').replace(/@everyone|@here|<@&\d+>/gi, '').trim();
  const title = clean(ctx.form?.title ?? '').slice(0, 90), idea = clean(ctx.form?.idea ?? '').slice(0, 1500);
  if (!title || !idea) return { notice: 'Give it a title and a few words about the idea.' };
  sessions.end(ctx.db, s.id);
  postSuggestion(s.guild_id!, s.state.f, title, idea, ctx.user.id);
  return { update: { buttons: [], embeds: [embed('social', '💡 Suggestion sent', [`**${title}** is going up in <#${s.state.f}>. Thanks for the idea!`])] } };
}
