// The wiki's numbers (/wiki/data.json), built straight from the bot's own tables so they can never go stale.
// Regenerate with `npm run wiki` (a test fails if the committed file doesn't match the code).
import { PET, PETS } from '../social/pets';
import { PIX } from '../discord/emoji';
import fs from 'node:fs';
import path from 'node:path';
import { ACHIEVEMENTS, CATEGORIES, RARITY } from '../achievements/list';
import { CASINO, JACKPOT, NAMES, ODDS, VIP } from '../casino/core';
import { commands } from '../commands';
import { SECTIONS } from '../commands/general';
import { CLOSE, CO, LEVELS, PAY_PRICE, PROFILE, TAKEOVER } from '../companies/companies';
import { economy } from '../config';
import { BANK } from '../core/economy';
import { ESTATE, KINDS, KIND_ORDER, taxRate } from '../estate/estate';
import { LANDMARKS } from '../estate/landmarks';
import { EVENTS } from '../events/world';
import { CROPS, FARMING, GRADES, MARKET, MUTATIONS, PRICE_SWING } from '../farming/farming';
import { FISHING, PLACES, RODS, SIZE_NAMES, SPECIES, odds } from '../fishing/fishing';
import { CHUCK, TOURNEY } from '../fishing/docks';
import { ITEMS as GEAR, PARTY_ITEMS } from '../shop/items';
import { HEIST, ROLES, TARGETS } from '../heists/heists';
import { LOANS } from '../loans/loans';
import { BROKERS, ORDERS, SHORTS, TRAITS } from '../market/schemes';
import { slashFor } from '../commands/slashname';
import { MOD_SLASH } from '../discord/router';
import { COLLECTIBLES, ITEMS, SHELVES } from '../shop/items';
import { SELL_BACK, SHOP_RULES } from '../shop/shop';
import { LOYALTY, STREET } from '../shop/street';
import { STORES } from '../shop/stores';
import { BULK_MAX, MYSTERY } from '../shop/use';
import { BEG } from '../commands/beg';
import { COLLECT } from '../loans/collect';
import { CITY } from '../city/city';
import { WORKERS } from '../companies/workers';
import { WHOLESALE } from '../estate/wholesale';
import { CHATTER } from '../social/chatter';
import { SAVINGS } from '../social/savings';
import { CONTRABAND, LOOT, UG } from '../underground/underground';
import { COMPANIES, JOB_RULES, RANK_PAY } from '../work/jobs';

export const WIKI_DATA_FILE = path.join(__dirname, '..', '..', '..', '..', 'wiki', 'data.json');
export const EMOJI_DIR = path.join(__dirname, '..', '..', '..', '..', 'bot', 'emojis');
const p = (cents: number): number => cents / 100;   // Polygons, for the page
const hours = (ms: number): number => ms / 3_600_000;

