// RendConomy: starts the bot.
import { setPlayerDm } from './room/notify';
import { backfillTour } from './room/tour';
import { bankState } from './core/bank';
import { voteOnSuggestion } from './discord/suggestions';
import { setSuggestionPoster } from './commands/suggestions';
import { postHook, publish, setPublisher } from './discord/publish';
import { loadAppEmojis, syncAppEmojis } from './discord/emoji';
import { COLORS } from './discord/style';
import { receiptView, setReceiptSender } from './social/receipts';
import { ChannelType, Client, Events, GatewayIntentBits, Options, Partials } from 'discord.js';
import type { Ctx } from './commands/types';
import { welcome } from './discord/welcome';
import { botConfig, economy, loadEnv } from './config';
import { dailyBackup } from './core/backups';
import { open } from './core/db';
import { ensureReserve } from './core/economy';
import { audit, balance, RESERVE } from './core/ledger';
import { format } from './core/money';
import { cryptoRng } from './core/rng';
import { HOUR, pruneCooldowns } from './core/time';
import { onButton, onMessage, onModal, onSlash, slashBody, type Deps } from './discord/router';
import { prune as pruneSessions } from './core/sessions';
import * as market from './market/market';
import { on } from './core/events';
import { startPublishing } from './site/publish';
import { setNotifier } from './market/schemes';
import { setEventAnnouncer } from './events/install';
import { moodChange, moodNews } from './core/bank';
import { setBirthdayAnnouncer } from './birthday/install';
import { describeEvent } from './events/world';
import { setAdPoster } from './shop/use';
import { setAnnouncer } from './companies/companies';
import { ROLE_BUTTON_ID, editUpdate, editsDue, fetchLiveUpdates, forgetPost, markEdited, pendingFor, postUpdate, readAllUpdates, rememberPost, removeUpdate, setUpdateEditor, setUpdatePoster, setUpdateRemover, updateEmbed, vanished, type UpdateEntry } from './site/updates';
import { ButtonStyle, ComponentType, type SendableChannels } from 'discord.js';
import { consoleFromDm, onRainButton, startConsole, startRain } from './discord/console';
import { setCheatAnnouncer, setRainMaker } from './cheats/cheats';
import { startActivity, startLiveFeed, startProfilesFeed, startApi, startFarmReminders, startFarmhands, startHolidays, startEstates, startReminders, startStreet } from './discord/background';
import { startStatus } from './discord/status';
import { connectorHijack } from './commands/underground';
import { registerRoleMetadata } from './site/roles';
import { setLotteryAnnouncer } from './commands/extras';
import { answerDrop, chatPay, dropinHome, dropinsOff, expireDrop, pressDrop, shouldDrop, startDrop } from './social/chatter';
import { truckDue } from './shop/street';
import { truckEmbed } from './commands/shop';
import { runInRequest } from './core/request';
import { runFixes } from './fixes';
import { addInbox } from './social/inbox';
import { catchUpCompletions } from './achievements/achievements';
import { startWikiBadges } from './site/wikirole';
import { startCommunityPages } from './site/wikivote';
import { setOwners } from './profile/staff';

