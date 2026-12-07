// Under New Management: r!mayor, r!vote, r!impeach and r!city. See src/city/city.ts for the rules.
import { award } from '../achievements/achievements';
import {
  CITY, appoint, block, bailout, build, candidatesOf, cannotRun, cityBalance, countElections, decree, ensureCity, fine, freeze, impeach, companyFile, companyInvestigated, investigateCompany,
  impeachState, investigate, mayor, recentLog, run as runFor, setCollect, setTax, vote as castVote, withdraw, workCost
} from '../city/city';
import { closesAt, phaseOf, policyOf, votingOpensAt, worksNow, type Decree, type WorkEffect } from '../city/state';
import { GameError } from '../core/errors';
import { format, parseAmount } from '../core/money';
import { discordTime } from '../core/time';
import { emojiOr } from '../discord/emoji';
import { embed } from '../discord/style';
import { me } from './shared';
import { POWERS, bounties, bountyText, crackdown, crackdownOn, giveKey, holiday, holidayNow, keysOf, pardon, postBounty, reliefOn, setRelief, stimulus, zone, type BountyKind } from '../city/powers';
import { KINDS, KIND_ORDER, lotAt, lotsOf, parseTile, tileName, type Kind } from '../estate/estate';
import { PLACES, SPECIES } from '../fishing/fishing';
import { ITEMS, findItem } from '../shop/items';
import { itemName } from './connections';
import { findKind } from './property';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';
import * as sessions from '../core/sessions';
import { reasonLabel } from './shared';

const pct = (r: number) => `${+(r * 100).toFixed(2)}%`;
const mention = (s: string | undefined): string | null => /^<@!?(\d+)>$/.exec(s ?? '')?.[1] ?? (/^\d{15,22}$/.test(s ?? '') ? s! : null);
const hall = (ctx: Ctx, title: string, lines: (string | null | false | undefined)[]): ReplyObject => ({ embeds: [embed('property', `${emojiOr('city_hall', '🏛️')} ${title}`, lines.filter((l) => l !== null && l !== false && l !== undefined) as string[])] });

/** City Hall at a glance: the mayor, the treasury, taxes, works, the race, the record. */
function overview(ctx: Ctx, g: string): ReplyObject {
  const P = ctx.config.prefix;
  const t = mayor(ctx.db, g, ctx.now);
  const p = policyOf(ctx.db, g, ctx.now);
  const { week, phase } = phaseOf(ctx.now);
  const race = candidatesOf(ctx.db, g, week);
  const works = worksNow(ctx.db, g, ctx.now);
  const imp = impeachState(ctx.db, g, ctx.now);
  return hall(ctx, 'City Hall', [
    t ? `**Mayor:** <@${t.user_id}> (${t.votes} of ${t.total} votes), until ${discordTime(t.ends_at)}.` : '**Mayor:** nobody this week. The seat is empty until the next election.',
    t && (p.treasurer || p.chief) ? `**Appointed:** ${[p.treasurer ? `Treasurer <@${p.treasurer}>` : null, p.chief ? `Police Chief <@${p.chief}>` : null].filter(Boolean).join(' · ')}` : null,
    `**City treasury:** ${format(cityBalance(ctx.db, g))}`,
    `**Taxes:** shop ${pct(p.shop)} · property ${pct(p.property)} · casino winnings ${pct(p.casino)}${p.pending.length ? ` (from midnight: ${p.pending.map((c) => `${c.key} ${pct(c.rate)}`).join(', ')})` : ''}`,
    `**Collections:** ${pct(p.collectFee)} fee, ${p.graceDays} days' grace.`,
    works.length ? `**Public works:** ${works.map((w) => `"${w.name}" (${w.effect === 'happyhour' ? 'Happy Hour' : `+${Math.round(w.size * 100)}% ${CITY.works[w.effect].label}`}, until ${discordTime(w.ends_at, 'R')})`).join(' · ')}` : null,
    ...cityNow(ctx, g),
    imp?.open ? `⚠️ **Impeachment vote open:** ${imp.yes} of ${imp.need} needed, until ${discordTime(imp.until, 'R')}. \`${P}impeach\` to add yours.` : null,
    '',
    phase === 'voting'
      ? `${emojiOr('ballot', '🗳️')} **Voting is open** until ${discordTime(closesAt(week))}: ${race.length ? race.map((c) => `<@${c.user_id}> (${c.votes})`).join(', ') : 'nobody is running'}. \`${P}vote @player\``
      : `📝 **Nominations are open** until ${discordTime(votingOpensAt(week))}${race.length ? `: ${race.map((c) => `<@${c.user_id}>`).join(', ')}` : ''}. Active players can run: \`${P}mayor run [slogan]\``,
    '',
    ...recentLog(ctx.db, g, 5).map((r) => `-# ${discordTime(r.at, 'R')} · ${r.detail}`),
    `-# \`${P}mayor help\` lists the mayor's powers · \`${P}mayor log\` is the full public record`
  ]);
}

