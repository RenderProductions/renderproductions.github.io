// The Rend-Conomy Activity's server: a Cloudflare Worker (Workers Paid plan). GitHub deploys it on its own
// whenever this file or wrangler.toml changes on main (.github/workflows/worker.yml). No more pasting.
//
// It does these jobs:
//   1. Serves the Activity itself (the files in /activity in the repo, from the branch in ACTIVITY_BRANCH,
//      or main)
//   2. Logs players in: swaps Discord's one-time code for a token (needs the client secret, so it
//      can't happen in the browser)
//   3. Passes commands between the site/Activity and the bot. The bot keeps a live connection (a WebSocket)
//      open to the Hub below; a command goes straight down it and the reply comes straight back, in the same
//      request. If the bot isn't connected, the old way still works: the command waits in the D1 database
//      and the bot picks it up when it next checks.
//   4. Lets the site use the same relay (only from the site itself), so players can play from it: their desk,
//      Marquez's shop, the farm, trades, odd jobs, the inbox and profile changes. Only the commands in
//      SITE_COMMANDS are accepted from the site (and the bot checks every one again).
//   6. Linked Roles: /linked-roles links a player, /bot/roles keeps their stats current on Discord.
//   7. Story of Varandia: keeps players' characters and GMs' campaigns (/api/v/...), and posts rolls to a
//      campaign's Discord webhook. Only the site may call it.
//   5. Keeps the live feed: the bot pushes prices and the world event every 30 seconds (sent on to every open
//      page through the Hub, and kept for /api/live), and profiles whenever they change (/api/profiles).
//
// Settings on the Worker (Settings -> Variables and Secrets), never in this file:
//   DISCORD_CLIENT_ID      text    RendConomy's Application ID
//   DISCORD_CLIENT_SECRET  secret  from the Developer Portal (OAuth2)
//   BOT_SECRET             secret  the same value as ACTIVITY_SECRET in the bot's .env
//   ACTIVITY_BRANCH        text    optional: serve the Activity from a test branch instead of main
// Bindings (set in wrangler.toml): the D1 database DB, and the Hub (a Durable Object) HUB.

import { DurableObject } from 'cloudflare:workers';

const REPO = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', svg: 'image/svg+xml', json: 'application/json' };
const DATA = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data';
const DISCORD = 'https://discord.com/api/v10';

// ---------------------------------------------------------------- the Hub
// One Durable Object that holds the open connections: the bot's (tagged "bot") and every open page's live
// feed ("site"). It sleeps between messages (WebSocket hibernation), so idle connections cost nothing.
export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.waiting = new Map();   // job id -> function to call with the bot's reply
    this.recent = new Map();    // rate limits: user id -> times of their commands in the last minute
    this.seq = 0;
    // "ping" gets "pong" without waking the Hub up
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  bot() { return this.ctx.getWebSockets('bot').find((ws) => (ws.deserializeAttachment() || {}).ok); }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/bot' || path === '/site') {
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], [path.slice(1)]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path === '/run') {
      const a = await req.json();
      const bot = this.bot();
      if (!bot) return Response.json({ offline: true }, { status: 503 });
      // At most 30 commands a minute per player; live updates ("__poll", a Rocket in flight) have their own 120
      const now = Date.now(), key = a.user_id + (a.poll ? ':poll' : '');
      const times = (this.recent.get(key) || []).filter((t) => t > now - 60_000);
      if (times.length >= (a.poll ? 120 : 30)) return Response.json({ error: 'slow down' }, { status: 429 });
      times.push(now);
      if (this.recent.size > 5000) this.recent.clear();
      this.recent.set(key, times);
      const id = `h${++this.seq}.${now}`;
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => { this.waiting.delete(id); resolve(null); }, 25_000);
        this.waiting.set(id, (r) => { clearTimeout(timer); this.waiting.delete(id); resolve(r); });
        try { bot.send(JSON.stringify({ type: 'run', action: { id, user_id: a.user_id, username: a.username, guild_id: a.guild_id, line: a.line, created: now } })); }
        catch { this.waiting.get(id)?.(undefined); }
      });
      if (result === undefined) return Response.json({ offline: true }, { status: 503 });
      if (result === null) return Response.json({ error: "The bot didn't answer in time. Try again." }, { status: 504 });
      return Response.json({ status: 'done', result });
    }
    if (path === '/broadcast') {
      const body = await req.text();
      for (const ws of this.ctx.getWebSockets('site')) { try { ws.send(body); } catch { /* gone */ } }
      return new Response('ok');
    }
    return new Response('not found', { status: 404 });
  }

  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 1_000_000) return;
    if (!this.ctx.getTags(ws).includes('bot')) return;   // pages only listen
    let m;
    try { m = JSON.parse(msg); } catch { return; }
    if (m.type === 'hello') {
      // The bot proves who it is with the shared secret before it gets any commands
      if (!this.env.BOT_SECRET || m.secret !== this.env.BOT_SECRET) { ws.close(4003, 'wrong secret'); return; }
      for (const old of this.ctx.getWebSockets('bot')) if (old !== ws) { try { old.close(4000, 'replaced'); } catch { /* gone */ } }
      ws.serializeAttachment({ ok: true });
      ws.send(JSON.stringify({ type: 'ready' }));
      return;
    }
    if (!(ws.deserializeAttachment() || {}).ok) return;
    if (m.type === 'result' && this.waiting.has(m.id)) this.waiting.get(m.id)(m.result ?? {});
  }
  async webSocketClose(ws) { try { ws.close(1000, 'bye'); } catch { /* already closed */ } }
  async webSocketError(ws) { try { ws.close(1011, 'error'); } catch { /* already closed */ } }
}
const hub = (env) => env.HUB.get(env.HUB.idFromName('hub'));

let ready = false;
let lastSweep = 0;
async function setup(env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, username TEXT, guild_id TEXT NOT NULL,
    line TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', result TEXT, created INTEGER NOT NULL)`).run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL)').run();
  // Indexes, so lookups read only the rows they need instead of the whole table (D1 bills every row read)
  await env.DB.batch([
    env.DB.prepare('CREATE INDEX IF NOT EXISTS actions_status ON actions (status, id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS actions_created ON actions (created)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS actions_user ON actions (user_id, created)'),
    // Linked Roles: each linked player's Discord tokens and the stats last sent for them
    env.DB.prepare('CREATE TABLE IF NOT EXISTS role_links (user_id TEXT PRIMARY KEY, access TEXT NOT NULL, refresh TEXT NOT NULL, expires INTEGER NOT NULL, pushed TEXT)'),
  ]);
  ready = true;
}
// What the site may ask the bot to do (the first word of the line). The bot checks again.
const SITE_COMMANDS = /^(company\s+(?:describe|about|bio|color|colour|flavor)|__console|__chess|__hatty|__rft|__secret|__cheat|__press|__poll|underground|ug|property|estate|landmark|vip|profile|balance|bal|daily|dividends|savings|buy|sell|short|cover|shop|purchase|inventory|inv|use|gift|trade|showcase|inbox|oddjob|farm|plant|water|harvest|sellcrops|fertilize|compost|buyplot|farmhand|achievements|market|history|loans|advent|santa|__home|__form|pets?|mypet|crews?|gang|fish|fishing|cast|sellfish|sellitem|collection|help|portfolio|compare|leaderboard|lb|reserve|bank|order|event|gambling|coinflip|cf|dice|roulette|slots|rocket|blackjack|bj|bus|hilo|mines|derby|heist)\b/i;

const SITE = 'https://renderproductions.github.io';
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });

// Who's calling: checks their token with Discord (cached for a minute per token)
const who = new Map();
async function user(req) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const hit = who.get(token);
  if (hit && hit.until > Date.now()) return hit.user;
  const r = await fetch(`${DISCORD}/users/@me`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  const out = { id: u.id, username: u.global_name || u.username, avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : null };
  who.set(token, { user: out, until: Date.now() + 60_000 });
  if (who.size > 500) who.clear();
  return out;
}