async function main(): Promise<void> {
  loadEnv();
  const config = botConfig();
  setOwners(config.ownerIds);
  const db = open(config.dbFile);
  ensureReserve(db, economy.reserveStart);

  try {
  } catch (e) {
    console.error(`[${config.name}] WARNING: could not carry over achievements:`, (e as Error).message);
  }

  try {
    for (const f of runFixes(db)) console.log(`[${config.name}] fix ${f}`);
  } catch (e) {
    console.error(`[${config.name}] WARNING: a one-time fix failed:`, (e as Error).message);
  }

  const books = audit(db);
  console.log(`[${config.name}] database v${db.version()} at ${config.dbFile}`);
  { const st = bankState(db); console.log(`[${config.name}] Bank of Render Vision: ${format(balance(db, RESERVE))}, ${st.info.name} (the vault holds ${Math.round(st.share * 100)}% of all the money). Books ${books.ok ? 'balance' : 'DO NOT balance'}.`); }
  if (!books.ok) console.error(`[${config.name}] WARNING: accounts hold ${books.inAccounts}, expected ${books.minted - books.burned}.`);

  const backup = dailyBackup(db);
  if (backup) console.log(`[${config.name}] daily backup: ${backup}`);
  setInterval(() => { dailyBackup(db); pruneCooldowns(db); pruneSessions(db); }, HOUR).unref();

  if (!config.token || !config.clientId) {
    console.error(`[${config.name}] DISCORD_TOKEN and DISCORD_CLIENT_ID must be set in rendconomy/.env. Not connecting to Discord.`);
    db.close();
    process.exitCode = 1;
    return;
  }

  const rng = cryptoRng();
  // The market runs in the bot. News posts (to the market news channel) come back with the news module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const news: { send: (posts: unknown[], hooks: string[], o: { log: (m: string) => void; onPosted?: (m: { id: string; channel_id: string }) => void }) => Promise<unknown> } = require('./market/engine/post-news.js');
  // World events are announced in the market news feed
  setEventAnnouncer((e) => {
    if (!config.newsWebhook) return;
    for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
      postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: 'World event', description: `${describeEvent(e)}\nFor the next hour.`, color: 0x3498db }] })
        .catch((err: unknown) => console.error('[event]', err));
    }
  });
  // Birthdays: the party starting and its Birthday Bash, in the market news
  setBirthdayAnnouncer((text) => {
    for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
      postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: 'Happy birthday!', description: text, color: 0xff7eb6 }] }).catch((err: unknown) => console.error('[birthday]', err));
    }
  });
  // Cheat codes typed on the site: announced in the market news, and Make It Rain rains where people last chatted
  setCheatAnnouncer((text) => {
    for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
      postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: 'Cheat code', description: text, color: 0x2ecc71 }] }).catch(() => {});
    }
  });
  const lastChat = new Map<string, SendableChannels>();
  setRainMaker((guildId, cents, people) => {
    const ch = lastChat.get(guildId);
    if (!ch) return false;
    startRain(ch, guildId, cents, people).catch((e: unknown) => console.error('[cheat rain]', e));
    return true;
  });
  setAdPoster((text) => {
    for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
      postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: 'Advertisement', description: text, color: 0xff9f1c }] }).catch(() => {});
    }
  });
  // a player company's announcement goes to the market news channel, like the house companies' news
  setAnnouncer((c, text) => {
    for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
      postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: `📣 ${c.name} (${c.ticker})`, url: `https://renderproductions.github.io/rend-conomy/exchange/co/?t=${c.ticker}`, description: text, color: c.color ? parseInt(c.color.slice(1), 16) : 0x3ddc84, footer: { text: 'An announcement from the CEO of a player company' } }] }).catch(() => {});
    }
  });
  market.start(db, rng, (posts) => {
    if (!config.newsWebhook) return;
    news.send(posts, config.newsWebhook.split(/[\s,]+/).filter(Boolean), { log: (m) => console.log('[news]', m), onPosted: (m) => { void publish(m.channel_id, m.id); } }).catch((e: unknown) => console.error('[news]', e));
  });
  console.log(`[${config.name}] market running (${market.TICKERS.join(', ')})`);

  // Memory: discord.js keeps the last 200 messages of every channel forever by default. The bot never needs
