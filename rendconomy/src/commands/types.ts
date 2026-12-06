// What every command looks like. A command is a plain function from (context, arguments) to a reply,
// so the same code serves /slash commands, r! messages, tests, and later the site and the Activity.
import type { APIEmbed } from 'discord.js';
import type { BotConfig } from '../config';
import type { Db } from '../core/db';
import type { Rng } from '../core/rng';

export type OptionType = 'string' | 'integer' | 'user';

export interface Option {
  name: string;
  type: OptionType;
  description: string;
  required?: boolean;
}

export interface Ctx {
  db: Db;
  config: BotConfig;
  rng: Rng;
  now: number;
  /** null in DMs */
  guildId: string | null;
  channelId: string | null;
  user: { id: string; name: string };
  /** Bot owner (OWNER_IDS). */
  isOwner: boolean;
  /** Has Manage Server in this server (or is a bot owner). */
  isMod: boolean;
  /** Extra lines the router adds to the reply (e.g. "Account opened"). */
  notes: string[];
  /** A big-digit line for the top of the reply's card, e.g. a casino win. */
  big?: string;
  /** A player's avatar, from the live Discord client (when it knows them). */
  avatarOf?: (id: string) => string | null;
  /** What someone typed into a form (a modal), by field id, when its submit is being handled. */
  form?: Record<string, string>;
  /** The bot's own user id, when known. */
  botId?: string;
  /** Websocket ping, when known. */
  ping?: number;
}

export type Args = Record<string, string | number | undefined>;

export interface Button {
  label: string;
  /** The custom id: for session buttons, sessions.buttonId(session, value). */
  id: string;
  style?: 'primary' | 'secondary' | 'success' | 'danger';
  emoji?: string;
  disabled?: boolean;
  /** A dropdown instead of a button (it takes a whole row). Picking an option presses `${id}:${value}`. */
  options?: SelectOption[];
  /** The dropdown's text before anything is picked. */
  placeholder?: string;
}

export interface ListRow { text: string; button?: Button }

export interface SelectOption { label: string; value: string; emoji?: string; description?: string; default?: boolean }

export interface ReplyObject {
  content?: string;
  embeds?: APIEmbed[];
  /** Rows of buttons (up to 5 rows of 5). An empty array removes the message's buttons. */
  buttons?: Button[][];
  /** Only the person who used the command sees it (slash commands only). */
  ephemeral?: boolean;
  /** Lay it out as a card (Components V2) even without a dropdown, so a panel stays a card as it changes. */
  card?: boolean;
  /** Rows of text, each with its own button beside it (a card's sections), shown under the last embed's text.
   *  Where cards can't be used (an old message, the site) they become lines of text and rows of buttons. */
  list?: ListRow[];
  /** The session these buttons belong to: the router records which message holds them. */
  session?: string;
  /** A moment of suspense: Discord shows these embeds first ("You cast your line..."), then the reply itself.
   *  Tests, the Activity and the site get the reply straight away. */
  teaser?: Frame & {
    /** More frames after the first, each shown for its own ms: an animation (slot reels stopping). */
    frames?: Frame[];
  };
  /** Edit the message after a delay (memory tasks hide their prompt). */
  later?: { ms: number; edit: ReplyObject };
  /** Send this to the player by DM (instead of, or as well as, the reply). */
  dm?: string;
  /** Post nothing in the channel (a secret). */
  silent?: boolean;
  /** Delete the message that ran the command (prefix commands; needs Manage Messages). */
  deleteTrigger?: boolean;
  /** Keep editing the message every `everyMs` until next() returns null (the Rocket's live multiplier). */
  live?: { everyMs: number; next: () => ReplyObject | null };
}

/** One frame of a teaser: what to show, and for how long. */
export interface Frame { embeds: APIEmbed[]; ms: number }

/** What a button press or typed answer does to the message it belongs to. */
export interface SessionReply {
  /** Edit the message with the buttons. */
  update?: ReplyObject;
  /** Send a new message after it. */
  followUp?: ReplyObject;
  /** A private note to the presser only (e.g. "this isn't your task"). */
  notice?: string;
  /** Pop up a form (a Discord modal) instead. Its answers come back to the same session as ctx.form. */
  modal?: Modal;
}

export interface ModalField {
  id: string; label: string;
  /** a text box (short or paragraph), or a dropdown of options (up to 25) */
  style?: 'short' | 'paragraph' | 'select';
  placeholder?: string; value?: string; min?: number; max?: number; required?: boolean;
  options?: SelectOption[];
  /** a line under the label */
  hint?: string;
}
/** id is a session button id: submitting the form presses it, with the answers in ctx.form. */
export interface Modal { id: string; title: string; fields: ModalField[] }
export type Reply = string | ReplyObject;

/** Which part of the bot a command belongs to: decides its embed color and where /help lists it. */
export type System = 'general' | 'wallet' | 'market' | 'work' | 'reserve' | 'admin' | 'social' | 'casino' | 'farm' | 'property' | 'underground';

export interface Command {
  name: string;
  description: string;
  system: System;
  aliases?: string[];
  options?: Option[];
  /** Prefix-only and left out of /help and the slash command list (secrets). */
  hidden?: boolean;
  /** Subcommands: "company close" runs the closecompany command. The word → the command's name. */
  helpers?: Record<string, string>;
  /** Set on a command that lives under another as a helper: it isn't its own slash command (its r! name still works). */
  helperOf?: string;
  /** Needs a server (balances are per server). Refused in DMs. */
  guildOnly?: boolean;
  run(ctx: Ctx, args: Args): Reply | Promise<Reply>;
}