/** What the mayor's newer powers have running right now (December 2nd, 2026 Patch). */
function cityNow(ctx: Ctx, g: string): string[] {
  const out: string[] = [];
  const h = holidayNow(ctx.db, g, ctx.now);
  if (h) out.push(`🎉 **City Holiday: ${h.name}.** Double dailies and double chat pay until ${discordTime(h.until)}.`);
  const r = reliefOn(ctx.db, g, ctx.now);
  if (r) out.push(`${emojiOr('deal', '🏷️')} **Price relief:** ${Math.round(r.off * 100)}% off ${itemName(r.item)} at Marquez's until ${discordTime(r.until, 'R')}, paid by the city.`);
  if (crackdownOn(ctx.db, g, ctx.now)) out.push('🚔 **Crackdown:** the Connector stays away and raids are twice as likely.');
  const b = bounties(ctx.db, g, ctx.now);
  if (b.length) out.push(`💰 **Bounties:** ${b.map((x) => `${format(x.cents)} to ${bountyText(x)} (until ${discordTime(x.until, 'R')})`).join(' · ')}`);
  const keys = keysOf(ctx.db, g);
  if (keys.length) out.push(`${emojiOr('key_city', '🔑')} **Keys to the City:** ${keys.slice(-5).map((k) => `<@${k.userId}> (${k.title})`).join(', ')}`);
  return out;
}

const HELP = (P: string): string[] => [
  '**Business** (no conflicts of interest):',
  `\`${P}mayor block <TICKER> <reason>\`: call off a takeover bid (refunded) or merger`,
  `\`${P}mayor freeze <TICKER> <reason>\`: no trading in its shares for 24h (${CITY.freeze.perTerm} a term)`,
  `\`${P}mayor investigate @player <reason>\`: their player-company trades go on the public record for 7 days`,
  `\`${P}mayor investigate <TICKER> <reason>\`: the company's whole money trail goes on the record for 7 days (\`${P}mayor file <TICKER>\`)`,
  `\`${P}mayor fine <TICKER|@player> <amount> <reason>\`: up to ${CITY.fine.share * 100}% of the treasury or wallet, at most ${format(CITY.fine.max)} (${CITY.fine.perTerm} a term)`,
  `\`${P}mayor bailout <TICKER> <amount> <reason>\`: a grant from the city treasury`,
  '**Money:**',
  `\`${P}mayor tax <shop|property|casino> <percent>\`: shop 0–${CITY.taxMax.shop * 100}%, property 0–${CITY.taxMax.property * 100}%, casino winnings 0–${CITY.taxMax.casino * 100}% (from midnight)`,
  `\`${P}mayor collect fee <percent>\` or \`grace <days>\`: Collect Call, ${CITY.collect.fee[0] * 100}–${CITY.collect.fee[1] * 100}% and ${CITY.collect.graceDays[0]}–${CITY.collect.graceDays[1]} days`,
  `\`${P}mayor build <effect> <size> <days> <name>\`: a public work from the city treasury. Effects: rent 5–20, chat 25–100, shifts 5–15, crops 5–20 (%), or \`happyhour <hours> <name>\` (1–6). \`${P}mayor quote <effect> <size> <days>\` prices it.`,
  `\`${P}mayor stimulus <amount> <reason>\`: split it evenly across everyone who played this week (${POWERS.stimulus.perTerm} a term)`,
  `\`${P}mayor relief <item> <percent> <reason>\`: ${POWERS.relief.off[0] * 100}–${POWERS.relief.off[1] * 100}% off one of Marquez's items for a day; the city pays the difference`,
  `\`${P}mayor holiday <name>\`: a City Holiday, double dailies and chat pay until midnight (${format(POWERS.holiday.perPlayer)} per active player, ${POWERS.holiday.perTerm} a term)`,
  `\`${P}mayor bounty <fish <species>|heist|fishdex <place>> <amount> <reason>\`: the first to do it gets paid (${format(POWERS.bounty.min)}–${format(POWERS.bounty.max)}, a week)`,
  '**Law and order:**',
  `\`${P}mayor pardon @player <ban|heat> <reason>\`: lift a Rend-Sino ban or clear their Heat (${POWERS.pardon.perTerm} a term)`,
  `\`${P}mayor crackdown <reason>\`: for 24h the Connector stays away and raids are twice as likely (${POWERS.crackdown.perTerm} a term)`,
  `\`${P}mayor amnesty <reason>\`: everyone's Heat is cut in half (counts as the day's decree)`,
  `\`${P}mayor zone <tile> <building|any|park|clear>\`: ban a building type on a tile, or make an empty tile a city park (+15% rent next door) (${POWERS.zone.perTerm} a term)`,
  '**Everything else:**',
  `\`${P}mayor key @player <title>\`: the Key to the City, shown on their profile for good (${POWERS.key.perTerm} a term)`,
  `\`${P}mayor decree [${Object.keys(CITY.decrees).join('|')}] <text>\`: a decree for the record; with an effect, one a day`,
  `\`${P}mayor appoint <treasurer|chief> @player\` (or \`none\`): the Treasurer funds works, bailouts, bounties, relief and stimulus; the Police Chief investigates, freezes, pardons and cracks down`,
  '',
  '-# The mayor can never pay themselves from the city treasury. Everything goes on the public record, and players can impeach.'
];