// old ones (it fetches what it uses by id), so keep 25 a channel, sweep out any older than 30 minutes every
// hour, and keep a small member cache (members are fetched when needed). The user cache stays: site profiles
// take names and avatars from it. "rc memory" in the console shows where it stands.
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel],
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 25,
      GuildMemberManager: { maxSize: 200, keepOverLimit: (m) => m.id === m.client.user.id }
    }),
    sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 3600, lifetime: 1800 } }
  });
  setPublisher(client);
  // TODD drops into a channel with a quick question (from chat, or from the console). Answered with buttons.
  const dropMessages = new Map<string, { edit: (o: { components: never[] }) => Promise<unknown> }>();
  const toddDrop = async (ch: SendableChannels, guildId: string, now = Date.now()) => {
    const drop = startDrop(market.load(db), guildId, ch.id, now, rng);
    const sent = await ch.send({
      embeds: [{ author: { name: 'TODD has entered the chat' }, title: 'DROP-IN', color: 0x38e1ff, description: `${drop.q}\n\nFirst right answer wins **${format(drop.pot)}**. You have 60 seconds, and one guess.` }],
      components: [{ type: ComponentType.ActionRow, components: drop.choices.map((c, n) => ({ type: ComponentType.Button as const, style: ButtonStyle.Secondary as const, label: c.slice(0, 80), custom_id: `drop:${drop.endsAt}:${n}` })) }],
      allowedMentions: { parse: [] }
    });
    dropMessages.set(ch.id, sent);
    setTimeout(() => {
      if (expireDrop(ch.id, drop)) ch.send({ content: `Time is up. The answer was **${drop.shown}**. TODD keeps the Polygons.`, allowedMentions: { parse: [] } }).catch(() => {});
      sent.edit({ components: [] }).catch(() => {});
    }, 60_000).unref();
  };

  const deps: Deps = {
    db, config, rng, ping: () => client.ws.ping, botId: () => client.user?.id,
    avatarOf: (id: string) => client.users.cache.get(id)?.displayAvatarURL({ size: 128 }) ?? null,
    // Ordinary chat: TODD drop-in answers, chat pay, and sometimes a new drop-in
    onChat: async (ctx, msg) => {
      const won = runInRequest({ db, guildId: ctx.guildId, userId: ctx.user.id, now: ctx.now, notes: ctx.notes }, () => db.tx(() => {
        const exists = db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', ctx.guildId, ctx.user.id);
        const w = exists ? answerDrop(ctx, msg.content) : null;
        if (exists) chatPay(ctx, msg.content || (msg.attachments.size || msg.stickers.size ? '' : null));   // empty with nothing attached: the bot can't read messages
        return w;
      }));
      if (won) { await msg.reply({ content: [won, ...ctx.notes].join('\n'), allowedMentions: { parse: [] } }); return; }
      const ch = msg.channel;
      const everyone = msg.guild?.roles.everyone;
      const open = !!everyone && 'permissionsFor' in ch && !!ch.permissionsFor(everyone)?.has(['ViewChannel', 'SendMessages']);
      if (open && ctx.guildId && ch.isSendable()) lastChat.set(ctx.guildId, ch);   // where a cheat code's rain falls
      // No Questions Asked: on a password night, Mr. Glaz hijacks TODD's next drop-in to leave it
      if (open && ctx.guildId && ch.isSendable()) {
        const hijack = db.tx(() => connectorHijack(db, ctx.guildId!, ctx.now));
        if (hijack) { await ch.send({ ...hijack, allowedMentions: { parse: [] } }); return; }
        // Main Street: the delivery truck announces itself in the next busy channel (where drop-ins may go)
        const home = dropinHome(db, ctx.guildId);
        if (!dropinsOff(db, ctx.guildId) && (!home || home === msg.channelId)) {
          const truck = db.tx(() => truckDue(db, ctx.guildId!, ctx.now));
          if (truck) { await ch.send({ embeds: [truckEmbed(db, ctx.guildId, ctx.now, config.prefix)], allowedMentions: { parse: [] } }); return; }
        }
      }
      if (!open || !ctx.guildId || !shouldDrop(db, ctx.guildId, msg.channelId, ctx.now, rng)) return;
      if (!ch.isSendable()) return;
      await toddDrop(ch, ctx.guildId, ctx.now);
    }
  };

  client.once(Events.ClientReady, async (c) => {
    console.log(`[${config.name}] logged in as ${c.user.tag}`);
    const emojis = await loadAppEmojis(c);
    console.log(`[${config.name}] custom emojis: ${emojis.length} loaded`);
    // new emojis upload in the background; the update post below waits for them, so it can use them
    const emojisReady = process.env.EMOJI_SYNC === '0' ? Promise.resolve(0) : syncAppEmojis(c).catch((e: unknown) => { console.error('[emoji]', e); return 0; });
    // DMs about things that happened while a player was away (orders filled, broker reports, margin calls)
    // Receipts: a small embed per transaction, with the server it happened in
    setReceiptSender((r) => {
      const server = c.guilds.cache.get(r.guildId)?.name;
      const v = receiptView(r);
      c.users.fetch(r.userId).then((u) => u.send({ embeds: [{
        title: `🧾 ${r.title}`, color: COLORS.wallet, description: v.description, fields: v.fields,
        footer: { text: `${server ? `${server} · ` : ''}Turn these off with ${config.prefix}receipts off` }, timestamp: new Date().toISOString()
      }], allowedMentions: { parse: [] } })).catch(() => { /* DMs closed */ });
    });
    setPlayerDm((guildId, userId, text) => {
      if (db.meta(`receipts.off:${userId}`) === '1') return;
      const server = c.guilds.cache.get(guildId)?.name;
      const content = `${text}\n-# ${server ? `${server} · ` : ''}Turn these off with ${config.prefix}receipts off`;
      c.users.fetch(userId).then((u) => u.send({ content, allowedMentions: { parse: [] } })).catch(() => { /* DMs closed */ });
    });
    setNotifier((guildId, userId, text) => {
      addInbox(db, userId, guildId, 'Market', text.replace(/<a?:\w+:\d+>\s*/g, ''));
      if (db.meta(`receipts.off:${userId}`) === '1') return;
      const server = c.guilds.cache.get(guildId)?.name;
      const content = `${text}\n-# ${server ? `${server} · ` : ''}Turn these off with ${config.prefix}receipts off`;
      c.users.fetch(userId).then((u) => u.send({ content, allowedMentions: { parse: [] } })).catch(() => { /* DMs closed */ });
    });
    // Category completions anyone is owed (finished before the check counted it): award them, and DM what they got
    try {
      const owed = db.tx(() => catchUpCompletions(db, Date.now()));
      for (const o of owed) {
        const server = o.guildId ? c.guilds.cache.get(o.guildId)?.name : null;
        const text = `🏆 **You'd already finished ${o.lines.length === 1 ? 'a category' : `${o.lines.length} categories`}, so here's what you were owed.**\n\n${o.lines.join('\n\n')}${server ? `\n-# ${server}` : ''}`;
        addInbox(db, o.userId, o.guildId, 'Achievements', text.replace(/<a?:\w+:\d+>\s*/g, ''));
        c.users.fetch(o.userId).then((u) => u.send({ content: text.slice(0, 2000), allowedMentions: { parse: [] } })).catch(() => { /* DMs closed */ });
      }
      if (owed.length) console.log(`[${config.name}] completions caught up for ${owed.length} players`);
    } catch (e) { console.error('[completions]', e); }
    // Read the Room: Learned the Ropes for players who had already done the Tour's steps before it existed (once)
    try {
      const ropes = db.tx(() => backfillTour(db, Date.now()));
      for (const o of ropes) {
        const server = c.guilds.cache.get(o.guildId)?.name;
        const text = `🌱 **You already knew your way around before the Tour existed, so it counts as done.**\n\n${o.line}${server ? `\n-# ${server}` : ''}`;
        addInbox(db, o.userId, o.guildId, 'Achievements', text.replace(/<a?:\w+:\d+>\s*/g, ''));
      }
      if (ropes.length) console.log(`[${config.name}] Learned the Ropes backfilled for ${ropes.length} players`);
    } catch (e) { console.error('[tour backfill]', e); }
    setLotteryAnnouncer((guildId, ...texts) => {
      const chId = db.meta(`lottery.channel:${guildId}`);
      if (!chId) return;
      c.channels.fetch(chId).then(async (ch) => { if (ch && ch.isSendable()) for (const text of texts) await ch.send({ content: text, allowedMentions: { users: [] } }); }).catch(() => {});
    });
    // Update logs: post the newest patch notes entry once, if it's new (main bot only: UPDATES_CHANNEL_ID)
    setUpdatePoster(async (u) => {
      if (!config.updatesChannelId) return null;
      const ch = await c.channels.fetch(config.updatesChannelId).catch(() => null);
      if (!ch || !ch.isSendable()) { console.error('[updates] cannot post in UPDATES_CHANNEL_ID'); return null; }
      const posted = await ch.send({
        content: config.updatesRoleId ? `<@&${config.updatesRoleId}>` : undefined,
        embeds: [updateEmbed(u)],
        components: config.updatesRoleId ? [{ type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'Get update pings', emoji: { name: '🔔' }, custom_id: ROLE_BUTTON_ID }] }] : [],
        allowedMentions: { roles: config.updatesRoleId ? [config.updatesRoleId] : [] }
      });
      void publish(posted.channelId, posted.id); // announcement channel: send it to following servers too
      rememberPost(db, u, { channelId: posted.channelId, messageId: posted.id });
      return { channelId: posted.channelId, messageId: posted.id };
    });
    // a note changed on the page after it was posted: the post is edited to match (no new ping; servers
    // following the channel get the edit too)
    setUpdateEditor(async (u, ref) => {
      const ch = await c.channels.fetch(ref.channelId).catch(() => null);
      if (!ch || !ch.isTextBased()) return false;
      const msg = await ch.messages.fetch(ref.messageId).catch(() => null);
      if (!msg || msg.author.id !== c.user?.id) return false;
      await msg.edit({ embeds: [updateEmbed(u)] });
      return true;
    });
    setUpdateRemover(async (ref) => {
      const ch = await c.channels.fetch(ref.channelId).catch(() => null);
      if (!ch || !ch.isTextBased()) return false;
      const msg = await ch.messages.fetch(ref.messageId).catch(() => null);
      if (!msg || msg.author.id !== c.user?.id) return false;
      await msg.delete();
      return true;
    });
    // every entry added since the last post, oldest first; read after the emojis are in, so posts show them
    const postNext = async (): Promise<string | null> => {
      const u = pendingFor(db, readAllUpdates(), db.meta('updates.last'), false)[0];
      if (!u) return null;
      if (!(await postUpdate(u))) throw new Error('Could not post (is UPDATES_CHANNEL_ID set?)');
      db.setMeta('updates.last', u.id);
      return u.title;
    };
    startConsole({ db, client: c, config, rng, todd: (ch, g) => toddDrop(ch, g), postNext });
    // posts every pending entry, oldest first; one run at a time, so startup and the live check never double-post
    let posting = false;
    const postAll = async (pick: (last: string | null, seen: UpdateEntry[]) => UpdateEntry[] | Promise<UpdateEntry[]>) => {
      if (posting) return;
      posting = true;
      try {
        const entries: UpdateEntry[] = [];
        for (const u of await pick(db.meta('updates.last'), entries)) {
          const ok = await postUpdate(u).catch((e: unknown) => { console.error('[updates]', e); return null; });
          if (!ok) break;
          db.setMeta('updates.last', u.id);
          console.log(`[updates] posted "${u.title}"`);
        }
        // and every post whose note has changed since
        for (const { u, ref } of editsDue(db, entries)) {
          const ok = await editUpdate(u, ref).catch((e: unknown) => { console.error('[updates] edit', e); return false; });
          markEdited(db, u);   // edited, or gone/not ours: either way, don't try again until it changes
          if (ok) console.log(`[updates] edited "${u.title}"`);
        }
        // and every post (under a day old) whose note is gone from the page: folded into another, or taken down
        for (const { id, ref } of vanished(db, entries)) {
          const ok = await removeUpdate(ref).catch((e: unknown) => { console.error('[updates] delete', e); return false; });
          forgetPost(db, id);
          if (ok) console.log(`[updates] deleted the post for "${id}" (gone from the page)`);
        }
      } finally { posting = false; }
    };
    if (config.updatesChannelId) emojisReady.then(async () => {
      await postAll((last, seen) => { const all = readAllUpdates(); seen.push(...all); return pendingFor(db, all, last, false); });
      // site-only updates (and fixes to notes already posted): check the live page every 10 minutes, so they
      // go out without a restart
      setInterval(() => { void postAll(async (last, seen) => { const all = await fetchLiveUpdates(); seen.push(...all); return pendingFor(db, all, last, true); }); }, 10 * 60_000).unref?.();
    });
    startReminders(db, c, config.prefix);
    startFarmReminders(db, c, config.prefix);
    startFarmhands(db, c, config.prefix, cryptoRng());
    startHolidays(db, c, config.prefix);
    startEstates(db, config.prefix);
    startStreet(db, c, config.prefix, cryptoRng());
    startActivity(db, config, rng, c);
    startLiveFeed(db);
    startApi(db, c);
    startStatus(db, c);
    // Read the Room: the Bank's mood changing is news, in the market news and the updates channel
    moodChange(db);   // remember the mood at startup, so a restart isn't news
    setInterval(() => {
      const ch = moodChange(db);
      if (!ch) return;
      const text = moodNews(ch);
      for (const hook of config.newsWebhook.split(/[\s,]+/).filter(Boolean)) {
        postHook(hook, { username: 'Rend-Conomy News', embeds: [{ title: 'The Bank of Render Vision', description: text, color: 0xd4af37 }] }).catch((e: unknown) => console.error('[bank mood]', e));
      }
      if (config.updatesChannelId) c.channels.fetch(config.updatesChannelId)
        .then(async (u) => { if (u && u.isSendable()) await u.send({ content: text, allowedMentions: { parse: [] } }); })
        .catch((e: unknown) => console.error('[bank mood]', e));
    }, 10 * 60_000).unref?.();
    void registerRoleMetadata(c);
    const dir = {
      serverName: (id: string) => c.guilds.cache.get(id)?.name ?? null,
      user: (id: string) => { const u = c.users.cache.get(id); return u ? { name: u.globalName ?? u.username, avatar: u.displayAvatarURL({ size: 128 }) } : null; },
      servers: () => c.guilds.cache.size,
      botId: () => c.user.id,
      wiki: config.publish ? startWikiBadges(c, config, () => db.all<{ user_id: string }>('SELECT DISTINCT user_id FROM players').map((r) => r.user_id)) : undefined
    };
    startPublishing(db, config, dir);
    startCommunityPages();   // community wiki pages can be voted Featured too
    if (config.publish) startProfilesFeed(db, dir);   // live profiles: main bot only, like the data branch
    try {
      const body: unknown[] = slashBody();
      if (config.devGuildId) await c.application.commands.set(body as never, config.devGuildId);
      else {
        // An app with Activities switched on has an Entry Point command (the Launch button), and Discord refuses a
        // bulk update that leaves it out, so it's carried over as it is. The Play Hub's Activity was cut on Dec 16,
        // 2026: once Activities are off in the Developer Portal there's none, and this does nothing.
        const existing = await c.application.commands.fetch();
        for (const cmd of existing.values()) {
          if (Number(cmd.type) === 4) body.push({ name: cmd.name, description: cmd.description, type: 4, handler: (cmd as unknown as { handler?: number }).handler ?? 2 });
        }
        await c.application.commands.set(body as never);
      }
      console.log(`[${config.name}] registered ${body.length} slash commands ${config.devGuildId ? `in server ${config.devGuildId}` : 'globally'}`);
    } catch (e) {
      console.error(`[${config.name}] could not register slash commands:`, e);
    }
  });
  // Moderator actions go to the mod log channel, if one is set
  on('mod.action', (e) => {
    if (!config.modLogChannelId) return;
    const text = `**${e.action}** by <@${e.modId}>${e.targetId ? ` on <@${e.targetId}>` : ''}${e.cents ? `: ${format(e.cents)}` : ''}${e.reason ? `\nReason: ${e.reason}` : ''}`;
    client.channels.fetch(config.modLogChannelId)
      .then(async (ch) => { if (ch && ch.isSendable()) await ch.send({ content: text, allowedMentions: { parse: [] } }); })
      .catch((err: unknown) => console.error('[mod log]', err));
  });

  // r!suggest: the form's suggestion becomes a post in the server's suggestion forum (which then gets voted open)
  setSuggestionPoster((guildId, forumId, title, body, userId) => {
    client.channels.fetch(forumId).then(async (ch) => {
      if (!ch || ch.type !== ChannelType.GuildForum) return;
      await ch.threads.create({ name: title.slice(0, 100), message: { content: `${body}\n\n-# Suggested by <@${userId}> with \`r!suggest\``, allowedMentions: { parse: [] } } });
    }).catch((e: unknown) => console.error('[suggest]', e));
  });

  // a new post in a server's suggestion forum: vote it open
  client.on(Events.ThreadCreate, (thread, newlyCreated) => {
    voteOnSuggestion(db, thread, newlyCreated).catch((e) => console.error('[suggestions]', e));
  });

  // a new server: say hello once, with how to start
  client.on(Events.GuildCreate, (guild) => {
    console.log(`[guilds] joined ${guild.name} (${guild.id}), ${guild.memberCount} members`);
    void welcome(db, guild, config.prefix);
  });

  client.on(Events.MessageCreate, (m) => {
    // the console, from Discord: an owner DMs the bot "> command"
    if (!m.guild && !m.author.bot && m.content.startsWith('>') && config.ownerIds.includes(m.author.id)) {
      consoleFromDm(m.content).then((out) => m.reply({ content: '```\n' + out.slice(0, 1900) + '\n```', allowedMentions: { parse: [] } })).catch((e) => console.error('[console dm]', e));
      return;
    }
    onMessage(deps, m).catch((e) => console.error('[message]', e));
  });
  client.on(Events.InteractionCreate, (i) => {
    if (i.isChatInputCommand()) onSlash(deps, i).catch((e) => console.error('[slash]', e));
    else if (i.isStringSelectMenu()) onButton(deps, i).catch((e) => console.error('[select]', e));
    else if (i.isModalSubmit()) onModal(deps, i).catch((e) => console.error('[form]', e));
    else if (i.isButton() && i.customId.startsWith('drop:') && i.guildId) {
      // a drop-in answer: the first right press wins, a wrong one is out for this question
      const [, ends, n] = i.customId.split(':');
      const ctx: Ctx = { db, config, rng, now: Date.now(), guildId: i.guildId, channelId: i.channelId, user: { id: i.user.id, name: i.user.globalName ?? i.user.username }, isOwner: config.ownerIds.includes(i.user.id), isMod: false, notes: [] };
      const r = runInRequest({ db, guildId: ctx.guildId, userId: ctx.user.id, now: ctx.now, notes: ctx.notes }, () => db.tx(() => {
        if (!db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', ctx.guildId, ctx.user.id)) return { notice: `You need an account first: \`${config.prefix}daily\` makes one.` };
        return pressDrop(ctx, Number(ends), Number(n));
      }));
      const done = 'won' in r
        ? i.reply({ content: [r.won, ...ctx.notes].join('\n'), allowedMentions: { parse: [] } }).then(() => dropMessages.get(i.channelId)?.edit({ components: [] }))
        : i.reply({ content: r.notice, ephemeral: true });
      done.catch((e) => console.error('[drop-in]', e));
    }
    else if (i.isButton()) onRainButton(i).then((done) => { if (!done) return onButton(deps, i); }).catch((e) => console.error('[button]', e));
  });

  const stop = () => { console.log(`[${config.name}] shutting down`); client.destroy(); db.close(); process.exit(0); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  await client.login(config.token);
}

main().catch((e) => { console.error(e); process.exit(1); });
