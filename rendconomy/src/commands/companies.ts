import { emoji, emojiOr } from '../discord/emoji';
import { nameFlags } from '../companies/namefilter';
import { debtOf } from '../core/bank';
import { CONTRACT, closeContract, deliver, goodInfo, goodOf, haveOf, openContracts, postContract, type Contract } from '../companies/contracts';
import { CROPS } from '../farming/farming';
import { errandProgress } from '../social/errands';
import { nameOf, receipt } from '../social/receipts';
import { GameError } from '../core/errors';
import { emit } from '../core/events';
import { balance } from '../core/ledger';
import { format, parseAmount, polygons } from '../core/money';
import { discordTime } from '../core/time';
import { embed } from '../discord/style';
import { TICKERS } from '../market/market';
import { CO, LEVELS, TAKEOVER, shieldedUntil, alive, approve as approveCo, bidOn, change, cleanName, employees, found as foundCo, getCompany, invest as investCo, ipo as ipoCo, levelOf, listCompanies, merge as mergeCo, mergerFor, ownedBy, poisonPill, proposeMerger, reject as rejectCo, salary as salaryCo, sharesHeld, CLOSE, closeQuote, closeCompany as closeCo, saleOf, saleFor, offerSale, cancelSale, acceptSale, spark, startBid, treasury, upgrade as upgradeCo, worthOf, completeBid } from '../companies/companies';
import { me } from './shared';
import { frozenUntil } from '../city/state';
import { ANNOUNCE, FLAVORS, PROFILE, announce, setBlurb, setColor, setFlavor } from '../companies/companies';
import { WORKERS, capOf, dayRevenue, findWorker, fire, hire, moodChange, moodEmoji, moodWord, payroll, setWage, staffOf } from '../companies/workers';
import { runLine, withRunButtons } from './runbuttons';
import { MAX_RATE, setDividend } from '../companies/dividends';
import type { Command, Ctx, ReplyObject, SessionReply } from './types';
import * as sessions from '../core/sessions';

const canApprove = (ctx: Ctx) => ctx.isOwner || (!!ctx.config.homeGuildId && ctx.guildId === ctx.config.homeGuildId && ctx.isMod);
function mine(ctx: Ctx) {
  const c = ownedBy(ctx.db, ctx.user.id);
  if (!c) throw new GameError('co.none', `You do not run a company. Found one with \`${ctx.config.prefix}found <TICKER> <name>\` (${format(LEVELS[0]!.cost)}).`);
  return c;
}
const card = (ctx: Ctx, t: string) => {
  const c = getCompany(ctx.db, t);
  if (!c || c.status === 'rejected') throw new GameError('co.unknown', `There is no player company ${t.toUpperCase()}.`);
  const lv = levelOf(c), next = LEVELS[c.level];
  const bid = bidOn(ctx.db, c.ticker);
  return embed('market', `${c.name} (${c.ticker})`, [
    `Owner: <@${c.owner_id}> · **${lv.name}** (level ${c.level}) · ${c.status}`,
    c.blurb ? `> ${c.blurb.split('\n').filter(Boolean).slice(0, 4).join('\n> ')}` : null,
    c.status === 'public' ? `Price: **${format(Math.round(c.price * 100))}** ${emoji(change(c) >= 0 ? 'up' : 'down')} ${Math.abs(change(c)).toFixed(1)}% ${spark(c.history)} · ${CO.float - sharesHeld(ctx.db, c.ticker)} public shares available` : null,
    `Treasury: ${format(treasury(ctx.db, c))} · worth ${format(worthOf(ctx.db, c))} · upkeep ${format(lv.upkeep)}/day${c.strikes ? ` · **${c.strikes} missed upkeep${c.strikes > 1 ? 's' : ''}**` : ''}`,
    ((owed) => owed > 0 ? `🏦 **Owes the Bank of Render Vision:** ${format(owed)}. Half of its revenue goes to the debt until it is paid.` : null)(debtOf(ctx.db, c.ticker, ctx.now)),
    c.status === 'public' ? (c.div_rate ? `Dividend: **${Math.round(c.div_rate * 10000) / 100}%** a day (${format(Math.round(c.price * c.div_rate * 100))} a share)` : 'Dividend: none') : null,
    `Employees: ${employees(ctx.db, c.ticker)} (pay ${lv.payMult}x) · Staff: ${staffOf(ctx.db, c.ticker).length} of ${capOf(c)}${staffOf(ctx.db, c.ticker).length ? ` (${staffOf(ctx.db, c.ticker).map((w) => moodEmoji(w.mood)).join('')})` : ''}`,
    frozenUntil(ctx.db, ctx.guildId, c.ticker, ctx.now) > ctx.now ? `🏛️ **Trading frozen by City Hall** until ${discordTime(frozenUntil(ctx.db, ctx.guildId, c.ticker, ctx.now))}.` : null,
    next ? `Next level: ${next.name}, ${format(next.cost)} from the treasury` : 'Top level reached.',
    c.status === 'private' && c.level >= CO.ipoLevel ? `Ready to go public: \`${ctx.config.prefix}ipo\` (${format(CO.listingFee)})` : null,
    bid ? `**Takeover bid** by <@${bid.bidder_id}>: completes ${discordTime(bid.ends_at)} unless defended.` : null,
    !bid && shieldedUntil(ctx.db, c.ticker, ctx.now) ? `🛡️ Shielded from takeovers until ${discordTime(shieldedUntil(ctx.db, c.ticker, ctx.now)!)}.` : null,
    c.status === 'dead' ? `Closed ${c.died_at ? discordTime(c.died_at) : ''}: ${c.note ?? ''}` : null
  ]);
};

/** r!company announce <text>: news from the CEO, like the house companies' (NachoBellGrande1065's idea). */
function announceCmd(ctx: Ctx, text: string): ReplyObject {
  const P = ctx.config.prefix;
  const c = mine(ctx);
  if (!text) return { embeds: [embed('market', '📣 Announcements', [`Tell everyone what ${c.name} is up to: \`${P}company announce <text>\` (up to ${ANNOUNCE.max} characters, one every ${ANNOUNCE.cooldownMs / 3_600_000} hours).`, 'It goes on the company\'s page, to the market news channel, and to everyone holding its shares.', '-# Links and mentions are removed. Moderators can take one down.'])] };
  const r = ctx.db.tx(() => announce(ctx.db, c, ctx.user.id, text, ctx.now));
  emit('mod.action', { guildId: ctx.guildId ?? '', modId: ctx.user.id, action: `${c.ticker} announcement: ${r.text}` });
  return { embeds: [embed('market', `📣 ${c.name} announces`, [`> ${r.text}`, '', `On ${c.name}'s page and in the market news${r.holders ? `, and in the inbox of ${r.holders} shareholder${r.holders === 1 ? '' : 's'}` : ''}.`])] };
}

