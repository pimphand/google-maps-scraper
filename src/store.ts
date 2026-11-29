import { existsSync, readFileSync } from "node:fs";
import { placesPath, progressPath } from "./config.js";
import type { PlaceRecord, ProgressState } from "./types.js";

export function loadPlaces(country: string, categorySlug: string): PlaceRecord[] {
  const path = placesPath(country, categorySlug);
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const places: PlaceRecord[] = [];
  for (const line of lines) {
    try {
      places.push(JSON.parse(line) as PlaceRecord);
    } catch {
      console.warn(`[store] Skipping malformed JSONL line`);
    }
  }
  return places;
}

export function defaultProgress(country: string, categorySlug: string): ProgressState {
  return {
    country: country.toLowerCase(),
    category: categorySlug,
    completedTiles: [],
    placeCount: 0,
    updatedAt: new Date().toISOString(),
    lastError: null,
    pausedForCaptcha: false,
    pausedTileId: null,
  };
}

export function loadProgress(country: string, categorySlug: string): ProgressState {
  const path = progressPath(country, categorySlug);
  if (!existsSync(path)) return defaultProgress(country, categorySlug);
  try {
    const p = JSON.parse(readFileSync(path, "utf8")) as ProgressState;
    if (!p.category) p.category = categorySlug;
    return p;
  } catch {
    return defaultProgress(country, categorySlug);
  }
}

export function csvEscape(value: string | null | undefined): string {
  const s = value ?? "";
  // CSV formula injection: spreadsheet apps evaluate cells starting with
  // = + - @ (or tab/CR) as formulas. Neutralize with a leading apostrophe,
  // a standard mitigation for exported user-controlled data.
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(neutralized)) return `"${neutralized.replace(/"/g, '""')}"`;
  return neutralized;
}

const columns = [
  "name", "email", "emails", "phone", "rating", "review_count", "address", "website", "category",
  "maps_url", "place_id", "city", "state", "country", "tile_id", "scraped_at", "enriched_at",
] as const satisfies readonly (keyof PlaceRecord)[];

export function placesCsv(places: PlaceRecord[]) {
  const lines = [columns.join(",")];
  for (const place of places) {
    lines.push(columns.map((key) => {
      const value = place[key];
      return csvEscape(Array.isArray(value) ? value.join("; ") : value);
    }).join(","));
  }
  return `${lines.join("\n")}\n`;
}

/** Normalize name+address fallback key when place_id is missing. */
export function fallbackPlaceKey(name: string, address: string | null): string {
  const n = name.trim().toLowerCase().replace(/\s+/g, " ");
  const a = (address ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return `${n}|${a}`;
}