// ---------------------------------------------------------------- Linked Roles
// Servers can give out roles from a player's real stats (Server Settings → Roles → Links → RendConomy).
// The player links once here (Discord sends them to /linked-roles from the role's requirements); after that,
// whenever the bot sends new stats (/bot/roles), every linked player whose numbers changed is updated.
// The five stats are registered by the bot (src/site/roles.ts).
const roleMeta = (s) => ({ networth: s ? s.networth : 0, achievements: s ? s.achievements : 0, properties: s ? s.properties : 0, company: s ? s.company : 0, ...(s && s.since ? { since: s.since } : {}) });
async function discordToken(env, params, origin) {
  const r = await fetch(`${DISCORD}/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, ...params, ...(params.grant_type === 'authorization_code' ? { redirect_uri: `${origin}/linked-roles/callback` } : {}) })
  });
  const d = await r.json().catch(() => ({}));
  return r.ok && d.access_token ? d : null;
}
async function rolesNow(env) {
  const row = await env.DB.prepare("SELECT v FROM live WHERE k = 'roles'").first();
  try { return row ? JSON.parse(row.v) : {}; } catch { return {}; }
}
/** Sends one player's stats to Discord (refreshing their token first if it's old). False if the link is dead. */
async function pushRole(env, link, stats) {
  let access = link.access;
  if (link.expires < Date.now() + 60_000) {
    const t = await discordToken(env, { grant_type: 'refresh_token', refresh_token: link.refresh });
    if (!t) { await env.DB.prepare('DELETE FROM role_links WHERE user_id = ?').bind(link.user_id).run(); return false; }
    access = t.access_token;
    await env.DB.prepare('UPDATE role_links SET access = ?, refresh = ?, expires = ? WHERE user_id = ?').bind(t.access_token, t.refresh_token, Date.now() + t.expires_in * 1000, link.user_id).run();
  }
  const meta = roleMeta(stats);
  const r = await fetch(`${DISCORD}/users/@me/applications/${env.DISCORD_CLIENT_ID}/role-connection`, {
    method: 'PUT', headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform_name: 'Rend-Conomy', platform_username: String(stats ? stats.name : 'New player').slice(0, 100), metadata: meta })
  });
  if (r.status === 401) { await env.DB.prepare('DELETE FROM role_links WHERE user_id = ?').bind(link.user_id).run(); return false; }
  if (r.ok) await env.DB.prepare('UPDATE role_links SET pushed = ? WHERE user_id = ?').bind(JSON.stringify(meta), link.user_id).run();
  return r.ok;
}
async function updateAllRoles(env, stats) {
  const { results = [] } = await env.DB.prepare('SELECT * FROM role_links').all();
  let n = 0;
  for (const link of results) {
    if (link.pushed === JSON.stringify(roleMeta(stats[link.user_id]))) continue;
    if (++n > 200) break;   // the rest go next time
    await pushRole(env, link, stats[link.user_id]).catch(() => {});
  }
}
function rolePage(title, lines, ok) {
  const c = ok ? '#3ddc84' : '#ff4d4d';
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Rend-Conomy</title>
<link rel="icon" href="${SITE}/favicon.ico"><link href="https://fonts.googleapis.com/css2?family=VT323&family=IBM+Plex+Mono&display=swap" rel="stylesheet">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05070d;color:#c9d1e0;font:15px/1.6 "IBM Plex Mono",monospace}
.box{max-width:520px;margin:24px;padding:28px 30px;border:1px solid ${c};box-shadow:0 0 22px -6px ${c};background:#0b1220;position:relative}
.box:after{content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(transparent 0 2px,rgba(0,0,0,.25) 2px 3px)}
h1{font:44px/1 VT323,monospace;color:${c};margin:0 0 14px;letter-spacing:2px;text-shadow:0 0 10px ${c}}a{color:${c}}p{margin:.6em 0}</style></head>
<body><main class="box"><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}</main></body></html>`, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
async function linkedRoles(req, env, path, url) {
  if (path === '/linked-roles') {
    const state = crypto.randomUUID();
    const go = new URL('https://discord.com/oauth2/authorize');
    go.search = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, redirect_uri: `${url.origin}/linked-roles/callback`, response_type: 'code', scope: 'identify role_connections.write', state, prompt: 'consent' }).toString();
    return new Response(null, { status: 302, headers: { Location: go.toString(), 'Set-Cookie': `lr_state=${state}; Path=/linked-roles; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } });
  }
  // the callback
  const cookie = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)lr_state=([^;]+)/);
  if (!url.searchParams.get('code') || !cookie || cookie[1] !== url.searchParams.get('state'))
    return rolePage('Hmm.', ['That link didn\'t come from here, or it expired. Go back to Discord and try linking again.'], false);
  const t = await discordToken(env, { grant_type: 'authorization_code', code: url.searchParams.get('code') }, url.origin);
  if (!t) return rolePage('Discord said no.', ['Couldn\'t finish linking. Go back to Discord and try again.'], false);
  const me = await fetch(`${DISCORD}/users/@me`, { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json()).catch(() => null);
  if (!me || !me.id) return rolePage('Hmm.', ['Discord didn\'t say who you are. Try again.'], false);
  await setup(env);
  const link = { user_id: me.id, access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000 };
  await env.DB.prepare('INSERT INTO role_links (user_id, access, refresh, expires, pushed) VALUES (?, ?, ?, ?, NULL) ON CONFLICT (user_id) DO UPDATE SET access = excluded.access, refresh = excluded.refresh, expires = excluded.expires, pushed = NULL')
    .bind(link.user_id, link.access, link.refresh, link.expires).run();
  const stats = (await rolesNow(env))[me.id];
  const ok = await pushRole(env, link, stats);
  if (!ok) return rolePage('Almost.', ['You\'re linked, but Discord didn\'t take your stats yet. They\'ll be sent again the next time they change.'], true);
  const fmt = (n) => Number(n).toLocaleString('en-US');
  return rolePage('Linked!', [
    `You're connected, ${String(me.global_name || me.username).replace(/[<>&]/g, '')}. Head back to Discord and your roles will catch up in a moment.`,
    stats ? `Your stats: <b>⬡${fmt(stats.networth)}</b> net worth · <b>${fmt(stats.achievements)}</b> achievements · <b>${fmt(stats.properties)}</b> properties${stats.company ? ' · company founder' : ''}.` : 'You haven\'t played yet, so everything starts at zero. Try <code>r!daily</code>!',
    'They update on their own as you play. <a href="' + SITE + '/profile/">Your profile</a>'
  ], true);
}

async function api(req, env, path, cors, ctx) {
  const out = (data, status = 200) => json(data, status, cors);   // only the site gets cross-origin headers
  // ---- for the Activity ----
  if (path === '/api/config') return out({ clientId: env.DISCORD_CLIENT_ID });

  if (path === '/api/token' && req.method === 'POST') {
    const { code } = await req.json().catch(() => ({}));
    if (!code) return out({ error: 'no code' }, 400);
    const r = await fetch(`${DISCORD}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.access_token) return out({ error: 'Discord said no', detail: data.error || r.status }, 400);
    return out({ access_token: data.access_token });
  }

  // The live feed (prices, changes, the world event), pushed by the bot every 30 seconds. Public.
  if (path === '/api/live') {
    await setup(env);
    const row = await env.DB.prepare("SELECT v, at FROM live WHERE k = 'feed'").first();
    return new Response(row ? row.v : '{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
  }

  // Live profiles (everyone's achievements, worth, looks...), pushed by the bot whenever they change. Public.
  if (path === '/api/profiles') {
    await setup(env);
    const row = await env.DB.prepare("SELECT v, at FROM live WHERE k = 'profiles'").first();
    if (!row) return new Response('{"error":"not yet"}', { status: 404, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
    return new Response(row.v, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
  }

  // Public market data (prices, the week's history, the world event), straight from the bot's data branch
  if (path === '/api/market' || path === '/api/week') {
    const r = await fetch(`${DATA}/${path === '/api/market' ? 'prices.json' : 'history-7d.json'}?t=${Date.now()}`, { cf: { cacheTtl: 30 } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  if (path === '/api/run' && req.method === 'POST') {
    const u = await user(req);
    if (!u) return out({ error: 'not logged in' }, 401);
    const { guild_id: g, line } = await req.json().catch(() => ({}));
    if (!/^\d{5,25}$/.test(String(g || '')) || !line || String(line).length > (/^__rft /.test(String(line)) ? 12000 : /^(__(console|chess|form) |company\s+(describe|about|bio)\b)/.test(String(line)) ? 1200 : 200)) return out({ error: 'bad request' }, 400);
    // from the site, only the site's commands
    if (cors['Access-Control-Allow-Origin'] && !SITE_COMMANDS.test(String(line))) return out({ error: 'not allowed from the site' }, 403);
    const poll = String(line).startsWith('__poll ');
    // Straight to the bot if it's connected; the reply comes back in this same request
    if (env.HUB) {
      const r = await hub(env).fetch('https://hub/run', { method: 'POST', body: JSON.stringify({ user_id: u.id, username: u.username, guild_id: g, line: String(line), poll }) });
      if (r.status !== 503) return out(await r.json(), r.status);
    }
    // Otherwise it waits in D1 for the bot to pick up
    await setup(env);
    // At most 30 commands a minute per player; live updates ("__poll", a Rocket in flight) have their own 120
    const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM actions WHERE user_id = ? AND created > ? AND line ${poll ? '' : 'NOT '}LIKE '\\_\\_poll %' ESCAPE '\\'`).bind(u.id, Date.now() - 60_000).first();
    if (recent && recent.n >= (poll ? 120 : 30)) return out({ error: 'slow down' }, 429);
    const r = await env.DB.prepare('INSERT INTO actions (user_id, username, guild_id, line, created) VALUES (?, ?, ?, ?, ?)')
      .bind(u.id, u.username, g, String(line), Date.now()).run();
    return out({ id: r.meta.last_row_id });
  }

  if (path === '/api/result') {
    const u = await user(req);
    if (!u) return out({ error: 'not logged in' }, 401);
    await setup(env);
    const id = Number(new URL(req.url).searchParams.get('id'));
    const row = await env.DB.prepare('SELECT status, result FROM actions WHERE id = ? AND user_id = ?').bind(id, u.id).first();
    if (!row) return out({ error: 'not found' }, 404);
    return out({ status: row.status, result: row.result ? JSON.parse(row.result) : null });
  }

  // ---- the wiki's contributors ----
  if (path === '/api/wiki' && req.method === 'GET') return out(await wikiBundle(env));
  if (path.startsWith('/api/wiki/')) return await wiki(req, env, path, out);

  // ---- Story of Varandia ----
  if (path.startsWith('/api/v/')) return await varandia(req, env, path, out);

  // ---- for the bot ----
  if (path.startsWith('/bot/')) {
    if (!env.BOT_SECRET || req.headers.get('X-Bot-Secret') !== env.BOT_SECRET) return out({ error: 'no' }, 403);
    await setup(env);
    if (path === '/bot/actions') {
      // Hand over new commands, and tidy up anything older than an hour
      if (Date.now() - lastSweep > 10 * 60_000) {
        lastSweep = Date.now();
        await env.DB.prepare('DELETE FROM actions WHERE created < ?').bind(Date.now() - 3600_000).run();
      }
      const { results } = await env.DB.prepare("SELECT id, user_id, username, guild_id, line, created FROM actions WHERE status = 'new' ORDER BY id LIMIT 25").all();
      if (results.length) await env.DB.prepare(`UPDATE actions SET status = 'taken' WHERE id IN (${results.map(() => '?').join(',')})`).bind(...results.map((r) => r.id)).run();
      return out({ actions: results });
    }
    if (path === '/bot/live' && req.method === 'POST') {
      const body = await req.text();
      if (body.length > 50_000) return out({ error: 'too big' }, 413);
      await env.DB.prepare("INSERT INTO live (k, v, at) VALUES ('feed', ?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v, at = excluded.at").bind(body, Date.now()).run();
      if (env.HUB) await hub(env).fetch('https://hub/broadcast', { method: 'POST', body }).catch(() => {});   // to every open page
      return out({ ok: true });
    }
    if (path === '/bot/profiles' && req.method === 'POST') {
      const body = await req.text();
      if (body.length > 1_800_000) return out({ error: 'too big' }, 413);
      await env.DB.prepare("INSERT INTO live (k, v, at) VALUES ('profiles', ?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v, at = excluded.at").bind(body, Date.now()).run();
      return out({ ok: true });
    }
    if (path === '/bot/roles' && req.method === 'POST') {
      const body = await req.text();
      if (body.length > 2_000_000) return out({ error: 'too big' }, 413);
      await env.DB.prepare("INSERT INTO live (k, v, at) VALUES ('roles', ?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v, at = excluded.at").bind(body, Date.now()).run();
      let stats = {};
      try { stats = JSON.parse(body); } catch { /* keep {} */ }
      if (ctx) ctx.waitUntil(updateAllRoles(env, stats).catch(() => {})); else await updateAllRoles(env, stats);
      return out({ ok: true });
    }
    if (path === '/bot/results' && req.method === 'POST') {
      const { results = [] } = await req.json().catch(() => ({}));
      if (results.length) await env.DB.batch(results.map((r) => env.DB.prepare("UPDATE actions SET status = 'done', result = ? WHERE id = ?").bind(JSON.stringify(r.result).slice(0, 20000), r.id)));
      return out({ ok: true });
    }
  }
  return out({ error: 'not found' }, 404);
}


// ---------------------------------------------------------------- Story of Varandia
// ---- The wiki's contributors (wiki/wk.js, wiki/edit.js, /wiki/community/, /wiki/review/) ----
// Players with the Wiki Contributor role in The Render Room send rewrites of any wiki block, new sections, and
// community pages. Nothing goes live until someone with Wiki Owner / Wiki Administrator approves it on /wiki/review/.
// The bot answers "__wikirole" (which roles this player has); the answer is kept here for 10 minutes.
// What's live is in wiki_live: (slug, '') is a community page; (slug, 'b:<key>') rewrites a block of an official
// page and (slug, 'a:<key>') is a section added after one. Keys hash the official text (see wk.js).
const WIKI_SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
const WIKI_KEY = /^[ab]:[0-9a-z]{4,20}(-\d{1,3})?$/;
let wReady = false;
async function wSetup(env) {
  if (wReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS wiki_subs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, username TEXT, kind TEXT NOT NULL,
      slug TEXT NOT NULL, title TEXT, payload TEXT NOT NULL, summary TEXT, status TEXT NOT NULL DEFAULT 'pending', note TEXT,
      created INTEGER NOT NULL, reviewed_by TEXT, reviewed_at INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS wiki_subs_status ON wiki_subs (status, id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS wiki_subs_user ON wiki_subs (user_id, id)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wiki_live (slug TEXT NOT NULL, key TEXT NOT NULL, md TEXT NOT NULL, title TEXT, by_name TEXT, at INTEGER NOT NULL, PRIMARY KEY (slug, key))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wiki_roles (user_id TEXT PRIMARY KEY, contributor INTEGER NOT NULL, owner INTEGER NOT NULL, at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wiki_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, user_id TEXT NOT NULL, username TEXT, avatar TEXT, body TEXT NOT NULL, created INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS wiki_comments_page ON wiki_comments (slug, deleted, id)')
  ]);
  // added later: the contributor's Discord picture, for the Active contributors list
  await env.DB.prepare('ALTER TABLE wiki_subs ADD COLUMN avatar TEXT').run().catch(() => {});
  wReady = true;
}

async function wikiRole(env, u) {
  await wSetup(env);
  const row = await env.DB.prepare('SELECT contributor, owner, at FROM wiki_roles WHERE user_id = ?').bind(u.id).first();
  if (row && Date.now() - row.at < 10 * 60_000) return { contributor: !!row.contributor, owner: !!row.owner };
  let ans = null;
  if (env.HUB) {
    try {
      const r = await hub(env).fetch('https://hub/run', { method: 'POST', body: JSON.stringify({ user_id: u.id, username: u.username, guild_id: '0', line: '__wikirole' }) });
      if (r.ok) { const j = await r.json(); ans = j && j.result && j.result.wiki; }
    } catch { /* the bot is away */ }
  }
  if (!ans) return row ? { contributor: !!row.contributor, owner: !!row.owner } : null;   // bot away: the last answer stands
  await env.DB.prepare('INSERT INTO wiki_roles (user_id, contributor, owner, at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET contributor = excluded.contributor, owner = excluded.owner, at = excluded.at')
    .bind(u.id, ans.contributor ? 1 : 0, ans.owner ? 1 : 0, Date.now()).run();
  return { contributor: !!ans.contributor, owner: !!ans.owner };
}

/** Everything approved, for every visitor. */
async function wikiBundle(env) {
  await wSetup(env);
  const { results = [] } = await env.DB.prepare('SELECT slug, key, md, title, by_name, at FROM wiki_live').all();
  const pages = {}, blocks = {};
  for (const r of results) {
    if (r.key === '') pages[r.slug] = { title: r.title, md: r.md, by: r.by_name, updated: r.at };
    else (blocks[r.slug] = blocks[r.slug] || {})[r.key] = r.md;
  }
  return { pages, blocks };
}

const oneLine = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

async function wiki(req, env, path, out) {
  // Comments on community pages: anyone can read them; anyone logged in can post (they go up right away).
  // People delete their own; Wiki Owners delete any.
  if (path === '/api/wiki/comments' && req.method === 'GET') {
    await wSetup(env);
    const slug = new URL(req.url).searchParams.get('p') || '';
    if (!WIKI_SLUG.test(slug)) return out({ comments: [] });
    const { results = [] } = await env.DB.prepare('SELECT id, user_id, username, avatar, body, created FROM wiki_comments WHERE slug = ? AND deleted = 0 ORDER BY id LIMIT 300').bind(slug).all();
    return out({ comments: results });
  }
  // Active contributors (public): everyone with an approved edit or page, busiest in the last 30 days first.
  // A page counts once (its first version); rewriting a page counts as an edit.
  if (path === '/api/wiki/contributors' && req.method === 'GET') {
    await wSetup(env);
    const since = Date.now() - 30 * 86_400_000;
    const { results = [] } = await env.DB.prepare(`SELECT user_id,
        (SELECT w.username FROM wiki_subs w WHERE w.user_id = s.user_id ORDER BY w.id DESC LIMIT 1) AS username,
        (SELECT w.avatar FROM wiki_subs w WHERE w.user_id = s.user_id AND w.avatar IS NOT NULL ORDER BY w.id DESC LIMIT 1) AS avatar,
        COUNT(DISTINCT CASE WHEN kind = 'page' AND json_extract(payload, '$.isNew') THEN slug END) AS pages,
        SUM(kind = 'blocks' OR (kind = 'page' AND NOT COALESCE(json_extract(payload, '$.isNew'), 0))) AS edits, SUM(reviewed_at > ?) AS recent, MAX(reviewed_at) AS last
      FROM wiki_subs s WHERE status = 'approved' GROUP BY user_id ORDER BY recent DESC, COUNT(*) DESC, last DESC LIMIT 24`).bind(since).all();
    return out({ contributors: results });
  }
  const u = await user(req);
  if (!u) return out({ error: 'Log in with Discord first.' }, 401);
  if (path === '/api/wiki/comment' && req.method === 'POST') {
    await wSetup(env);
    const b = await req.json().catch(() => ({}));
    const slug = String(b.slug || ''), body = String(b.body == null ? '' : b.body).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim();
    if (!WIKI_SLUG.test(slug) || !(await env.DB.prepare("SELECT 1 FROM wiki_live WHERE slug = ? AND key = ''").bind(slug).first())) return out({ error: 'That page is gone.' }, 404);
    if (!body) return out({ error: 'Write something first.' }, 400);
    if (body.length > 1000) return out({ error: 'Comments can be 1,000 characters at most.' }, 400);
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM wiki_comments WHERE user_id = ? AND created > ?').bind(u.id, Date.now() - 10 * 60_000).first();
    if (recent && recent.n >= 5) return out({ error: 'Easy there! Five comments every ten minutes.' }, 429);
    const r = await env.DB.prepare('INSERT INTO wiki_comments (slug, user_id, username, avatar, body, created) VALUES (?, ?, ?, ?, ?, ?)').bind(slug, u.id, u.username, u.avatar || null, body, Date.now()).run();
    return out({ ok: true, comment: { id: r.meta.last_row_id, user_id: u.id, username: u.username, avatar: u.avatar || null, body, created: Date.now() } });
  }
  if (path === '/api/wiki/comment/delete' && req.method === 'POST') {
    await wSetup(env);
    const b = await req.json().catch(() => ({}));
    const c = await env.DB.prepare('SELECT id, user_id FROM wiki_comments WHERE id = ? AND deleted = 0').bind(Number(b.id) || 0).first();
    if (!c) return out({ ok: true });
    if (c.user_id !== u.id) {
      const role = await wikiRole(env, u);
      if (!role || !role.owner) return out({ error: 'You can only delete your own comments.' }, 403);
    }
    await env.DB.prepare('UPDATE wiki_comments SET deleted = 1 WHERE id = ?').bind(c.id).run();
    return out({ ok: true });
  }
  const role = await wikiRole(env, u);
  if (!role) return out({ error: "Couldn't check your roles: the bot is offline. Try again in a bit." }, 503);
  const post = req.method === 'POST';

  if (path === '/api/wiki/me') {
    const mine = await env.DB.prepare("SELECT COUNT(*) AS n FROM wiki_subs WHERE user_id = ? AND status = 'pending'").bind(u.id).first();
    const all = role.owner ? await env.DB.prepare("SELECT COUNT(*) AS n FROM wiki_subs WHERE status = 'pending'").first() : null;
    return out({ ...role, name: u.username, mine: mine ? mine.n : 0, waiting: all ? all.n : 0 });
  }

  if (path === '/api/wiki/submit' && post) {
    if (!role.contributor) return out({ error: 'You need the Wiki Contributor role in The Render Room.' }, 403);
    const b = await req.json().catch(() => null);
    if (!b || !WIKI_SLUG.test(String(b.slug || ''))) return out({ error: 'Which page?' }, 400);
    const waiting = await env.DB.prepare("SELECT COUNT(*) AS n FROM wiki_subs WHERE user_id = ? AND status = 'pending'").bind(u.id).first();
    if (waiting && waiting.n >= 15) return out({ error: 'You have 15 edits waiting for review already. Give it a little time.' }, 429);
    const summary = oneLine(b.summary, 200);
    let kind, title = null, payload;
    if (b.kind === 'blocks') {
      const ch = b.changes && typeof b.changes === 'object' ? b.changes : {};
      const keys = Object.keys(ch);
      if (!keys.length || keys.length > 60) return out({ error: 'No changes to send.' }, 400);
      for (const k of keys) {
        if (!WIKI_KEY.test(k) || typeof ch[k] !== 'string' || ch[k].length > 6000) return out({ error: 'One of the changes is too long or broken.' }, 400);
      }
      kind = 'blocks'; payload = JSON.stringify(Object.fromEntries(keys.map((k) => [k, ch[k].replace(/\r/g, '')])));
    } else if (b.kind === 'page') {
      title = oneLine(b.title, 80);
      const md = typeof b.md === 'string' ? b.md.replace(/\r/g, '') : '';
      if (!title || !md.trim()) return out({ error: 'A page needs a title and some text.' }, 400);
      if (md.length > 40000) return out({ error: 'That page is too long (40,000 characters at most).' }, 400);
      if (b.isNew) {
        const taken = await env.DB.prepare("SELECT 1 FROM wiki_live WHERE slug = ? AND key = ''").bind(b.slug).first();
        if (taken) return out({ error: 'A community page already has that name. Pick another, or edit that one.' }, 409);
      }
      kind = 'page'; payload = JSON.stringify({ md, isNew: !!b.isNew });
    } else return out({ error: 'Unknown kind of edit.' }, 400);
    const r = await env.DB.prepare('INSERT INTO wiki_subs (user_id, username, avatar, kind, slug, title, payload, summary, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, u.username, u.avatar || null, kind, b.slug, title, payload, summary, Date.now()).run();
    return out({ ok: true, id: r.meta.last_row_id });
  }

  if (path === '/api/wiki/queue') {
    const cols = 'id, user_id, username, kind, slug, title, payload, summary, status, note, created, reviewed_by, reviewed_at';
    const list = async (sql, ...args) => ((await env.DB.prepare(sql).bind(...args).all()).results || []).map((r) => ({ ...r, payload: JSON.parse(r.payload) }));
    const mine = await list(`SELECT ${cols} FROM wiki_subs WHERE user_id = ? ORDER BY id DESC LIMIT 40`, u.id);
    if (!role.owner) return out({ ...role, mine });
    const pending = await list(`SELECT ${cols} FROM wiki_subs WHERE status = 'pending' ORDER BY id LIMIT 100`);
    const recent = await list(`SELECT ${cols} FROM wiki_subs WHERE status IN ('approved', 'denied') ORDER BY reviewed_at DESC LIMIT 25`);
    return out({ ...role, mine, pending, recent });
  }

  if (path === '/api/wiki/review' && post) {
    if (!role.owner) return out({ error: 'Only the Wiki Owner role can approve edits.' }, 403);
    const b = await req.json().catch(() => ({}));
    const s = await env.DB.prepare("SELECT * FROM wiki_subs WHERE id = ? AND status = 'pending'").bind(Number(b.id) || 0).first();
    if (!s) return out({ error: 'That edit was already handled.' }, 404);
    const now = Date.now(), note = oneLine(b.note, 300) || null, steps = [];
    if (b.approve) {
      const p = JSON.parse(s.payload);
      const put = (key, md, title) => env.DB.prepare('INSERT INTO wiki_live (slug, key, md, title, by_name, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (slug, key) DO UPDATE SET md = excluded.md, title = excluded.title, by_name = excluded.by_name, at = excluded.at')
        .bind(s.slug, key, md, title, s.username, now);
      if (s.kind === 'blocks') for (const [k, md] of Object.entries(p)) steps.push(put(k, md, null));
      else steps.push(put('', p.md, s.title));
    }
    steps.push(env.DB.prepare('UPDATE wiki_subs SET status = ?, note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').bind(b.approve ? 'approved' : 'denied', note, u.username, now, s.id));
    await env.DB.batch(steps);
    return out({ ok: true });
  }

  if (path === '/api/wiki/withdraw' && post) {
    const b = await req.json().catch(() => ({}));
    const r = await env.DB.prepare("UPDATE wiki_subs SET status = 'withdrawn', reviewed_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'").bind(Date.now(), Number(b.id) || 0, u.id).run();
    return out({ ok: !!(r.meta && r.meta.changes) });
  }

  return out({ error: 'not found' }, 404);
}

// Characters belong to whoever saved them first (their Discord id). A character can sit in one campaign;
// that campaign's GM can read and edit it too. Campaigns are joined with a six-letter code. A campaign can
// have a Discord webhook (kept here, never sent back to players): rolls from its characters are posted there.
let vReady = false;
async function vSetup(env) {
  if (vReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_chars (id TEXT PRIMARY KEY, owner TEXT NOT NULL, owner_name TEXT, name TEXT NOT NULL, campaign TEXT, data TEXT NOT NULL, updated INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS v_chars_owner ON v_chars (owner)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS v_chars_campaign ON v_chars (campaign)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_camps (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, gm TEXT NOT NULL, gm_name TEXT, name TEXT NOT NULL, intro TEXT, webhook TEXT, created INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS v_camps_gm ON v_camps (gm)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_pics (id TEXT PRIMARY KEY, img BLOB NOT NULL, updated INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_screens (camp TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_fights (camp TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_seen (id TEXT PRIMARY KEY, seen INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_checks (camp TEXT PRIMARY KEY, data TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_handouts (camp TEXT PRIMARY KEY, data TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS v_rules (camp TEXT PRIMARY KEY, data TEXT NOT NULL)'),
  ]);
  vReady = true;
}
// a campaign's custom checks: [{ id, name, stat, note, who: 'all' | [character ids] }]. Only the GM makes or assigns them
const V_STATS = ['str', 'dur', 'spd', 'cha', 'int', 'per', 'sta'];
function vChecksIn(list, stats) {
  if (!Array.isArray(list)) return null;
  const seen = new Set(), ok = stats || V_STATS;
  return list.slice(0, 40).map((x) => {
    const name = String((x && x.name) || '').trim().slice(0, 40);
    if (!name || ok.indexOf(x.stat) < 0) return null;
    let id = String(x.id || '').replace(/[^a-z0-9]/g, '').slice(0, 12);
    if (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10);
    seen.add(id);
    const who = Array.isArray(x.who) ? x.who.map((w) => String(w).slice(0, 40)).filter(Boolean).slice(0, 50) : 'all';
    return { id, name, stat: x.stat, note: String(x.note || '').trim().slice(0, 160), who: Array.isArray(who) && !who.length ? 'all' : who };
  }).filter(Boolean);
}
// a campaign's own rules (the framework): its stats, checks and races in place of Varandia's. null = Varandia's
const V_USES = ['defense', 'health', 'stamina', 'speed', 'attack', 'aim', 'sense', 'mind'];
function vRulesIn(r) {
  if (r === null) return null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.stats)) return undefined;
  const txt = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
  const keyOf = (v, used) => { let k = String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16); if (!k || used.has(k)) { k = Math.random().toString(36).slice(2, 9); } used.add(k); return k; };
  const su = new Set();
  const stats = r.stats.slice(0, 12).map((s) => { const name = txt(s && s.name, 30); if (!name) return null; return { key: keyOf(s.key, su), name, short: txt(s.short, 5) || name.slice(0, 3).toUpperCase(), hint: txt(s.hint, 40), text: txt(s.text, 400) }; }).filter(Boolean);
  if (!stats.length) return undefined;
  const sk = stats.map((s) => s.key), cu = new Set(), ru = new Set();
  const checks = (Array.isArray(r.checks) ? r.checks : []).slice(0, 40).map((x) => { const name = txt(x && x.name, 40); if (!name || sk.indexOf(x.stat) < 0) return null; return { key: keyOf(x.key, cu), name, stat: x.stat }; }).filter(Boolean);
  const races = (Array.isArray(r.races) ? r.races : []).slice(0, 30).map((x) => {
    const name = txt(x && x.name, 30); if (!name) return null;
    const mods = {}; sk.forEach((k) => { const n = Math.round(Number(x.mods && x.mods[k])); if (n && Number.isFinite(n)) mods[k] = Math.max(-20, Math.min(20, n)); });
    return { key: keyOf(x.key, ru), name, color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#5a4632', text: txt(x.text, 600), height: txt(x.height, 30), mods };
  }).filter(Boolean);
  const uses = {}; V_USES.forEach((k) => { uses[k] = r.uses && sk.indexOf(r.uses[k]) >= 0 ? r.uses[k] : ''; });
  const die = Math.max(1, Math.min(20, Math.round(Number(r.die)) || 6)), points = Math.max(0, Math.min(200, Math.round(Number(r.points)) || 0));
  // homebrew: the GM's own words for Health, Stamina and Defense, conditions, creatures, items and spells
  const dice = (v) => { const t = txt(v, 40); return /^\d{1,2}d\d{1,3}(\s*[+-]\s*\d{1,3})?(\s+[A-Za-z][\w ]{0,20})?$/.test(t) ? t : ''; };
  const num = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && String(v).trim() !== '' ? Math.max(lo, Math.min(hi, n)) : null; };
  const labels = {}; ['hp', 'sta', 'def'].forEach((k) => { const t = txt(r.labels && r.labels[k], 20); if (t) labels[k] = t; });
  const conds = [...new Set((Array.isArray(r.conds) ? r.conds : []).map((x) => txt(x, 20).replace(/[^\w ']/g, '')).filter(Boolean))].slice(0, 20);
  const bu = new Set(), iu = new Set(), pu = new Set();
  const creatures = (Array.isArray(r.creatures) ? r.creatures : []).slice(0, 40).map((x) => {
    const name = txt(x && x.name, 40); if (!name) return null;
    const attacks = (Array.isArray(x.attacks) ? x.attacks : []).slice(0, 6).map((a) => { const an = txt(a && a.name, 30); if (!an) return null; return { name: an, hit: num(a.hit, -20, 30), dice: dice(a.dice), text: txt(a.text, 200) }; }).filter(Boolean);
    return { key: keyOf(x.key, bu), name, kind: txt(x.kind, 40), health: num(x.health, 1, 9999) || 1, stamina: num(x.stamina, 0, 9999) || 0, defense: num(x.defense, 0, 99) || 0, init: num(x.init, -20, 30) || 0, speed: txt(x.speed, 40), text: txt(x.text, 600), attacks };
  }).filter(Boolean);
  const ku = new Set(), pick = (a, n) => (Array.isArray(a) ? a : []).filter((k) => sk.indexOf(k) >= 0).slice(0, n);
  const myClasses = (Array.isArray(r.myClasses) ? r.myClasses : []).slice(0, 20).map((x) => {
    const name = txt(x && x.name, 30); if (!name) return null;
    return { key: keyOf(x.key, ku), name, text: txt(x.text, 400), hpPerLevel: num(x.hpPerLevel, 0, 5) || 0, leans: pick(x.leans, 2), saves: pick(x.saves, 2) };
  }).filter(Boolean);
  const KINDS = ['weapon', 'armor', 'potion', 'gear'];
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, 60).map((x) => {
    const name = txt(x && x.name, 40); if (!name) return null;
    const kind = KINDS.indexOf(x.kind) >= 0 ? x.kind : 'gear', o = { key: keyOf(x.key, iu), name, kind, text: txt(x.text, 300) };
    if (kind === 'weapon') { const d = dice(x.dice).match(/^(\S+)\s*(.*)$/); o.dice = d ? d[1] : '1d6'; o.type = txt(x.type, 20) || (d && d[2]) || 'Bludgeoning'; o.ranged = !!x.ranged; }
    if (kind === 'armor') o.defense = num(x.defense, 0, 20) || 0;
    if (kind === 'potion') o.heal = dice(x.heal) || '1d4';
    return o;
  }).filter(Boolean);
  const spells = (Array.isArray(r.spells) ? r.spells : []).slice(0, 60).map((x) => {
    const name = txt(x && x.name, 40); if (!name) return null;
    const o = { key: keyOf(x.key, pu), name, level: num(x.level, 0, 9) || 0, element: txt(x.element, 20).toLowerCase().replace(/[^a-z]/g, '') || 'chaotic', text: txt(x.text, 500) };
    if (x.heal) { o.heal = dice(x.heal); if (!o.heal) delete o.heal; } else { o.damage = dice(x.damage); if (!o.damage) delete o.damage; }
    return o;
  }).filter(Boolean);
  return { name: txt(r.name, 60) || 'House rules', stats, checks, races, uses, die, points, classes: r.classes === 'own' ? 'own' : r.classes !== false, myClasses, labels, conds, creatures, items, spells };
}
async function vRulesOf(env, campId, gm) {
  const row = await env.DB.prepare('SELECT data FROM v_rules WHERE camp = ?').bind(campId).first();
  if (!row) return null;
  const r = JSON.parse(row.data);
  if (!gm) delete r.creatures;   // the GM's monsters stay behind the screen
  return r;
}
// handouts: letters, notes and lore the GM writes ahead and reveals when the moment comes
function vHandoutsIn(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  return list.slice(0, 40).map((x) => {
    const title = String((x && x.title) || '').trim().slice(0, 80);
    const text = String((x && x.text) || '').replace(/\r/g, '').slice(0, 6000);
    if (!title && !text.trim()) return null;
    let id = String(x.id || '').replace(/[^a-z0-9]/g, '').slice(0, 12);
    if (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10);
    seen.add(id);
    const who = Array.isArray(x.who) ? x.who.map((w) => String(w).slice(0, 40)).filter(Boolean).slice(0, 50) : 'all';
    return { id, title: title || 'Untitled', text, who: Array.isArray(who) && !who.length ? 'all' : who, shown: !!x.shown, at: Number.isFinite(+x.at) ? +x.at : null };
  }).filter(Boolean);
}
const vId = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const vCharOut = (r) => ({ id: r.id, owner: r.owner, ownerName: r.owner_name, name: r.name, campaign: r.campaign, updated: r.updated, data: JSON.parse(r.data) });
const vCampOut = (c, isGm) => ({ id: c.id, name: c.name, intro: c.intro || '', gm: c.gm, gmName: c.gm_name, isGm, code: isGm ? c.code : undefined, hasWebhook: !!c.webhook, webhook: isGm ? (c.webhook || '') : undefined, created: c.created });
// ---- how a roll looks in Discord
const vCol = { damage: 0x9b2d20, gm: 0x8b6b4a, stat: 0x8b6b4a, save: 0x8b6b4a, attack: 0x8f9ba8, weapon: 0x8f9ba8, init: 0x6f7f8f, die: 0x8b6b4a, heal: 0x4caf6a, tonic: 0x3aa6a0, rest: 0x5b6fa8, level: 0xf1c40f, note: 0x6e1f17,
  fire: 0xe8642c, water: 0x3b8fd9, ice: 0x9fdcf5, earth: 0x9c7442, air: 0xb4c6d4, lightning: 0xf2c92b, nature: 0x4caf50, poison: 0x8bc34a, light: 0xf7e8a6, dark: 0x5b3f9e, evil: 0x8b0a1a, gravity: 0x5a6178 };
const vIcon = { damage: '💥', gm: '🎲', stat: '🎲', save: '🛡️', attack: '⚔️', weapon: '⚔️', init: '⏱️', die: '🎲', heal: '🧪', tonic: '🧪', rest: '🌙', level: '⭐', note: '📜',
  fire: '🔥', water: '🌊', ice: '❄️', earth: '🪨', air: '🌪️', lightning: '⚡', nature: '🌿', poison: '☠️', light: '☀️', dark: '🌑', evil: '🩸', gravity: '🪐', chaotic: '🌀' };
const vClean = (v, n) => String(v == null ? '' : v).replace(/[@`*_~|#<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const vNum = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : Math.round(+v));
function vHsl(h) { const S = 0.6, L = 0.55, a = S * Math.min(L, 1 - L), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return (f(0) << 16) | (f(8) << 8) | f(4); }
// The Rune Seal emoji (moved to the Varandia server Nov 29) (custom emoji show in descriptions and field values, not titles or footers)
const vSealIds = Object.fromEntries('fire:1576786636744696050 water:1576786623948136518 ice:1576786635016900660 earth:1576786641530396712 air:1576786667719630988 lightning:1576786630591643758 nature:1576786628968456345 poison:1576786626305065001 light:1576786632101724163 dark:1576787514964975666 evil:1576786638812483715 gravity:1577499957655765054 chaotic:1576786664909705366 d4:1576786662854238218 d6:1576786657468878908 d8:1576786618440753273 d10:1576786616351989850 d12:1576786614389055580 d20:1576786611222614217 nat20:1576786587335925912 nat1:1576786590066286682 str:1576786577416519690 dur:1576786607791677530 spd:1576786581262700605 cha:1576786620911329391 int:1576786593862389852 per:1576786585415057621 sta:1576786579148771519 health:1576786605551788212 defense:1576786573377277982 init:1576786570336272434 taint:1576786551520763914 blood:1576786575407317005 surge:1576786567773556797'.split(' ').map((x) => x.split(':')));
const vSeal = (k) => (vSealIds[k] ? '<:v_' + k + ':' + vSealIds[k] + '>' : /^d\d+$/.test(k) ? vSeal('d20') : '');
const vStatKey = { Strength: 'str', Durability: 'dur', Speed: 'spd', Charisma: 'cha', Intelligence: 'int', Wisdom: 'per', Perception: 'per', Stamina: 'sta' };   // Perception was renamed Wisdom (Dec 8, 2026)
function vEmbed(i, line, campName, pic) {
  i = i && typeof i === 'object' ? i : {};
  const kind = ['stat', 'save', 'attack', 'weapon', 'damage', 'init', 'die', 'heal', 'tonic', 'rest', 'level', 'spell', 'gm', 'turn'].includes(i.kind) ? i.kind : 'note';
  if (kind === 'turn') {
    // the initiative order, with whoever's up marked
    const order = (Array.isArray(i.order) ? i.order : []).slice(0, 30).map((x) => (x && x.cur ? '▶ **' + vClean(x.name, 40) + '**' : '-# ' + vClean(x && x.name, 40)) + (vNum(x && x.init) != null ? ' · ' + vNum(x.init) : ''));
    return { color: 0x5e6f80, title: 'Initiative', description: '## ' + vSeal('init') + ' ' + (vClean(i.title, 80) || 'Initiative') + '\n' + (vClean(i.text, 200) ? vClean(i.text, 200) + '\n' : '') + order.join('\n'), footer: { text: campName }, timestamp: new Date().toISOString() };
  }
  const el = kind === 'spell' ? (vClean(i.element, 12) in vIcon ? vClean(i.element, 12) : vClean(i.element, 12) === 'tbd' ? 'tbd' : 'chaotic') : null;
  const die = vNum(i.die), bonus = vNum(i.bonus), total = vNum(i.total), nat20 = die === 20 && i.sides == null, nat1 = die === 1 && i.sides == null;
  const color = el ? (el === 'chaotic' ? vHsl(Math.floor(Math.random() * 360)) : vCol[el] ?? 0x6e6656) : vCol[kind];
  // which seal leads the post
  const sides = vNum(i.sides);
  const sealKey = el ? el : kind === 'stat' || kind === 'save' ? (vStatKey[vClean(i.stat, 20)] || 'd20') : kind === 'die' ? ('d' + (sides || 20)) : kind === 'attack' ? 'd20' : kind === 'gm' ? (sides ? 'd' + sides : ((String(i.rolled || '').match(/^\d*d(\d+)/) || [])[1] ? 'd' + String(i.rolled).match(/^\d*d(\d+)/)[1] : 'd20'))
    : kind === 'init' ? 'init' : kind === 'heal' ? 'health' : kind === 'tonic' ? 'sta' : '';
  const lead = sealKey ? vSeal(sealKey) + ' ' : '';
  const title = vClean(i.title, 80) || 'A roll';
  const e = { color, fields: [], timestamp: new Date().toISOString() };
  const lines = [];
  // the headline
  e.title = kind === 'spell' ? 'Casts ' + title : kind === 'weapon' ? '⚔️ Attacks with ' + title : kind === 'damage' ? '💥 ' + title + ' damage' : (lead ? '' : vIcon[kind] + ' ') + title;
  if (kind === 'damage' && i.crit) lines.push('### ' + vSeal('nat20') + ' Critical hit · dice doubled');
  if (nat20) { e.color = 0xf1c40f; lines.push('### ' + vSeal('nat20') + ' NATURAL 20' + (kind === 'stat' ? ' · ' + vClean(i.stat, 20) + ' earns a training mark' : kind === 'weapon' ? ' · critical hit, damage dice doubled' : '')); }
  if (nat1) { e.color = 0x2b0f0f; lines.push('### ' + vSeal('nat1') + ' NATURAL 1'); }
  if (total != null && kind !== 'heal' && kind !== 'tonic') {
    const what = kind === 'spell' ? 'vs Need ' + (vNum(i.need) ?? '?') : vClean(i.what, 20);
    lines.push('# ' + lead + total + (what ? ' ' + what : ''));
    if (i.rolled) lines.push('-# ' + vClean(i.rolled, 120));
    else if (die != null) lines.push('-# ' + (sides ? 'd' + sides : 'd20') + ' rolled ' + die + (bonus ? (bonus < 0 ? ' − ' + Math.abs(bonus) : ' + ' + bonus) : '') + (i.notes ? ' · ' + vClean(i.notes, 60) : ''));
  }
  if (kind === 'heal' || kind === 'tonic') { lines.push('# ' + lead + '+' + (total ?? '?') + ' ' + vClean(i.what, 20)); if (i.dice) lines.push('-# rolled ' + vClean(i.dice, 30)); }
  if (kind === 'level' || kind === 'rest' || kind === 'note') lines.push(vClean(i.text || (kind === 'note' ? line : ''), 300));
  if (kind === 'attack' && i.text) lines.push('-# ' + vClean(i.text, 200));   // what an unarmed grapple, push or trip does
  // the details
  if ((kind === 'weapon' || kind === 'gm') && vNum(i.dmg) != null) e.fields.push({ name: 'Damage', value: '🗡️ **' + vNum(i.dmg) + '** ' + vClean(i.dmgType, 30) + (i.dice ? '\n-# ' + vClean(i.dice, 60) : ''), inline: true });
  // a weapon running wild with chaos: surges, cracks, and in the end shatters
  if (kind === 'weapon' && i.surge && typeof i.surge === 'object') {
    e.fields.push({ name: 'CHAOS SURGE (' + (vNum(i.surge.n) ?? '?') + ')', value: vSeal('surge') + ' ' + (vClean(i.surge.text, 200) || '…') + '\n' + (i.shattered ? '💥 **The weapon shatters.**' : '-# it cracks (' + (vNum(i.cracks) ?? '?') + ' of 3)'), inline: false });
  }
  if (kind === 'weapon' && i.rune && typeof i.rune === 'object') { const rk = vClean(i.rune.el, 12); e.fields.push({ name: (vClean(i.rune.name, 20) || 'A') + (i.rune.temp ? ' infusion' : ' rune'), value: (vSeal(rk) || vIcon[rk] || '✧') + ' ' + (vClean(i.rune.text, 120) || (rk === 'chaotic' ? 'Running wild.' : 'It hums with ' + rk + '.')), inline: true }); }
  if (kind === 'spell') {
    e.fields.push(i.ok ? { name: 'Cast!', value: '✅ ' + (i.effect ? vClean(i.effect, 200) : i.damage ? 'Damage: ' + vClean(i.damage, 40) : 'It works.'), inline: true }
                       : { name: 'Fizzled', value: '💨 ' + (vClean(i.fail, 80) || 'The magic slips away.'), inline: true });
    e.fields.push({ name: 'Cost', value: vSeal('sta') + ' ' + (vNum(i.stamina) || 0) + ' ' + (vClean(i.staName, 20) || 'Stamina') + (vNum(i.blood) ? '\n' + vSeal('blood') + ' ' + vNum(i.blood) + ' blood' : ''), inline: true });
    if (i.surge && typeof i.surge === 'object') { e.fields.push({ name: 'CHAOS SURGE (' + (vNum(i.surge.n) ?? '?') + ')', value: vSeal('surge') + ' ' + (vClean(i.surge.text, 200) || '…'), inline: false }); }
  }
  // the big portrait for the big moments
  if (pic && (nat20 || (i.surge && (kind === 'spell' || kind === 'weapon')))) e.thumbnail = { url: pic };
  // the state of things, at the bottom of the post (footers can't show custom emoji)
  const st = [];
  if (vNum(i.hp) != null) st.push(vSeal('health') + ' ' + vNum(i.hp) + '/' + (vNum(i.maxHp) ?? '?'));
  if (vNum(i.sta) != null) st.push(vSeal('sta') + ' ' + vNum(i.sta) + '/' + (vNum(i.maxSta) ?? '?') + ' ' + (vClean(i.staName, 20) || 'Stamina'));
  if (vNum(i.exhaustion)) st.push('Exhaustion ' + vNum(i.exhaustion));
  if (vNum(i.taint)) st.push(vSeal('taint') + ' Taint ' + vNum(i.taint));
  if (st.length) lines.push('-# ' + st.join(' · '));
  e.description = lines.filter(Boolean).join('\n').slice(0, 2000) || vClean(line, 300);
  e.footer = { text: String(campName || '').slice(0, 200) };
  return e;
}
// Discord won't take a webhook name with these words in it
const vHookName = (n, fallback) => String(n || '').replace(/discord|clyde/gi, '').replace(/[@#:`]/g, '').trim().slice(0, 80) || fallback;
const vRolls = new Map();   // user id -> times of rolls posted in the last minute

async function varandia(req, env, path, out) {
  // portraits are plain pictures anyone can load (Discord fetches them for the webhook's avatar)
  const pm = path.match(/^\/api\/v\/pic\/([a-z0-9]{4,32})$/);
  if (pm && req.method === 'GET') {
    await vSetup(env);
    const p = await env.DB.prepare('SELECT img FROM v_pics WHERE id = ?').bind(pm[1]).first();
    if (!p) return new Response('not found', { status: 404 });
    // D1 hands BLOBs back as a plain array of numbers, not bytes
    const img = typeof p.img === 'string' ? Uint8Array.from(atob(p.img), (ch) => ch.charCodeAt(0)) : new Uint8Array(p.img);
    return new Response(img, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' } });
  }
  const u = await user(req);
  if (!u) return out({ error: 'not logged in' }, 401);
  await vSetup(env);
  const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await req.json().catch(() => ({}));
  const m = path.match(/^\/api\/v\/(chars|camps)(?:\/([a-z0-9]{4,32}))?$/);
  const camp = (id) => env.DB.prepare('SELECT * FROM v_camps WHERE id = ?').bind(id).first();
  const charRow = (id) => env.DB.prepare('SELECT * FROM v_chars WHERE id = ?').bind(id).first();
  async function canEdit(row) {
    if (row.owner === u.id) return true;
    if (!row.campaign) return false;
    const c = await camp(row.campaign);
    return !!c && c.gm === u.id;
  }

  // ---- portraits (a small JPEG made in the browser)
  if (pm && (req.method === 'PUT' || req.method === 'DELETE')) {
    const row = await charRow(pm[1]);
    if (!row || !(await canEdit(row))) return out({ error: 'not found' }, 404);
    if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM v_pics WHERE id = ?').bind(pm[1]).run(); return out({ ok: true }); }
    const mm = String(body.img || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!mm || mm[1].length > 200_000) return out({ error: 'bad picture' }, 400);
    const bytes = Uint8Array.from(atob(mm[1]), (ch) => ch.charCodeAt(0));
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return out({ error: 'bad picture' }, 400);
    await env.DB.prepare('INSERT INTO v_pics (id, img, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET img = excluded.img, updated = excluded.updated').bind(pm[1], bytes, Date.now()).run();
    return out({ ok: true });
  }

  // ---- characters
  if (m && m[1] === 'chars' && !m[2] && req.method === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM v_chars WHERE owner = ? ORDER BY updated DESC LIMIT 200').bind(u.id).all();
    return out({ chars: rows.results.map(vCharOut) });
  }
  if (m && m[1] === 'chars' && m[2]) {
    const row = await charRow(m[2]);
    // the player has their sheet open: it checks in every few seconds, so note it (at most every 20s) for the GM's party view
    if (row && row.owner === u.id && (req.method === 'GET' || req.method === 'PUT')) {
      const now = Date.now();
      try { await env.DB.prepare('INSERT INTO v_seen (id, seen) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET seen = excluded.seen WHERE v_seen.seen < ?').bind(row.id, now, now - 20000).run(); } catch { /* not worth failing over */ }
    }
    if (req.method === 'GET') {
      if (!row || !(await canEdit(row))) return out({ error: 'not found' }, 404);
      return out(vCharOut(row));
    }
    if (req.method === 'PUT') {
      const data = body.data;
      const text = JSON.stringify(data || null);
      if (!data || typeof data !== 'object' || text.length > 200_000) return out({ error: 'bad character' }, 400);
      const name = String(data.name || 'Unnamed').slice(0, 60);
      if (!row) {
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM v_chars WHERE owner = ?').bind(u.id).first();
        if (n && n.n >= 200) return out({ error: 'too many characters' }, 400);
        await env.DB.prepare('INSERT INTO v_chars (id, owner, owner_name, name, campaign, data, updated) VALUES (?, ?, ?, ?, NULL, ?, ?)').bind(m[2], u.id, u.username, name, text, Date.now()).run();
      } else {
        if (!(await canEdit(row))) return out({ error: 'not yours' }, 403);
        // base = the version the sender last saw. If someone else (the GM, or the player on another device) saved
        // since, refuse and hand back the newer copy so the sender can merge instead of wiping their changes.
        const base = Number(body.base);
        if (body.base != null && Number.isFinite(base)) {
          const r = await env.DB.prepare('UPDATE v_chars SET name = ?, data = ?, updated = ? WHERE id = ? AND updated <= ?').bind(name, text, Date.now(), m[2], base).run();
          if (!r.meta || !r.meta.changes) return out({ error: 'stale', current: vCharOut(await charRow(m[2])) }, 409);
        } else {
          await env.DB.prepare('UPDATE v_chars SET name = ?, data = ?, updated = ? WHERE id = ?').bind(name, text, Date.now(), m[2]).run();
        }
      }
      return out(vCharOut(await charRow(m[2])));
    }
    if (req.method === 'DELETE') {
      if (!row) return out({ ok: true });
      if (row.owner !== u.id) return out({ error: 'not yours' }, 403);
      await env.DB.batch([env.DB.prepare('DELETE FROM v_chars WHERE id = ?').bind(m[2]), env.DB.prepare('DELETE FROM v_pics WHERE id = ?').bind(m[2])]);
      return out({ ok: true });
    }
  }

  // ---- campaigns
  if (m && m[1] === 'camps' && !m[2] && req.method === 'GET') {
    const mine = await env.DB.prepare('SELECT * FROM v_camps WHERE gm = ? ORDER BY created DESC LIMIT 50').bind(u.id).all();
    const joined = await env.DB.prepare('SELECT DISTINCT c.* FROM v_camps c JOIN v_chars ch ON ch.campaign = c.id WHERE ch.owner = ? AND c.gm != ? LIMIT 50').bind(u.id, u.id).all();
    return out({ camps: mine.results.map((c) => vCampOut(c, true)).concat(joined.results.map((c) => vCampOut(c, false))) });
  }
  if (m && m[1] === 'camps' && !m[2] && req.method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return out({ error: 'needs a name' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM v_camps WHERE gm = ?').bind(u.id).first();
    if (n && n.n >= 20) return out({ error: 'too many campaigns' }, 400);
    const id = vId(10), code = vId(6).toUpperCase();
    await env.DB.prepare('INSERT INTO v_camps (id, code, gm, gm_name, name, intro, webhook, created) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)').bind(id, code, u.id, u.username, name, String(body.intro || '').slice(0, 8000), Date.now()).run();
    return out(vCampOut(await camp(id), true));
  }
  if (m && m[1] === 'camps' && m[2]) {
    const c = await camp(m[2]);
    if (!c) return out({ error: 'not found' }, 404);
    const isGm = c.gm === u.id;
    if (req.method === 'GET') {
      const chars = await env.DB.prepare('SELECT * FROM v_chars WHERE campaign = ? ORDER BY name LIMIT 50').bind(c.id).all();
      if (!isGm && !chars.results.some((r) => r.owner === u.id)) return out({ error: 'not found' }, 404);
      const f = await env.DB.prepare('SELECT data FROM v_fights WHERE camp = ?').bind(c.id).first();
      // players only see NPCs the GM has shown them, and only who they are, not their numbers
      const list = chars.results.map(vCharOut).filter((ch) => isGm || !ch.data.npc || !ch.data.hidden).map((ch) => {
        if (isGm || !ch.data.npc) return ch;
        const d = ch.data;
        return Object.assign({}, ch, { data: { npc: true, name: d.name, title: d.title, race: d.race, cls: d.cls, level: d.level, pic: d.pic, look: d.look } });
      });
      if (isGm) {   // who has their sheet open right now
        const seen = await env.DB.prepare('SELECT s.id, s.seen FROM v_seen s JOIN v_chars ch ON ch.id = s.id WHERE ch.campaign = ?').bind(c.id).all();
        const at = {}; seen.results.forEach((r) => { at[r.id] = r.seen; });
        list.forEach((ch) => { if (!ch.data.npc && at[ch.id]) ch.onSheet = Date.now() - at[ch.id] < 45000; });
      }
      const ck = await env.DB.prepare('SELECT data FROM v_checks WHERE camp = ?').bind(c.id).first();
      const ho = await env.DB.prepare('SELECT data FROM v_handouts WHERE camp = ?').bind(c.id).first();
      let checks = ck ? JSON.parse(ck.data) : [], handouts = ho ? JSON.parse(ho.data) : [];
      if (!isGm) {   // players only learn about what's given to the whole party or to one of their own characters (and handouts only once shown)
        const mine = chars.results.filter((r) => r.owner === u.id).map((r) => r.id);
        const forMe = (x) => x.who === 'all' || (Array.isArray(x.who) && x.who.some((w) => mine.indexOf(w) >= 0));
        checks = checks.filter(forMe);
        handouts = handouts.filter((x) => x.shown && forMe(x)).map((x) => ({ id: x.id, title: x.title, text: x.text, at: x.at }));
      }
      let fight = f ? JSON.parse(f.data) : null;
      if (fight && !isGm) {   // the Lookalike in someone's shape: only the one it's copying can tell which is them
        const mineIds = chars.results.filter((r) => r.owner === u.id).map((r) => r.id);
        fight = Object.assign({}, fight, { list: fight.list.map((x) => { if (!x.twin) return x; const y = Object.assign({}, x); delete y.twin; if (mineIds.indexOf(x.char) >= 0) y.notYou = true; return y; }) });
      }
      return out({ camp: vCampOut(c, isGm), chars: list, fight, checks, handouts, rules: await vRulesOf(env, c.id, isGm) });
    }
    if (!isGm) return out({ error: 'only the GM can do that' }, 403);
    if (req.method === 'PUT' && body.handouts !== undefined) {
      const handouts = vHandoutsIn(body.handouts);
      if (!handouts) return out({ error: 'bad handouts' }, 400);
      const was = await env.DB.prepare('SELECT data FROM v_handouts WHERE camp = ?').bind(c.id).first();
      const before = {}; (was ? JSON.parse(was.data) : []).forEach((x) => { before[x.id] = x; });
      const fresh = handouts.filter((x) => x.shown && !(before[x.id] && before[x.id].shown));
      fresh.forEach((x) => { x.at = Date.now(); });
      await env.DB.prepare('INSERT INTO v_handouts (camp, data) VALUES (?, ?) ON CONFLICT(camp) DO UPDATE SET data = excluded.data').bind(c.id, JSON.stringify(handouts)).run();
      if (c.webhook && fresh.length) {   // a new handout lands on the table
        const names = {};
        if (fresh.some((x) => x.who !== 'all')) (await env.DB.prepare('SELECT id, name FROM v_chars WHERE campaign = ?').bind(c.id).all()).results.forEach((r) => { names[r.id] = r.name; });
        for (const x of fresh.slice(0, 3)) {
          const to = x.who === 'all' ? 'the party' : x.who.map((w) => names[w]).filter(Boolean).join(', ') || 'someone';
          await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
            username: vHookName(c.gm_name || 'The GM', 'The GM'), allowed_mentions: { parse: [] },
            embeds: [vEmbed({ kind: 'note', title: vClean(x.title, 80), text: '📜 A handout for ' + vClean(to, 80) + ': ' + vClean(x.title, 80) + '. Read it on the campaign page.' }, '', c.name.slice(0, 100))]
          }) }).catch(() => {});
        }
      }
      return out({ handouts });
    }
    if (req.method === 'PUT' && body.rules !== undefined) {
      const rules = vRulesIn(body.rules);
      if (rules === undefined) return out({ error: 'those rules need at least one stat' }, 400);
      if (rules) await env.DB.prepare('INSERT INTO v_rules (camp, data) VALUES (?, ?) ON CONFLICT(camp) DO UPDATE SET data = excluded.data').bind(c.id, JSON.stringify(rules)).run();
      else await env.DB.prepare('DELETE FROM v_rules WHERE camp = ?').bind(c.id).run();
      // custom checks follow the stats: one whose stat is gone moves to the first stat
      const ck = await env.DB.prepare('SELECT data FROM v_checks WHERE camp = ?').bind(c.id).first();
      if (ck) {
        const sk = rules ? rules.stats.map((s) => s.key) : V_STATS;
        const fixed = JSON.parse(ck.data).map((x) => sk.indexOf(x.stat) >= 0 ? x : Object.assign({}, x, { stat: sk[0] }));
        await env.DB.prepare('UPDATE v_checks SET data = ? WHERE camp = ?').bind(JSON.stringify(fixed), c.id).run();
      }
      return out({ rules });
    }
    if (req.method === 'PUT' && body.checks !== undefined) {
      const rl = await vRulesOf(env, c.id);
      const checks = vChecksIn(body.checks, rl ? rl.stats.map((s) => s.key) : null);
      if (!checks) return out({ error: 'bad checks' }, 400);
      await env.DB.prepare('INSERT INTO v_checks (camp, data) VALUES (?, ?) ON CONFLICT(camp) DO UPDATE SET data = excluded.data').bind(c.id, JSON.stringify(checks)).run();
      return out({ checks });
    }
    if (req.method === 'PUT') {
      const hook = body.webhook == null ? c.webhook : String(body.webhook).trim();
      if (hook && !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(hook)) return out({ error: 'that isn’t a Discord webhook link' }, 400);
      await env.DB.prepare('UPDATE v_camps SET name = ?, intro = ?, webhook = ? WHERE id = ?')
        .bind(String(body.name == null ? c.name : body.name).trim().slice(0, 80) || c.name, String(body.intro == null ? (c.intro || '') : body.intro).slice(0, 8000), hook || null, c.id).run();
      return out(vCampOut(await camp(c.id), true));
    }
    if (req.method === 'DELETE') {
      await env.DB.batch([env.DB.prepare('UPDATE v_chars SET campaign = NULL WHERE campaign = ?').bind(c.id), env.DB.prepare('DELETE FROM v_camps WHERE id = ?').bind(c.id), env.DB.prepare('DELETE FROM v_checks WHERE camp = ?').bind(c.id), env.DB.prepare('DELETE FROM v_handouts WHERE camp = ?').bind(c.id), env.DB.prepare('DELETE FROM v_rules WHERE camp = ?').bind(c.id)]);
      return out({ ok: true });
    }
  }

  // ---- joining and leaving
  if (path === '/api/v/join' && req.method === 'POST') {
    // players join with the code; the GM can add their own NPCs straight to a campaign they run
    const c = body.camp ? await camp(String(body.camp)) : await env.DB.prepare('SELECT * FROM v_camps WHERE code = ?').bind(String(body.code || '').trim().toUpperCase()).first();
    if (!c || (body.camp && c.gm !== u.id)) return out({ error: 'no campaign has that code' }, 404);
    const row = await charRow(String(body.char || ''));
    if (!row || row.owner !== u.id) return out({ error: 'save that character to your account first' }, 400);
    {   // a character is made for one set of rules: Varandia's, or one campaign's own
      const rl = await vRulesOf(env, c.id), made = (JSON.parse(row.data).rules || {}).id || null;
      if (rl ? made !== c.id : made) return out({ error: rl ? 'this is a custom campaign: make a new character for it' : 'that character was made for a custom campaign\u2019s rules' }, 400);
    }
    await env.DB.prepare('UPDATE v_chars SET campaign = ? WHERE id = ?').bind(c.id, row.id).run();
    return out({ camp: vCampOut(c, c.gm === u.id) });
  }
  if (path === '/api/v/rules' && req.method === 'GET') {   // a campaign's rules, by its code: to make a character for it before joining
    const q = new URL(req.url).searchParams;
    const c = q.get('camp') ? await camp(String(q.get('camp'))) : await env.DB.prepare('SELECT * FROM v_camps WHERE code = ?').bind(String(q.get('code') || '').trim().toUpperCase()).first();
    if (!c || (q.get('camp') && c.gm !== u.id)) return out({ error: 'no campaign has that code' }, 404);
    return out({ camp: c.id, name: c.name, rules: await vRulesOf(env, c.id, c.gm === u.id) });
  }
  if (path === '/api/v/leave' && req.method === 'POST') {
    const row = await charRow(String(body.char || ''));
    if (!row) return out({ ok: true });
    const c = row.campaign && await camp(row.campaign);
    if (row.owner !== u.id && !(c && c.gm === u.id)) return out({ error: 'not yours' }, 403);
    await env.DB.prepare('UPDATE v_chars SET campaign = NULL WHERE id = ?').bind(row.id).run();
    return out({ ok: true });
  }

  // ---- a roll, posted to the campaign's Discord channel
  if (path === '/api/v/roll' && req.method === 'POST') {
    const row = await charRow(String(body.char || ''));
    if (!row || !(await canEdit(row))) return out({ error: 'not found' }, 404);
    const c = row.campaign && await camp(row.campaign);
    if (!c || !c.webhook) return out({ error: 'no channel for this campaign' }, 400);
    const now = Date.now(), times = (vRolls.get(u.id) || []).filter((t) => t > now - 60_000);
    if (times.length >= 20) return out({ error: 'slow down' }, 429);
    times.push(now); vRolls.set(u.id, times); if (vRolls.size > 2000) vRolls.clear();
    const line = String(body.line || '').replace(/[@`]/g, '').slice(0, 300);
    if (!line) return out({ error: 'nothing to post' }, 400);
    const pic = JSON.parse(row.data).pic;
    const picUrl = pic ? new URL(req.url).origin + '/api/v/pic/' + row.id + '?v=' + Number(pic) : undefined;
    const r = await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      username: vHookName(row.name, 'A traveller'), allowed_mentions: { parse: [] }, avatar_url: picUrl,
      embeds: [vEmbed(body.info, line, c.name.slice(0, 100), picUrl)]
    }) });
    if (!r.ok) return out({ error: 'Discord refused the post', detail: r.status }, 502);
    return out({ ok: true });
  }

  // ---- in a fight: the GM sets someone's Health or a condition, straight onto their sheet
  if (path === '/api/v/adjust' && req.method === 'POST') {
    const row = await charRow(String(body.char || ''));
    const c = row && row.campaign && await camp(row.campaign);
    if (!row || !c || c.gm !== u.id) return out({ error: 'only their GM can do that' }, 403);
    const d = JSON.parse(row.data);
    if (body.hp != null) { if (!Number.isFinite(+body.hp)) return out({ error: 'bad Health' }, 400); d.hp = Math.max(-999, Math.min(99999, Math.round(+body.hp))); }
    if (body.cond) {
      const k = String(body.cond).replace(/[^\w ]/g, '').slice(0, 20);
      if (!d.conds || typeof d.conds !== 'object' || Array.isArray(d.conds)) d.conds = {};
      if (body.on) d.conds[k] = true; else delete d.conds[k];
    }
    const now = Date.now();
    await env.DB.prepare('UPDATE v_chars SET data = ?, updated = ? WHERE id = ?').bind(JSON.stringify(d), now, row.id).run();
    return out({ ok: true, hp: d.hp, conds: d.conds || {}, updated: now });
  }

  // ---- loot: the GM puts an item in a character's Satchel, or gold in their purse
  if (path === '/api/v/give' && req.method === 'POST') {
    const row = await charRow(String(body.char || ''));
    const c = row && row.campaign && await camp(row.campaign);
    if (!row || !c || c.gm !== u.id) return out({ error: 'only their GM can give them things' }, 403);
    const item = String(body.item || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    const gold = Math.max(0, Math.min(1000000, Math.round(+body.gold || 0)));
    if (!item && !gold) return out({ error: 'give them something' }, 400);
    const d = JSON.parse(row.data);
    if (item) {
      if (!Array.isArray(d.items)) d.items = [];
      if (d.items.length >= 300) return out({ error: 'their Satchel is full' }, 400);
      d.items.push(item);
      ['runes', 'forge', 'nick'].forEach((k) => { if (d[k] && Array.isArray(d[k].items)) d[k].items.push(null); });   // keep the per-line extras lined up
    }
    if (gold) d.gold = Math.max(0, Math.floor(+d.gold || 0)) + gold;
    const now = Date.now();
    await env.DB.prepare('UPDATE v_chars SET data = ?, updated = ? WHERE id = ?').bind(JSON.stringify(d), now, row.id).run();
    if (c.webhook && body.post !== false) {
      const what = [item, gold ? gold.toLocaleString('en-US') + ' gold' : ''].filter(Boolean).join(' and ');
      await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        username: vHookName(c.gm_name || 'The GM', 'The GM'), allowed_mentions: { parse: [] },
        embeds: [vEmbed({ kind: 'note', title: 'Loot for ' + vClean(d.name || row.name, 60), text: '🎁 ' + vClean(d.name || row.name, 60) + ' receives ' + vClean(what, 120) + '.' }, '', c.name.slice(0, 100))]
      }) }).catch(() => {});
    }
    return out({ ok: true, updated: now });
  }

  // ---- the GM screen: rolls as anyone, and a few saved ones per campaign
  const sm = path.match(/^\/api\/v\/screen\/([a-z0-9]{4,32})$/);
  if (sm) {
    const c = await camp(sm[1]);
    if (!c || c.gm !== u.id) return out({ error: 'not found' }, 404);
    if (req.method === 'GET') {
      const r = await env.DB.prepare('SELECT data FROM v_screens WHERE camp = ?').bind(c.id).first();
      const d = r ? JSON.parse(r.data) : [];
      return out(Array.isArray(d) ? { saved: d, npcs: [] } : { saved: d.saved || [], npcs: d.npcs || [] });
    }
    if (req.method === 'PUT') {
      const saved = (Array.isArray(body.saved) ? body.saved : []).slice(0, 40).map((x) => ({ who: String(x && x.who || '').slice(0, 60), what: String(x && x.what || '').slice(0, 60), dice: String(x && x.dice || '').slice(0, 40) })).filter((x) => x.dice);
      const n = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(-9999, Math.min(99999, Math.round(+v))));
      const npcs = (Array.isArray(body.npcs) ? body.npcs : []).slice(0, 40).map((x) => {
        const o = { name: String(x && x.name || '').slice(0, 60), hp: n(x && x.hp), maxHp: n(x && x.maxHp), sta: n(x && x.sta), maxSta: n(x && x.maxSta), ini: n(x && x.ini) };
        if (x && x.beast) { o.beast = String(x.beast).replace(/[^a-z0-9-]/g, '').slice(0, 60); o.str = n(x.str); o.spd = n(x.spd); o.def = n(x.def); }   // a Bestiary creature: its attacks roll from here
        if (o.beast === 'lookalike') {   // who it's copying, how well it has learned them, and whether anyone has seen through it
          o.target = x.target ? String(x.target).replace(/[^a-z0-9]/gi, '').slice(0, 32) : null;
          o.learn = Math.max(0, Math.min(100, n(x.learn) || 0)); o.ambush = x.ambush !== false; o.spotted = !!x.spotted;
          o.fightId = x.fightId ? String(x.fightId).replace(/[^a-z0-9]/gi, '').slice(0, 32) : null;
        }
        return o;
      }).filter((x) => x.name);
      await env.DB.prepare('INSERT INTO v_screens (camp, data, updated) VALUES (?, ?, ?) ON CONFLICT(camp) DO UPDATE SET data = excluded.data, updated = excluded.updated').bind(c.id, JSON.stringify({ saved, npcs }), Date.now()).run();
      return out({ saved, npcs });
    }
  }
  // ---- initiative: the GM keeps the order, everyone in the campaign can read it (with the campaign)
  const fm = path.match(/^\/api\/v\/fight\/([a-z0-9]{4,32})$/);
  if (fm && (req.method === 'PUT' || req.method === 'DELETE')) {
    const c = await camp(fm[1]);
    if (!c || c.gm !== u.id) return out({ error: 'not found' }, 404);
    if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM v_fights WHERE camp = ?').bind(c.id).run(); return out({ fight: null }); }
    const f = body.fight && typeof body.fight === 'object' ? body.fight : null;
    const n = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(-999, Math.min(999, Math.round(+v))));
    if (!f) return out({ error: 'bad fight' }, 400);
    const list = (Array.isArray(f.list) ? f.list : []).slice(0, 40).map((x) => ({
      id: String(x && x.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 32), kind: ['pc', 'npc', 'extra'].includes(x && x.kind) ? x.kind : 'extra',
      name: String(x && x.name || '').slice(0, 60), char: x && x.char ? String(x.char).replace(/[^a-z0-9]/gi, '').slice(0, 32) : undefined,
      init: n(x && x.init), spd: n(x && x.spd), out: !!(x && x.out), twin: x && x.twin ? true : undefined,
      conds: Array.isArray(x && x.conds) ? x.conds.map((s) => String(s).replace(/[^\w ]/g, '').slice(0, 20)).filter(Boolean).slice(0, 12) : undefined })).filter((x) => x.id && x.name);
    const fight = { round: Math.max(1, n(f.round) || 1), current: String(f.current || '').slice(0, 32), started: Number.isFinite(+f.started) && +f.started > 0 ? +f.started : Date.now(), list };
    await env.DB.prepare('INSERT INTO v_fights (camp, data, updated) VALUES (?, ?, ?) ON CONFLICT(camp) DO UPDATE SET data = excluded.data, updated = excluded.updated').bind(c.id, JSON.stringify(fight), Date.now()).run();
    return out({ fight });
  }
  if (path === '/api/v/gmroll' && req.method === 'POST') {
    const c = await camp(String(body.camp || ''));
    if (!c || c.gm !== u.id) return out({ error: 'not found' }, 404);
    if (!c.webhook) return out({ error: 'no channel for this campaign' }, 400);
    const now = Date.now(), times = (vRolls.get(u.id) || []).filter((t) => t > now - 60_000);
    if (times.length >= 30) return out({ error: 'slow down' }, 429);
    times.push(now); vRolls.set(u.id, times);
    const line = String(body.line || '').replace(/[@`]/g, '').slice(0, 300);
    const info = Object.assign({ hp: null, maxHp: null, sta: null, maxSta: null }, body.info && typeof body.info === 'object' ? body.info : {}, { kind: body.kind === 'turn' ? 'turn' : 'gm', exhaustion: null, taint: null });
    const r = await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      username: vHookName(body.who, 'The GM'), allowed_mentions: { parse: [] }, embeds: [vEmbed(info, line, c.name.slice(0, 100))]
    }) });
    if (!r.ok) return out({ error: 'Discord refused the post', detail: r.status }, 502);
    return out({ ok: true });
  }
  return out({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // Discord's proxy may add /.proxy in front of paths
    const path = url.pathname.replace(/^\/\.proxy/, '') || '/';
    const cors = req.headers.get('Origin') === SITE && (path === '/api/run' || path === '/api/result' || path.startsWith('/api/v/') || path === '/api/wiki' || path.startsWith('/api/wiki/'))
      ? { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Vary': 'Origin' }
      : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors });
    try {
      // The live connections: the bot's (it proves itself once connected) and the pages' live feed (anyone)
      if (path === '/ws/bot' || path === '/ws/live') {
        if (!env.HUB) return json({ error: 'no hub yet' }, 503);
        if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return json({ error: 'WebSockets only' }, 426);
        return await hub(env).fetch(path === '/ws/bot' ? 'https://hub/bot' : 'https://hub/site', req);
      }
      if (path === '/linked-roles' || path === '/linked-roles/callback') return await linkedRoles(req, env, path, url);
      if (path.startsWith('/api/') || path.startsWith('/bot/')) return await api(req, env, path, cors, ctx);
      // The bot's emojis (rc_*.png), for showing them in the Activity
      if (/^\/emojis\/rc_[a-z0-9_]{1,40}\.png$/.test(path)) {
        const r = await fetch(`${REPO}/${env.ACTIVITY_BRANCH || 'main'}/bot${path}`, { cf: { cacheTtl: 3600 } });
        return r.ok ? new Response(r.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } }) : new Response('Not found', { status: 404 });
      }
      // Everything else is the Activity's own files, from the repo
      const file = path === '/' ? '/index.html' : path;
      if (!/^\/[a-z0-9._-]+$/i.test(file) || file === '/worker.js' || file === '/wrangler.toml') return json({ error: 'not found' }, 404);
      const r = await fetch(`${REPO}/${env.ACTIVITY_BRANCH || 'main'}/activity${file}`, { cf: { cacheTtl: 60 } });
      if (!r.ok) return new Response('Not found', { status: 404 });
      const ext = file.split('.').pop().toLowerCase();
      return new Response(r.body, { headers: { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === 'html' ? 'no-cache' : 'public, max-age=300' } });
    } catch (e) {
      return json({ error: 'server error', detail: String(e && e.message || e) }, 500, cors);   // with cors, so the site can show what went wrong
    }
  }
};