// ---------------------------------------------------------------- a company's file (investigations)
const FILE_PAGE = 10;
interface FileState { guildId: string; ticker: string; page: number }
const who = (acct: string | null, ticker: string): string => {
  if (!acct) return 'new money';
  if (acct === `company:${ticker}`) return `${ticker}'s treasury`;
  const w = /^wallet:[^:]+:(\d+)$/.exec(acct);
  if (w) return `<@${w[1]}>`;
  if (acct === 'reserve') return 'the Bank of Render Vision';
  if (acct.startsWith('company:')) return `${acct.slice(8)}'s treasury`;
  if (acct.startsWith('city:')) return 'the city';
  if (acct.startsWith('escrow')) return 'escrow';
  return acct.split(':')[0]!;
};
/** One page of a company's money trail: + came into its treasury, − went out, ⇄ moved through its shares. */
export function companyFileView(ctx: Ctx, g: string, ticker: string, page: number, sessionId?: string): ReplyObject {
  const { rows, total } = companyFile(ctx.db, ticker, page * FILE_PAGE, FILE_PAGE);
  const pages = Math.max(1, Math.ceil(total / FILE_PAGE));
  const acct = `company:${ticker}`;
  const lines = rows.map((r) => {
    const sign = r.to_id === acct ? '🟢 +' : r.from_id === acct ? '🔴 −' : '⇄';
    return `${sign} **${format(r.cents)}** · ${reasonLabel(r.reason)} · ${who(r.from_id, ticker)} → ${who(r.to_id, ticker)} · ${discordTime(r.at, 'R')}`;
  });
  const sid = sessionId ?? sessions.create<FileState>(ctx.db, { kind: 'cofile', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: { guildId: g, ticker, page }, ttlMs: 15 * 60_000, now: ctx.now }).id;
  return {
    embeds: [embed('property', `${emojiOr('city_hall', '🏛️')} The ${ticker} file`, [
      ...(lines.length ? lines : ['No transactions on record.']),
      '', `-# Page ${page + 1} of ${pages} · ${total} transaction${total === 1 ? '' : 's'}, newest first. 🟢 into the treasury, 🔴 out of it, ⇄ share trades.`
    ])],
    buttons: pages > 1 ? [[
      { label: 'Newer', emoji: '◀️', id: sessions.buttonId(sid, String(page - 1)), disabled: page <= 0 },
      { label: 'Older', emoji: '▶️', id: sessions.buttonId(sid, String(page + 1)), disabled: page >= pages - 1 }
    ]] : [],
    session: sid
  };
}
export function onFileButton(ctx: Ctx, s: sessions.Session<FileState>, value: string): SessionReply {
  const page = Number(value);
  if (!Number.isInteger(page) || page < 0) return {};
  if (!companyInvestigated(ctx.db, s.state.guildId, s.state.ticker, ctx.now)) return { update: { buttons: [] }, notice: 'The investigation is closed.' };
  sessions.save(ctx.db, s.id, { ...s.state, page }, undefined, ctx.now);
  const { session: _s, ...v } = companyFileView(ctx, s.state.guildId, s.state.ticker, page, s.id);
  return { update: v };
}

