// Publishes the site's data files to the repo's "data" branch, as its only commit (so the branch never
// grows and the site never rebuilds). The file formats match what the old bot wrote, so the site's pages
// keep working unchanged: prices.json, player-companies.json, profiles.json, history-7d.json.
// Only the main bot publishes (PUBLISH_SITE_DATA=1 plus GITHUB_TOKEN).
import { showcaseOf } from '../commands/connections';
import { ACHIEVEMENTS, BY_ID } from '../achievements/list';
import { rarityStats } from '../achievements/achievements';
import type { BotConfig } from '../config';
import { economy } from '../config';
import type { Db } from '../core/db';
import { BANK } from '../core/economy';
import { bankState, debtOf, debts } from '../core/bank';
import { balance, RESERVE } from '../core/ledger';
import { load as loadMarket } from '../market/market';
import { COLLECTIBLES } from '../shop/items';
import { netWorth } from '../social/worth';
import { activeEvent } from '../events/world';
import { rankName } from '../work/jobs';
import { BANNERS, FRAMES, NAMES, PAINTS, PRESETS, effectShowing, getStyle, looksFor, wearable } from '../profile/styles';
import { LOOT, ownsLook } from '../crates/crates';
import { isStaff } from '../profile/staff';
import { CO, LEVELS, change, employees, fairValue, listCompanies, levelOf, sharesHeld, treasury, newsOf } from '../companies/companies';

/** Lookups only the live Discord client can answer (server names, avatars). */
export interface Directory { wiki?: (id: string) => 'admin' | 'contributor' | null; serverName?: (id: string) => string | null; user?: (id: string) => { name: string; avatar: string | null } | null; servers?: () => number | null; botId?: () => string | null }

export function reserveSnapshot(db: Db) {
  const cents = balance(db, RESERVE);
  const st = bankState(db);
  return { name: 'Bank of Render Vision', polygons: cents / 100, start: economy.reserveStart / 100, level: Math.round((cents / economy.reserveStart) * 1000) / 1000, payouts: st.info.pay, slice: BANK.slice,
    mood: st.mood, moodName: st.info.name, moodLine: st.info.line, share: Math.round(st.share * 1000) / 1000, rate: st.info.rate, debts: debts(db).map((d) => ({ ticker: d.ticker, owed: d.owed / 100 })) };
}

/** When this process started (the bot page shows "up for ..."). */
const STARTED = new Date().toISOString();

export function botStats(db: Db, dir: Directory = {}) {
  const one = <T>(sql: string) => db.get<T>(sql)!;
  return {
    online: STARTED,
    servers: dir.servers?.() ?? null,
    players: one<{ n: number }>('SELECT COUNT(*) AS n FROM players').n,
    polygons: one<{ s: number }>("SELECT COALESCE(SUM(balance), 0) AS s FROM accounts WHERE kind = 'wallet'").s / 100,
    shifts: one<{ s: number }>('SELECT COALESCE(SUM(shifts), 0) AS s FROM careers').s,
    bets: one<{ s: number }>('SELECT COALESCE(SUM(played), 0) AS s FROM gambling').s,
    wagered: one<{ s: number }>('SELECT COALESCE(SUM(wagered), 0) AS s FROM gambling').s / 100,
    companies: listCompanies(db, ['private', 'public']).length,
    commands: Number(db.meta('commands_run') ?? 0)
  };
}

