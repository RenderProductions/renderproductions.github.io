// Casino Night (December 2026): r!tournament, the weekend tournament's standings and the Join button.
import { TOURNEY, casinoOf, joinTourney, potOf, standings, tourneyLive, tourneyWeek } from '../casino/house';
import { closesAt, votingOpensAt } from '../city/state';
import { GameError } from '../core/errors';
import { format } from '../core/money';
import * as sessions from '../core/sessions';
import { discordTime } from '../core/time';
import { embed } from '../discord/style';
import { me } from './shared';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';

function view(ctx: Ctx, g: string, line?: string, sid?: string): ReplyObject {
  const week = tourneyWeek(ctx.now), rows = standings(ctx.db, g, week), pot = potOf(ctx.db, g, week);
  const id = sid ?? sessions.create(ctx.db, { kind: 'tourney', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 30 * 60_000, now: ctx.now }).id;
  const inIt = rows.some((r) => r.user_id === ctx.user.id);
  const prizes = TOURNEY.split.map((x) => format(Math.floor(pot * (1 - TOURNEY.houseCut) * x)));
  const house = casinoOf(ctx.db, g, ctx.now);
  return {
    embeds: [embed('casino', '🏆 The Weekend Tournament', [
      ...(line ? [line, ''] : []),
      tourneyLive(ctx.now) ? `**On now** until ${discordTime(closesAt(week))}. Your score is your net result at the Rend-Sino (what came back minus what you bet), poker included.`
        : ctx.now < votingOpensAt(week) ? `**Opens** ${discordTime(votingOpensAt(week))} and runs until ${discordTime(closesAt(week))}. Join any time before it ends.` : 'This weekend\'s tournament is over. The next one opens on Friday.',
      `**Entry** ${format(TOURNEY.entry)} · **pool** ${format(pot)} · prizes ${prizes.join(' / ')} for the top three · it takes ${format(TOURNEY.minWager)} in bets to place.`,
      '',
      ...(rows.length ? rows.slice(0, 10).map((r, i) => `\`${i + 1}.\` <@${r.user_id}> · ${r.net >= 0 ? '+' : ''}${format(r.net)}${r.qualified ? '' : ` · ${format(r.wagered)} bet so far`}`) : ['Nobody has joined yet.']),
      '', `-# ${Math.round(TOURNEY.houseCut * 100)}% of the pool goes to the house${house ? ` (<@${house.owner_id}>'s Casino)` : ''}. Nobody places? Everyone's entry comes back.`
    ])],
    buttons: [[{ label: inIt ? 'You\'re in' : `Join (${format(TOURNEY.entry)})`, id: sessions.buttonId(id, 'join'), style: 'success', disabled: inIt || ctx.now >= closesAt(week) }, { label: 'Refresh', id: sessions.buttonId(id, 'refresh'), style: 'secondary' }]],
    session: id
  };
}

export const tournament: Command = {
  name: 'tournament', aliases: ['tourney', 'weekend'], description: 'The weekend casino tournament: join, and see the standings', system: 'casino', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: 'Blank for the standings, or: join' }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    if (/^join$/i.test(String(args.action ?? '').trim())) { const r = ctx.db.tx(() => joinTourney(ctx.db, g, ctx.user.id, ctx.now)); return view(ctx, g, `🏆 You're in. ${r.entrants} player${r.entrants === 1 ? '' : 's'} so far.`); }
    return view(ctx, g);
  }
};

export function onTourneyButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  const g = s.guild_id!;
  let line: string | undefined;
  if (value === 'join') {
    try { const r = ctx.db.tx(() => joinTourney(ctx.db, g, ctx.user.id, ctx.now)); line = `🏆 <@${ctx.user.id}> is in. ${r.entrants} player${r.entrants === 1 ? '' : 's'} so far.`; }
    catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
  }
  const { session: _s, ...v } = view(ctx, g, line, s.id);
  return { update: v };
}
