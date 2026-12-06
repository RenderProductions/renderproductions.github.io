// Casino Night (December 2026): poker night. Texas Hold'em for 2 to 6 players at a table in a channel.
//
// Sitting down moves your buy-in into the table's escrow as chips (kept in poker_seats, so a restart or an
// abandoned table never loses anyone's money: the sweep pays out every seat). Hands are played with buttons;
// your hole cards are private (My cards). Each pot that reaches the flop pays a 5% rake to the house (at most
// three big blinds a hand), which counts as the bet for VIP, the jackpot, the Casino owner's slice and the
// weekend tournament.
import { award } from '../achievements/achievements';
import { cardBack, cardText, deck, mayGamble, recordPlay, type Card } from '../casino/core';
import { bestHand, payPots } from '../casino/poker';
import { economy } from '../config';
import type { Db } from '../core/db';
import { player } from '../core/economy';
import { GameError } from '../core/errors';
import { RESERVE, balance, ensureAccount, transfer, wallet } from '../core/ledger';
import { format, parseAmount, polygons, type Cents } from '../core/money';
import * as sessions from '../core/sessions';
import { discordTime } from '../core/time';
import { emojiOr } from '../discord/emoji';
import { embed } from '../discord/style';
import { me } from './shared';
import type { Button, Command, Ctx, ReplyObject, SessionReply } from './types';

export const POKER = {
  seats: 6, minBuyIn: polygons(100), maxBuyIn: polygons(10_000),
  /** blinds are the buy-in ÷ these */
  sbDiv: 100, bbDiv: 50,
  rake: 0.05, rakeCapBB: 3,
  turnMs: 45_000, tickMs: 5_000, idleMs: 15 * 60_000
};

interface PSeat { id: string; name: string; stack: Cents; hole: Card[]; put: Cents; bet: Cents; folded: boolean; allIn: boolean; acted: boolean; out?: boolean }
interface PT {
  buyIn: Cents; sb: Cents; bb: Cents; phase: 'lobby' | 'hand' | 'between';
  seats: PSeat[]; button: number; deck: Card[]; board: Card[]; street: number; turn: number;
  toCall: Cents; minRaise: Cents; deadline: number; hands: number; last?: string[]; lastAggro?: number; reveal?: boolean
}
const escrowOf = (id: string) => `escrow:poker:${id}`;
const STREETS = ['Pre-flop', 'The flop', 'The turn', 'The river'];

// ---------------------------------------------------------------- money in and out
function sitDown(ctx: Ctx, g: string, tableId: string, st: PT): void {
  if (st.seats.some((p) => p.id === ctx.user.id)) throw new GameError('poker.seated', 'You already have a seat.');
  if (st.seats.length >= POKER.seats) throw new GameError('poker.full', 'The table is full.');
  player(ctx.db, g, ctx.user.id, economy.startingCash, ctx.now);
  mayGamble(ctx, g);
  if (balance(ctx.db, wallet(g, ctx.user.id)) < st.buyIn) throw new GameError('funds.short', `The buy-in is ${format(st.buyIn)}.`);
  ensureAccount(ctx.db, escrowOf(tableId), 'escrow', g, null, ctx.now);
  transfer(ctx.db, { from: wallet(g, ctx.user.id), to: escrowOf(tableId), cents: st.buyIn, reason: 'poker.buyin', guildId: g, actorId: ctx.user.id, now: ctx.now });
  ctx.db.run('INSERT INTO poker_seats (table_id, guild_id, user_id, chips) VALUES (?, ?, ?, ?) ON CONFLICT (table_id, user_id) DO UPDATE SET chips = chips + excluded.chips', tableId, g, ctx.user.id, st.buyIn);
  st.seats.push({ id: ctx.user.id, name: ctx.user.name, stack: st.buyIn, hole: [], put: 0, bet: 0, folded: false, allIn: false, acted: false });
}
/** Chips back to the wallet (between hands, or when the table closes). */
function cashOut(db: Db, g: string, tableId: string, userId: string, now: number): Cents {
  const chips = db.get<{ chips: number }>('SELECT chips FROM poker_seats WHERE table_id = ? AND user_id = ?', tableId, userId)?.chips ?? 0;
  if (chips > 0) transfer(db, { from: escrowOf(tableId), to: wallet(g, userId), cents: chips, reason: 'poker.cashout', guildId: g, actorId: userId, now });
  db.run('DELETE FROM poker_seats WHERE table_id = ? AND user_id = ?', tableId, userId);
  return chips;
}
function closeTable(db: Db, tableId: string, now: number): void {
  const t = db.get<{ guild_id: string }>('SELECT guild_id FROM poker_tables WHERE id = ?', tableId);
  if (!t) return;
  for (const s of db.all<{ user_id: string }>('SELECT user_id FROM poker_seats WHERE table_id = ?', tableId)) cashOut(db, t.guild_id, tableId, s.user_id, now);
  const left = balance(db, escrowOf(tableId));
  if (left > 0) transfer(db, { from: escrowOf(tableId), to: RESERVE, cents: left, reason: 'poker.dust', guildId: t.guild_id, now });
  db.run('DELETE FROM poker_tables WHERE id = ?', tableId);
}
/** Tables whose session is gone (closed, timed out, the bot restarted mid-hand): everyone's chips go home. A hand
 *  that was being played doesn't count: seats are paid what they had when it was dealt. */
