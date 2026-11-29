#!/usr/bin/env node
import { createHash } from "node:crypto";
import { parseMapsSearchUrl } from "./maps_search_url.js";
import {
  listCategorySlugs,
  listEnabledCategorySlugs,
} from "./categories.js";
import {
  DEFAULT_CATEGORY,
  DEFAULT_ENRICH_CONCURRENCY,
  DEFAULT_ENRICH_TIMEOUT_MS,
  DEFAULT_MAX_PER_TILE,
  DEFAULT_MAX_PLACES,
  allStateCodes,
  defaultPilotStates,
  getDefaultCategory,
  getDefaultCountry,
  loadCategory,
  loadCountry,
} from "./config.js";
import { categoryCountries, db, listUserCategories, postgresStore, withJobStorage } from "./db.js";
import { runEnrich } from "./enrich.js";
import { runScrape } from "./maps.js";
import {
  categoryConfigSnippet,
  listMapsCategories,
  listMapsCategoryGroups,
  loadMapsCategoryCatalog,
  searchMapsCategories,
} from "./maps_categories.js";
import { placesCsv } from "./store.js";
import type { EnrichOptions, ScrapeOptions } from "./types.js";

function usage(): never {
  const enabled = listEnabledCategorySlugs();
  const defaultCat = (() => {
    try {
      return getDefaultCategory();
    } catch {
      return DEFAULT_CATEGORY;
    }
  })();

  console.log(`
google-maps-scraper — multi-category Google Maps harvest

Usage:
  npm run scrape -- [options]
  npm run enrich -- [options]
  npm run export -- [options]
  npm run categories -- [options]

Commands:
  scrape       Discover places on Google Maps (Playwright)
  enrich       Fetch websites and extract emails/phones
  export       Write all PostgreSQL results for a country and category to stdout as CSV
  categories   Search the full Google Maps place-type catalog

Scrape options:
  --country <code>     Country config (default: ${getDefaultCountry()})
  --category <slug>    Category slug (default: ${defaultCat})
                       Known: ${listCategorySlugs().join(", ") || "(see config/scraper.json)"}
                       Enabled: ${enabled.join(", ") || "(none)"}
  --states <list>      Comma-separated state/region codes, or "all" (default pilot depends on country)
  --maps-url <url>     Use a Google Maps search link instead of preset regions
  --max-places <n>     Global place cap (default: ${DEFAULT_MAX_PLACES})
  --max-per-tile <n>   Per-tile result cap (default: ${DEFAULT_MAX_PER_TILE})
  --headed             Show browser (debug / CAPTCHA resolve)
  --dry-run            Scrape first tile, 5 places, log only (no JSONL write)

Enrich / export options:
  --country <code>
  --category <slug>
  --concurrency <n>    Parallel fetches (default: ${DEFAULT_ENRICH_CONCURRENCY})
  --timeout <ms>       Per-request timeout (default: ${DEFAULT_ENRICH_TIMEOUT_MS})

Categories catalog options:
  --search <text>      Substring search (id, label, group, suggested queries)
  --group <name>       Filter by group (e.g. Services, "Food and Drink")
  --table <A|B>        Filter Places API table (A = primary/searchable types)
  --limit <n>          Max results (default: 50)
  --json               Print raw JSON instead of a table
  --snippet            Print a ready-to-paste scraper.json category object per hit

Config: config/scraper.json
  Pipeline (enabled categories): ${enabled.join(" → ") || "(none — enable in config)"}
  Full Maps catalog: config/google_maps_categories.json

Storage: PostgreSQL per account. Terminal commands use the admin selected by GMAP_CLI_EMAIL.
`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const args = [...argv];
  const command = args.shift();
  if (!command || command === "-h" || command === "--help") usage();

  const flags = new Map<string, string | boolean>();
  while (args.length) {
    const a = args.shift()!;
    if (a === "-h" || a === "--help") usage();
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[0];
      if (!next || next.startsWith("--")) {
        flags.set(key, true);
      } else {
        flags.set(key, args.shift()!);
      }
    }
  }
  return { command, flags };
}