export function wikiData(): Record<string, unknown> {
  const visible = commands.filter((c) => !c.hidden);
  return {
    economy: { startingCash: p(economy.startingCash), daily: p(economy.dailyAmount), reserve: p(economy.reserveStart), bankSlice: BANK.slice, marquezShare: BANK.marquez, siteSlice: BANK.site.map(([upTo, rate]) => ({ upTo: Number.isFinite(upTo) ? p(upTo) : null, rate })), startingPrices: Object.fromEntries(Object.entries(economy.startingPrices).map(([k, v]) => [k, p(v)])) },
    sections: Object.fromEntries(Object.entries(SECTIONS).map(([k, v]) => [k, { label: v.label, emoji: v.emoji, count: visible.filter((c) => c.system === k).length }])),
    commands: visible.map((c) => ({
      name: c.name, aliases: c.aliases ?? [], description: c.description, section: c.system,
      slash: c.system === 'admin' ? `/${MOD_SLASH} ${c.name}` : slashFor(c, commands),
      options: (c.options ?? []).map((o) => ({ name: o.name, description: o.description, required: !!o.required }))
    })),
    items: [...Object.values(ITEMS), ...Object.values(PARTY_ITEMS).filter((i) => !i.id.startsWith('col_'))].filter((i) => i.ready !== false).map((i) => ({ id: i.id, emoji: i.emoji, name: i.name, price: i.price === null ? null : p(i.price), stock: i.stock, shelf: SHELVES[i.shelf].label, desc: i.desc, passive: !!i.passive, unlock: !!i.unlock })),
    collectibles: Object.values(COLLECTIBLES).map((i) => ({ id: i.id, emoji: i.emoji, name: i.name, price: i.price === null ? null : p(i.price), stock: i.stock, shelf: SHELVES[i.shelf].label, desc: i.desc })),
    shop: { deliveries: STREET.deliveries.map((h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`), mystery: SHOP_RULES.mystery },
    street: {
      factor: STREET.factor, dailyDeal: STREET.dailyDeal, friday: STREET.friday, fridayShelves: STREET.fridayShelves.map((s) => SHELVES[s].label),
      wishMax: STREET.wishMax, headStartMin: STREET.headStartMs / 60_000, rareAt: STREET.rareAt, sellBack: SELL_BACK,
      loyalty: LOYALTY.map((l) => ({ name: l.name, emoji: l.emoji, spent: p(l.spent), off: l.off, perk: l.perk })),
      stores: { slots: STORES.slots, minCondition: STORES.minCondition }
    },
    rarity: Object.fromEntries(Object.entries(RARITY).map(([k, r]) => [k, { label: r.label, emoji: r.emoji, pay: p(r.pay) }])),
    achievements: ACHIEVEMENTS.map((a) => (a.secret
      ? { id: `secret-${ACHIEVEMENTS.indexOf(a)}`, name: '???', desc: a.hint ?? 'A secret. Keep playing.', category: CATEGORIES[a.cat].label, rarity: a.rarity, secret: true }
      : { id: a.id, name: a.name, desc: a.desc, category: CATEGORIES[a.cat].label, rarity: a.rarity, secret: false })),
    refined: {
      mystery: { jackpotChance: MYSTERY.jackpotChance, jackpot: p(MYSTERY.jackpot), overtimeChance: MYSTERY.overtimeChance, cash: MYSTERY.cash },
      collect: { graceDays: COLLECT.graceMs / 86_400_000, fee: COLLECT.fee },
      wholesale: WHOLESALE,
      city: {
        activeDays: CITY.run.activeDays, accountAgeDays: CITY.run.accountAgeMs / 86_400_000, maxConsecutive: CITY.run.maxConsecutive,
        freezes: CITY.freeze.perTerm, fines: CITY.fine.perTerm, fineShare: CITY.fine.share, fineMax: p(CITY.fine.max), investigateDays: CITY.investigateMs / 86_400_000,
        taxMax: CITY.taxMax, collectFee: CITY.collect.fee, graceDays: CITY.collect.graceDays, impeachMin: CITY.impeach.min,
        works: Object.fromEntries(Object.entries(CITY.works).map(([k, w]) => [k, { min: w.min, max: w.max, rate: p(w.rate), label: w.label, unit: w.unit }])), workDays: CITY.workDays
      },
      workers: { cap: WORKERS.cap, hireFee: p(WORKERS.hireFee), rate: p(WORKERS.rate), minWage: p(WORKERS.minWage), maxWage: p(WORKERS.maxWage), revenue: p(WORKERS.revenue), strikeBelow: WORKERS.strikeBelow },
      payPrice: PAY_PRICE, sellBack: SELL_BACK, bulkMax: BULK_MAX, closeFee: CLOSE.fee, refoundDays: CLOSE.refoundMs / 86_400_000, salvage: ESTATE.salvage, sellBackEstate: ESTATE.sellBack,
      beg: { coins: BEG.coins, coinChance: BEG.chances.coins, trinketChance: BEG.chances.trinket, caught: BEG.caught.map((c) => ({ above: p(c.above), chance: c.chance })), fineShare: BEG.fineShare, fineMax: p(BEG.fineMax), cooldownMinutes: BEG.cooldownMs / 60_000 }
    },
    work: { companies: Object.values(COMPANIES).map((c) => ({ ticker: c.ticker, name: c.name, role: c.role, ranks: c.ranks })), rankPay: RANK_PAY, basePay: p(JOB_RULES.basePay), workMinutes: JOB_RULES.workCooldownMs / 60_000, gigMinutes: JOB_RULES.gigCooldownMs / 60_000, gigShare: JOB_RULES.gigShare, review: JOB_RULES.review, team: { each: JOB_RULES.team.each, max: JOB_RULES.team.max }, rushChance: JOB_RULES.rushChance, maxRush: JOB_RULES.maxRush, tipMax: JOB_RULES.tipMax, missShare: JOB_RULES.missShare, quitLockHours: hours(JOB_RULES.quitLockMs) },
    chatter: { min: p(CHATTER.chat.min), max: p(CHATTER.chat.max), perDay: p(CHATTER.chat.perDay), dropChance: CHATTER.drop.chance },
    savings: { plans: SAVINGS.plans, min: p(SAVINGS.min), maxTotal: p(SAVINGS.maxTotal), maxAccounts: SAVINGS.maxAccounts },
    loans: { toddLend: p(LOANS.todd.lend), toddOwe: p(LOANS.todd.owe), toddBelow: p(LOANS.todd.brokeBelow), maxRate: LOANS.maxRate, termDays: LOANS.termMs / 86_400_000, garnish: LOANS.garnishShare },
    market: { orders: { max: ORDERS.max, expireDays: ORDERS.expireMs / 86_400_000 }, shorts: SHORTS, brokers: { cap: BROKERS.cap, traits: Object.values(TRAITS).map((t) => ({ label: t.label, emoji: t.emoji, salary: p(t.salary), cut: t.cut, desc: t.desc })) } },
    companies: { levels: LEVELS.map((l) => ({ name: l.name, cost: p(l.cost), upkeep: p(l.upkeep), payMult: l.payMult })), ipoLevel: CO.ipoLevel, blurbMax: PROFILE.blurbMax, listingFee: p(CO.listingFee), totalShares: CO.totalShares, float: CO.float, takeover: TAKEOVER },
    casino: { games: Object.entries(NAMES).map(([id, name]) => ({ id, name, odds: ODDS[id as keyof typeof ODDS], maxBet: p(CASINO.maxBet[id as keyof typeof CASINO.maxBet]) })), minBet: p(CASINO.minBet), hotStreak: CASINO.hotStreak, banHours: hours(CASINO.banMs), jackpot: { seed: p(JACKPOT.seed), cut: JACKPOT.cut, happyCut: JACKPOT.happyCut }, vip: VIP.map((v) => ({ name: v.name, emoji: v.emoji, at: p(v.at), spin: p(v.spin) })) },
    heists: { roles: Object.values(ROLES).map((r) => ({ label: r.label, emoji: r.emoji, odds: r.odds, haul: r.haul })), targets: Object.entries(TARGETS).map(([id, t]) => ({ id, label: t.label, emoji: t.emoji, odds: t.odds, stake: p(t.stake), haul: t.haul.map(p), needs: t.needs })), rules: { minCrew: HEIST.minCrew, maxCrew: HEIST.maxCrew, playerGapHours: hours(HEIST.playerGapMs), serverGapHours: hours(HEIST.serverGapMs), fine: HEIST.fine, getaway: HEIST.getaway } },
    fishing: {
      cooldownMinutes: FISHING.cooldownMs / 60_000, bait: p(FISHING.bait), lureCasts: FISHING.lureCasts, bagMax: FISHING.bagMax, coolerMax: FISHING.coolerMax, sizes: SIZE_NAMES,
      giantChance: FISHING.giantChance, giant: FISHING.giant, wormsPerJunk: FISHING.wormsPerJunk, chuck: CHUCK.name,
      places: Object.values(PLACES).map((x) => ({ id: x.id, name: x.name, emoji: x.emoji, desc: x.desc, needs: x.needs, dexReward: p(x.dexReward) })),
      catch: Object.values(SPECIES).map((c) => ({ id: c.id, emoji: c.emoji, name: c.name, place: c.place, size: SIZE_NAMES[c.size], lb: c.lb, value: c.value, when: c.when })),
      gear: CHUCK.gear.map((id) => ({ id, name: GEAR[id]!.name, price: p(GEAR[id]!.price!), desc: GEAR[id]!.desc })),
      rods: RODS.map((r) => ({ id: r.id, name: r.name, tension: r.tension })),
      tables: Object.fromEntries(Object.keys(PLACES).map((pl) => [pl, odds(pl as keyof typeof PLACES, 'bait', { rodTier: 0, hour: 12, rain: false, storm: false, luck: 0 })])),
      tourney: { entry: p(TOURNEY.entry), seed: p(TOURNEY.seed), split: TOURNEY.split }
    },
    farming: { startPlots: FARMING.startPlots, maxPlots: FARMING.maxPlots, barnPlots: FARMING.barnPlots, plotPrices: FARMING.plotPrices.map(p), wage: p(FARMING.farmhandWage),
      crops: Object.values(CROPS).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, seed: c.seedPrice, value: p(c.value), growHours: Math.round(hours(c.growMs) * 10) / 10, harvests: c.harvests })),
      mutations: Object.entries(MUTATIONS).map(([id, m]) => ({ id, label: m.label, emoji: m.emoji, mult: m.mult, chance: m.chance })),
      grades: Object.entries(GRADES).map(([id, g]) => ({ id, label: g.label, band: g.band, chance: g.chance, fertChance: g.fertChance })),
      priceSwing: PRICE_SWING, octoberPumpkins: MARKET.octoberPumpkins, farmersMarket: MARKET.farmersMarket },
    city: { size: 8, land: p(ESTATE.land), levelRent: ESTATE.levelRent, levelCost: ESTATE.levelCost, tax: [1, 4, 9, 17].map((n) => ({ from: n, rate: taxRate(n) })),
      buildings: KIND_ORDER.map((k) => { const b = KINDS[k]; return { id: k, name: b.name, emoji: b.emoji, price: p(b.price), rent: p(b.rent), upkeep: p(b.upkeep), hours: b.buildHours, maxLevel: b.maxLevel, perk: b.perk, perkText: b.perkText }; }),
      landmarks: LANDMARKS.map((l) => ({ id: l.id, name: l.name, emoji: l.emoji, cost: p(l.cost), perk: l.perk })),
      freight: { bonus: ESTATE.freightBonus, goods: p(ESTATE.freightGoods), marquezGoods: p(ESTATE.goodsPrice), gapHours: hours(ESTATE.freightGapMs), minutes: ESTATE.freightMs / 60_000 } },
    underground: { contraband: Object.values(CONTRABAND).map((c) => ({ name: c.name, price: p(c.price), heat: c.heat, desc: c.desc })), loot: Object.values(LOOT).map((l) => ({ name: l.name, emoji: l.emoji, value: l.value.map(p) })), smuggle: [p(UG.smuggleMin), p(UG.smuggleMax)], snitchCost: p(UG.snitchCost) },
    events: Object.entries(EVENTS).map(([id, e]) => ({ id, emoji: e.emoji, name: e.name, desc: e.desc('a company') })),
    // Loose Ends: pets, and which pixel art each standard emoji uses (the item directory and the Fishdex draw it)
    pets: { kinds: Object.entries(PETS).map(([id, k]) => ({ id, name: k.name, emoji: k.emoji, cost: p(k.cost), food: p(k.food), buffs: k.buffs, blurb: k.blurb, hunger: k.hunger ?? 1, needy: k.needy ?? 1, maxLevel: k.maxLevel ?? PET.maxLevel, noNeeds: !!k.noNeeds })),
      rules: { hungerPerHour: PET.hungerPerHour, moodPerHour: PET.moodPerHour, feed: PET.feed, pet: PET.pet, play: PET.play, playHunger: PET.playHunger, petCooldownMinutes: PET.petCooldown / 60_000, playCooldownHours: PET.playCooldown / 3_600_000, runAwayDays: PET.runAway / 86_400_000, xp: PET.xp, maxLevel: PET.maxLevel, perLevel: PET.perLevel, xpPerLevel: 50 } },
    pix: PIX,
    emojis: fs.existsSync(EMOJI_DIR) ? fs.readdirSync(EMOJI_DIR).filter((f) => /^rc_.*\.png$/.test(f)).map((f) => f.slice(3, -4)).sort() : []
  };
}

export const wikiJson = (): string => `${JSON.stringify(wikiData(), null, 1)}\n`;
export function writeWikiData(): string { fs.mkdirSync(path.dirname(WIKI_DATA_FILE), { recursive: true }); fs.writeFileSync(WIKI_DATA_FILE, wikiJson()); return WIKI_DATA_FILE; }