export function sweepPoker(db: Db, now = Date.now()): number {
  let n = 0;
  for (const t of db.all<{ id: string }>('SELECT id FROM poker_tables')) {
    if (sessions.get(db, t.id, now)) continue;
    db.tx(() => closeTable(db, t.id, now)); n++;
  }
  return n;
}
/** After a hand: the seats table follows the stacks. */
function writeStacks(db: Db, tableId: string, st: PT): void {
  for (const p of st.seats) db.run('UPDATE poker_seats SET chips = ? WHERE table_id = ? AND user_id = ?', p.stack, tableId, p.id);
}

// ---------------------------------------------------------------- the hand
const live = (st: PT) => st.seats.filter((p) => !p.out && !p.folded);
const canAct = (p: PSeat) => !p.out && !p.folded && !p.allIn;
const next = (st: PT, from: number, ok: (p: PSeat) => boolean): number => {
  for (let k = 1; k <= st.seats.length; k++) { const i = (from + k) % st.seats.length; if (ok(st.seats[i]!)) return i; }
  return -1;
};
function pay(st: PT, i: number, amt: Cents): void {
  const p = st.seats[i]!, a = Math.min(amt, p.stack);
  p.stack -= a; p.bet += a; p.put += a;
  if (p.stack === 0) p.allIn = true;
}

function deal(ctx: Ctx, st: PT): void {
  for (const p of st.seats) Object.assign(p, { hole: [], put: 0, bet: 0, folded: false, allIn: false, acted: false, out: p.stack <= 0 });
  const inHand = st.seats.filter((p) => !p.out).length;
  if (inHand < 2) throw new GameError('poker.few', 'It takes two players with chips to deal.');
  st.phase = 'hand'; st.hands++; st.board = []; st.street = 0; st.last = []; st.reveal = false; st.lastAggro = undefined;
  st.deck = deck((l) => ctx.rng.shuffle(l));
  st.button = next(st, st.button, (p) => !p.out);
  // heads-up, the button posts the small blind
  const sbAt = inHand === 2 ? st.button : next(st, st.button, (p) => !p.out);
  const bbAt = next(st, sbAt, (p) => !p.out);
  pay(st, sbAt, st.sb); pay(st, bbAt, st.bb);
  for (const p of st.seats) if (!p.out) p.hole = [st.deck.pop()!, st.deck.pop()!];
  st.toCall = st.bb; st.minRaise = st.bb;
  st.turn = next(st, bbAt, canAct);
  st.deadline = ctx.now + POKER.turnMs;
  if (st.turn < 0 || roundDone(st)) advanceStreet(ctx, st);
}

function roundDone(st: PT): boolean {
  if (live(st).length <= 1) return true;
  const actors = st.seats.filter(canAct);
  if (!actors.length) return true;
  // everyone else is all in: one player who has matched the bet has nobody left to bet against
  if (actors.length === 1 && actors[0]!.bet >= st.toCall) return true;
  return actors.every((p) => p.acted && p.bet === st.toCall);
}