export function profilesSnapshot(db: Db, dir: Directory = {}) {
  const rar = rarityStats(db);
  const m = loadMarket(db);
  const achievements = ACHIEVEMENTS.map((a) => ({ id: a.id, cat: a.cat, rarity: a.rarity, secret: a.secret, pct: rar.pct(a.id), name: a.secret ? null : a.name, desc: a.secret ? null : a.desc, ...(a.hint ? { hint: a.hint } : {}) }));
  const users: Record<string, { name: string; avatar: string | null; achievements: unknown[]; servers: unknown[] }> = {};
  const botId = dir.botId?.() ?? null;
  for (const p of db.all<{ guild_id: string; user_id: string; name: string | null; title: string | null; job: string | null }>('SELECT guild_id, user_id, name, title, job FROM players')) {
    if (p.user_id === botId || db.meta(`private:${p.user_id}`) === '1') continue;
    const u = (users[p.user_id] ??= { name: p.name ?? 'Player', avatar: null, achievements: [], servers: [] });
    const career = p.job ? db.get<{ rank: number }>('SELECT rank FROM careers WHERE guild_id = ? AND user_id = ? AND ticker = ?', p.guild_id, p.user_id, p.job) : undefined;
    u.servers.push({
      id: p.guild_id,
      server: dir.serverName?.(p.guild_id) ?? 'A RendConomy server',
      title: p.title,
      worth: netWorth(db, m, p.guild_id, p.user_id) / 100,
      job: p.job ? { ticker: p.job, rank: rankName(p.job, career?.rank ?? 0) } : null,
      shifts: db.get<{ s: number }>('SELECT COALESCE(SUM(shifts), 0) AS s FROM careers WHERE guild_id = ? AND user_id = ?', p.guild_id, p.user_id)!.s,
      bestHit: (db.get<{ b: number }>('SELECT COALESCE(MAX(biggest), 0) AS b FROM gambling WHERE guild_id = ? AND user_id = ?', p.guild_id, p.user_id)!.b) / 100,
      collectibles: db.all<{ item: string }>("SELECT item FROM inventory WHERE guild_id = ? AND user_id = ? AND qty > 0 AND (item LIKE 'col\\_%' ESCAPE '\\' OR item LIKE 'cr\\_%' ESCAPE '\\')", p.guild_id, p.user_id).map((r) => r.item).filter((id) => COLLECTIBLES[id] || LOOT[id]?.kind === 'collectible')
    });
  }
  for (const r of db.all<{ user_id: string; id: string; unlocked_at: number }>('SELECT user_id, id, unlocked_at FROM achievements ORDER BY unlocked_at')) {
    const u = users[r.user_id], a = BY_ID[r.id];
    if (u && a) u.achievements.push(a.secret ? [r.id, r.unlocked_at, a.name, a.desc] : [r.id, r.unlocked_at]);
  }
  for (const [id, u] of Object.entries(users)) {
    const live = dir.user?.(id);
    if (live) { u.name = live.name; u.avatar = live.avatar; }
    (u.servers as { worth: number }[]).sort((a, b) => b.worth - a.worth);
    // what the site's customizer may offer them, and a server to send their changes through
    (u as { looks?: unknown }).looks = looksFor(db, id);
    const sc = showcaseOf(db, id);
    if (sc.length) (u as { showcase?: string[] }).showcase = sc;
    const home = db.get<{ guild_id: string }>('SELECT guild_id FROM players WHERE user_id = ? ORDER BY joined_at LIMIT 1', id);
    if (home) (u as { guild?: string }).guild = home.guild_id;
    // Wiki Admin / Wiki Contributor in The Render Room (see site/wikirole.ts)
    const wiki = dir.wiki?.(id);
    if (wiki) (u as { wiki?: string }).wiki = wiki;
    // Their profile look, as checked names only (the site maps them to its own CSS)
    const st = getStyle(db, id), style: Record<string, string> = {};
    // crate looks only show while they still own the item (it can be traded away)
    if (st.theme && (PRESETS[st.theme] || PAINTS[st.theme]) && wearable(db, id, 'paint', st.theme)) style.theme = st.theme;
    if (st.color && /^#[0-9a-f]{6}$/.test(st.color)) style.color = st.color;
    if (st.banner && BANNERS[st.banner] && wearable(db, id, 'banner', st.banner)) style.banner = st.banner;
    if (st.frame && FRAMES[st.frame] && st.frame !== 'none' && (st.frame !== 'fire' || isStaff(db, id)) && wearable(db, id, 'frame', st.frame)) style.frame = st.frame;   // fire goes out when someone stops being staff
    if (st.name && NAMES[st.name] && wearable(db, id, 'name', st.name)) style.name = st.name;
    const fx = effectShowing(db, id, st);
    if (fx) { style.fx = fx.effect; style.fxNo = String(fx.serial); }
    if (st.pin && (COLLECTIBLES[st.pin] || (LOOT[st.pin]?.kind === 'collectible' && ownsLook(db, id, st.pin)))) style.pin = st.pin;
    if (Object.keys(style).length) (u as { style?: Record<string, string> }).style = style;
  }
  const collectibles = [...Object.values(COLLECTIBLES), ...Object.values(LOOT).filter((l) => l.kind === 'collectible')].map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, desc: c.desc }));
  return { achievements, collectibles, players: rar.players, users };
}

export function historySnapshot(db: Db) {
  const hourly: Record<string, [number, number][]> = {};
  for (const r of db.all<{ ticker: string; hour: number; price: number }>('SELECT ticker, hour, price FROM price_history ORDER BY hour')) (hourly[r.ticker] ??= []).push([r.hour, Math.round(r.price * 100) / 100]);
  return { updated: new Date().toISOString(), hourly, event: activeEvent(db) };
}

