// Each entry upgrades the database by one version (entry 0 takes an empty database to version 1).
// Never edit an entry that has shipped; add a new one. Upgrades only ADD (tables, columns, indexes).

export const MIGRATIONS: readonly string[] = [
  /* v1: the core. Settings, money (accounts + ledger), players, cooldowns. */ `
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Anything that can hold Polygons: the Reserve, a player's wallet in one server, later company treasuries.
  -- Balances can never go below zero: debt is tracked separately (loans), never as a negative balance.
  CREATE TABLE accounts (
    id         TEXT PRIMARY KEY,               -- 'reserve', 'wallet:<guild>:<user>', ...
    kind       TEXT NOT NULL,                  -- reserve | wallet | ...
    guild_id   TEXT,
    owner_id   TEXT,
    balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX accounts_owner ON accounts (kind, guild_id, owner_id);

  -- Every Polygon that moves. from_id NULL = minted (only the Reserve's own funding); to_id NULL = burned.
  CREATE TABLE ledger (
    id       INTEGER PRIMARY KEY,
    at       INTEGER NOT NULL,
    from_id  TEXT REFERENCES accounts (id),
    to_id    TEXT REFERENCES accounts (id),
    cents    INTEGER NOT NULL CHECK (cents > 0),
    reason   TEXT NOT NULL,                    -- 'daily', 'stock.buy', 'mod.give', ...
    guild_id TEXT,
    actor_id TEXT,                             -- who caused it (the player, or the mod)
    note     TEXT                              -- optional JSON details
  );
  CREATE INDEX ledger_from ON ledger (from_id, at);
  CREATE INDEX ledger_to ON ledger (to_id, at);
  CREATE INDEX ledger_reason ON ledger (reason, at);

  -- One row per player per server.
  CREATE TABLE players (
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    joined_at    INTEGER NOT NULL,
    daily_day    TEXT,                         -- Eastern date of the last daily claimed, YYYY-MM-DD
    daily_streak INTEGER NOT NULL DEFAULT 0,
    frozen       INTEGER NOT NULL DEFAULT 0,   -- mods can freeze an account
    PRIMARY KEY (guild_id, user_id)
  );

  -- Every cooldown in the bot. Stored, so a restart never resets one.
  CREATE TABLE cooldowns (
    name    TEXT NOT NULL,                     -- 'work', 'heist', ...
    subject TEXT NOT NULL,                     -- usually '<guild>:<user>'
    until   INTEGER NOT NULL,
    PRIMARY KEY (name, subject)
  );
  `,

  /* v2: the stock market. Holdings per server, and lots (what each batch of shares cost, and when). */ `
  CREATE TABLE holdings (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    ticker     TEXT NOT NULL,
    shares     INTEGER NOT NULL DEFAULT 0 CHECK (shares >= 0),
    wipes_seen INTEGER NOT NULL DEFAULT 0,   -- bankruptcies already applied to these shares
    PRIMARY KEY (guild_id, user_id, ticker)
  );

  CREATE TABLE lots (
    id          INTEGER PRIMARY KEY,
    guild_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    ticker      TEXT NOT NULL,
    qty         INTEGER NOT NULL CHECK (qty > 0),
    price_cents INTEGER NOT NULL,
    bought_at   INTEGER NOT NULL
  );
  CREATE INDEX lots_owner ON lots (guild_id, user_id, ticker, id);
  `,

  /* v3: jobs and stored interactions. */ `
  ALTER TABLE players ADD COLUMN job TEXT;            -- ticker of the company they work for
  ALTER TABLE players ADD COLUMN hired_at INTEGER;
  ALTER TABLE players ADD COLUMN quit_at INTEGER;     -- quitting locks applying for 24 hours

  -- A player's record at each company. Kept when they quit, so coming back keeps their rank.
  CREATE TABLE careers (
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    ticker    TEXT NOT NULL,
    rank      INTEGER NOT NULL DEFAULT 0,
    shifts    INTEGER NOT NULL DEFAULT 0,
    correct   INTEGER NOT NULL DEFAULT 0,
    rev_total INTEGER NOT NULL DEFAULT 0,   -- shifts since the last performance review
    rev_right INTEGER NOT NULL DEFAULT 0,
    earned    INTEGER NOT NULL DEFAULT 0,   -- cents
    PRIMARY KEY (guild_id, user_id, ticker)
  );

  -- Anything waiting for a player's answer: a work task, later a blackjack hand or a heist.
  -- Stored so buttons keep working after a restart; the state is JSON owned by the kind's handler.
  CREATE TABLE sessions (
    id         TEXT PRIMARY KEY,
    kind       TEXT NOT NULL,
    guild_id   TEXT,
    channel_id TEXT,
    user_id    TEXT NOT NULL,
    message_id TEXT,                         -- the bot message holding its buttons, once sent
    state      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id, kind);
  `,

  /* v4: display names (for leaderboards), savings accounts. */ `
  ALTER TABLE players ADD COLUMN name TEXT;

  -- A savings account's Polygons sit in their own ledger account ('savings:<id>') until it closes.
  CREATE TABLE savings (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    amount     INTEGER NOT NULL,               -- cents put in
    rate_bp    INTEGER NOT NULL,               -- interest at the end, basis points
    days       INTEGER NOT NULL,
    opened_at  INTEGER NOT NULL,
    ends_at    INTEGER NOT NULL
  );
  CREATE INDEX savings_owner ON savings (guild_id, user_id);
  `,

  /* v5: dividends. Each holding remembers the company's dividend index when it was last settled;
     earnings wait in div_pending (Polygons, with fractions) until claimed. */ `
  ALTER TABLE holdings ADD COLUMN div_index REAL NOT NULL DEFAULT 0;
  ALTER TABLE players ADD COLUMN div_pending REAL NOT NULL DEFAULT 0;
  `,

  /* v6: achievements. Global per player (they follow you across servers) and kept through the reset. */ `
  CREATE TABLE achievements (
    user_id     TEXT NOT NULL,
    id          TEXT NOT NULL,
    guild_id    TEXT,                          -- where it was unlocked (its payout went there)
    unlocked_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  -- Counters toward achievements ("25 gigs").
  CREATE TABLE progress (
    user_id TEXT NOT NULL,
    key     TEXT NOT NULL,
    value   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, key)
  );
  `,

  /* v7: Marquez's shop, inventories, item effects, profile titles. */ `
  CREATE TABLE inventory (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    item     TEXT NOT NULL,
    qty      INTEGER NOT NULL CHECK (qty >= 0),
    PRIMARY KEY (guild_id, user_id, item)
  );
  -- Active item effects: a count (Overtime: 1 shift) and/or an end time (Dividend Booster: 24 hours).
  CREATE TABLE effects (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    key      TEXT NOT NULL,
    value    INTEGER NOT NULL DEFAULT 0,
    until    INTEGER,
    PRIMARY KEY (guild_id, user_id, key)
  );
  -- Stock is shared by every server.
  CREATE TABLE shop_stock (
    item  TEXT PRIMARY KEY,
    stock INTEGER NOT NULL
  );
  -- One collectible per customer per week.
  CREATE TABLE shop_buys (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    item     TEXT NOT NULL,
    period   TEXT NOT NULL,
    PRIMARY KEY (guild_id, user_id, item, period)
  );
  ALTER TABLE players ADD COLUMN title TEXT;
  `,

  /* v8: the Rend-Sino. Per-player streaks and TODD's ban, and stats per game. */ `
  CREATE TABLE casino (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    win_streak INTEGER NOT NULL DEFAULT 0,
    ban_until  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE gambling (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    game     TEXT NOT NULL,
    played   INTEGER NOT NULL DEFAULT 0,
    wagered  INTEGER NOT NULL DEFAULT 0,
    paid     INTEGER NOT NULL DEFAULT 0,
    biggest  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id, game)
  );
  `,

  /* v9: TODD's bailouts and loans between players. */ `
  ALTER TABLE players ADD COLUMN todd_debt INTEGER NOT NULL DEFAULT 0;   -- cents owed to TODD
  CREATE TABLE loans (
    id           INTEGER PRIMARY KEY,
    guild_id     TEXT NOT NULL,
    lender_id    TEXT NOT NULL,
    borrower_id  TEXT NOT NULL,
    principal    INTEGER NOT NULL,
    rate         REAL NOT NULL,              -- percent per day, compounding until due
    owed         INTEGER NOT NULL,
    created_at   INTEGER NOT NULL,
    due_at       INTEGER NOT NULL,
    last_accrual INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'active',   -- active | paid | forgiven
    closed_at    INTEGER
  );
  CREATE INDEX loans_borrower ON loans (guild_id, borrower_id, status);
  CREATE INDEX loans_lender ON loans (guild_id, lender_id, status);
  `,

  /* v10: hourly closing prices for the last 7 days (the site's 7-day charts). */ `
  CREATE TABLE price_history (
    ticker TEXT NOT NULL,
    hour   INTEGER NOT NULL,
    price  REAL NOT NULL,
    PRIMARY KEY (ticker, hour)
  );
  `,

  /* v11: Sit Back and Relax and Schemes: limit orders, brokers, short selling. Money set aside for an
     order or a short sits in the player's escrow account ('escrow:<guild>:<user>'). */ `
  CREATE TABLE orders (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    ticker     TEXT NOT NULL,
    side       TEXT NOT NULL,              -- buy | sell
    kind       TEXT NOT NULL,              -- limit | stop
    qty        INTEGER,                    -- null = all (sells)
    price      INTEGER NOT NULL,           -- cents
    reserved   INTEGER NOT NULL DEFAULT 0, -- cents set aside (buys)
    created_at INTEGER NOT NULL
  );
  CREATE INDEX orders_owner ON orders (guild_id, user_id);
  CREATE TABLE brokers (
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    active    INTEGER NOT NULL DEFAULT 0,
    name      TEXT,
    trait     TEXT,
    hired_at  INTEGER,
    paid_at   INTEGER,
    hires     INTEGER NOT NULL DEFAULT 0,
    rules     TEXT NOT NULL DEFAULT '{}',    -- { TICKER: { buyUntil, sellAt, stopAt } } in cents
    holdings  TEXT NOT NULL DEFAULT '{}',    -- { TICKER: { shares, cost, wipes } }
    profit    INTEGER NOT NULL DEFAULT 0,
    ticks     INTEGER NOT NULL DEFAULT 0,
    log       TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE shorts (
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    ticker    TEXT NOT NULL,
    shares    INTEGER NOT NULL,
    entry     INTEGER NOT NULL,            -- average price sold at, cents
    margin    INTEGER NOT NULL,            -- cents in escrow
    wipes     INTEGER NOT NULL DEFAULT 0,
    opened_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, ticker)
  );
  `,

  /* v12: the weekly lottery (one per server), and chat pay counters. */ `
  CREATE TABLE lottery (
    guild_id TEXT NOT NULL,
    draw     TEXT NOT NULL,                -- the Sunday it's drawn on, YYYY-MM-DD
    user_id  TEXT NOT NULL,
    tickets  INTEGER NOT NULL,
    PRIMARY KEY (guild_id, draw, user_id)
  );
  CREATE TABLE chat_pay (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    day      TEXT NOT NULL,
    paid     INTEGER NOT NULL DEFAULT 0,
    last_at  INTEGER NOT NULL DEFAULT 0,
    last_text TEXT,
    PRIMARY KEY (guild_id, user_id)
  );
  `,

  /* v13: player companies, their shares, takeover bids and merger proposals. A company's treasury is its
     own ledger account ('company:<TICKER>'). Companies are global; holdings are per server. */ `
  CREATE TABLE companies (
    ticker        TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    owner_id      TEXT NOT NULL,
    owner_name    TEXT,
    owner_guild   TEXT NOT NULL,
    status        TEXT NOT NULL,          -- pending | private | public | dead | rejected
    level         INTEGER NOT NULL DEFAULT 1,
    price         REAL NOT NULL DEFAULT 0,
    offering_left INTEGER NOT NULL DEFAULT 0,
    strikes       INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL,
    approved_at   INTEGER,
    ipo_at        INTEGER,
    died_at       INTEGER,
    last_upkeep   INTEGER,
    last_salary   INTEGER,
    history       TEXT NOT NULL DEFAULT '[]',
    note          TEXT
  );
  CREATE TABLE company_holdings (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    ticker   TEXT NOT NULL,
    shares   INTEGER NOT NULL CHECK (shares >= 0),
    PRIMARY KEY (guild_id, user_id, ticker)
  );
  CREATE TABLE takeovers (
    ticker       TEXT PRIMARY KEY,
    bidder_id    TEXT NOT NULL,
    bidder_guild TEXT NOT NULL,
    premium      INTEGER NOT NULL,       -- cents, held in the bidder's escrow
    ends_at      INTEGER NOT NULL
  );
  `,

  /* v14: heists' history. */ `
  CREATE TABLE heist_log (
    id       INTEGER PRIMARY KEY,
    guild_id TEXT NOT NULL,
    target   TEXT NOT NULL,
    crew     TEXT NOT NULL,                -- JSON [[userId, role, name], ...]
    outcome  TEXT NOT NULL,                -- clean | escaped | caught
    haul     INTEGER NOT NULL DEFAULT 0,
    at       INTEGER NOT NULL
  );
  `,

  /* v15: farming (per server, like balances). */ `
  CREATE TABLE farms (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    plots    INTEGER NOT NULL DEFAULT 3,
    remind   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE farm_plots (
    guild_id      TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    slot          INTEGER NOT NULL,
    crop          TEXT NOT NULL,
    planted_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    progress      REAL NOT NULL DEFAULT 0,     -- ms of growth done
    watered       INTEGER NOT NULL DEFAULT 0,  -- this stage
    stage_since   INTEGER NOT NULL,
    harvests_left INTEGER NOT NULL DEFAULT 1,
    wilted        INTEGER NOT NULL DEFAULT 0,
    crow_at       INTEGER,
    fert          INTEGER NOT NULL DEFAULT 0,
    dry_ms        INTEGER NOT NULL DEFAULT 0,
    ready_at      INTEGER,
    storm_seen    INTEGER NOT NULL DEFAULT 0,
    reminded      INTEGER NOT NULL DEFAULT 0,
    seed          INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, slot)
  );
  `,

  /* v16: Polygon Holidays: advent doors and Secret Santa (per server). */ `
  CREATE TABLE holiday_doors (
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    year      INTEGER NOT NULL,
    day       INTEGER NOT NULL,
    opened_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, year, day)
  );
  CREATE TABLE santa (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    year       INTEGER NOT NULL,
    target_id  TEXT,
    gift_cents INTEGER NOT NULL DEFAULT 0,
    gift_item  TEXT,
    note       TEXT,
    gifted_at  INTEGER,
    delivered  INTEGER NOT NULL DEFAULT 0,
    told       INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id, year)
  );
  `,

  /* v17: Connections pt. 2: the inbox, trade offers, and the Farmhand. */ `
  CREATE TABLE inbox (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id  TEXT NOT NULL,
    guild_id TEXT,
    title    TEXT NOT NULL,
    body     TEXT NOT NULL,
    created  INTEGER NOT NULL,
    read     INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX inbox_user ON inbox (user_id, id);
  CREATE TABLE trades (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    from_id     TEXT NOT NULL,
    to_id       TEXT NOT NULL,
    give_cents  INTEGER NOT NULL DEFAULT 0,
    give_item   TEXT,
    give_qty    INTEGER NOT NULL DEFAULT 0,
    want_cents  INTEGER NOT NULL DEFAULT 0,
    want_item   TEXT,
    want_qty    INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'open',
    created     INTEGER NOT NULL,
    expires     INTEGER NOT NULL
  );
  ALTER TABLE farms ADD COLUMN farmhand_until INTEGER;
  `,

  /* v18: Room to Grow: each server's 15 lots of real estate. */ `
  CREATE TABLE estates (
    guild_id      TEXT NOT NULL,
    lot           INTEGER NOT NULL,
    kind          TEXT NOT NULL,
    owner_id      TEXT,
    status        TEXT NOT NULL DEFAULT 'bank',
    condition     REAL NOT NULL DEFAULT 100,
    settled_at    INTEGER NOT NULL,
    bought_at     INTEGER,
    squatters     INTEGER NOT NULL DEFAULT 0,
    shield_until  INTEGER NOT NULL DEFAULT 0,
    storefront    TEXT,
    auction_until INTEGER,
    bidder_id     TEXT,
    bid_cents     INTEGER NOT NULL DEFAULT 0,
    bid_until     INTEGER,
    PRIMARY KEY (guild_id, lot)
  );
  CREATE INDEX estates_owner ON estates (guild_id, owner_id);
  `,

  /* v19: No Questions Asked: the Underground (Heat, contraband charges, smuggling) and hot loot. */ `
  CREATE TABLE underground (
    guild_id       TEXT NOT NULL,
    user_id        TEXT NOT NULL,
    heat           REAL NOT NULL DEFAULT 0,
    heat_at        INTEGER NOT NULL DEFAULT 0,
    locked_until   INTEGER NOT NULL DEFAULT 0,
    entered        TEXT,
    dice           INTEGER NOT NULL DEFAULT 0,
    fake_id        INTEGER NOT NULL DEFAULT 0,
    lockpick       INTEGER NOT NULL DEFAULT 0,
    smoke          INTEGER NOT NULL DEFAULT 0,
    raids          INTEGER NOT NULL DEFAULT 0,
    fenced         INTEGER NOT NULL DEFAULT 0,
    runs_ok        INTEGER NOT NULL DEFAULT 0,
    spent          INTEGER NOT NULL DEFAULT 0,
    crew_day       TEXT,
    snitch_day     TEXT,
    smuggle_stake  INTEGER NOT NULL DEFAULT 0,
    smuggle_until  INTEGER,
    smuggle_mult   REAL,
    smuggle_night  TEXT,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE hot_loot (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    kind          TEXT NOT NULL,
    value         INTEGER NOT NULL,
    got_at        INTEGER NOT NULL,
    launder_until INTEGER,
    launder_lot   INTEGER
  );
  CREATE INDEX hot_loot_owner ON hot_loot (guild_id, user_id);
  `,

  /* v20: the Farm Handiness Update: the Farmhand's seed shed, replanting, auto-selling and DMs. */ `
  ALTER TABLE farms ADD COLUMN hand_shed TEXT;
  ALTER TABLE farms ADD COLUMN hand_last TEXT;
  ALTER TABLE farms ADD COLUMN hand_log TEXT;
  ALTER TABLE farms ADD COLUMN hand_at INTEGER;
  ALTER TABLE farms ADD COLUMN hand_sell INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE farms ADD COLUMN hand_dm INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE farms ADD COLUMN hand_out INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE farms ADD COLUMN hand_dm_at INTEGER NOT NULL DEFAULT 0;
  `,

  /* v21: Oh My God, 2 in 1!: the empty 8×8 city map (the old 15 lots are kept as estates_old until the plow
     fix refunds them), freight trains, landmarks, the farmhand's fertilizer, VIP free spins. */ `
  ALTER TABLE estates RENAME TO estates_old;
  CREATE TABLE estates (
    guild_id      TEXT NOT NULL,
    lot           INTEGER NOT NULL,
    kind          TEXT NOT NULL,
    owner_id      TEXT,
    status        TEXT NOT NULL DEFAULT 'owned',
    level         INTEGER NOT NULL DEFAULT 1,
    condition     REAL NOT NULL DEFAULT 100,
    settled_at    INTEGER NOT NULL,
    built_at      INTEGER,
    build_until   INTEGER NOT NULL DEFAULT 0,
    spent         INTEGER NOT NULL DEFAULT 0,
    squatters     INTEGER NOT NULL DEFAULT 0,
    shield_until  INTEGER NOT NULL DEFAULT 0,
    storefront    TEXT,
    auction_until INTEGER,
    bidder_id     TEXT,
    bid_cents     INTEGER NOT NULL DEFAULT 0,
    bid_until     INTEGER,
    PRIMARY KEY (guild_id, lot)
  );
  CREATE INDEX estates_owner_v21 ON estates (guild_id, owner_id);
  CREATE TABLE freight (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    cents      INTEGER NOT NULL,
    robbed     INTEGER NOT NULL DEFAULT 0,
    crops      INTEGER NOT NULL DEFAULT 0,
    goods      INTEGER NOT NULL DEFAULT 0,
    left_at    INTEGER NOT NULL,
    arrives_at INTEGER NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX freight_guild ON freight (guild_id, done, arrives_at);
  CREATE TABLE landmarks (
    guild_id  TEXT NOT NULL,
    idx       INTEGER NOT NULL,
    funded    INTEGER NOT NULL DEFAULT 0,
    done_at   INTEGER,
    PRIMARY KEY (guild_id, idx)
  );
  CREATE TABLE landmark_donors (
    guild_id  TEXT NOT NULL,
    idx       INTEGER NOT NULL,
    user_id   TEXT NOT NULL,
    cents     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, idx, user_id)
  );
  ALTER TABLE farms ADD COLUMN hand_fert INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE casino ADD COLUMN free_day TEXT;
  ALTER TABLE casino ADD COLUMN free_used INTEGER NOT NULL DEFAULT 0;
  `,

  /* v22: Under New Management. Days each player was active (to run for mayor), candidates and votes per election
     week, the mayors, impeachment votes, public works, NPC workers, and City Hall's public record. */ `
  CREATE TABLE activity (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    day      TEXT NOT NULL,
    PRIMARY KEY (guild_id, user_id, day)
  );
  CREATE TABLE candidates (
    guild_id TEXT NOT NULL,
    week     TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    slogan   TEXT,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, week, user_id)
  );
  CREATE TABLE votes (
    guild_id     TEXT NOT NULL,
    week         TEXT NOT NULL,
    voter_id     TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    at           INTEGER NOT NULL,
    PRIMARY KEY (guild_id, week, voter_id)
  );
  CREATE TABLE mayors (
    guild_id     TEXT NOT NULL,
    week         TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    votes        INTEGER NOT NULL,
    total        INTEGER NOT NULL,
    starts_at    INTEGER NOT NULL,
    ends_at      INTEGER NOT NULL,
    impeached_at INTEGER,
    PRIMARY KEY (guild_id, week)
  );
  CREATE TABLE impeach_votes (
    guild_id TEXT NOT NULL,
    week     TEXT NOT NULL,
    voter_id TEXT NOT NULL,
    PRIMARY KEY (guild_id, week, voter_id)
  );
  CREATE TABLE city_works (
    id        INTEGER PRIMARY KEY,
    guild_id  TEXT NOT NULL,
    effect    TEXT NOT NULL,
    name      TEXT NOT NULL,
    size      REAL NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at   INTEGER NOT NULL,
    cost      INTEGER NOT NULL
  );
  CREATE INDEX city_works_guild ON city_works (guild_id, ends_at);
  CREATE TABLE city_log (
    id       INTEGER PRIMARY KEY,
    guild_id TEXT NOT NULL,
    at       INTEGER NOT NULL,
    actor_id TEXT,
    action   TEXT NOT NULL,
    detail   TEXT NOT NULL,
    cents    INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX city_log_guild ON city_log (guild_id, at);
  CREATE TABLE workers (
    id        INTEGER PRIMARY KEY,
    ticker    TEXT NOT NULL,
    name      TEXT NOT NULL,
    wage      INTEGER NOT NULL,
    mood      INTEGER NOT NULL DEFAULT 70,
    hired_at  INTEGER NOT NULL,
    paid_at   INTEGER NOT NULL,
    strike_until INTEGER NOT NULL DEFAULT 0,
    job       TEXT NOT NULL DEFAULT 'staff'
  );
  CREATE INDEX workers_ticker ON workers (ticker);
  `,

  /* v23: The Fishy Deep. The fish bag (one row per fish, with its weight), the Fishdex, server records, mounted
     trophies, and the Saturday tournament. */ `
  CREATE TABLE fish_bag (
    id        INTEGER PRIMARY KEY,
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    species   TEXT NOT NULL,
    lb        REAL NOT NULL,
    value     INTEGER NOT NULL,
    caught_at INTEGER NOT NULL
  );
  CREATE INDEX fish_bag_owner ON fish_bag (guild_id, user_id);
  CREATE TABLE fishdex (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    species  TEXT NOT NULL,
    caught   INTEGER NOT NULL DEFAULT 0,
    best_lb  REAL NOT NULL DEFAULT 0,
    first_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, species)
  );
  CREATE TABLE fish_records (
    guild_id TEXT NOT NULL,
    species  TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    lb       REAL NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, species)
  );
  CREATE TABLE fish_trophies (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    species  TEXT NOT NULL,
    lb       REAL NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE fish_tourney (
    guild_id TEXT NOT NULL,
    day      TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    species  TEXT,
    lb       REAL NOT NULL DEFAULT 0,
    at       INTEGER,
    PRIMARY KEY (guild_id, day, user_id)
  );
  `,

  /* v24: Main Street. Stock per server (with a price factor, sales since the last delivery and back-room stock),
     wishlists, loyalty with Marquez, and player stores in Corner Shops. */ `
  DROP TABLE shop_stock;
  CREATE TABLE shop_stock (
    guild_id TEXT NOT NULL,
    item     TEXT NOT NULL,
    stock    INTEGER NOT NULL,
    back     INTEGER NOT NULL DEFAULT 0,
    factor   REAL NOT NULL DEFAULT 1,
    sold     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, item)
  );
  CREATE TABLE shop_wish (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    item     TEXT NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, item)
  );
  CREATE TABLE shop_loyalty (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    spent    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE store_shelf (
    id        INTEGER PRIMARY KEY,
    guild_id  TEXT NOT NULL,
    owner_id  TEXT NOT NULL,
    lot       INTEGER NOT NULL,
    item      TEXT NOT NULL,
    qty       INTEGER NOT NULL,
    price     INTEGER NOT NULL,
    listed_at INTEGER NOT NULL
  );
  CREATE INDEX store_shelf_owner ON store_shelf (guild_id, owner_id);
  CREATE TABLE store_totals (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    sales    INTEGER NOT NULL DEFAULT 0,
    cents    INTEGER NOT NULL DEFAULT 0,
    emptied  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  `,

  /* v25: Site Care. The wiki's Featured page: one vote per player per week (across every server); the winner is
     featured the next week. */ `
  CREATE TABLE wiki_votes (
    week    TEXT NOT NULL,
    user_id TEXT NOT NULL,
    page    TEXT NOT NULL,
    at      INTEGER NOT NULL,
    PRIMARY KEY (week, user_id)
  );
  `,

  /* v26: Happy Birthday To Me! Each server's birthday cake (pieces per player, per party) and the time capsule
     (one line per player per server per year, opened at the next birthday). */ `
  CREATE TABLE birthday_cake (
    guild_id TEXT NOT NULL,
    party    TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    pieces   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, party, user_id)
  );
  CREATE TABLE birthday_capsule (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    year     INTEGER NOT NULL,
    text     TEXT NOT NULL,
    at       INTEGER NOT NULL,
    told     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id, year)
  );
  `,

  /* v27: the museum. Collector prices (one row per collectible per day, kept for the price history), when each
     player got each collectible (Mr. Glaz only buys ones held 7 days; what people already had counts as old),
     and every museum donation. */ `
  CREATE TABLE collector_prices (
    day    TEXT NOT NULL,
    item   TEXT NOT NULL,
    cents  INTEGER NOT NULL,
    copies INTEGER NOT NULL,
    PRIMARY KEY (day, item)
  );
  CREATE TABLE collectible_since (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    item     TEXT NOT NULL,
    since    INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, item)
  );
  INSERT OR IGNORE INTO collectible_since (guild_id, user_id, item, since)
    SELECT guild_id, user_id, item, 0 FROM inventory WHERE item LIKE 'col_%' AND qty > 0;
  CREATE TABLE museum_donations (
    id       INTEGER PRIMARY KEY,
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    item     TEXT NOT NULL,
    at       INTEGER NOT NULL
  );
  CREATE INDEX museum_guild ON museum_donations (guild_id, item);
  CREATE INDEX museum_user ON museum_donations (user_id, item);
  `,

  /* v28: company treasuries pay dividends. A house holding keeps what it has earned (div_owed, Polygons) until it's
     collected from that company's treasury; player companies get a dividend rate their CEO sets (a day, as a share of
     the price: 0.02 = 2%), a dividend index like the house companies', and owed dividends per holding. */ `
  ALTER TABLE holdings ADD COLUMN div_owed REAL NOT NULL DEFAULT 0;
  ALTER TABLE companies ADD COLUMN div_rate REAL NOT NULL DEFAULT 0;
  ALTER TABLE companies ADD COLUMN div_index REAL NOT NULL DEFAULT 0;
  ALTER TABLE company_holdings ADD COLUMN div_index REAL NOT NULL DEFAULT 0;
  ALTER TABLE company_holdings ADD COLUMN div_owed REAL NOT NULL DEFAULT 0;
  `,

  /* v29: player company news (their Exchange pages show it like a house company's): founding, IPO, level-ups, CEO
     investments and salaries, missed upkeep, dividends, sales, takeovers, mergers and closing. */ `
  CREATE TABLE company_news (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT NOT NULL, at INTEGER NOT NULL,
    kind TEXT NOT NULL, headline TEXT NOT NULL, move REAL
  );
  CREATE INDEX company_news_ticker ON company_news (ticker, id);
  `,

  /* v30: an owner's own words and color for their company's Exchange page. */ `
  ALTER TABLE companies ADD COLUMN blurb TEXT;
  ALTER TABLE companies ADD COLUMN color TEXT;
  `,

  /* v31: the kind of shifts a player company's staff work (An Update Sized Update). */ `
  ALTER TABLE companies ADD COLUMN flavor TEXT;
  `,

  /* v32: careers grow up (An Update Sized Update): shift streaks, promotion interviews, Employee of the Week, gift notes. */ `
  ALTER TABLE players ADD COLUMN shift_day TEXT;
  ALTER TABLE players ADD COLUMN shift_streak INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE careers ADD COLUMN interview INTEGER NOT NULL DEFAULT 0;   -- 1: earned an interview for the next rank; 2: failed one, retry after a shift
  CREATE TABLE work_week (guild_id TEXT NOT NULL, week TEXT NOT NULL, ticker TEXT NOT NULL, user_id TEXT NOT NULL, shifts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, week, ticker, user_id));
  CREATE TABLE eotw (guild_id TEXT NOT NULL, week TEXT NOT NULL, ticker TEXT NOT NULL, user_id TEXT NOT NULL, shifts INTEGER NOT NULL, paid INTEGER NOT NULL,
    PRIMARY KEY (guild_id, week, ticker));
  `,

  /* v33: errands, contracts, city bonds, the RCX index fund, crews, leases (An Update Sized Update). */ `
  CREATE TABLE errands (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, day TEXT NOT NULL, list TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}', done INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id, day));
  CREATE TABLE errand_streaks (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, last_day TEXT, streak INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, user_id));
  CREATE TABLE contracts (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, ticker TEXT NOT NULL, good TEXT NOT NULL, qty INTEGER NOT NULL, filled INTEGER NOT NULL DEFAULT 0,
    price INTEGER NOT NULL, created_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open');
  CREATE INDEX contracts_open ON contracts (guild_id, status);
  CREATE TABLE bonds (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, issued_by TEXT NOT NULL, units INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0, rate_bp INTEGER NOT NULL,
    created_at INTEGER NOT NULL, sale_until INTEGER NOT NULL, matures_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'selling', purpose TEXT);
  CREATE TABLE bond_holdings (bond_id INTEGER NOT NULL, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, units INTEGER NOT NULL, PRIMARY KEY (bond_id, user_id));
  CREATE TABLE rcx (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, units INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, user_id));
  CREATE TABLE crews (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, name TEXT NOT NULL, leader_id TEXT NOT NULL, created_at INTEGER NOT NULL, jobs INTEGER NOT NULL DEFAULT 0, won INTEGER NOT NULL DEFAULT 0);
  CREATE UNIQUE INDEX crews_name ON crews (guild_id, name COLLATE NOCASE);
  CREATE TABLE crew_members (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, crew_id INTEGER NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
  CREATE TABLE crew_invites (crew_id INTEGER NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (crew_id, user_id));
  CREATE TABLE leases (guild_id TEXT NOT NULL, lot INTEGER NOT NULL, owner_id TEXT NOT NULL, price INTEGER NOT NULL, tenant_id TEXT, until INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, lot));
  CREATE TABLE item_gifts (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, user_id, day));
  `,

  /* v34: Casino Night: poker tables and their seats (the chips sit in escrow), and the weekend tournament. */ `
  CREATE TABLE poker_tables (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, channel_id TEXT, host_id TEXT NOT NULL, buy_in INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE poker_seats (table_id TEXT NOT NULL, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, chips INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (table_id, user_id));
  CREATE TABLE tourney (guild_id TEXT NOT NULL, week TEXT NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL, wagered INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, week, user_id));
  `,

  /* v35: crews' turf: who holds each district of the city map, and turf wars. */ `
  CREATE TABLE turf (guild_id TEXT NOT NULL, district TEXT NOT NULL, crew_id INTEGER NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (guild_id, district));
  CREATE TABLE turf_wars (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, district TEXT NOT NULL, attacker INTEGER NOT NULL, defender INTEGER NOT NULL,
    started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, a_pts INTEGER NOT NULL DEFAULT 0, d_pts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0);
  `,

  /* v36: pets (Loose Ends): one per player per server. full and mood are as of at; they fall over time. */ `
  CREATE TABLE pets (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
    full REAL NOT NULL DEFAULT 100, mood REAL NOT NULL DEFAULT 100, at INTEGER NOT NULL, petted_at INTEGER NOT NULL DEFAULT 0, played_at INTEGER NOT NULL DEFAULT 0,
    adopted_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
    `,

  /* v37: Read the Room: the first week's Tour, last seen (for the Catch-Up), Out of Office days and the times away. */ `
  CREATE TABLE room (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, seen_at INTEGER NOT NULL DEFAULT 0, tour TEXT NOT NULL DEFAULT '{}', tour_owed INTEGER NOT NULL DEFAULT 0,
    tour_done INTEGER NOT NULL DEFAULT 0, tour_hidden INTEGER NOT NULL DEFAULT 0, tour_nudged TEXT, away_banked INTEGER NOT NULL DEFAULT 0, away_counted INTEGER NOT NULL DEFAULT 0,
    away_last INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, user_id));
  CREATE TABLE away (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, from_at INTEGER NOT NULL, until_at INTEGER NOT NULL, ended_at INTEGER);
  CREATE INDEX away_who ON away (guild_id, user_id);
  INSERT OR IGNORE INTO meta (key, value) VALUES ('room.since', CAST(CAST(strftime('%s', 'now') AS INTEGER) * 1000 AS TEXT));
  `
];