/** Next street, or the showdown. Runs the board out when nobody (or one player) can still bet. */
function advanceStreet(ctx: Ctx, st: PT): void {
  while (true) {
    if (live(st).length <= 1) return showdown(ctx, st);
    if (st.street === 3) return showdown(ctx, st);
    st.street++;
    st.deck.pop();   // burn
    st.board.push(...Array.from({ length: st.street === 1 ? 3 : 1 }, () => st.deck.pop()!));
    for (const p of st.seats) { p.bet = 0; p.acted = false; }
    st.toCall = 0; st.minRaise = st.bb;
    if (st.seats.filter(canAct).length >= 2) {
      st.turn = next(st, st.button, canAct);
      st.deadline = ctx.now + POKER.turnMs;
      return;
    }
  }
}

function showdown(ctx: Ctx, st: PT): void {
  const g = ctx.guildId!;
  const players = st.seats;
  const liveFlags = players.map((p) => !p.out && !p.folded);
  const contested = liveFlags.filter(Boolean).length > 1;
  // fill the board if it's a real showdown (everyone all in before the river)
  if (contested) while (st.board.length < 5) { st.deck.pop(); st.board.push(st.deck.pop()!); }
  const ranked = players.map((p, i) => (liveFlags[i] && contested ? bestHand([...p.hole, ...st.board]) : null));
  const { won, pots } = payPots(players.map((p) => p.put), liveFlags, ranked.map((r) => r?.score ?? null));
  // the rake: 5% of the pots once the flop has been seen, at most three big blinds a hand, from the winners
  let rake = 0;
  if (st.board.length >= 3) {
    rake = Math.min(Math.floor(pots.reduce((a, p) => a + p.size, 0) * POKER.rake), st.bb * POKER.rakeCapBB);
    let left = rake;
    for (const i of players.map((_, k) => k).sort((a, b) => won[b]! - won[a]!)) {
      if (!left) break;
      const take = Math.min(left, won[i]!);
      won[i]! -= take; left -= take;
    }
    rake -= left;
  }
  const lines: string[] = [];
  players.forEach((p, i) => {
    p.stack += won[i]!;
    if (!p.out && p.put > 0) recordPlay({ ...ctx, user: { ...ctx.user, id: p.id, name: p.name }, notes: [] }, g, 'poker', p.put, won[i]! > 0 ? won[i]! : 0);
  });
  if (rake > 0) {
    const tableId = currentTable;
    if (tableId) transfer(ctx.db, { from: escrowOf(tableId), to: RESERVE, cents: rake, reason: 'poker.rake', guildId: g, now: ctx.now });
  }
  for (const pot of pots) {
    const names = pot.winners.map((i) => players[i]!.name).join(' and ');
    const hand = contested ? ranked[pot.winners[0]!]?.name : null;
    lines.push(`🏆 **${names}** ${pot.winners.length > 1 ? 'split' : 'wins'} ${format(pot.size)}${hand ? ` with **${hand}**` : ''}${pots.length > 1 && pot !== pots[0] ? ' (side pot)' : ''}.`);
  }
  if (rake) lines.push(`-# House rake: ${format(rake)}.`);
  // Poker Face: everyone folds to your bet on the river
  if (!contested && st.street === 3 && st.lastAggro !== undefined) {
    const w = players[st.lastAggro]!;
    if (!w.folded) award(ctx.db, g, w.id, 'poker_face', ctx.now);
  }
  if (contested) for (const [i, r] of ranked.entries()) if (r && r.rank >= 8 && won[i]! > 0) award(ctx.db, g, players[i]!.id, 'royal_treatment', ctx.now);
  st.last = lines; st.reveal = contested; st.phase = 'between';
}
let currentTable: string | null = null;

