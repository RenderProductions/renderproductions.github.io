// "What next" hints (the consistency pass, Nov 29): the first time a player does something, a one-line nudge
// under the reply says where to go next, so a new player always has a next step. Shown once per player, ever
// (across servers), as a note under the reply.
import { getProgress, setProgress } from '../achievements/achievements';
import type { Ctx } from '../commands/types';

const NEW_FOR_MS = 7 * 24 * 3_600_000;

const HINTS: Record<string, (P: string) => string> = {
  daily: (P) => `Next: get a job with \`${P}apply\` and work a shift with \`${P}work\`, or take a quick \`${P}gig\` with no job needed.`,
  work: (P) => `Next: you can work again in 15 minutes. Meanwhile, try \`${P}fish\`, start a farm with \`${P}plant\`, or check the market with \`${P}market\`.`,
  fish: (P) => `Next: sell your catch with \`${P}sellfish\`, or keep fishing to fill your Fishdex (\`${P}fish dex\`).`,
  plant: (P) => `Next: \`${P}water\` it when it's thirsty and \`${P}harvest\` it when it's ready. \`${P}farm\` shows how it's doing.`,
  buy: (P) => `Next: your shares earn dividends while you hold them (\`${P}dividends\`). \`${P}chart <ticker>\` shows the price over time.`
};

/** Adds the hint for `key` to the reply, the first time only. */
export function hint(ctx: Ctx, key: keyof typeof HINTS): void {
  const flag = `hint_${key}`;
  if (getProgress(ctx.db, ctx.user.id, flag)) return;
  // only for new players: someone who's been around a week already knows their way
  const joined = ctx.guildId ? ctx.db.get<{ joined_at: number }>('SELECT joined_at FROM players WHERE guild_id = ? AND user_id = ?', ctx.guildId, ctx.user.id)?.joined_at : undefined;
  if (joined === undefined || ctx.now - joined > NEW_FOR_MS) return;
  setProgress(ctx.db, ctx.user.id, flag, 1);
  ctx.notes.push(`-# 💡 ${HINTS[key]!(ctx.config.prefix)}`);
}
