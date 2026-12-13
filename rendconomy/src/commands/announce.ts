import { GameError } from '../core/errors';
import { editUpdate, findUpdate, postUpdate, readAllUpdates, rememberPost, updateEmbed } from '../site/updates';
import type { Command } from './types';

// /announce                      preview the newest patch notes entry
// /announce animation            preview an entry, found by its id or part of its title
// /announce post [animation]     post it in the updates channel (the newest if no name is given)
// /announce edit <link> [name]   make an earlier post match its entry (the newest if no name is given), with no
//                                new ping; the bot then keeps it in step with the page for 24 hours
export const announce: Command = {
  name: 'announce', description: 'Bot owner: preview or post a patch notes entry ("post", then a name for an older one)', system: 'admin',
  options: [{ name: 'action', type: 'string', description: '"post" [name] to post; "edit <message link>" [name] to fix an earlier post; leave out to preview' }],
  async run(ctx, args) {
    if (!ctx.isOwner) throw new GameError('owner.only', 'This command is restricted to the bot owner.');
    const all = readAllUpdates();
    if (!all.length) throw new GameError('announce.none', 'The patch notes page could not be read.');
    const words = String(args.action ?? '').trim().split(/\s+/).filter(Boolean);
    if (words[0]?.toLowerCase() === 'edit') {
      const link = /channels\/\d+\/(\d+)\/(\d+)/.exec(words[1] ?? '');
      if (!link) throw new GameError('announce.link', 'Give the post\'s message link: right-click the post › Copy Message Link.');
      const u = findUpdate(all, words.slice(2).join(' '));
      if (!u) throw new GameError('announce.unknown', `No entry matches that. Recent entries: ${all.slice(0, 5).map((e) => `\`${e.id}\``).join(', ')}.`);
      const ref = { channelId: link[1]!, messageId: link[2]! };
      if (!(await editUpdate(u, ref))) throw new GameError('announce.edit', 'That post couldn\'t be edited (it has to be one of this bot\'s own posts).');
      rememberPost(ctx.db, u, ref);
      if (u.id === all[0]!.id) ctx.db.setMeta('updates.last', u.id);
      return { content: `That post now shows **${u.title}**, and it'll follow the page for the next 24 hours.`, ephemeral: true };
    }
    const post = words[0]?.toLowerCase() === 'post';
    const query = (post ? words.slice(1) : words[0]?.toLowerCase() === 'preview' ? words.slice(1) : words).join(' ');
    const u = findUpdate(all, query);
    if (!u) throw new GameError('announce.unknown', `No entry matches "${query}". Recent entries: ${all.slice(0, 5).map((e) => `\`${e.id}\``).join(', ')}.`);
    if (post) {
      const ok = await postUpdate(u);
      if (!ok) throw new GameError('announce.off', 'Update posts are off for this bot (set UPDATES_CHANNEL_ID).');
      rememberPost(ctx.db, u, ok);
      if (u.id === all[0]!.id) ctx.db.setMeta('updates.last', u.id);
      return { content: `Posted **${u.title}** in the updates channel.`, ephemeral: true };
    }
    return { content: `Preview of \`${u.id}\`. \`${ctx.config.prefix}announce post ${u.id}\` posts it.`, embeds: [updateEmbed(u)], ephemeral: true };
  }
};