/** The owner's page on the Exchange: their own description and color. Moderators can clear either. */
function profile(ctx: Ctx, word: string, rest: string): ReplyObject {
  const P = ctx.config.prefix;
  if (word === 'clear') {
    if (!canApprove(ctx)) throw new GameError('mod.only', 'Only moderators in the home server can clear a company page.');
    const c = getCompany(ctx.db, rest.split(/\s+/)[0] ?? '');
    if (!c) throw new GameError('co.unknown', `Which company? \`${P}company clear TICKER\``);
    setBlurb(ctx.db, c, null); setColor(ctx.db, c, null);
    ctx.db.run("DELETE FROM company_news WHERE ticker = ? AND kind = 'announce'", c.ticker);
    emit('mod.action', { guildId: ctx.guildId ?? '', modId: ctx.user.id, action: `cleared ${c.ticker}'s company page` });
    return { embeds: [embed('market', 'Company page cleared', [`${c.name}'s description, color and announcements are gone.`])] };
  }
  const c = mine(ctx);
  const page = `https://renderproductions.github.io/rend-conomy/exchange/co/?t=${c.ticker}`;
  if (word === 'flavor' || word === 'flavour' || word === 'shifts') {   // what kind of tasks the staff's shifts are
    const list = Object.entries(FLAVORS).map(([id, f]) => `${c.flavor === id ? '▸' : '•'} **${f.name}** (\`${id}\`): ${f.desc}`);
    if (!rest) return { embeds: [embed('market', 'Shift flavor', [`What ${c.name}'s staff do on a shift:`, ...list, '', `\`${P}company flavor kitchen\` to pick one.`])] };
    const id = setFlavor(ctx.db, c, rest);
    emit('mod.action', { guildId: ctx.guildId ?? '', modId: ctx.user.id, action: `${c.ticker} shift flavor: ${id}` });
    return { embeds: [embed('market', 'Shift flavor set', [`${c.name}'s staff now work **${FLAVORS[id]!.name}** shifts: ${FLAVORS[id]!.desc}.`])] };
  }
  if (word === 'color' || word === 'colour') {
    if (!rest) return { embeds: [embed('market', 'Page color', [c.color ? `${c.name}'s page is **${c.color}**.` : `${c.name}'s page uses the Exchange green.`, `\`${P}company color #ff9f1c\` to change it, \`${P}company color reset\` to go back.`, `-# Dark colors are refused so the page stays readable.`])] };
    const hex = setColor(ctx.db, c, /^(reset|none|default|clear)$/i.test(rest) ? null : rest);
    emit('mod.action', { guildId: ctx.guildId ?? '', modId: ctx.user.id, action: `${c.ticker} page color: ${hex ?? 'reset'}` });
    return { embeds: [embed('market', 'Page color set', [hex ? `${c.name}'s page is now **${hex}**.` : `${c.name}'s page is back to the Exchange green.`, page])] };
  }
  if (!rest) return { embeds: [embed('market', 'Company description', [c.blurb ? c.blurb : 'No description yet.', '',
    `\`${P}company describe <text>\` to write one (up to ${PROFILE.blurbMax} characters), \`${P}company describe reset\` to remove it.`,
    `-# **bold**, *italic* and \`code\` work; a blank line starts a new paragraph and lines starting with "- " make a list. Links and mentions are removed.`])] };
  const b = setBlurb(ctx.db, c, /^(reset|none|clear)$/i.test(rest) ? null : rest);
  emit('mod.action', { guildId: ctx.guildId ?? '', modId: ctx.user.id, action: `${c.ticker} page description ${b ? `set: ${b.slice(0, 300)}` : 'removed'}` });
  return { embeds: [embed('market', b ? 'Description saved' : 'Description removed', [b ?? `${c.name} has no description now.`, '', page])] };
}

export const found: Command = {
  name: 'found', aliases: ['startup'], description: `Found a player company (${'⬡2,500'}; most names open at once)`, system: 'market', guildOnly: true,
  options: [{ name: 'ticker', type: 'string', description: '2 to 5 letters, e.g. MEOW (or leave both blank for a form)' }, { name: 'name', type: 'string', description: 'The company name' }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    if (!String(args.ticker ?? '').trim() || !String(args.name ?? '').trim()) {   // nothing typed: a button that opens a form
      const s = sessions.create(ctx.db, { kind: 'foundform', guildId, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 15 * 60_000, now: ctx.now });
      return { card: true, session: s.id, embeds: [embed('market', 'Start a company', [
        `Founding costs **${format(LEVELS[0]!.cost)}**, which goes into its treasury. Most names open at once. A name the automatic check flags waits for a moderator; if it's rejected, you get it all back.`,
        `-# Or type it: \`${ctx.config.prefix}found MEOW Cat Corp\``])],
        buttons: [[{ label: 'Start a company…', emoji: emoji('stonks'), id: sessions.buttonId(s.id, 'open'), style: 'success' }]] };
    }
    const c = foundCo(ctx.db, guildId, ctx.user.id, ctx.user.name, String(args.ticker ?? '').trim().toUpperCase(), cleanName(String(args.name ?? '')), TICKERS, ctx.now);
    // Read the Room: a clean name opens at once; a flagged one waits for a moderator, as every name used to
    const flags = nameFlags(c.name, c.ticker);
    if (!flags.length) {
      approveCo(ctx.db, c.ticker, ctx.now);
      ctx.db.setMeta(`co.auto:${c.ticker}`, String(ctx.now));
      emit('mod.action', { guildId, modId: ctx.user.id, action: `company founded and opened: ${c.ticker} (${c.name}). The name passed the automatic check; approvers can still reject it for ${AUTO_REVIEW_HOURS} hours.` });
      return { embeds: [embed('market', `Founded: ${c.name} (${c.ticker})`, [`${format(LEVELS[0]!.cost)} is in the treasury, and **${c.name} is open for business**. The name passed the automatic check.`, `-# See it with \`${ctx.config.prefix}company\`.`])] };
    }
    ctx.db.setMeta(`co.flags:${c.ticker}`, flags.join(', '));
    emit('mod.action', { guildId, modId: ctx.user.id, action: `company founded: ${c.ticker} (${c.name}), awaiting approval (flagged for ${flags.join(', ')})` });
    return { embeds: [embed('market', `Founded: ${c.name} (${c.ticker})`, [`${format(LEVELS[0]!.cost)} is in the treasury. The name needs a moderator's look before the company opens; if it's rejected, everything is refunded.`])] };
  }
};

export function onFoundFormButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Start your own with \`${ctx.config.prefix}found\`.` };
  if (value === 'open') return { modal: { id: sessions.buttonId(s.id, 'save'), title: 'Start a company', fields: [
    { id: 'ticker', label: 'Ticker (2 to 5 letters)', placeholder: 'MEOW', min: 2, max: 5 },
    { id: 'name', label: 'Company name', placeholder: 'Cat Corp', max: 40 }] } };
  const r = found.run(ctx, { ticker: ctx.form?.ticker ?? '', name: ctx.form?.name ?? '' }) as ReplyObject;
  sessions.end(ctx.db, s.id);
  return { update: { buttons: [] }, followUp: r };
}