/** One action from the player whose turn it is. */
function act(ctx: Ctx, st: PT, value: string): string | null {
  const i = st.turn, p = st.seats[i]!;
  const owe = st.toCall - p.bet;
  const [verb, arg] = value.split(':');
  if (verb === 'fold') { p.folded = true; }
  else if (verb === 'check') { if (owe > 0) return 'You can\'t check: there\'s a bet to call.'; }
  else if (verb === 'call') { pay(st, i, owe); }
  else if (verb === 'raise' || verb === 'allin') {
    const to = verb === 'allin' ? p.bet + p.stack : Math.min(Number(arg), p.bet + p.stack);
    if (!Number.isFinite(to) || to <= st.toCall) return 'That isn\'t a raise.';
    const raiseBy = to - st.toCall;
    if (raiseBy < st.minRaise && to < p.bet + p.stack) return `The smallest raise is to ${format(st.toCall + st.minRaise)}.`;
    pay(st, i, to - p.bet);
    if (raiseBy >= st.minRaise) st.minRaise = raiseBy;
    st.toCall = Math.max(st.toCall, p.bet);
    for (const q of st.seats) if (q !== p && canAct(q)) q.acted = false;
    st.lastAggro = i;
  } else return null;
  p.acted = true;
  if (roundDone(st)) advanceStreet(ctx, st);
  else { st.turn = next(st, i, canAct); st.deadline = ctx.now + POKER.turnMs; }
  return '';
}

// ---------------------------------------------------------------- the view
function view(s: sessions.Session<PT>, line = ''): ReplyObject {
  const st = s.state, b = (v: string, label: string, style: Button['style'] = 'secondary', disabled = false): Button => ({ label, id: sessions.buttonId(s.id, v), style, disabled });
  const pot = st.seats.reduce((a, p) => a + p.put, 0);
  const rows = st.seats.map((p, i) => {
    if (st.phase === 'lobby') return `🪑 **${p.name}**${i === 0 ? ' · host' : ''} · ${format(p.stack)}`;
    const mark = st.phase === 'hand' && i === st.turn ? '👉 ' : i === st.button ? '🎲 ' : '';
    const status = p.out ? 'sitting out' : p.folded ? 'folded' : p.allIn ? '**all in**' : p.bet ? `bet ${format(p.bet)}` : '';
    const cards = st.phase === 'between' && st.reveal && !p.folded && !p.out ? ` · ${p.hole.map(cardText).join(' ')}` : st.phase === 'hand' && !p.out && !p.folded ? ` · ${cardBack()}${cardBack()}` : '';
    return `${mark}**${p.name}** · ${format(p.stack)}${status ? ` · ${status}` : ''}${cards}`;
  });
  const cur = st.seats[st.turn];
  const owe = cur ? st.toCall - cur.bet : 0;
  let buttons: Button[][] = [];
  if (st.phase === 'lobby') buttons = [[b('sit', `Sit down (${format(st.buyIn)})`, 'primary', st.seats.length >= POKER.seats), b('leave', 'Leave'), b('deal', 'Deal', 'success', st.seats.length < 2), b('close', 'Close the table', 'danger')]];
  else if (st.phase === 'between') buttons = [[b('deal', 'Deal the next hand', 'success'), b('sit', `Sit down (${format(st.buyIn)})`, 'primary', st.seats.length >= POKER.seats), b('rebuy', 'Top up'), b('leave', 'Cash out and leave'), b('close', 'Close the table', 'danger')]];
  else if (cur) {
    const minTo = st.toCall + st.minRaise, potTo = st.toCall + pot + owe, all = cur.bet + cur.stack;
    buttons = [
      [b('fold', 'Fold', 'danger'), owe > 0 ? b('call', `Call ${format(Math.min(owe, cur.stack))}`, 'primary') : b('check', 'Check', 'primary'),
        ...(all > st.toCall && minTo < all ? [b(`raise:${minTo}`, `${st.toCall ? 'Raise' : 'Bet'} to ${format(minTo)}`, 'success')] : []),
        ...(all > st.toCall && potTo > minTo && potTo < all ? [b(`raise:${potTo}`, `Pot: ${format(potTo)}`, 'success')] : []),
        ...(all > st.toCall ? [b('allin', `All in (${format(all)})`, 'success')] : [])],
      [b('cards', 'My cards', 'secondary')]
    ];
  }
  return {
    embeds: [embed('casino', `${emojiOr('table', '🃏')} Poker Night · Texas Hold'em`, [
      `**Buy-in** ${format(st.buyIn)} · **blinds** ${format(st.sb)}/${format(st.bb)} · ${st.seats.length}/${POKER.seats} seats${st.hands ? ` · hand ${st.hands}` : ''}`,
      st.phase !== 'lobby' ? `**${st.phase === 'hand' ? STREETS[st.street] : 'The board'}:** ${st.board.length ? st.board.map(cardText).join(' ') : '—'}${st.phase === 'hand' ? ` · **pot** ${format(pot)}` : ''}` : null,
      '',
      ...rows,
      st.phase === 'lobby' ? '\n-# Sit down to buy in. The host deals once two or more are seated. Chips go back to your wallet when you leave or the table closes.' : null,
      st.phase === 'hand' && cur ? `\n-# ${cur.name} to act${owe > 0 ? ` (${format(owe)} to call)` : ''}. TODD checks or folds for them ${discordTime(st.deadline, 'R')}. **My cards** shows your hand to you alone.` : null,
      ...(st.phase === 'between' ? ['', ...(st.last ?? [])] : []),
      line ? `\n${line}` : null
    ].filter((x) => x !== null) as string[])],
    buttons
  };
}