// ---------------------------------------------------------------- the race, as a card (like the shops)
/** Every candidate with their votes, their slogan and a Vote button; Run and Withdraw underneath. Anyone can use it. */
export function raceView(ctx: Ctx, g: string, line?: string, sessionId?: string): ReplyObject {
  const { week, phase } = phaseOf(ctx.now);
  const cs = candidatesOf(ctx.db, g, week);
  const voting = phase === 'voting';
  const sid = sessionId ?? sessions.create(ctx.db, { kind: 'race', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 60 * 60_000, now: ctx.now }).id;
  const head = [
    ...(line ? [line, ''] : []),
    voting ? `**Voting is open** until ${discordTime(closesAt(week))}. Pick someone below; you can change your vote until then.`
      : `**Nominations are open** until ${discordTime(votingOpensAt(week))}. Voting runs from then until ${discordTime(closesAt(week))}.`
  ];
  if (!cs.length) head.push('', 'Nobody is running yet.');
  head.push('', `-# Candidates need ${CITY.run.activeDays} active days in the last 7 and an account ${CITY.run.accountAgeMs / 86_400_000}+ days old. Two terms in a row, then sit one out.`);
  return {
    card: true,
    embeds: [embed('property', `${emojiOr('ballot', '🗳️')} The race for mayor`, head)],
    list: cs.map((c, i) => ({
      text: `**${i + 1}. <@${c.user_id}>**${voting ? ` · **${c.votes}** vote${c.votes === 1 ? '' : 's'}` : ''}${c.slogan ? `\n*"${c.slogan}"*` : ''}`,
      button: { label: 'Vote', emoji: '🗳️', id: sessions.buttonId(sid, `vote:${c.user_id}`), style: 'primary' as const, disabled: !voting }
    })),
    buttons: [[
      ...(!voting ? [{ label: 'Run for mayor', emoji: '📝', id: sessions.buttonId(sid, 'run'), style: 'success' as const }] : []),
      { label: 'Withdraw from the race', emoji: '🚪', id: sessions.buttonId(sid, 'withdraw'), style: 'danger' as const, disabled: !cs.length },
      { label: 'Can I run?', emoji: '❔', id: sessions.buttonId(sid, 'eligible'), style: 'secondary' as const },
      { label: 'Refresh', id: sessions.buttonId(sid, 'refresh'), style: 'secondary' as const }
    ]],
    session: sid
  };
}

/** Anyone can press: Vote votes as them, Withdraw takes them out, Run asks for a slogan. */
export function onRaceButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  const g = s.guild_id!;
  const [k, who] = value.split(':');
  const fresh = (line?: string): SessionReply => { const { session: _s, ...v } = raceView(ctx, g, line, s.id); return { update: v }; };
  if (k === 'refresh') return fresh();
  if (k === 'eligible') return { notice: cannotRun(ctx.db, g, ctx.user.id, ctx.now) ?? 'Yes, you can run. Press Run for mayor while nominations are open.' };
  if (k === 'run') return { modal: { id: sessions.buttonId(s.id, 'runsave'), title: 'Run for mayor', fields: [{ id: 'slogan', label: 'Your slogan (optional)', placeholder: 'A Coffee in every cup', required: false, max: CITY.run.sloganMax }] } };
  try {
    return ctx.db.tx(() => {
      if (k === 'vote' && who) {
        const r = castVote(ctx.db, g, ctx.user.id, who, ctx.now);
        award(ctx.db, g, ctx.user.id, 'i_voted', ctx.now);
        return { ...fresh(), notice: `${r.changed ? 'You changed your vote to' : 'You voted for'} <@${who}>. You can change it until ${discordTime(closesAt(r.week))}.` };
      }
      if (k === 'withdraw') {
        withdraw(ctx.db, g, ctx.user.id, ctx.now);
        return fresh(`🚪 <@${ctx.user.id}> withdrew from the race.`);
      }
      if (k === 'runsave') {
        const slogan = (ctx.form?.slogan ?? '').trim();
        runFor(ctx.db, g, ctx.user.id, slogan || null, ctx.now);
        return fresh(`📝 <@${ctx.user.id}> is running for mayor${slogan ? `: *"${slogan.slice(0, CITY.run.sloganMax)}"*` : ''}.`);
      }
      return {};
    });
  } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
}