export function companiesSnapshot(db: Db, now = Date.now()) {
  const card = (c: ReturnType<typeof listCompanies>[number]) => ({
    ticker: c.ticker, name: c.name, owner: c.owner_name ?? 'unknown', level: c.level, levelName: levelOf(c).name, status: c.status,
    price: c.status === 'public' ? c.price : null, change: c.status === 'public' ? Math.round(change(c) * 100) / 100 : null,
    history: c.status === 'public' ? c.history.filter((_, i, a) => i % 3 === 0 || i === a.length - 1) : [],
    treasury: treasury(db, c) / 100, upkeep: levelOf(c).upkeep / 100, strikes: c.strikes, employees: employees(db, c.ticker),
    available: c.status === 'public' ? CO.float - sharesHeld(db, c.ticker) : null, offeringLeft: c.status === 'public' ? c.offering_left : null,
    founded: new Date(c.approved_at ?? c.created_at).toISOString(), ipo: c.ipo_at ? new Date(c.ipo_at).toISOString() : null,
    // for the company's own page
    ownerId: db.meta(`private:${c.owner_id}`) === '1' ? null : c.owner_id,
    worth: (treasury(db, c) + levelOf(c).value) / 100, levelValue: levelOf(c).value / 100,
    fair: c.status === 'public' ? Math.round(fairValue(db, c) * 100) / 100 : null,
    next: LEVELS[c.level] ? { name: LEVELS[c.level]!.name, cost: LEVELS[c.level]!.cost / 100 } : null,
    payMult: levelOf(c).payMult, totalShares: CO.totalShares, float: CO.float,
    fullHistory: c.status === 'public' ? c.history : [],
    divRate: c.status === 'public' ? c.div_rate ?? 0 : 0,
    debt: debtOf(db, c.ticker, now) / 100,   // Read the Room: what it owes the Bank of Render Vision
    blurb: c.blurb ?? null, color: c.color ?? null, flavor: c.flavor ?? null,   // the owner's own words and page color (the page escapes the words)
    news: newsOf(db, c.ticker).map((n) => ({ time: new Date(n.at).toISOString(), kind: n.kind, headline: n.headline, move: n.move }))
  });
  return {
    companies: listCompanies(db, ['public', 'private']).map(card),
    closed: listCompanies(db, ['dead']).filter((c) => (c.died_at ?? 0) >= now - 7 * 86_400_000).sort((a, b) => (b.died_at ?? 0) - (a.died_at ?? 0)).slice(0, 10)
      .map((c) => ({ ticker: c.ticker, name: c.name, owner: c.owner_name ?? 'unknown', levelName: levelOf(c).name, died: new Date(c.died_at ?? now).toISOString(), cause: c.note })),
    levels: LEVELS.map((l) => ({ name: l.name, cost: l.cost / 100, upkeep: l.upkeep / 100, payMult: l.payMult })),
    rules: { ipoLevel: CO.ipoLevel, listingFee: CO.listingFee / 100, float: CO.float, founding: LEVELS[0]!.cost / 100 }
  };
}

/** Every file, as text. */
export function siteFiles(db: Db, dir: Directory = {}): Record<string, string> {
  const now = new Date().toISOString();
  const files: Record<string, string> = {
    'player-companies.json': JSON.stringify({ updated: now, ...companiesSnapshot(db), reserve: reserveSnapshot(db), bot: botStats(db, dir) }, null, 1),
    'profiles.json': JSON.stringify({ updated: now, ...profilesSnapshot(db, dir) }),
    'history-7d.json': JSON.stringify(historySnapshot(db))
  };
  const m = loadMarket(db);
  if (m) files['prices.json'] = JSON.stringify(m);
  return files;
}

async function gh<T>(config: BotConfig, path: string, opts: { method?: string; body?: unknown } = {}): Promise<T | null> {
  const res = await fetch(`https://api.github.com${path}`, {
    method: opts.method ?? 'GET',
    headers: { Authorization: `Bearer ${config.githubToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'rendconomy-bot', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

let last = '';
/** Writes the files as the single commit on the data branch. Returns false if nothing changed. */
export async function publish(db: Db, config: BotConfig, dir: Directory = {}): Promise<boolean> {
  if (!config.publish) return false;
  const files = siteFiles(db, dir);
  const fingerprint = JSON.stringify(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.replace(/"updated":"[^"]*"/, '')])));
  if (fingerprint === last) return false;
  const repo = config.githubRepo;
  const tree = await gh<{ sha: string }>(config, `/repos/${repo}/git/trees`, { method: 'POST', body: { tree: await Promise.all(Object.entries(files).map(async ([path, content]) => {
    const blob = (await gh<{ sha: string }>(config, `/repos/${repo}/git/blobs`, { method: 'POST', body: { content, encoding: 'utf-8' } }))!;
    return { path, mode: '100644', type: 'blob', sha: blob.sha };
  })) } });
  const commit = await gh<{ sha: string }>(config, `/repos/${repo}/git/commits`, { method: 'POST', body: { message: 'Update site data', tree: tree!.sha, parents: [] } });
  const ref = `heads/${config.dataBranch}`;
  if (await gh(config, `/repos/${repo}/git/ref/${ref}`)) await gh(config, `/repos/${repo}/git/refs/${ref}`, { method: 'PATCH', body: { sha: commit!.sha, force: true } });
  else await gh(config, `/repos/${repo}/git/refs`, { method: 'POST', body: { ref: `refs/${ref}`, sha: commit!.sha } });
  last = fingerprint;
  return true;
}

/** Publishes 30 seconds after start, then every 10 minutes. Errors are logged, never fatal. */
export function startPublishing(db: Db, config: BotConfig, dir: Directory): void {
  if (!config.publish) { console.log('[publish] Site publishing is off (set PUBLISH_SITE_DATA=1 and GITHUB_TOKEN on the main bot only).'); return; }
  const run = () => publish(db, config, dir).then((did) => did && console.log('[publish] Site data updated')).catch((e: unknown) => console.error('[publish]', (e as Error).message));
  setTimeout(run, 30_000).unref();
  setInterval(run, 10 * 60_000).unref();
}
