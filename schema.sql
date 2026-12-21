-- EvoRace Bet — Referencia de Esquema Relacional PostgreSQL
-- Nota: En este entorno AI Studio, la persistencia activa en la nube usa Firebase Firestore
-- configurado mediante firebase-blueprint.json y firestore.rules.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid VARCHAR(128) NOT NULL UNIQUE,
  display_name VARCHAR(64) NOT NULL,
  email VARCHAR(256),
  photo_url VARCHAR(512),
  credits INTEGER NOT NULL DEFAULT 1000 CHECK (credits >= 0),
  matches_played INTEGER NOT NULL DEFAULT 0,
  bets_won INTEGER NOT NULL DEFAULT 0,
  net_profit INTEGER NOT NULL DEFAULT 0,
  last_daily_bonus_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_net_profit ON users (net_profit DESC);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  match_uuid VARCHAR(128) NOT NULL UNIQUE,
  room_code VARCHAR(16) NOT NULL,
  track_key VARCHAR(32) NOT NULL CHECK (track_key IN ('oval', 's_curves', 'urban', 'procedural')),
  track_seed INTEGER NOT NULL,
  weather VARCHAR(16) NOT NULL CHECK (weather IN ('dry', 'wet')),
  winner_car_index SMALLINT NOT NULL CHECK (winner_car_index BETWEEN 0 AND 9),
  winner_car_name VARCHAR(64) NOT NULL,
  generation_reached INTEGER NOT NULL CHECK (generation_reached >= 1),
  finish_time_ms INTEGER NOT NULL CHECK (finish_time_ms > 0),
  total_pool INTEGER NOT NULL DEFAULT 0,
  jackpot_rollover_in INTEGER NOT NULL DEFAULT 0,
  jackpot_rollover_out INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_created_at ON matches (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_matches_room_code ON matches (room_code);

CREATE TABLE IF NOT EXISTS bets (
  id SERIAL PRIMARY KEY,
  bet_uuid VARCHAR(128) NOT NULL UNIQUE,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  car_index SMALLINT NOT NULL CHECK (car_index BETWEEN 0 AND 9),
  car_name VARCHAR(64) NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payout INTEGER NOT NULL DEFAULT 0 CHECK (payout >= 0),
  status VARCHAR(16) NOT NULL CHECK (status IN ('won', 'lost', 'rolled_over')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bets_user_created ON bets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bets_match_id ON bets (match_id);

CREATE TABLE IF NOT EXISTS track_records (
  id SERIAL PRIMARY KEY,
  track_key VARCHAR(32) NOT NULL CHECK (track_key IN ('oval', 's_curves', 'urban', 'procedural')),
  weather VARCHAR(16) NOT NULL CHECK (weather IN ('dry', 'wet')),
  best_time_ms INTEGER NOT NULL CHECK (best_time_ms > 0),
  best_generation INTEGER NOT NULL CHECK (best_generation >= 1),
  best_car_name VARCHAR(64) NOT NULL,
  match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (track_key, weather)
);