export const mayorCmd: Command = {
  name: 'mayor', aliases: ['cityhall', 'townhall'], description: 'City Hall: the mayor, the election, and the mayor\'s powers', system: 'property', guildOnly: true,
  options: [
    { name: 'action', type: 'string', description: 'Blank for City Hall, or: vote, impeach, race, run, help, log, block, freeze, fine, tax, build, decree…' },
    { name: 'details', type: 'string', description: 'The rest: a ticker or @player, an amount, a reason, a name' }
  ],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const P = ctx.config.prefix;
    ensureCity(ctx.db, g, ctx.now);
    countElections(ctx.db, g, ctx.now);
    const action = String(args.action ?? '').trim().toLowerCase();
    const rest = String(args.details ?? '').trim();
    const words = rest.split(/\s+/).filter(Boolean);
    const after = (n: number) => words.slice(n).join(' ');
    return ctx.db.tx(() => {
      switch (action) {
        case '': case 'status': case 'hall': {
          const o = overview(ctx, g), r = raceView(ctx, g);
          return { ...o, session: r.session, buttons: [[{ label: phaseOf(ctx.now).phase === 'voting' ? 'Vote' : 'See the race', emoji: '🗳️', id: sessions.buttonId(r.session!, 'refresh'), style: 'primary' }]] };
        }
        case 'help': case 'powers': return hall(ctx, 'The mayor\'s powers', HELP(P));
        case 'file': case 'files': {
          const t = (words[0] ?? '').toUpperCase();
          if (!t) throw new GameError('city.file', `Whose file? \`${P}mayor file <TICKER>\``);
          if (!companyInvestigated(ctx.db, g, t, ctx.now)) throw new GameError('city.file', `${t} isn't under investigation here. The mayor or the Police Chief opens one with \`${P}mayor investigate ${t} <reason>\`.`);
          return companyFileView(ctx, g, t, 0);
        }
        case 'log': case 'record': return hall(ctx, 'The public record', recentLog(ctx.db, g, 20).map((r) => `${discordTime(r.at, 'R')} · ${r.detail}${r.cents ? ` (${format(r.cents)})` : ''}`).concat(recentLog(ctx.db, g, 1).length ? [] : ['Nothing yet.']));
        case 'race': case 'ballot': case 'candidates': case 'election': return raceView(ctx, g);
        case 'run': case 'campaign': {
          const r = runFor(ctx.db, g, ctx.user.id, rest || null, ctx.now);
          return hall(ctx, 'You\'re on the ballot', [`<@${ctx.user.id}> is running for mayor${rest ? `: *"${rest.slice(0, CITY.run.sloganMax)}"*` : ''}.`, `Voting opens ${discordTime(votingOpensAt(r.week))} and closes ${discordTime(closesAt(r.week))}. Tell people to \`${P}vote @${ctx.user.name}\`.`]);
        }
        case 'eligible': case 'canirun': {
          const why = cannotRun(ctx.db, g, ctx.user.id, ctx.now);
          return hall(ctx, 'Can you run?', [why ?? `Yes. \`${P}mayor run [slogan]\` while nominations are open.`]);
        }
        case 'withdraw': case 'dropout': withdraw(ctx.db, g, ctx.user.id, ctx.now); return hall(ctx, 'Out of the race', ['You withdrew. Any votes for you are gone.']);
        case 'block': return done(ctx, `Blocked: ${block(ctx.db, g, ctx.user.id, words[0] ?? '', after(1), ctx.now) === 'takeover' ? 'the takeover bid is off and refunded' : 'the merger is off'}.`);
        case 'freeze': return done(ctx, `${(words[0] ?? '').toUpperCase()} can't be traded until ${discordTime(freeze(ctx.db, g, ctx.user.id, words[0] ?? '', after(1), ctx.now))}.`);
        case 'investigate': {
          const who = mention(words[0]);
          if (!who && words[0] && /^[a-z]{2,5}$/i.test(words[0])) {
            const r = investigateCompany(ctx.db, g, ctx.user.id, words[0], after(1), ctx.now);
            const file = companyFileView(ctx, g, r.company.ticker, 0);
            return { ...file, embeds: [embed('property', `${emojiOr('city_hall', '🏛️')} Investigation opened`, [`${r.company.name}'s whole money trail is on the public record until ${discordTime(r.until)}. Anyone here can read it with \`${P}mayor file ${r.company.ticker}\`.`]), ...file.embeds!] };
          }
          if (!who) throw new GameError('city.who', `Who? \`${P}mayor investigate @player <reason>\`, or a company: \`${P}mayor investigate <TICKER> <reason>\``);
          return done(ctx, `<@${who}>'s trades in player companies go on the public record until ${discordTime(investigate(ctx.db, g, ctx.user.id, who, after(1), ctx.now))}.`);
        }
        case 'fine': {
          const who = mention(words[0]);
          const cents = parseAmount(words[1]);
          const r = fine(ctx.db, g, ctx.user.id, who ? { userId: who } : { ticker: words[0] ?? '' }, cents, after(2), ctx.now);
          return done(ctx, `Fined ${r.who} **${format(r.cents)}**, into the city treasury.`);
        }
        case 'bailout': case 'grant': {
          const cents = parseAmount(words[1]);
          const c = bailout(ctx.db, g, ctx.user.id, words[0] ?? '', cents, after(2), ctx.now);
          return done(ctx, `**${format(cents)}** from the city treasury into ${c.name}'s.`);
        }
        case 'tax': {
          const key = (words[0] ?? '').toLowerCase().replace(/winnings$/, '') as 'shop' | 'property' | 'casino';
          if (!['shop', 'property', 'casino'].includes(key)) throw new GameError('city.tax', `\`${P}mayor tax <shop|property|casino> <percent>\``);
          const rate = Number(String(words[1] ?? '').replace('%', '')) / 100;
          if (!Number.isFinite(rate)) throw new GameError('city.tax', 'Give the rate as a percent, like 5.');
          const r = setTax(ctx.db, g, ctx.user.id, key, rate, ctx.now);
          return done(ctx, `The ${key} tax will be **${pct(r.rate)}** from ${discordTime(r.from)}.`);
        }
        case 'collect': case 'collections': {
          const k = (words[0] ?? '').toLowerCase(), v = Number(String(words[1] ?? '').replace('%', ''));
          if (k !== 'fee' && k !== 'grace') throw new GameError('city.collect', `\`${P}mayor collect fee <percent>\` or \`${P}mayor collect grace <days>\``);
          const p = setCollect(ctx.db, g, ctx.user.id, k === 'fee' ? v / 100 : null, k === 'grace' ? v : null, ctx.now);
          return done(ctx, `Collections now: a **${pct(p.collectFee)}** fee and **${p.graceDays} days'** grace.`);
        }
        case 'quote': case 'build': case 'fund': {
          const effect = (words[0] ?? '').toLowerCase().replace(/^happy$/, 'happyhour') as WorkEffect;
          const w = CITY.works[effect];
          if (!w) throw new GameError('city.work', `Effects: ${Object.keys(CITY.works).join(', ')}. \`${P}mayor build rent 10 3 Main Street Repaving\``);
          const size = w.unit === 'h' ? Number(words[1]) : Number(words[1]) / 100;
          const days = w.unit === 'h' ? 0 : Number(words[2]);
          const name = after(w.unit === 'h' ? 2 : 3);
          if (action === 'quote') return hall(ctx, 'A quote from the contractor', [`${w.unit === 'h' ? `${size}h of Happy Hour` : `+${Math.round(size * 100)}% ${w.label} for ${days} days`}: **${format(workCost(ctx.db, g, effect, size, days, ctx.now))}**. The city treasury has ${format(cityBalance(ctx.db, g))}.`]);
          const r = build(ctx.db, g, ctx.user.id, effect, size, days, name, ctx.now);
          return done(ctx, `🏗️ **"${name.trim()}"** is funded for **${format(r.cost)}**: ${w.unit === 'h' ? `Happy Hour for ${size}h` : `+${Math.round(size * 100)}% ${w.label}`} until ${discordTime(r.ends)}.`);
        }
        case 'decree': case 'declare': {
          const maybe = (words[0] ?? '').toLowerCase() as Decree;
          const effect = CITY.decrees[maybe] ? maybe : null;
          const text = effect ? after(1) : rest;
          const r = decree(ctx.db, g, ctx.user.id, effect, text, ctx.now);
          return hall(ctx, '📜 By order of the mayor', [effect ? `**${CITY.decrees[effect].label}**${r.until ? `, until ${discordTime(r.until)}` : ''}.` : null, text ? `*"${text.slice(0, 300)}"*` : null, `-# <@${ctx.user.id}>`]);
        }
        case 'pardon': {
          const who = mention(words[0]);
          const what = (words[1] ?? '').toLowerCase();
          if (!who || (what !== 'ban' && what !== 'heat')) throw new GameError('city.pardon', `\`${P}mayor pardon @player <ban|heat> <reason>\``);
          pardon(ctx.db, g, ctx.user.id, who, what, after(2), ctx.now);
          return done(ctx, `<@${who}> is pardoned: ${what === 'ban' ? 'their Rend-Sino ban is lifted' : 'their Heat is cleared'}.`);
        }
        case 'crackdown': return done(ctx, `🚔 **Crackdown** until ${discordTime(crackdown(ctx.db, g, ctx.user.id, rest, ctx.now))}: the Connector stays away and raids are twice as likely.`);
        case 'amnesty': {
          decree(ctx.db, g, ctx.user.id, 'amnesty', rest, ctx.now);
          return done(ctx, '🕊️ **Amnesty:** everyone\'s Heat is cut in half.');
        }
        case 'bounty': case 'bounties': {
          if (!words.length) { const b = bounties(ctx.db, g, ctx.now); return hall(ctx, '💰 Bounties', b.length ? b.map((x) => `**${format(x.cents)}** to ${bountyText(x)}, until ${discordTime(x.until, 'R')}. *${x.reason}*`) : ['No bounties posted.']); }
          const kind = (words[0] ?? '').toLowerCase();
          let target = '', i = 1;
          if (kind === 'fish') {
            const name = words.slice(1).join(' ').toLowerCase();
            const sp = Object.values(SPECIES).filter((s) => !s.event && s.size > 0).sort((a, b) => b.name.length - a.name.length).find((s) => name.startsWith(s.name.toLowerCase()));
            if (!sp) throw new GameError('city.bounty', `Which fish? Like \`${P}mayor bounty fish Bluegill 500 first one wins\`.`);
            target = sp.name; i = 1 + sp.name.split(' ').length;
          } else if (kind === 'fishdex') {
            const pl = Object.values(PLACES).find((x) => x.name.toLowerCase() === (words[1] ?? '').toLowerCase() || x.name.toLowerCase() === `the ${(words[1] ?? '').toLowerCase()}`);
            if (!pl) throw new GameError('city.bounty', `Which page? ${Object.values(PLACES).map((x) => x.name).join(', ')}.`);
            target = pl.name; i = 2;
          } else if (kind !== 'heist') throw new GameError('city.bounty', `\`${P}mayor bounty <fish <species>|heist|fishdex <place>> <amount> <reason>\``);
          const cents = parseAmount(words[i]);
          const b = postBounty(ctx.db, g, ctx.user.id, kind as BountyKind, target, cents, words.slice(i + 1).join(' '), ctx.now);
          return done(ctx, `💰 **Bounty posted:** ${format(b.cents)} to whoever is first to ${bountyText(b)}, until ${discordTime(b.until)}.`);
        }
        case 'key': {
          const who = mention(words[0]);
          if (!who) throw new GameError('city.key', `\`${P}mayor key @player <title>\``);
          const k = giveKey(ctx.db, g, ctx.user.id, who, after(1), ctx.now);
          return hall(ctx, `${emojiOr('key_city', '🔑')} The Key to the City`, [`By order of the mayor, <@${who}> receives the Key to the City: **${k.title}**.`, `-# <@${ctx.user.id}>`]);
        }
        case 'stimulus': {
          const r = stimulus(ctx.db, g, ctx.user.id, parseAmount(words[0]), after(1), ctx.now);
          return done(ctx, `💸 **Stimulus:** ${format(r.each)} to each of ${r.players} players.`);
        }
        case 'holiday': {
          const r = holiday(ctx.db, g, ctx.user.id, rest, ctx.now);
          return done(ctx, `🎉 **${rest.trim()}** is a City Holiday: double dailies and double chat pay until ${discordTime(r.until)}. It cost the city ${format(r.cost)}.`);
        }
        case 'relief': {
          // <item words> <percent> <reason>
          const at = words.findIndex((w) => /^\d+(\.\d+)?%?$/.test(w));
          const id = at > 0 ? findItem(words.slice(0, at).join(' ')) : null;
          if (!id || !ITEMS[id]) throw new GameError('city.relief', `Which of Marquez's items, and how much off? \`${P}mayor relief Coffee 25 cheaper mornings\``);
          const r = setRelief(ctx.db, g, ctx.user.id, id, Number(words[at]!.replace('%', '')) / 100, words.slice(at + 1).join(' '), ctx.now);
          return done(ctx, `${emojiOr('deal', '🏷️')} **Price relief:** ${Math.round(r.off * 100)}% off ${itemName(r.item)} at Marquez's until ${discordTime(r.until)}. The city pays him the difference.`);
        }
        case 'zone': case 'zoning': {
          const t = parseTile(words[0]);
          const what = (words[1] ?? '').toLowerCase();
          if (t === null || !what) throw new GameError('city.zone', `\`${P}mayor zone <tile> <building|any|park|clear>\`, like \`${P}mayor zone C4 factory\``);
          const k = what === 'any' || what === 'park' || what === 'clear' || what === 'none' ? what : findKind(what);
          if (!k) throw new GameError('city.zone', `Buildings: ${KIND_ORDER.join(', ')}; or \`any\`, \`park\`, \`clear\`.`);
          const z = zone(ctx.db, g, ctx.user.id, t, k === 'clear' || k === 'none' ? null : k, !!lotAt(lotsOf(ctx.db, g), t), ctx.now);
          return done(ctx, z ? (z.ban === 'park' ? `${emojiOr('prop_park', '🌳')} ${tileName(t)} is a city park: nobody builds there, and the buildings around it get +15% rent.` : `${tileName(t)} is zoned: ${z.ban === 'any' ? 'nothing can be built there' : `no ${KINDS[z.ban as Kind].plural}`}.`) : `${tileName(t)} has no zoning now.`);
        }
        case 'appoint': case 'fire': {
          const role = (words[0] ?? '').toLowerCase().replace(/^police$/, 'chief') as 'treasurer' | 'chief';
          if (role !== 'treasurer' && role !== 'chief') throw new GameError('city.appoint', `\`${P}mayor appoint <treasurer|chief> @player\` (or \`none\`)`);
          const who = (words[1] ?? '').toLowerCase() === 'none' || action === 'fire' ? null : mention(words[1]);
          if (who === null && action !== 'fire' && (words[1] ?? '').toLowerCase() !== 'none') throw new GameError('city.who', 'Who? Mention them.');
          appoint(ctx.db, g, ctx.user.id, role, who, ctx.now);
          return done(ctx, who ? `<@${who}> is the new ${role === 'treasurer' ? 'Treasurer' : 'Police Chief'}.` : `The ${role === 'treasurer' ? 'Treasurer' : 'Police Chief'} post is empty.`);
        }
        default: throw new GameError('city.action', `Try \`${P}mayor\`, \`${P}mayor race\`, \`${P}mayor run\`, or \`${P}mayor help\` for the mayor's powers.`);
      }
    });
  }
};
const done = (ctx: Ctx, text: string): ReplyObject => hall(ctx, 'City Hall', [text, '-# On the public record: `mayor log`.']);

