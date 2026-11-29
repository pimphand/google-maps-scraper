import { readFileSync } from "node:fs";
import pg, { type PoolClient } from "pg";
import { defaultProgress } from "./store.js";
import type { PlaceRecord, ProgressState } from "./types.js";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (databaseUrl && (!URL.canParse(databaseUrl) || !/^postgres(?:ql)?:\/\//i.test(databaseUrl))) {
  throw new Error("DATABASE_URL harus berupa URL PostgreSQL yang valid.");
}
const port = Number(process.env.PGPORT ?? 5433);
if (!databaseUrl && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  throw new Error("PGPORT harus berupa angka antara 1 dan 65535.");
}

export const db = new pg.Pool({
  ...(databaseUrl ? { connectionString: databaseUrl } : {
    host: process.env.PGHOST || "127.0.0.1",
    port,
    database: process.env.PGDATABASE || "gmap",
    user: process.env.PGUSER || "sammy",
  }),
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000,
});

export async function migrate() {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(451012, 1)");
    await client.query(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function transaction<T>(owner: string, work: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE gmap_app_data");
    await client.query("SELECT set_config('gmap.owner_id', $1, true)", [owner]);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function postgresStore(owner: string, country: string, category: string) {
  const scope = [owner, country, category];

  return {
    async loadPlaces() {
      return transaction(owner, async (client) => {
        const { rows } = await client.query<{ record: PlaceRecord }>(
          "SELECT record FROM gmap_app.gmap_places WHERE owner_id=$1 AND ($2='' OR country=$2) AND category=$3 ORDER BY country, place_id",
          scope,
        );
        return rows.map(({ record }) => record);
      });
    },
    async listPlaces(after: string) {
      return transaction(owner, async (client) => {
        const { rows } = await client.query<{ record: PlaceRecord }>(
          "SELECT record FROM gmap_app.gmap_places WHERE owner_id=$1 AND country=$2 AND category=$3 AND place_id>$4 ORDER BY place_id LIMIT 51",
          [...scope, after],
        );
        const items = rows.slice(0, 50).map(({ record }) => record);
        return { items, next: rows.length > 50 ? items.at(-1)?.place_id : null };
      });
    },
    async writePlaces(places: PlaceRecord[], replace = false) {
      if (!places.length) return;
      const conflict = replace ? "DO UPDATE SET record=EXCLUDED.record" : "DO NOTHING";
      await transaction(owner, (client) => client.query(
        `INSERT INTO gmap_app.gmap_places (owner_id, country, category, place_id, record)
         SELECT $1, $2, $3, item->>'place_id', item
         FROM jsonb_array_elements($4::jsonb) AS item
         ON CONFLICT (owner_id, country, category, place_id) ${conflict}`,
        [...scope, JSON.stringify(places)],
      ));
    },
    async loadProgress() {
      return transaction(owner, async (client) => {
        const { rows } = await client.query<{ record: ProgressState }>(
          "SELECT record FROM gmap_app.progress WHERE owner_id=$1 AND country=$2 AND category=$3", scope,
        );
        return rows[0]?.record ?? defaultProgress(country, category);
      });
    },
    async saveProgress(progress: ProgressState, replace = true) {
      const conflict = replace ? "DO UPDATE SET record=EXCLUDED.record" : "DO NOTHING";
      await transaction(owner, (client) => client.query(
        `INSERT INTO gmap_app.progress (owner_id, country, category, record) VALUES ($1, $2, $3, $4)
         ON CONFLICT (owner_id, country, category) ${conflict}`,
        [...scope, { ...progress, category, updatedAt: new Date().toISOString() }],
      ));
    },
  };
}


export async function searchPlaces(owner: string, filters: {
  country: string; category: string; query: string; contact: string; missingPhone: boolean; website: string; page: number;
}) {
  return transaction(owner, async (client) => {
    const { rows } = await client.query<{ record: PlaceRecord; country: string; category: string; scope: string }>(
      `SELECT record, actual_country AS country, category, country AS scope FROM (
         SELECT record, country, category, place_id,
                coalesce(nullif(lower(record->>'country'), ''), country) AS actual_country
         FROM gmap_app.gmap_places WHERE owner_id=$1
       ) AS places
       WHERE ($2='' OR actual_country=$2) AND ($3='' OR category=$3)
         AND ($4='' OR strpos(lower(concat_ws(' ', record->>'name', record->>'address', record->>'city',
              record->>'email', record->>'emails', record->>'phone', record->>'website', record->>'state')), lower($4)) > 0)
         AND CASE $5
           WHEN 'email' THEN btrim(coalesce(record->>'email', '')) <> '' OR coalesce(record->>'emails', '[]') <> '[]'
           WHEN 'phone' THEN btrim(coalesce(record->>'phone', '')) <> ''
           WHEN 'none' THEN btrim(coalesce(record->>'email', '')) = '' AND btrim(coalesce(record->>'phone', '')) = ''
           ELSE true
         END
         AND (NOT $7::boolean OR btrim(coalesce(record->>'phone', '')) = '')
         AND CASE $8
           WHEN 'yes' THEN btrim(coalesce(record->>'website', '')) <> ''
           WHEN 'no' THEN btrim(coalesce(record->>'website', '')) = ''
           ELSE true
         END
       ORDER BY places.country, category, place_id
       LIMIT 26 OFFSET (($6::bigint - 1) * 25)`,
      [owner, filters.country, filters.category, filters.query, filters.contact, filters.page, filters.missingPhone, filters.website],
    );
    return { items: rows.slice(0, 25), hasNext: rows.length > 25 };
  });
}

export async function withJobStorage<T>(
  country: string,
  category: string,
  work: (storage: ReturnType<typeof postgresStore>, owner: string) => Promise<T>,
) {
  let owner: string = process.env.GMAP_OWNER_ID ?? "";
  if (!owner) {
    const email = (process.env.GMAP_CLI_EMAIL || "admin@gmap.local").trim().toLowerCase();
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM gmap_app.users WHERE email=$1 AND role='admin'", [email],
    );
    if (!rows.length) throw new Error("Akun admin CLI belum tersedia. Buat admin atau atur GMAP_CLI_EMAIL.");
    owner = rows[0].id;
  }

  const client = await db.connect();
  let locked = false;
  try {
    const { rows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 670139)) AS locked", [owner],
    );
    locked = rows[0].locked;
    if (!locked) throw new Error("Proses lain masih berjalan untuk akun ini.");
    return await work(postgresStore(owner, country, category), owner);
  } finally {
    try {
      if (locked) await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 670139))", [owner]);
    } catch (error) {
      client.release(true);
      throw error;
    }
    client.release();
  }
}

export async function listUserCategories(owner: string) {
  return transaction(owner, async (client) => {
    const { rows } = await client.query<{ slug: string; label: string }>(
      `SELECT slug, label FROM gmap_app.user_categories WHERE owner_id=$1
       UNION ALL
       SELECT DISTINCT p.category, p.category FROM gmap_app.gmap_places p
       WHERE p.owner_id=$1 AND NOT EXISTS (
         SELECT 1 FROM gmap_app.user_categories c WHERE c.owner_id=$1 AND c.slug=p.category
       ) ORDER BY label`, [owner],
    );
    return rows;
  });
}

export async function saveUserCategory(owner: string, slug: string, label: string) {
  await transaction(owner, (client) => client.query(
    "INSERT INTO gmap_app.user_categories (owner_id,slug,label) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
    [owner, slug, label],
  ));
}

export async function categoryCountries(owner: string, category: string) {
  return transaction(owner, async (client) => {
    const { rows } = await client.query<{ country: string }>(
      "SELECT DISTINCT country FROM gmap_app.gmap_places WHERE owner_id=$1 AND category=$2 ORDER BY country",
      [owner, category],
    );
    return rows.map((row) => row.country);
  });
}