// ---------------------------------------------------------------- contracts (An Update Sized Update)

/** r!company contract 40 tomato at 30 · r!company contract cancel <#> · r!company contract (your open ones) */
function contractCmd(ctx: Ctx, rest: string): ReplyObject {
  const P = ctx.config.prefix;
  const c = mine(ctx);
  const { guildId } = me(ctx);
  const cancel = /^cancel\s+#?(\d+)$/i.exec(rest);
  if (cancel) {
    const k = ctx.db.get<Contract>("SELECT * FROM contracts WHERE id = ? AND ticker = ? AND status = 'open'", Number(cancel[1]), c.ticker);
    if (!k) throw new GameError('contract.none', 'None of your open contracts has that number.');
    const back = closeContract(ctx.db, k, 'cancelled', ctx.now);
    return { embeds: [embed('market', 'Contract cancelled', [`${format(back)} went back to ${c.name}'s treasury.`])] };
  }
  const m = /^(\d+)\s+(.+?)\s+(?:at|for|@)\s+⬡?([\d.,]+)$/i.exec(rest);
  if (!m) {
    const mineOpen = ctx.db.all<Contract>("SELECT * FROM contracts WHERE ticker = ? AND status = 'open'", c.ticker);
    return { embeds: [embed('market', `${c.name}'s contracts`, [
      ...(mineOpen.length ? mineOpen.map((k) => { const i = goodInfo(k.good); return `**#${k.id}** · ${i.emoji} ${k.filled}/${k.qty} ${i.plural.toLowerCase()} at ${format(k.price)} · ends ${discordTime(k.ends_at)}`; }) : ['No open contracts.']), '',
      `Order crops or fish from other players: \`${P}company contract 40 tomato at 30\`. The money is set aside from the treasury, and whatever comes in is resold at the farmers' market for 10% over the going rate.`,
      `-# Up to ${CONTRACT.maxOpen} at once, for ${CONTRACT.days} days. \`${P}company contract cancel <#>\` · \`${P}contracts\` is the board players see.`])] };
  }
  const good = goodOf(m[2]!);
  if (!good) throw new GameError('contract.good', `Contracts are for crops (${Object.values(CROPS).map((x) => x.name.toLowerCase()).join(', ')}) or fish (by name).`);
  const k = postContract(ctx.db, guildId, c, good, Number(m[1]), parseAmount(m[3]!), ctx.now);
  const i = goodInfo(k.good);
  emit('mod.action', { guildId, modId: ctx.user.id, action: `${c.ticker} posted contract #${k.id}: ${k.qty} ${i.plural} at ${format(k.price)}` });
  return { embeds: [embed('market', `Contract #${k.id} posted`, [`${c.name} wants **${k.qty} ${i.emoji} ${i.plural.toLowerCase()}** at **${format(k.price)}** each.`, `${format(k.price * k.qty)} is set aside from the treasury. It's on \`${P}contracts\` until ${discordTime(k.ends_at)}.`])] };
}

/** The contract board: every open order, with a Deliver button beside it. */
function contractBoard(ctx: Ctx, g: string, line?: string): ReplyObject {
  const open = openContracts(ctx.db, g).slice(0, 8);
  const s = sessions.create(ctx.db, { kind: 'contracts', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: {}, ttlMs: 10 * 60_000, now: ctx.now });
  return { card: true, session: s.id,
    embeds: [embed('market', '📦 Contract board', [line ?? null, line ? '' : null,
      open.length ? 'Player companies ordering crops and fish. Deliver what you have and get paid on the spot.' : `No open contracts. Company owners post them with \`${ctx.config.prefix}company contract\`.`])],
    list: open.map((k) => {
      const i = goodInfo(k.good), have = haveOf(ctx.db, g, ctx.user.id, k.good);
      const co = ctx.db.get<{ name: string; owner_id: string }>('SELECT name, owner_id FROM companies WHERE ticker = ?', k.ticker);
      return { text: `${i.emoji} **${k.qty - k.filled} ${i.plural.toLowerCase()}** for **${co?.name ?? k.ticker}** at **${format(k.price)}** each\n-# ${k.filled}/${k.qty} delivered · ends ${discordTime(k.ends_at)} · you have ${have}`,
        button: { label: have ? `Deliver ${Math.min(have, k.qty - k.filled)}` : 'Deliver', id: sessions.buttonId(s.id, `d:${k.id}`), style: 'success' as const, disabled: !have || co?.owner_id === ctx.user.id } };
    }) };
}
export function onContractsButton(ctx: Ctx, s: sessions.Session<Record<string, never>>, value: string): SessionReply {
  if (ctx.user.id !== s.user_id) return { notice: `Open your own with \`${ctx.config.prefix}contracts\`.` };
  const id = Number(value.split(':')[1]);
  let line: string;
  try {
    const r = deliver(ctx.db, s.guild_id!, ctx.user.id, id, ctx.now);
    errandProgress(ctx.db, s.guild_id!, ctx.user.id, 'contract', 1, ctx.now);
    line = `📦 Delivered **${r.n} ${r.info.plural.toLowerCase()}**: **+${format(r.paid)}**.${r.c.filled >= r.c.qty ? ' That fills the contract!' : ''}`;
  } catch (e) { line = e instanceof GameError ? e.message : 'Something went wrong.'; if (!(e instanceof GameError)) console.error('[contracts]', e); }
  const { session: _s, ...v } = contractBoard(ctx, s.guild_id!, line);
  sessions.end(ctx.db, s.id);
  return { update: { ...v, session: _s } };
}
export const contracts: Command = {
  name: 'contracts', aliases: ['contractboard', 'deliveries'], description: 'The contract board: companies ordering crops and fish, with a Deliver button for each', system: 'market', guildOnly: true,
  run(ctx) { const { guildId } = me(ctx); return contractBoard(ctx, guildId); }
};

export const company: Command = {
  name: 'company', aliases: ['co'], description: 'A player company (yours if blank), or: found, invest, upgrade, ipo, close, sell, staff, hire…', system: 'market',
  options: [
    { name: 'ticker', type: 'string', description: 'A ticker, or: found, invest, upgrade, ipo, salary, close, sell, takeover, merge, staff, describe, color, flavor…' },
    { name: 'details', type: 'string', description: 'The rest: e.g. "MEOW Cat Corp" to found, an amount to invest, "@player 5000" to sell' }
  ],
  run(ctx, args) {
    const word = String(args.ticker ?? '').trim().toLowerCase();
    if (['staff', 'workers', 'hire', 'fire', 'wage', 'pay'].includes(word)) return staff(ctx, word, String(args.details ?? '').trim());
    if (word === 'contract') return contractCmd(ctx, String(args.details ?? '').trim());
    if (['announce', 'announcement', 'news', 'press'].includes(word)) return announceCmd(ctx, String(args.details ?? '').trim());
    if (['describe', 'about', 'bio', 'color', 'colour', 'clear', 'flavor', 'flavour', 'shifts'].includes(word)) return profile(ctx, word, String(args.details ?? '').trim());
    const t = word.toUpperCase() || mine(ctx).ticker;
    return companyPanel(ctx, t);
  }
};