// ---------------------------------------------------------------- the command and its buttons
export const poker: Command = {
  name: 'poker', aliases: ['holdem', 'pokernight', 'texasholdem'], description: 'Open a Texas Hold\'em table: 2 to 6 players, chips from your wallet', system: 'casino', guildOnly: true,
  options: [{ name: 'buyin', type: 'string', description: `The buy-in, ${format(POKER.minBuyIn)} to ${format(POKER.maxBuyIn)} (blinds are 1% and 2% of it)`, required: true }],
  run(ctx, args) {
    const { guildId: g } = me(ctx);
    return ctx.db.tx(() => {
      sweepPoker(ctx.db, ctx.now);
      if (ctx.db.get("SELECT 1 FROM sessions WHERE kind = 'poker' AND channel_id = ? AND expires_at > ?", ctx.channelId, ctx.now)) throw new GameError('poker.live', 'There\'s already a poker table in this channel.');
      if (ctx.db.get('SELECT 1 FROM poker_seats WHERE guild_id = ? AND user_id = ?', g, ctx.user.id)) throw new GameError('poker.seated', 'You already have a seat at a poker table. Cash out there first.');
      const buyIn = parseAmount(args.buyin, { min: POKER.minBuyIn, max: POKER.maxBuyIn });
      const st: PT = { buyIn, sb: Math.max(1, Math.floor(buyIn / POKER.sbDiv)), bb: Math.max(2, Math.floor(buyIn / POKER.bbDiv)), phase: 'lobby', seats: [], button: -1, deck: [], board: [], street: 0, turn: 0, toCall: 0, minRaise: 0, deadline: 0, hands: 0 };
      // one table per host; the session id is the table id
      const old = sessions.active<PT>(ctx.db, 'poker', g, ctx.user.id, ctx.now);
      if (old) throw new GameError('poker.host', 'You\'re already hosting a table.');
      const s = sessions.create<PT>(ctx.db, { kind: 'poker', guildId: g, channelId: ctx.channelId, userId: ctx.user.id, state: st, ttlMs: POKER.idleMs, now: ctx.now });
      ctx.db.run('INSERT INTO poker_tables (id, guild_id, channel_id, host_id, buy_in, created_at) VALUES (?, ?, ?, ?, ?, ?)', s.id, g, ctx.channelId, ctx.user.id, buyIn, ctx.now);
      sitDown(ctx, g, s.id, st);
      sessions.save(ctx.db, s.id, st, POKER.idleMs, ctx.now);
      return { ...view(s), session: s.id };
    });
  }
};

