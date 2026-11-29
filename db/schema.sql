CREATE SCHEMA IF NOT EXISTS gmap_app;

-- PostgreSQL preserves existing rows, foreign keys, and view references on rename.
DO $$
BEGIN
  IF to_regclass('gmap_app.users') IS NULL THEN
    ALTER TABLE IF EXISTS gmap_app.accounts RENAME TO users;
  END IF;
  IF to_regclass('gmap_app.gmap_places') IS NULL THEN
    ALTER TABLE IF EXISTS gmap_app.places RENAME TO gmap_places;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS gmap_app.users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gmap_app.sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES gmap_app.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expiry ON gmap_app.sessions (expires_at);

CREATE TABLE IF NOT EXISTS gmap_app.gmap_places (
  owner_id uuid NOT NULL REFERENCES gmap_app.users(id) ON DELETE CASCADE,
  country text NOT NULL,
  category text NOT NULL,
  place_id text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (owner_id, country, category, place_id)
);

CREATE TABLE IF NOT EXISTS gmap_app.progress (
  owner_id uuid NOT NULL REFERENCES gmap_app.users(id) ON DELETE CASCADE,
  country text NOT NULL,
  category text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (owner_id, country, category)
);

ALTER TABLE gmap_app.gmap_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE gmap_app.gmap_places FORCE ROW LEVEL SECURITY;
ALTER TABLE gmap_app.progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE gmap_app.progress FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS isolate_owner ON gmap_app.gmap_places;
CREATE POLICY isolate_owner ON gmap_app.gmap_places
  USING (owner_id::text = current_setting('gmap.owner_id', true));

DROP POLICY IF EXISTS isolate_owner ON gmap_app.progress;
CREATE POLICY isolate_owner ON gmap_app.progress
  USING (owner_id::text = current_setting('gmap.owner_id', true));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gmap_app_data') THEN
    CREATE ROLE gmap_app_data NOLOGIN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'gmap_app_data'
      AND (rolsuper OR rolbypassrls OR rolcanlogin)
  ) THEN
    RAISE EXCEPTION 'gmap_app_data must be a restricted NOLOGIN role';
  END IF;
END
$$;

GRANT gmap_app_data TO CURRENT_USER;
GRANT USAGE ON SCHEMA gmap_app TO gmap_app_data;
GRANT SELECT, INSERT, UPDATE ON gmap_app.gmap_places, gmap_app.progress TO gmap_app_data;

-- Keep in-flight workers and dashboard processes on the same rows during rollout.
CREATE OR REPLACE VIEW gmap_app.accounts WITH (security_invoker = true) AS
SELECT id, email, password_hash, role, created_at FROM gmap_app.users;
CREATE OR REPLACE VIEW gmap_app.places WITH (security_invoker = true) AS
SELECT owner_id, country, category, place_id, record FROM gmap_app.gmap_places;
REVOKE ALL ON gmap_app.accounts, gmap_app.places FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON gmap_app.places TO gmap_app_data;

-- Database browsers commonly open the public schema first.
CREATE OR REPLACE VIEW public.gmap_places WITH (security_invoker = true) AS
SELECT p.owner_id, coalesce(nullif(lower(p.record->>'country'), ''), p.country) AS country, p.category, p.place_id,
       p.record->>'name' AS name, p.record->>'address' AS address,
       p.record->>'city' AS city, p.record->>'state' AS state,
       p.record->>'website' AS website, p.record->>'phone' AS phone,
       p.record->>'email' AS email, p.record->'emails' AS emails,
       p.record->>'maps_url' AS maps_url, p.record->>'tile_id' AS tile_id,
       p.record->>'scraped_at' AS scraped_at, p.record->>'enriched_at' AS enriched_at
FROM gmap_app.gmap_places AS p;

CREATE OR REPLACE VIEW public.gmap_progress WITH (security_invoker = true) AS
SELECT p.owner_id, p.country, p.category,
       p.record->'completedTiles' AS completed_tiles,
       p.record->>'placeCount' AS place_count,
       p.record->>'pausedForCaptcha' AS paused_for_captcha,
       p.record->>'pausedTileId' AS paused_tile_id,
       p.record->>'lastError' AS last_error,
       p.record->>'updatedAt' AS updated_at
FROM gmap_app.progress AS p;

REVOKE ALL ON public.gmap_places, public.gmap_progress FROM PUBLIC;

CREATE TABLE IF NOT EXISTS gmap_app.user_categories (
  owner_id uuid NOT NULL REFERENCES gmap_app.users(id) ON DELETE CASCADE,
  slug text NOT NULL,
  label text NOT NULL,
  PRIMARY KEY (owner_id, slug)
);

ALTER TABLE gmap_app.user_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE gmap_app.user_categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolate_owner ON gmap_app.user_categories;
CREATE POLICY isolate_owner ON gmap_app.user_categories
  USING (owner_id::text = current_setting('gmap.owner_id', true));
GRANT SELECT, INSERT ON gmap_app.user_categories TO gmap_app_data;
