// Off the Clock: silly commands that never touch the economy. No Polygons in, none out.
import { SITE, embed } from '../discord/style';
import * as sessions from '../core/sessions';
import { GameError } from '../core/errors';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

/** The twenty answers inside a real Magic 8-Ball: ten yes, five maybe, five no. Each has a picture on the site
 *  (bot/8ball/, drawn by tools/8ball/build.py: keep the two lists the same). */
export const EIGHT_BALL: { kind: 'yes' | 'maybe' | 'no'; text: string }[] = [
  { kind: 'yes', text: 'It is certain.' }, { kind: 'yes', text: 'It is decidedly so.' }, { kind: 'yes', text: 'Without a doubt.' },
  { kind: 'yes', text: 'Yes, definitely.' }, { kind: 'yes', text: 'You may rely on it.' }, { kind: 'yes', text: 'As I see it, yes.' },
  { kind: 'yes', text: 'Most likely.' }, { kind: 'yes', text: 'Outlook good.' }, { kind: 'yes', text: 'Yes.' }, { kind: 'yes', text: 'Signs point to yes.' },
  { kind: 'maybe', text: 'Reply hazy, try again.' }, { kind: 'maybe', text: 'Ask again later.' }, { kind: 'maybe', text: 'Better not tell you now.' },
  { kind: 'maybe', text: 'Cannot predict now.' }, { kind: 'maybe', text: 'Concentrate and ask again.' },
  { kind: 'no', text: 'Don\'t count on it.' }, { kind: 'no', text: 'My reply is no.' }, { kind: 'no', text: 'My sources say no.' },
  { kind: 'no', text: 'Outlook not so good.' }, { kind: 'no', text: 'Very doubtful.' }
];
export const eightBallImage = (text: string): string => `${SITE}/bot/8ball/${text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`;
const SHAKE = `${SITE}/bot/8ball/shake.gif`, SHAKE_MS = 1500, BALL_COLOR = 0x2b4fd6;

const FORTUNES = [
  'The market smiles upon carrots.', 'A golden pumpkin is closer than you think.', 'Do not trust a broker who smiles.',
  'Your next shift will be strangely quiet.', 'Someone in this server owes you Polygons. They know who they are.',
  'The White Whale remembers you.', 'Water your plants. They notice.', 'A crash is just a sale with bad lighting.',
  'Today is a good day to diversify.', 'TODD will offer you a loan. Think it over twice.', 'Beware the 7th spin.',
  'The Reserve is not infinite, and neither is your luck.', 'You will find a boot. Treasure it anyway.',
  'An old friend will buy shares in your company.', 'What goes up must be shorted.', 'Patience is a dividend.',
  'Your fortune is in another cookie.', 'The frequency is clearer at night.', 'Sell high. Brag responsibly.',
  'A snow globe holds more than snow.'
];

/** Same thing, same score: a quick string hash so r!rate is consistent. */
function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s.toLowerCase().trim()) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Asking: the ball shakes, then the die floats up with the answer. "Shake again" asks the same question again. */
function shake(ctx: Ctx, q: string, sid: string): ReplyObject {
  const a = ctx.rng.pick(EIGHT_BALL);
  const ask = `> ${q}`;
  return {
    embeds: [embed('general', '🎱 Magic 8-Ball', [ask, '', '-# *Shaking...*'], { color: BALL_COLOR, image: { url: SHAKE } })],
    later: { ms: SHAKE_MS, edit: {
      embeds: [embed('general', '🎱 Magic 8-Ball', [ask, '', `**${a.text}**`], { color: BALL_COLOR, image: { url: eightBallImage(a.text) } })],
      buttons: [[{ label: 'Shake again', emoji: '🎱', id: sessions.buttonId(sid, 'again'), style: 'secondary' }]]
    } }
  };
}

export const eightBall: Command = {
  name: '8ball', aliases: ['eightball', 'ask', 'magic8ball'], description: 'Ask the Magic 8-Ball a yes-or-no question', system: 'general',
  options: [{ name: 'question', type: 'string', description: 'Your question', required: true }],
  run(ctx, args) {
    const q = String(args.question ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!q) throw new GameError('fun.noq', `Ask it a yes-or-no question: \`${ctx.config.prefix}8ball Will RRM go up?\``);
    const s = sessions.create<{ q: string }>(ctx.db, { kind: '8ball', guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { q }, ttlMs: 15 * 60_000, now: ctx.now });
    return { ...shake(ctx, q, s.id), session: s.id };
  }
};

export function onEightBallButton(ctx: Ctx, s: sessions.Session<{ q: string }>, _value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: 'Ask your own question: `r!8ball`.' };
  return { update: { ...shake(ctx, s.state.q, s.id), buttons: [] } };
}

export const rate: Command = {
  name: 'rate', description: 'TODD rates anything out of 10 (badly)', system: 'general',
  options: [{ name: 'thing', type: 'string', description: 'What should TODD rate?', required: true }],
  run(ctx, args) {
    const thing = String(args.thing ?? '').replace(/@(everyone|here)/g, '@​$1').trim();
    if (!thing) throw new GameError('fun.nothing', 'Rate what?');
    const n = hash(thing) % 11;
    const say = n === 10 ? 'Perfect. No notes. TODD is emotional.' : n >= 8 ? 'Very good. TODD would invest.' : n >= 6 ? 'Solid. TODD respects it.'
      : n >= 4 ? 'Mid. TODD has seen better. TODD has seen worse.' : n >= 2 ? 'Rough. TODD is concerned.' : n === 1 ? 'Oof. TODD looked away.' : 'Zero. TODD is filing a complaint.';
    return { embeds: [embed('general', '📋 TODD rates it', [`**${thing.slice(0, 200)}**`, '', `${'🟩'.repeat(n)}${'⬛'.repeat(10 - n)}  **${n}/10**`, say])] };
  }
};

export const fortune: Command = {
  name: 'fortune', aliases: ['cookie'], description: 'Crack open a fortune cookie from the counter at Marquez\'s', system: 'general',
  run(ctx) {
    const lucky = Array.from({ length: 5 }, () => ctx.rng.int(1, 60)).join(' · ');
    return { embeds: [embed('general', '🥠 Fortune cookie', [`*${ctx.rng.pick(FORTUNES)}*`, '', `-# Lucky numbers: ${lucky}`])] };
  }
};

export const funCommands = [eightBall, rate, fortune];