// NPC workers: hire, fire, set wages, see moods
function staff(ctx: Ctx, word: string, rest: string): ReplyObject {
  const P = ctx.config.prefix;
  const c = mine(ctx);
  return ctx.db.tx(() => {
    if (word === 'hire') {
      const w = hire(ctx.db, c, () => ctx.rng.next(), ctx.now);
      return { embeds: [embed('market', `${emojiOr('worker', '👷')} Hired: ${w.name}`, [
        `**${w.name}** joins ${c.name} at the going rate, **${format(w.wage)}** a day from the treasury (hiring cost ${format(WORKERS.hireFee)}).`,
        `Every day they earn the company about **${format(dayRevenue(c, w.mood))}**, more when they're happy. Pay them well: underpaid workers strike, and eventually quit.`,
        `-# ${staffOf(ctx.db, c.ticker).length} of ${capOf(c)} workers · \`${P}company staff\``
      ])] };
    }
    if (word === 'fire') {
      const w = findWorker(ctx.db, c.ticker, rest);
      fire(ctx.db, c, w);
      return { embeds: [embed('market', 'Let go', [`${w.name} cleans out their desk. ${w.mood >= 65 ? '*"It was nice working here."*' : '*"Good luck finding someone else to put up with this."*'}`])] };
    }
    if (word === 'wage' || word === 'pay') {
      const m = /^(.*?)\s+(\S+)$/.exec(rest);
      if (!m) throw new GameError('co.wage', `\`${P}company wage <worker|all> <daily wage>\`. The going rate is ${format(WORKERS.rate)}.`);
      const cents = parseAmount(m[2]!);
      const list = m[1]!.toLowerCase() === 'all' ? staffOf(ctx.db, c.ticker) : [findWorker(ctx.db, c.ticker, m[1]!)];
      for (const w of list) setWage(ctx.db, w, cents);
      const mood = moodChange(cents);
      return { embeds: [embed('market', 'Wages set', [`${list.length === 1 ? list[0]!.name : `All ${list.length} workers`} now ${list.length === 1 ? 'earns' : 'earn'} **${format(cents)}** a day.`, mood > 0 ? `That's ${cents >= WORKERS.rate * 1.5 ? 'generous' : 'fair'}: moods will rise.` : `That's under the going rate (${format(WORKERS.rate)}): moods will fall.`])] };
    }
    return staffView(ctx, c);
  });
}

function staffView(ctx: Ctx, c: NonNullable<ReturnType<typeof getCompany>>): ReplyObject {
  const P = ctx.config.prefix;
  {
    const list = staffOf(ctx.db, c.ticker);
    return { embeds: [embed('market', `${c.name}'s staff`, [
      list.length ? list.map((w) => `${emojiOr('worker', '👷')} ${moodEmoji(w.mood)} **${w.name}** · ${moodWord(w.mood)} (${w.mood}) · ${format(w.wage)}/day · earns ~${format(dayRevenue(c, w.mood))}/day${w.strike_until > ctx.now ? ' · **on strike**' : ''}`).join('\n') : 'No staff yet.',
      '',
      `**${list.length} of ${capOf(c)}** · payroll ${format(payroll(ctx.db, c.ticker))} a day · going rate ${format(WORKERS.rate)}`,
      `-# \`${P}company hire\` (${format(WORKERS.hireFee)}) · \`${P}company wage <name|all> <amount>\` · \`${P}company fire <name>\`. Wages are paid from the treasury daily; unpaid or underpaid workers get unhappy, strike below ${WORKERS.strikeBelow} mood, and quit at 0.`
    ])] };
  }
}

export const exchange: Command = {
  name: 'exchange', aliases: ['companies', 'ex'], description: 'Every player company', system: 'market',
  run(ctx) {
    const list = listCompanies(ctx.db, ['public', 'private']);
    return { embeds: [embed('market', 'The player exchange', list.length ? list.map((c) => `**${c.ticker}** · ${c.name} · ${levelOf(c).name} · ${c.status === 'public' ? `${format(Math.round(c.price * 100))} ${emoji(change(c) >= 0 ? 'up' : 'down')} ${Math.abs(change(c)).toFixed(1)}%` : 'private'}`) : ['No player companies yet.'],
      { footer: { text: `Buy public shares with ${ctx.config.prefix}buy <TICKER> <amount>.` } })] };
  }
};

export const invest: Command = {
  name: 'invest', aliases: ['fund'], description: 'Put your own Polygons into your company\'s treasury', system: 'market', guildOnly: true,
  options: [{ name: 'amount', type: 'string', description: 'How much', required: true }],
  run(ctx, args) {
    const { guildId, wallet } = me(ctx);
    const c = mine(ctx);
    if (c.status !== 'pending' && c.status !== 'private' && c.status !== 'public') throw new GameError('co.dead', 'That company is closed.');
    const cents = parseAmount(args.amount, { all: balance(ctx.db, wallet) });
    investCo(ctx.db, c, guildId, ctx.user.id, cents, ctx.now);
    receipt(ctx.db, guildId, ctx.user.id, `Invested in ${c.name}`, [['Invested', format(cents), '-'], ['Treasury now', format(treasury(ctx.db, c))], ['Balance', format(balance(ctx.db, wallet))]]);
    return { embeds: [embed('market', 'Invested', [`${format(cents)} into ${c.name}. Treasury: ${format(treasury(ctx.db, c))}.`])] };
  }
};

export const payout: Command = {
  name: 'payout', aliases: ['codividend', 'setdividend'], description: 'Set your company\'s dividend (percent of the share price a day)', system: 'market', guildOnly: true,
  options: [{ name: 'percent', type: 'string', description: `0 to ${MAX_RATE * 100} (0 stops it)`, required: true }],
  run(ctx, args) {
    const c = mine(ctx);
    const pct = Number(String(args.percent ?? '').replace('%', ''));
    return { embeds: [embed('market', 'Dividend set', [setDividend(ctx.db, c, ctx.user.id, pct), '', `-# Paid from the treasury to every shareholder while the market is open. If the treasury can't cover a day, dividends pause.`])] };
  }
};

export const upgrade: Command = {
  name: 'upgrade', aliases: ['expand'], description: 'Level your company up (paid from its treasury)', system: 'market', guildOnly: true,
  run(ctx) {
    const c = mine(ctx);
    if (!alive(c)) throw new GameError('co.pending', 'The company must be approved first.');
    const u = upgradeCo(ctx.db, c, ctx.now);
    return { embeds: [embed('market', `${u.name} is now a ${levelOf(u).name}`, [`Upkeep: ${format(levelOf(u).upkeep)}/day · employee pay ${levelOf(u).payMult}x`])] };
  }
};

