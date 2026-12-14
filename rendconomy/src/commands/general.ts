import { sectionE } from '../discord/icons';
import { emojiOr } from '../discord/emoji';
import { SITE, embed } from '../discord/style';
import { GameError } from '../core/errors';
import * as sessions from '../core/sessions';
import { slashFor } from './slashname';
import type { Button, Command, Ctx, ReplyObject, SessionReply, System } from './types';

export const ping: Command = {
  name: 'ping', aliases: ['latency'],
  description: 'Check that the bot is responding',
  system: 'general',
  run(ctx) {
    return ctx.ping !== undefined && ctx.ping >= 0 ? `Online. Latency: ${Math.round(ctx.ping)} ms.` : 'Online.';
  }
};

export const SECTIONS: Record<System, { label: string; emoji: string }> = {
  wallet: { label: 'Wallet', emoji: '👛' }, social: { label: 'Players', emoji: '👥' }, work: { label: 'Work', emoji: '💼' },
  market: { label: 'Stock market', emoji: '📈' }, casino: { label: 'Rend-Sino', emoji: '🎰' }, reserve: { label: 'The Bank', emoji: '🏦' },
  farm: { label: 'Farming', emoji: '🌾' }, property: { label: 'The city', emoji: '🏙️' }, underground: { label: 'The Underground', emoji: '👁️' }, general: { label: 'General', emoji: 'ℹ️' }, admin: { label: 'Moderators', emoji: '🛡️' }
};
const ORDER: System[] = ['wallet', 'farm', 'property', 'underground', 'social', 'work', 'market', 'casino', 'reserve', 'general', 'admin'];

let listCommands: () => Command[] = () => [];

function visible(ctx: Ctx): Command[] {
  return listCommands().filter((c) => !c.hidden && (c.system !== 'admin' || ctx.isMod));
}

function line(c: Command, p: string): string {
  return `\`${slashFor(c, listCommands())}\`${c.aliases?.length ? ` (${c.aliases.map((a) => p + a).join(', ')})` : ''}: ${c.description}`;
}

/** Read the Room: the first commands to learn, in the order to learn them. */
const START = ['start', 'board', 'job', 'daily', 'goal', 'away'];

/** One page of help: the overview, Start here, or one section. Every page stays well inside Discord's limits. */
function helpPage(ctx: Ctx, page: System | 'home' | 'start', sessionId: string): ReplyObject {
  const p = ctx.config.prefix;
  const cmds = visible(ctx);
  const systems = ORDER.filter((s) => cmds.some((c) => c.system === s));
  let lines: string[];
  if (page === 'home') {
    lines = [
      'Choose a section below, or look up one command with `' + p + 'help <command>`.',
      '',
      `${emojiOr('start', '🧭')} **Start here:** \`${p}start\` for the Tour, \`${p}board\` for small jobs, \`${p}job\` for a steady job, and \`${p}daily\` every day.`,
      '',
      ...systems.map((s) => `${sectionE(s, SECTIONS[s].emoji)} **${SECTIONS[s].label}**: ${((n) => `${n} ${n === 1 ? "command" : "commands"}`)(cmds.filter((c) => c.system === s).length)}`),
      '',
      `Every command works as \`/command\` or with the \`${p}\` prefix, for example \`${p}daily\`.`,
      `📖 How everything works, with every number: [the Rend-Conomy Wiki](${SITE}/wiki/)`
    ];
  } else if (page === 'start') {
    lines = [`${emojiOr('start', '🧭')} **Start here**`, 'New to the city? These come first, in this order.', '',
      ...START.map((n) => cmds.find((c) => c.name === n)).filter((c): c is Command => !!c).map((c) => line(c, p))];
  } else {
    lines = [`${sectionE(page, SECTIONS[page].emoji)} **${SECTIONS[page].label}**`, ...cmds.filter((c) => c.system === page).map((c) => line(c, p))];
    // A section that ever grows past the limit is cut short, never refused by Discord
    while (lines.join('\n').length > 3900) lines.pop();
  }
  // a dropdown of sections (An Update Sized Update), with the overview a button away
  const menu: Button = { label: 'Sections', id: sessions.buttonId(sessionId, 'sec'), placeholder: 'Pick a section…',
    options: [{ label: 'Start here', value: 'start', emoji: emojiOr('start', '🧭'), description: 'The first commands to learn', default: page === 'start' },
      ...systems.map((s) => ({ label: SECTIONS[s].label, value: s, emoji: sectionE(s, SECTIONS[s].emoji), description: `${cmds.filter((c) => c.system === s).length} commands`, default: s === page }))] };
  const rows: Button[][] = [[menu], [{ label: 'Overview', id: sessions.buttonId(sessionId, 'home'), style: page === 'home' ? 'primary' : 'secondary', disabled: page === 'home' }]];
  return { card: true, embeds: [embed(page === 'home' || page === 'start' ? 'general' : page, `${ctx.config.name} commands`, lines)], buttons: rows, session: sessionId };
}

/** Built from the command list, so it can never fall out of date. */
export function makeHelp(list: () => Command[]): Command {
  listCommands = list;
  return {
    name: 'help', aliases: ['h', 'commands'],
    description: 'List every command, by section, or look up one',
    system: 'general',
    options: [{ name: 'command', type: 'string', description: 'A command, alias or section to look up' }],
    run(ctx, args) {
      const q = String(args.command ?? '').trim().toLowerCase().replace(/^\//, '').replace(ctx.config.prefix.toLowerCase(), '');
      if (q) {
        const c = visible(ctx).find((x) => x.name === q || x.aliases?.includes(q));
        if (c) {
          return { embeds: [embed(c.system, slashFor(c, listCommands()), [
            c.description,
            c.aliases?.length ? `Also: ${c.aliases.map((a) => `\`${ctx.config.prefix}${a}\``).join(', ')}` : null,
            ...(c.options ?? []).map((o) => `\`${o.name}\`: ${o.description}`)
          ])] };
        }
      }
      const section = ORDER.find((s) => q && (s === q || SECTIONS[s].label.toLowerCase().includes(q)));
      if (q && !section) throw new GameError('help.unknown', `There is no command or section called "${q}".`);
      const s = sessions.create(ctx.db, { kind: 'help', guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
      return helpPage(ctx, section && (section !== 'admin' || ctx.isMod) ? section : 'home', s.id);
    }
  };
}

export function onHelpButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Use \`${ctx.config.prefix}help\` to open your own.` };
  value = value.replace(/^sec:/, '');   // the dropdown sends sec:<section>
  if (value !== 'home' && value !== 'start' && !(ORDER as string[]).includes(value)) return {};
  if (value === 'admin' && !ctx.isMod) return {};
  const { session: _s, ...v } = helpPage(ctx, value as System | 'home' | 'start', s.id);
  return { update: v };
}
