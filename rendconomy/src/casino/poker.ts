// Poker night (December 2026): Texas Hold'em hand ranking and pots. The table itself is in commands/poker.ts.
import type { Card } from './core';

export const HANDS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush', 'Royal flush'] as const;
export interface Ranked { rank: number; name: string; score: number[]; best: Card[] }

/** The best five-card hand from up to seven cards. Higher `score` (compared left to right) wins. */
export function bestHand(cards: Card[]): Ranked {
  let top: Ranked | null = null;
  const n = cards.length;
  // every 5-card combination (at most 21)
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const r = rank5([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
    if (!top || compare(r.score, top.score) > 0) top = r;
  }
  if (!top) {   // fewer than five cards (only before the flop): rank what there is
    const byR = [...cards].sort((x, y) => y.r - x.r);
    const pair = byR.find((x, i) => byR[i + 1]?.r === x.r);
    return pair ? { rank: 1, name: 'Pair', score: [1, pair.r], best: byR } : { rank: 0, name: 'High card', score: [0, ...byR.map((x) => x.r)], best: byR };
  }
  return top;
}

export function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; }
  return 0;
}

function rank5(h: Card[]): Ranked {
  const rs = h.map((c) => c.r).sort((x, y) => y - x);
  const flush = h.every((c) => c.suit === h[0]!.suit);
  const uniq = [...new Set(rs)];
  let straightHigh = 0;
  if (uniq.length === 5 && rs[0]! - rs[4]! === 4) straightHigh = rs[0]!;
  if (uniq.length === 5 && rs[0] === 14 && rs[1] === 5) straightHigh = 5;   // the wheel: A-2-3-4-5
  const counts = new Map<number, number>();
  for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
  // ranks ordered by how many, then by rank
  const groups = [...counts.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  const shape = groups.map((g) => g[1]).join('');
  const kick = groups.map((g) => g[0]);
  let rank: number, score: number[];
  if (straightHigh && flush) { rank = straightHigh === 14 ? 9 : 8; score = [rank, straightHigh]; }
  else if (shape === '41') { rank = 7; score = [7, ...kick]; }
  else if (shape === '32') { rank = 6; score = [6, ...kick]; }
  else if (flush) { rank = 5; score = [5, ...rs]; }
  else if (straightHigh) { rank = 4; score = [4, straightHigh]; }
  else if (shape === '311') { rank = 3; score = [3, ...kick]; }
  else if (shape === '221') { rank = 2; score = [2, ...kick]; }
  else if (shape === '2111') { rank = 1; score = [1, ...kick]; }
  else { rank = 0; score = [0, ...rs]; }
  return { rank, name: HANDS[rank]!, score, best: h };
}

/**
 * Splits what everyone put in this hand into the main pot and side pots (for all-ins), and pays each pot to the
 * best hand among the players still in who put in at least that much. Ties split; odd chips go to the first winner.
 * Returns what each seat wins (by index), before the rake.
 */
export function payPots(put: number[], live: boolean[], scores: (number[] | null)[]): { won: number[]; pots: { size: number; winners: number[] }[] } {
  const won = put.map(() => 0);
  // a bet nobody matched comes straight back to whoever made it
  put = [...put];
  const order = put.map((p, i) => i).sort((a, b) => put[b]! - put[a]!);
  if (order.length > 1 && put[order[0]!]! > put[order[1]!]!) { const back = put[order[0]!]! - put[order[1]!]!; won[order[0]!]! += back; put[order[0]!]! -= back; }
  const pots: { size: number; winners: number[] }[] = [];
  const levels = [...new Set(put.filter((p) => p > 0))].sort((a, b) => a - b);
  let prev = 0, carry = 0;
  for (const lv of levels) {
    const size = put.reduce((s, p) => s + Math.max(0, Math.min(p, lv) - prev), 0) + carry;
    const eligible = put.map((p, i) => i).filter((i) => live[i] && put[i]! >= lv);
    prev = lv; carry = 0;
    if (!size) continue;
    if (!eligible.length) { carry = size; continue; }   // only folded money at this level: it goes into the next pot
    let best: number[] | null = null; let winners: number[] = [];
    for (const i of eligible) {
      const sc = scores[i] ?? [];
      const c = best ? compare(sc, best) : 1;
      if (c > 0) { best = sc; winners = [i]; } else if (c === 0) winners.push(i);
    }
    pots.push({ size, winners });
  }
  if (carry && pots.length) pots[pots.length - 1]!.size += carry;
  for (const p of pots) {
    const share = Math.floor(p.size / p.winners.length);
    p.winners.forEach((i, k) => { won[i]! += share + (k === 0 ? p.size - share * p.winners.length : 0); });
  }
  return { won, pots };
}