export const ipo: Command = {
  name: 'ipo', description: 'Take your company public', system: 'market', guildOnly: true,
  run(ctx) {
    const c = mine(ctx);
    const price = ipoCo(ctx.db, c, ctx.now);
    return { embeds: [embed('market', `${c.name} is public`, [`Opening price: **${format(Math.round(price * 100))}**. ${CO.float} shares are offered; their sale funds the treasury.`])] };
  }
};

export const salary: Command = {
  name: 'salary', aliases: ['wage'], description: 'Pay yourself from your company (up to 10% of the treasury a day)', system: 'market', guildOnly: true,
  options: [{ name: 'amount', type: 'string', description: 'How much, or "max"', required: true }],
  run(ctx, args) {
    const c = mine(ctx);
    if (!alive(c)) throw new GameError('co.pending', 'The company must be approved first.');
    const cents = parseAmount(args.amount, { all: Math.floor(treasury(ctx.db, c) * CO.salaryMaxPct) });
    salaryCo(ctx.db, c, cents, ctx.now);
    receipt(ctx.db, c.owner_guild, ctx.user.id, `Salary from ${c.name}`, [['Paid to you', format(cents), '+'], ['Treasury left', format(treasury(ctx.db, c))], ['Balance', format(balance(ctx.db, `wallet:${c.owner_guild}:${ctx.user.id}`))]]);
    return { embeds: [embed('market', 'Salary paid', [`${format(cents)} from ${c.name}. Treasury: ${format(treasury(ctx.db, c))}.`])] };
  }
};

// Refined Everything!: closing your company for good, or selling it to another player.
export const closecompany: Command = {
  name: 'closecompany', aliases: ['shutdown', 'liquidate'], description: 'Close your company for good: you get its treasury, minus a 10% fee', system: 'market', guildOnly: true,
  options: [{ name: 'confirm', type: 'string', description: 'Type "confirm" to close it (leave it out to see what you\'d get)' }],
  run(ctx, args) {
    const c = mine(ctx);
    const P = ctx.config.prefix;
    if (!alive(c)) throw new GameError('co.pending', 'Your company is still waiting for approval. If you change your mind, ask a moderator to reject it: you get everything back.');
    if (!/^confirm$/i.test(String(args.confirm ?? '').trim())) {
      const q = closeQuote(ctx.db, c);
      return withRunButtons(ctx, { embeds: [embed('market', `Close ${c.name} (${c.ticker})?`, [
        c.status === 'public' ? `First, ${q.holders} shareholder${q.holders === 1 ? '' : 's'} get bought out at the share price: **${format(q.buyout)}**${q.fromOwner ? `, ${format(q.fromTreasury)} from the treasury and **${format(q.fromOwner)} from your wallet**` : ' from the treasury'}.` : null,
        `You get **${format(q.payout)}** from the treasury (after the ${CLOSE.fee * 100}% closing fee of ${format(q.fee)}).`,
        [c.level > 1 ? `What you spent reaching ${levelOf(c).name} is gone` : null, employees(ctx.db, c.ticker) ? `${employees(ctx.db, c.ticker)} employee${employees(ctx.db, c.ticker) === 1 ? ' loses their job' : 's lose their jobs'}` : null, `you can't found another company for ${CLOSE.refoundMs / 86_400_000} days`]
          .filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase()) + '.',
        `**This can't be undone.** Or sell it instead: \`${P}sellcompany @player <price>\`.`
      ])] }, [{ label: `Close ${c.ticker} for good`, line: 'closecompany confirm', style: 'danger' }]);
    }
    const n = employees(ctx.db, c.ticker);
    const q = closeCo(ctx.db, c, ctx.now);
    receipt(ctx.db, c.owner_guild, ctx.user.id, `Closed ${c.name}`, [['Shareholders bought out', format(q.buyout)], ['Closing fee', format(q.fee)], ['Paid to you', format(q.payout), '+']]);
    emit('mod.action', { guildId: c.owner_guild, modId: ctx.user.id, action: `company closed by its owner: ${c.ticker} (${c.name})` });
    return { embeds: [embed('market', `${emoji('no')} ${c.name} is closed`, [
      `You got **${format(q.payout)}** from the treasury.${q.buyout ? ` Shareholders were paid ${format(q.buyout)}.` : ''}${n ? ` ${n} employee${n === 1 ? ' was' : 's were'} let go.` : ''}`,
      `-# ${c.ticker} is retired. You can found a new company ${discordTime(ctx.now + CLOSE.refoundMs)}.`
    ])] };
  }
};

export const sellcompany: Command = {
  name: 'sellcompany', aliases: ['sellco'], description: 'Sell your company to another player, or answer an offer', system: 'market', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: '"@player <price>", "accept", "decline", "cancel", or blank to see offers', required: false }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const P = ctx.config.prefix;
    const line = String(args.action ?? '').trim();
    const word = line.toLowerCase();
    if (word === 'accept' || word === 'decline') {
      const o = saleFor(ctx.db, ctx.user.id, ctx.now);
      if (!o || o.s.guild !== guildId) throw new GameError('co.sell', 'Nobody has offered to sell you a company here.');
      if (word === 'decline') {
        cancelSale(ctx.db, o.c.ticker);
        receipt(ctx.db, o.c.owner_guild, o.c.owner_id, `${ctx.user.name} declined to buy ${o.c.name}`, [['Price', format(o.s.price)]]);
        return { embeds: [embed('market', 'Offer declined', [`You turned down ${o.c.name} (${o.c.ticker}).`])] };
      }
      const seller = o.c.owner_id;
      acceptSale(ctx.db, o.c, guildId, ctx.user.id, ctx.user.name, ctx.now);
      receipt(ctx.db, o.c.owner_guild, seller, `Sold ${o.c.name} to ${ctx.user.name}`, [['Paid to you', format(o.s.price), '+']]);
      return { embeds: [embed('market', `🤝 ${o.c.name} is yours`, [
        `You bought **${o.c.name} (${o.c.ticker})** from <@${seller}> for **${format(o.s.price)}**: its treasury of ${format(treasury(ctx.db, o.c))}, its ${levelOf(o.c).name} level and its ${employees(ctx.db, o.c.ticker)} employees.`,
        `-# See it with \`${P}company\`. It still owes ${format(levelOf(o.c).upkeep)} a day in upkeep.`
      ])] };
    }
    const c = mine(ctx);
    if (word === 'cancel') {
      if (!saleOf(ctx.db, c.ticker, ctx.now)) throw new GameError('co.sell', 'You have no open offer.');
      cancelSale(ctx.db, c.ticker);
      return { embeds: [embed('market', 'Offer cancelled', [`${c.name} is off the market.`])] };
    }
    const m = /^<@!?(\d+)>\s+(.+)$/.exec(line) ?? /^(\d{15,22})\s+(.+)$/.exec(line);
    if (!m) {
      const s = saleOf(ctx.db, c.ticker, ctx.now);
      return withRunButtons(ctx, { embeds: [embed('market', `Selling ${c.name}`, [
        s ? `Offered to <@${s.to}> for **${format(s.price)}**, until ${discordTime(s.until)}.` : 'No open offer.',
        `-# Offer it: \`${P}sellcompany @player <price>\`. They get the treasury (${format(treasury(ctx.db, c))}), the level and the staff.`
      ])] }, s ? [{ label: 'Take the offer back', line: 'sellcompany cancel', style: 'danger' }] : []);
    }
    const to = m[1]!;
    if (to === ctx.user.id) throw new GameError('co.sell', 'You already own it.');
    if (ctx.botId && to === ctx.botId) throw new GameError('co.sell', 'TODD is not in the market for a company.');
    if (!ctx.db.get('SELECT 1 FROM players WHERE guild_id = ? AND user_id = ?', guildId, to)) throw new GameError('player.none', 'That player has no account in this server yet.');
    const price = parseAmount(m[2]!, { min: polygons(1) });
    const s = offerSale(ctx.db, c, guildId, to, price, ctx.now);
    receipt(ctx.db, guildId, to, `${ctx.user.name} offers you ${c.name}`, [['Price', format(price)], ['Treasury', format(treasury(ctx.db, c))], ['Answer', `${P}sellcompany accept or ${P}sellcompany decline`]]);
    return withRunButtons(ctx, { content: `<@${to}>`, embeds: [embed('market', `🏢 ${c.name} (${c.ticker}) for sale`, [
      `<@${ctx.user.id}> offers <@${to}> the whole company for **${format(price)}**: a ${levelOf(c).name} with ${format(treasury(ctx.db, c))} in the treasury and ${employees(ctx.db, c.ticker)} employees.`,
      `The offer stands until ${discordTime(s.until)}.`
    ])] }, [{ label: 'Buy it', line: 'sellcompany accept', style: 'success' }, { label: 'No thanks', line: 'sellcompany decline' }], { anyone: true, ttlMs: s.until - ctx.now });
  }
};