export const vote: Command = {
  name: 'vote', aliases: ['ballot'], description: 'Vote for mayor (Friday to Sunday 9 PM Eastern)', system: 'property', guildOnly: true,
  options: [{ name: 'candidate', type: 'user', description: 'Who you\'re voting for (blank shows the race)' }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    const who = String(args.candidate ?? '');
    if (!who) { ensureCity(ctx.db, g, ctx.now); countElections(ctx.db, g, ctx.now); return raceView(ctx, g); }
    const r = castVote(ctx.db, g, ctx.user.id, who, ctx.now);
    award(ctx.db, g, ctx.user.id, 'i_voted', ctx.now);
    return { embeds: [embed('property', `${emojiOr('ballot', '🗳️')} Vote cast`, [`${r.changed ? 'You changed your vote to' : 'You voted for'} <@${who}>. You can change it until ${discordTime(closesAt(r.week))}.`])], ephemeral: true };
  }
};

export const impeachCmd: Command = {
  name: 'impeach', description: 'Call or join a 24-hour vote to remove the mayor', system: 'property', guildOnly: true,
  run(ctx) {
    const { guildId: g } = me(ctx);
    const r = impeach(ctx.db, g, ctx.user.id, ctx.now);
    if (r.removed) return { embeds: [embed('property', '🏛️ Impeached!', [`That makes ${r.yes}. The mayor is out. Their taxes and decrees end now, and the seat is empty until the next election.`])] };
    return { embeds: [embed('property', '🏛️ Impeachment', [`${r.opened ? 'You called a vote to impeach the mayor.' : 'You voted to impeach.'} **${r.yes}** of **${r.need}** votes needed in 24 hours. \`${ctx.config.prefix}impeach\` to join.`])] };
  }
};