export function onPokerButton(ctx: Ctx, s: sessions.Session<PT>, value: string): SessionReply {
  const st = s.state, g = s.guild_id!, host = ctx.user.id === s.user_id;
  const seat = st.seats.findIndex((p) => p.id === ctx.user.id);
  currentTable = s.id;
  const c: Ctx = { ...ctx, guildId: g };
  try {
    return ctx.db.tx((): SessionReply => {
      const keep = (line = ''): SessionReply => { sessions.save(ctx.db, s.id, st, POKER.idleMs, ctx.now); return { update: view(s, line) }; };
      if (value === 'cards') {
        const p = st.seats[seat];
        if (!p || !p.hole.length) return { notice: 'You\'re not in this hand.' };
        const r = st.board.length >= 3 ? bestHand([...p.hole, ...st.board]) : null;
        return { notice: `Your cards: ${p.hole.map(cardText).join(' ')}${r ? ` · you have **${r.name}**` : ''}` };
      }
      if (value === 'close') {
        if (!host) return { notice: 'Only the host can close the table.' };
        if (st.phase === 'hand') return { notice: 'Finish the hand first.' };
        sessions.end(ctx.db, s.id); closeTable(ctx.db, s.id, ctx.now);
        return { update: { ...view(s, 'The table is closed. Everyone\'s chips went back to their wallets.'), buttons: [] } };
      }
      if (st.phase !== 'hand') {
        if (value === 'sit') { sitDown(c, g, s.id, st); return keep(`🪑 ${ctx.user.name} sits down.`); }
        if (value === 'leave') {
          if (seat < 0) return { notice: 'You\'re not at this table.' };
          if (host) return { notice: 'The host closes the table instead of leaving.' };
          const chips = cashOut(ctx.db, g, s.id, ctx.user.id, ctx.now);
          st.seats.splice(seat, 1);
          if (st.button >= st.seats.length) st.button = -1;
          return keep(`${ctx.user.name} cashes out ${format(chips)}.`);
        }
        if (value === 'rebuy') {
          if (seat < 0) return { notice: 'You\'re not at this table.' };
          const p = st.seats[seat]!, need = st.buyIn - p.stack;
          if (need <= 0) return { notice: 'You already have a full buy-in.' };
          mayGamble(c, g);
          if (balance(ctx.db, wallet(g, ctx.user.id)) < need) return { notice: `Topping up takes ${format(need)}.` };
          transfer(ctx.db, { from: wallet(g, ctx.user.id), to: escrowOf(s.id), cents: need, reason: 'poker.buyin', guildId: g, actorId: ctx.user.id, now: ctx.now });
          p.stack += need; writeStacks(ctx.db, s.id, st);
          return keep(`${ctx.user.name} tops up to ${format(st.buyIn)}.`);
        }
        if (value === 'deal') {
          if (!host) return { notice: 'The host deals.' };
          deal(c, st);
          if (phaseOf(st) === 'between') writeStacks(ctx.db, s.id, st);
          return liveView(c, s);
        }
        return {};
      }
      // a hand is on: whoever ran out of time is checked or folded first
      timeout(c, st);
      if (phaseOf(st) !== 'hand') { writeStacks(ctx.db, s.id, st); return keep(); }
      const cur = st.seats[st.turn]!;
      if (cur.id !== ctx.user.id) return seat >= 0 ? { notice: `It's ${cur.name}'s turn.` } : { notice: 'You\'re not at this table.' };
      const err = act(c, st, value);
      if (err === null) return {};
      if (err) return { notice: err };
      if (phaseOf(st) === 'between') writeStacks(ctx.db, s.id, st);
      return keep();
    });
  } catch (e) { if (!(e instanceof GameError)) throw e; return { notice: e.message }; }
  finally { currentTable = null; }
}
const phaseOf = (st: PT): PT['phase'] => st.phase;

/** TODD checks (or folds) for whoever's turn ran out. */
function timeout(ctx: Ctx, st: PT): boolean {
  if (st.phase !== 'hand' || ctx.now < st.deadline) return false;
  const p = st.seats[st.turn]!;
  act(ctx, st, st.toCall - p.bet > 0 ? 'fold' : 'check');
  return true;
}

/** After the deal: the table keeps itself moving (timeouts) even if nobody presses anything. */
function liveView(ctx: Ctx, s: sessions.Session<PT>): SessionReply {
  sessions.save(ctx.db, s.id, s.state, POKER.idleMs, ctx.now);
  const db = ctx.db, base = ctx;
  return { update: { ...view(s), live: { everyMs: POKER.tickMs, next: () => {
    const now = Date.now();
    return db.tx(() => {
      const cur = sessions.get<PT>(db, s.id, now);
      if (!cur || cur.state.phase !== 'hand') return null;
      currentTable = s.id;
      try {
        if (!timeout({ ...base, now }, cur.state)) return view(cur);
        if (phaseOf(cur.state) === 'between') writeStacks(db, s.id, cur.state);
        sessions.save(db, s.id, cur.state, POKER.idleMs, now);
        return view(cur);
      } finally { currentTable = null; }
    });
  } } } };
}