/** How long approvers can still reject a name that opened automatically. */
export const AUTO_REVIEW_HOURS = 24;

export const review: Command = {
  name: 'review', description: 'Approvers: companies awaiting approval', system: 'admin',
  run(ctx) {
    if (!canApprove(ctx)) throw new GameError('co.approver', 'Company approvals are restricted to the bot owner and the home server\'s moderators.');
    const list = listCompanies(ctx.db, ['pending']);
    return { embeds: [embed('admin', 'Companies awaiting approval', list.length ? list.map((c) => `**${c.ticker}** · ${c.name} · <@${c.owner_id}> · ${discordTime(c.created_at)}${ctx.db.meta(`co.flags:${c.ticker}`) ? ` · flagged for ${ctx.db.meta(`co.flags:${c.ticker}`)}` : ''}`) : ['None.'],
      { footer: { text: `${ctx.config.prefix}approve <TICKER> · ${ctx.config.prefix}reject <TICKER> <reason>` } })] };
  }
};

export const approve: Command = {
  name: 'approve', description: 'Approvers: approve a company', system: 'admin',
  options: [{ name: 'ticker', type: 'string', description: 'Ticker', required: true }],
  run(ctx, args) {
    if (!canApprove(ctx)) throw new GameError('co.approver', 'Company approvals are restricted to the bot owner and the home server\'s moderators.');
    const c = getCompany(ctx.db, String(args.ticker ?? ''));
    if (!c || c.status !== 'pending') throw new GameError('co.pending', 'No company with that ticker is awaiting approval.');
    approveCo(ctx.db, c.ticker, ctx.now);
    return { embeds: [embed('admin', 'Company approved', [`${c.name} (${c.ticker}) is open for business.`])] };
  }
};

export const reject: Command = {
  name: 'reject', description: 'Approvers: reject a company (refunded in full)', system: 'admin',
  options: [{ name: 'ticker', type: 'string', description: 'Ticker', required: true }, { name: 'reason', type: 'string', description: 'Why', required: true }],
  run(ctx, args) {
    if (!canApprove(ctx)) throw new GameError('co.approver', 'Company approvals are restricted to the bot owner and the home server\'s moderators.');
    const c = getCompany(ctx.db, String(args.ticker ?? ''));
    // Read the Room: a name that opened automatically can still be rejected for a day, while nobody else holds shares
    const auto = c ? Number(ctx.db.meta(`co.auto:${c.ticker}`) ?? 0) : 0;
    const lateOk = !!c && c.status === 'private' && auto > 0 && ctx.now - auto < AUTO_REVIEW_HOURS * 3_600_000
      && !ctx.db.get('SELECT 1 FROM company_holdings WHERE ticker = ? AND user_id != ? AND shares > 0', c.ticker, c.owner_id);
    if (!c || (c.status !== 'pending' && !lateOk)) throw new GameError('co.pending', `No company with that ticker is awaiting approval. (One that opened automatically can be rejected for ${AUTO_REVIEW_HOURS} hours, while only its founder holds shares.)`);
    rejectCo(ctx.db, c, String(args.reason ?? ''), ctx.now);
    return { embeds: [embed('admin', 'Company rejected', [`${c.name} (${c.ticker}). The founding cost was refunded.`])] };
  }
};

export const takeover: Command = {
  name: 'takeover', aliases: ['hostiletakeover', 'raid'], description: 'Hostile takeovers: bid, defend (poison pill), or accept a bid on your company', system: 'market', guildOnly: true,
  options: [{ name: 'action', type: 'string', description: '"bid <TICKER>", "defend", or "accept"', required: true }],
  run(ctx, args) {
    const { guildId } = me(ctx);
    const [verb, t] = String(args.action ?? '').trim().split(/\s+/);
    const v = (verb ?? '').toLowerCase();
    if (v === 'bid') {
      const c = getCompany(ctx.db, t ?? '');
      if (!c) throw new GameError('co.unknown', 'No such company.');
      const b = startBid(ctx.db, guildId, ctx.user.id, c, ctx.now);
      receipt(ctx.db, c.owner_guild, c.owner_id, `Takeover bid on ${c.name}`, [['Bidder', ctx.user.name], ['Premium', format(b.premium)], ['Completes', new Date(b.ends_at).toUTCString()], ['Defend', `${ctx.config.prefix}takeover defend`]]);
      return withRunButtons(ctx, { content: `<@${c.owner_id}>`, embeds: [embed('market', `Takeover bid: ${c.name}`, [`<@${ctx.user.id}> holds a controlling stake and bids a premium of **${format(b.premium)}** (set aside).`,
        `The owner may accept, or defend with a poison pill costing ${format(Math.round(worthOf(ctx.db, c) * TAKEOVER.poisonPill))}. Otherwise it completes ${discordTime(b.ends_at)}.`,
        `-# If it's defended, the bidder loses a ${Math.round(TAKEOVER.breakFee * 100)}% break fee (${format(Math.round(b.premium * TAKEOVER.breakFee))}) and ${c.ticker} is shielded from takeovers for a week.`])] },
        [{ label: 'Accept the bid', line: 'takeover accept', style: 'success' }, { label: 'Poison pill', line: 'takeover defend', style: 'danger' }], { anyone: true, ttlMs: b.ends_at - ctx.now });
    }
    const c = mine(ctx);
    const b = bidOn(ctx.db, c.ticker);
    if (!b) throw new GameError('to.none', 'There is no takeover bid on your company.');
    if (v === 'defend') {
      const d = poisonPill(ctx.db, c, ctx.now);
      return { embeds: [embed('market', 'Takeover defeated', [`A poison pill cost you ${format(d.cost)}.`,
        `<@${b.bidder_id}> gets their premium back minus a **${format(d.fee)}** break fee, which goes to you.`,
        `🛡️ ${c.name} can't be bid on again until ${discordTime(d.shield)}.`])] };
    }
    if (v === 'accept') { completeBid(ctx.db, b, ctx.now); return { embeds: [embed('market', 'Takeover accepted', [`${c.name} now belongs to <@${b.bidder_id}>. You received ${format(b.premium)}.`])] }; }
    throw new GameError('to.action', 'Use bid <TICKER>, defend, or accept.');
  }
};