function flagStr(flags: Map<string, string | boolean>, key: string, fallback: string): string {
  const v = flags.get(key);
  if (v === undefined || typeof v === "boolean") return fallback;
  return v;
}

function flagNum(flags: Map<string, string | boolean>, key: string, fallback: number): number {
  const v = flags.get(key);
  if (v === undefined || typeof v === "boolean") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid --${key}: ${v}`);
  return n;
}

function flagBool(flags: Map<string, string | boolean>, key: string): boolean {
  return flags.get(key) === true;
}

function resolveStates(flags: Map<string, string | boolean>, country: string): string[] {
  const statesRaw = flagStr(flags, "states", defaultPilotStates(country).join(","));
  if (statesRaw.trim().toLowerCase() === "all") {
    return allStateCodes(country);
  }
  return statesRaw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

async function jobCategory(slug: string) {
  const owner = process.env.GMAP_OWNER_ID;
  if (owner) {
    const category = (await listUserCategories(owner)).find((item) => item.slug === slug);
    if (category) return { ...category, queries: [category.label] };
  }
  return loadCategory(slug);
}

async function cmdScrape(flags: Map<string, string | boolean>): Promise<void> {
  const country = flagStr(flags, "country", getDefaultCountry()).toLowerCase();
  const category = await jobCategory(flagStr(flags, "category", getDefaultCategory()));
  const mapsUrl = flags.has("maps-url") ? parseMapsSearchUrl(flags.get("maps-url")) : undefined;

  const config = loadCountry(country === "xx" && mapsUrl ? getDefaultCountry() : country);
  const states = mapsUrl ? [] : resolveStates(flags, country);
  let tiles = config.tiles.filter((t) => states.includes(t.code));
  if (mapsUrl) {
    const key = createHash("sha256").update(mapsUrl.url).digest("hex");
    tiles = [{
      ...config.tiles[0], id: `url-${key}`, code: "", name: mapsUrl.query,
      queryLocation: "", searchUrl: mapsUrl.url,
    }];
  }
  if (!tiles.length) {
    throw new Error(
      `No tiles for states [${states.join(", ")}] in country ${country}. ` +
        `Available codes: ${[...new Set(config.tiles.map((t) => t.code))].join(", ")}`,
    );
  }

  const dryRun = flagBool(flags, "dry-run");
  if (dryRun) {
    tiles = tiles.slice(0, 1);
    console.log(`[cli] Dry-run: first tile only (${tiles[0].id}), 5 places, no writes`);
  }

  const opts: ScrapeOptions = {
    country,
    categorySlug: category.slug,
    searchQueries: mapsUrl ? [mapsUrl.query] : category.queries,
    categoryLabel: category.label,
    states,
    maxPlaces: flagNum(flags, "max-places", DEFAULT_MAX_PLACES),
    maxPerTile: flagNum(flags, "max-per-tile", DEFAULT_MAX_PER_TILE),
    headed: flagBool(flags, "headed"),
    dryRun,
  };

  console.log(
    `[cli] scrape country=${country} category=${category.slug} ` +
      `queries=[${opts.searchQueries.join(" | ")}] ` +
      (mapsUrl ? `url=${mapsUrl.url} ` : `states=${states.length === allStateCodes(country).length ? "all" : states.join(",")} `) +
      `tiles=${tiles.length} maxPlaces=${opts.maxPlaces}`,
  );

  const result = await withJobStorage(country, category.slug, (storage) => runScrape(tiles, opts, storage));
  console.log(
    `[cli] scrape finished: places=${result.placeCount} tilesDone=${result.tilesDone}` +
      (result.captcha ? " CAPTCHA_PAUSED=true" : ""),
  );
  if (result.captcha) process.exitCode = 2;
}

async function cmdEnrich(flags: Map<string, string | boolean>): Promise<void> {
  const country = flagStr(flags, "country", getDefaultCountry()).toLowerCase();
  const category = await jobCategory(flagStr(flags, "category", getDefaultCategory()));

  const opts: EnrichOptions = {
    country,
    categorySlug: category.slug,
    concurrency: flagNum(flags, "concurrency", DEFAULT_ENRICH_CONCURRENCY),
    timeoutMs: flagNum(flags, "timeout", DEFAULT_ENRICH_TIMEOUT_MS),
  };
  await withJobStorage(country, category.slug, async (storage, owner) => {
    if (!flagBool(flags, "all-countries") || !process.env.GMAP_OWNER_ID) {
      await runEnrich(opts, storage);
      return;
    }
    for (const code of await categoryCountries(owner, category.slug)) {
      await runEnrich({ ...opts, country: code }, postgresStore(owner, code, category.slug));
    }
  });
}

async function cmdExport(flags: Map<string, string | boolean>): Promise<void> {
  const country = flagStr(flags, "country", getDefaultCountry()).toLowerCase();
  const category = loadCategory(flagStr(flags, "category", getDefaultCategory()));
  loadCountry(country);
  await withJobStorage(country, category.slug, async (store) => {
    const places = await store.loadPlaces();
    if (!places.length) throw new Error(`No places to export for ${country}/${category.slug}`);
    process.stdout.write(placesCsv(places));
  });
}

function cmdCategories(flags: Map<string, string | boolean>): void {
  const catalog = loadMapsCategoryCatalog();
  const search = flagStr(flags, "search", "");
  const group = flagStr(flags, "group", "");
  const table = flagStr(flags, "table", "");
  const limit = flagNum(flags, "limit", 50);
  const asJson = flagBool(flags, "json");
  const snippet = flagBool(flags, "snippet");

  if (!search && !group && !table && !asJson && !snippet) {
    console.log(
      `Google Maps place types: ${catalog.count} categories in ${catalog.groups.length} groups`,
    );
    console.log(`Source: ${catalog.sourceUrl}`);
    console.log(`Updated: ${catalog.updated}`);
    console.log("");
    console.log("Groups:");
    for (const g of listMapsCategoryGroups()) {
      const n = listMapsCategories({ group: g }).length;
      console.log(`  ${g} (${n})`);
    }
    console.log("");
    console.log("Examples:");
    console.log('  npm run categories -- --search "marketing"');
    console.log('  npm run categories -- --group Services --limit 20');
    console.log('  npm run categories -- --search dentist --snippet');
    return;
  }

  let hits = search
    ? searchMapsCategories(search, limit)
    : listMapsCategories({
        group: group || undefined,
        table: table || undefined,
      }).slice(0, limit);

  if (search && (group || table)) {
    hits = hits.filter((c) => {
      if (group) {
        const g = group.toLowerCase();
        if (
          c.group.toLowerCase() !== g &&
          !c.group.toLowerCase().includes(g)
        ) {
          return false;
        }
      }
      if (table && String(c.table).toUpperCase() !== table.toUpperCase()) {
        return false;
      }
      return true;
    });
  }

  if (asJson) {
    console.log(JSON.stringify(hits, null, 2));
    return;
  }

  if (!hits.length) {
    console.log(`[categories] No matches for search="${search}" group="${group}"`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `[categories] ${hits.length} result(s)` +
      (search ? ` for "${search}"` : "") +
      (group ? ` group="${group}"` : "") +
      (table ? ` table=${table}` : ""),
  );
  console.log("");

  for (const cat of hits) {
    if (snippet) {
      console.log(`# ${cat.id} — ${cat.group}`);
      console.log(categoryConfigSnippet(cat));
      console.log("");
      continue;
    }
    console.log(
      `${cat.slug.padEnd(36)} ${cat.label.padEnd(40)} [${cat.group}]`,
    );
    console.log(`  queries: ${cat.suggestedQueries.join(" | ")}`);
  }
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case "scrape":
      await cmdScrape(flags);
      break;
    case "enrich":
      await cmdEnrich(flags);
      break;
    case "export":
      await cmdExport(flags);
      break;
    case "categories":
      cmdCategories(flags);
      break;
    default:
      console.error(`Unknown command: ${command}`);
      usage();
  }
}

main().finally(() => db.end()).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
