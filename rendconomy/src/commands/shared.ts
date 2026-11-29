// Helpers commands share, so no command has its own copy.
import { economy } from '../config';
import { player, type Player } from '../core/economy';
import { GameError } from '../core/errors';
import { wallet } from '../core/ledger';
import { format } from '../core/money';
import type { Ctx } from './types';

export function guildOf(ctx: Ctx): string {
  if (!ctx.guildId) throw new GameError('guild.only', 'This command is only available in a server.');
  return ctx.guildId;
}

/**
 * The player using the command, in this server. Opens their account (with starting Polygons)
 * the first time, and refuses frozen accounts.
 */
export function me(ctx: Ctx): { player: Player; wallet: string; guildId: string } {
  const guildId = guildOf(ctx);
  const { player: p, isNew } = player(ctx.db, guildId, ctx.user.id, economy.startingCash, ctx.now);
  if (isNew) ctx.notes.push(`Account opened. ${format(economy.startingCash)} has been deposited as a starting balance.`);
  if (p.frozen) throw new GameError('account.frozen', 'This account is frozen. Contact a moderator.');
  if (p.name !== ctx.user.name) ctx.db.run('UPDATE players SET name = ? WHERE guild_id = ? AND user_id = ?', ctx.user.name, guildId, ctx.user.id);
  return { player: p, wallet: wallet(guildId, ctx.user.id), guildId };
}

/** Plain-language names for ledger reasons, for /history and receipts. */
export const REASONS: Record<string, string> = {
  start: 'Starting balance',
  daily: 'Daily allowance',
  'stock.buy': 'Shares bought',
  'stock.sell': 'Shares sold',
  'work.shift': 'Shift pay',
  'work.rush': 'Rush order',
  'work.review': 'Review bonus',
  'work.gig': 'Gig pay',
  'work.severance': 'Severance',
  gift: 'Gift',
  dividends: 'Dividends',
  achievement: 'Achievement reward',
  shop: "Marquez's shop",
  'shop.mystery': 'Mystery box',
  'shop.floppy': "TODD's Floppy Disk",
  'achievement.restart': 'Fresh-start achievement payout',
  'gift.fee': 'Gift fee',
  'savings.deposit': 'Savings deposit',
  'savings.return': 'Savings returned',
  'savings.interest': 'Savings interest',
  wipe: 'Account erased',
  'todd.bailout': 'TODD bailout',
  'todd.repay': 'Repaid TODD',
  'loan.issued': 'Loan',
  'loan.repay': 'Loan repayment',
  'loan.garnish': 'Overdue loan (garnished)',
  'fish.bait': 'Fishing bait',
  'fish.wallet': 'Lost wallet (fishing)',
  'fish.sell': 'Catch sold',
  'farm.sell': 'Harvest sold',
  'farm.plot': 'Farm plot',
  'farm.hand': 'Farmhand wage',
  'farm.refund': 'Sprinkler refund',
  'ug.buy': 'Contraband',
  'ug.fine': 'TODD raid fine',
  'ug.fence': 'Fenced hot loot',
  'ug.launder': 'Laundered through your shop',
  'ug.smuggle': 'Smuggling',
  'ug.snitch': 'A call to TODD',
  'ug.reward': 'TODD\'s reward',
  'estate.buy': 'Property bought',
  'estate.sell': 'Property sold to the bank',
  'estate.rent': 'Rent',
  'estate.upkeep': 'Property upkeep and tax',
  'estate.repair': 'Repairs',
  'estate.evict': 'Eviction',
  'estate.bid': 'Bid placed',
  'estate.refund': 'Bid refunded',
  'estate.plowed': 'Old lot plowed down (refund)',
  'beg': 'Begging',
  'beg.fine': 'Fined for begging',
  'shop.sellback': 'Sold back to Marquez',
  'loan.collect': 'Loan collected',
  'loan.collect.fee': 'Collection fee',
  'wholesale': 'Wholesale seeds',
  'company.close': 'Closed your company',
  'company.close.fee': 'Company closing fee',
  'company.sale': 'Company sale',
  'estate.teardown': 'Torn down (salvage)',
  'estate.rebuild': 'Rebuilt',
  'estate.build': 'Construction',
  'estate.upgrade': 'Upgrade',
  'estate.freight': 'Freight delivered',
  'estate.goods': 'Goods sold',
  'landmark.donate': 'Landmark donation',
  'casino.jackpot': 'Progressive jackpot',
  'casino.free': 'VIP free spin',
  'estate.buyout': 'Property bought out',
  'estate.refuse': 'Buyout refused',
  'estate.auction': 'Auction won',
  'estate.condemned': 'Condemned (the bank\'s payout)',
  'estate.storefront': 'Storefront cut',
  'trade': 'Trade',
  'trade.held': 'Trade offer (held)',
  'trade.refund': 'Trade offer returned',
  'oddjob': 'Odd job',
  'rain': 'Polygon rain',
  'chess': 'Iso-Chess run',
  'holiday.advent': 'Advent calendar',
  'holiday.santa': 'Secret Santa',
  'order.reserve': 'Order (set aside)',
  'order.release': 'Order (released)',
  'broker.bonus': 'Broker sign-on bonus',
  'broker.salary': 'Broker salary',
  'broker.cut': "Broker's cut",
  'short.margin': 'Short margin',
  'short.fee': 'Short fee',
  'short.loss': 'Short loss',
  'short.release': 'Short margin returned',
  'short.profit': 'Short profit',
  chat: 'Chat pay',
  dropin: 'TODD drop-in',
  'lottery.ticket': 'Lottery tickets',
  'lottery.win': 'Lottery win',
  'company.found': 'Company founded',
  'company.refund': 'Company refunded',
  'company.invest': 'Invested in company',
  'company.salary': 'Company salary',
  'company.shares.buy': 'Company shares bought',
  'company.shares.sell': 'Company shares sold',
  'company.buyout': 'Shareholder buyout',
  'company.upgrade': 'Company upgrade',
  'company.listing': 'Stock market listing',
  'company.upkeep': 'Company upkeep',
  'company.revenue': 'Company revenue',
  'company.wages': 'Staff wages',
  'company.staff': 'Staff wages',
  'company.hire': 'Staff hired',
  'company.merge': 'Merger',
  'company.closed': 'Company closed',
  'city.fine': 'City fine',
  'city.bailout': 'City bailout',
  'takeover.premium': 'Takeover premium (set aside)',
  'takeover.premium.paid': 'Takeover premium',
  'takeover.breakfee': 'Takeover break fee',
  'takeover.refund': 'Takeover premium returned',
  'takeover.poisonpill': 'Poison pill',
  'heist.stake': 'Heist stake',
  'heist.haul': 'Heist haul',
  'heist.fine': 'Heist fine',
  'work.strike': 'Strike pay',
  'casino.bet': 'Rend-Sino bet',
  'casino.win': 'Rend-Sino winnings',
  'reserve.fund': 'Reserve funded',
  'reserve.donate': 'Donated to the Reserve',
  'mod.give': 'Moderator grant',
  'mod.take': 'Moderator removal'
};
export const reasonLabel = (reason: string): string => REASONS[reason] ?? reason;