export const merge: Command = {
  name: 'merge', aliases: ['merger'], description: 'Propose or accept a merger with another company', system: 'market', guildOnly: true,
  options: [{ name: 'ticker', type: 'string', description: 'The other company', required: true }],
  run(ctx, args) {
    me(ctx);
    const mineCo = mine(ctx);
    const other = getCompany(ctx.db, String(args.ticker ?? ''));
    if (!alive(mineCo) || !alive(other) || other.ticker === mineCo.ticker) throw new GameError('merge.invalid', 'Both companies must be open, and different.');
    if (mergerFor(ctx.db, mineCo.ticker, ctx.now) === other.ticker) {
      const big = mergeCo(ctx.db, mineCo, other, ctx.now);
      return { embeds: [embed('market', 'Merger complete', [`The companies are now **${big.name} (${big.ticker})**, a ${levelOf(big).name}. Treasury: ${format(treasury(ctx.db, big))}.`])] };
    }
    proposeMerger(ctx.db, mineCo, other, ctx.now);
    return { content: `<@${other.owner_id}>`, embeds: [embed('market', 'Merger proposed', [`${mineCo.name} proposes to merge with ${other.name}. Its owner accepts with \`${ctx.config.prefix}merge ${mineCo.ticker}\` within 24 hours.`])] };
  }
};


// ---------------------------------------------------------------- the control panel (December 2026)
// r!company on your own company: buttons for everything an owner does, so nobody has to know r!payout or
// r!company wage. Every button runs the same command a player could type, so it can't do more than typing would.
interface PanelState { ticker: string }
const DIV_STEPS = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3].filter((p) => p <= MAX_RATE * 100);
const OWNER_ONLY = new Set(['invest', 'investsave', 'salary', 'salarysave', 'div', 'divsave', 'staff', 'hire', 'wage', 'wagesave', 'fire', 'firesave', 'contracts', 'upgrade', 'upgrade!', 'ipo', 'ipo!', 'close', 'close!', 'edit', 'editsave', 'flavor', 'flavorsave', 'announce', 'announcesave', 'back']);

/** What a reply said, in one or two lines, to show at the top of the panel. */
const said = (r: ReplyObject | null): string => {
  const e = r?.embeds?.[0];
  const text = [e?.title ? `**${e.title}**` : null, e?.description ?? r?.content ?? null].filter(Boolean).join(': ');
  return text.length > 700 ? `${text.slice(0, 697)}…` : text;
};

export function companyPanel(ctx: Ctx, t: string, line?: string, sid?: string, confirm?: string): ReplyObject {
  const e = card(ctx, t);
  const c = getCompany(ctx.db, t)!;
  const owner = c.owner_id === ctx.user.id;
  if (line) e.description = `${line}\n\n${e.description ?? ''}`;
  if (!alive(c) || (!owner && c.status !== 'public') || !ctx.guildId) return { embeds: [e] };
  const id = sid ?? sessions.create<PanelState>(ctx.db, { kind: 'copanel', guildId: ctx.guildId, channelId: ctx.channelId, userId: ctx.user.id, state: { ticker: c.ticker }, ttlMs: 30 * 60_000, now: ctx.now }).id;
  const b = (label: string, value: string, style: 'primary' | 'secondary' | 'success' | 'danger' = 'secondary', em?: string) => ({ label, id: sessions.buttonId(id, value), style, ...(em ? { emoji: em } : {}) });
  let buttons;
  if (confirm) {
    const what = { upgrade: 'Yes, upgrade', ipo: 'Yes, go public', close: 'Yes, close it for good' }[confirm] ?? 'Yes';
    buttons = [[b(what, `${confirm}!`, confirm === 'close' ? 'danger' : 'success'), b('Cancel', 'back')]];
  } else if (owner) {
    const next = LEVELS[c.level];
    buttons = [
      [b('Invest…', 'invest', 'success', '💰'), b('Pay yourself…', 'salary', 'secondary', '💸'), ...(c.status === 'public' ? [b('Dividend…', 'div', 'primary', '📈')] : []), b('Staff', 'staff', 'secondary', '👷'), b('Contracts', 'contracts', 'secondary', '📦')],
      [...(next ? [b(`Upgrade (${format(next.cost)})`, 'upgrade', 'secondary', '⬆️')] : []), ...(c.status === 'private' && c.level >= CO.ipoLevel ? [b('Go public', 'ipo', 'primary', '🔔')] : []),
        b('Announce…', 'announce', 'secondary', '📣'), b('Edit page…', 'edit', 'secondary', '📝'), b('Shift flavor…', 'flavor', 'secondary', '🧰')],
      [b('Close…', 'close', 'danger')]
    ];
  } else buttons = [[b('Buy shares…', 'buy', 'success'), b('Sell shares…', 'sell', 'secondary'), b('Refresh', 'refresh')]];
  return { embeds: [e], buttons, session: id };
}

function dividendOptions(ctx: Ctx, c: NonNullable<ReturnType<typeof getCompany>>) {
  const held = sharesHeld(ctx.db, c.ticker), t = treasury(ctx.db, c), now = Math.round((c.div_rate ?? 0) * 10000) / 100;
  return DIV_STEPS.map((p) => {
    const perDay = Math.round(held * c.price * (p / 100) * 100);
    const desc = p === 0 ? 'No dividend' : perDay > t ? `${format(perDay)} a day: more than the treasury holds` : `${format(Math.round(c.price * p))} a share · ${format(perDay)} a day · the treasury covers ~${perDay ? Math.floor(t / perDay) : '∞'} days`;
    return { label: p === 0 ? 'None (0%)' : `${p}% a day`, value: String(p), description: desc.slice(0, 100), default: p === now };
  });
}

export function onPanelButton(ctx: Ctx, s: sessions.Session<PanelState>, value: string): SessionReply {
  const c = getCompany(ctx.db, s.state.ticker);
  if (!c || !alive(c)) return { update: { buttons: [] }, notice: 'That company is closed.' };
  const owner = c.owner_id === ctx.user.id;
  if (OWNER_ONLY.has(value) && !owner) return { notice: `Only ${c.name}'s CEO can do that.` };
  const P = ctx.config.prefix;
  const view = (line?: string, confirm?: string): SessionReply => { const { session: _s, ...v } = companyPanel(ctx, c.ticker, line, s.id, confirm); return { update: v }; };
  const amountForm = (save: string, title: string, label: string, hint?: string): SessionReply => ({ modal: { id: sessions.buttonId(s.id, save), title, fields: [{ id: 'amount', label, placeholder: '1,000', max: 16, ...(hint ? { hint } : {}) }] } });
  const run = (line: string): SessionReply => {
    try { return view(said(ctx.db.tx(() => runLine(ctx, line)))); } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
  };
  const form = (k: string) => (ctx.form?.[k] ?? '').trim();
  switch (value) {
    case 'refresh': case 'back': return view();
    case 'invest': return amountForm('investsave', `Invest in ${c.name}`.slice(0, 45), 'How much from your wallet?', `The treasury has ${format(treasury(ctx.db, c))}.`);
    case 'investsave': return run(`invest ${form('amount')}`);
    case 'salary': return amountForm('salarysave', 'Pay yourself', 'How much? (or "max")', `Up to ${Math.round(CO.salaryMaxPct * 100)}% of the treasury a day.`);
    case 'salarysave': return run(`salary ${form('amount')}`);
    case 'div': return { modal: { id: sessions.buttonId(s.id, 'divsave'), title: 'Set the dividend', fields: [{ id: 'pct', label: 'Paid to shareholders every day', style: 'select', options: dividendOptions(ctx, c), hint: 'A share of the price, from the treasury, while the market is open.' }] } };
    case 'divsave': return run(`payout ${form('pct') || '0'}`);
    case 'staff': case 'hire': case 'fire': case 'wage': {
      if (value === 'hire') { try { ctx.db.tx(() => runLine(ctx, 'company hire')); } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; } }
      if (value === 'wage') return amountForm('wagesave', 'Set everyone\'s wage', 'Daily wage for every worker', `The going rate is ${format(WORKERS.rate)}. Underpaid workers strike.`);
      const list = staffOf(ctx.db, c.ticker);
      if (value === 'fire') {
        if (!list.length) return { notice: 'Nobody works there yet.' };
        return { modal: { id: sessions.buttonId(s.id, 'firesave'), title: 'Let someone go', fields: [{ id: 'who', label: 'Who?', style: 'select', options: list.slice(0, 25).map((w) => ({ label: w.name, value: w.name, description: `${moodWord(w.mood)} (${w.mood}) · ${format(w.wage)}/day` })) }] } };
      }
      const r = staffView(ctx, c);
      return { update: { ...r, buttons: [[
        ...(list.length < capOf(c) ? [{ label: `Hire (${format(WORKERS.hireFee)})`, id: sessions.buttonId(s.id, 'hire'), style: 'success' as const }] : []),
        ...(list.length ? [{ label: 'Set wages…', id: sessions.buttonId(s.id, 'wage'), style: 'secondary' as const }, { label: 'Let go…', id: sessions.buttonId(s.id, 'fire'), style: 'danger' as const }] : []),
        { label: 'Back', id: sessions.buttonId(s.id, 'back'), style: 'secondary' as const }
      ]] } };
    }
    case 'wagesave': try { ctx.db.tx(() => runLine(ctx, `company wage all ${form('amount')}`)); return onPanelButton(ctx, s, 'staff'); } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
    case 'firesave': try { ctx.db.tx(() => runLine(ctx, `company fire ${form('who')}`)); return onPanelButton(ctx, s, 'staff'); } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
    case 'contracts': { const r = runLine(ctx, 'contracts'); return r ? { followUp: { ...r, ephemeral: true } } : {}; }
    case 'upgrade': { const n = LEVELS[c.level]; return n ? view(`Upgrade to **${n.name}** for **${format(n.cost)}** from the treasury (it has ${format(treasury(ctx.db, c))})?`, 'upgrade') : view('Top level reached.'); }
    case 'upgrade!': return run('upgrade');
    case 'ipo': return view(`Take ${c.name} public for **${format(CO.listingFee)}**? Anyone can buy its shares after, and you can pay dividends.`, 'ipo');
    case 'ipo!': return run('ipo');
    case 'close': { const r = runLine(ctx, 'closecompany'); return view(said(r), 'close'); }
    case 'close!': return run('closecompany confirm');
    case 'edit': return { modal: { id: sessions.buttonId(s.id, 'editsave'), title: 'Edit your company page', fields: [
      { id: 'blurb', label: 'Description', style: 'paragraph', value: c.blurb ?? '', max: PROFILE.blurbMax, required: false, placeholder: `What does ${c.name} do? **bold**, *italic*, - for a list` },
      { id: 'color', label: 'Page color (blank for the Exchange green)', value: c.color ?? '', max: 7, required: false, placeholder: '#ff9f1c' }] } };
    case 'editsave': {
      try {
        ctx.db.tx(() => {
          if ((form('blurb') || null) !== (c.blurb ?? null)) runLine(ctx, `company describe ${form('blurb') || 'reset'}`);
          if ((form('color') || null) !== (c.color ?? null)) runLine(ctx, `company color ${form('color') || 'reset'}`);
        });
      } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
      return view('📝 **Page saved.** The Exchange shows it within a few minutes.');
    }
    case 'announce': return { modal: { id: sessions.buttonId(s.id, 'announcesave'), title: `Announce for ${c.name}`.slice(0, 45), fields: [{ id: 'text', label: 'Your announcement', style: 'paragraph', max: ANNOUNCE.max, placeholder: 'Cat Corp is hiring! Shifts pay 1.5x this week.', hint: 'Goes on your page, to the market news and to your shareholders.' }] } };
    case 'announcesave': return run(`company announce ${form('text')}`);
    case 'flavor': return { modal: { id: sessions.buttonId(s.id, 'flavorsave'), title: 'Shift flavor', fields: [{ id: 'flavor', label: 'What your staff do on a shift', style: 'select', options: Object.entries(FLAVORS).map(([fid, f]) => ({ label: f.name, value: fid, description: f.desc.slice(0, 100), default: c.flavor === fid })) }] } };
    case 'flavorsave': return run(`company flavor ${form('flavor')}`);
    case 'buy': case 'sell': return amountForm(`${value}save`, `${value === 'buy' ? 'Buy' : 'Sell'} ${c.ticker} shares`, 'How many shares?', `${format(Math.round(c.price * 100))} a share right now.`);
    case 'buysave': case 'sellsave': return run(`${value.slice(0, -4)} ${c.ticker} ${form('amount')}`);
    default: return {};
  }
}
