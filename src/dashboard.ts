import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import {
  allStateCodes,
  defaultPilotStates,
  getDefaultCategory,
  getDefaultCountry,
  loadCountry,
  resetScraperConfigCache,
} from "./config.js";
import { parseMapsSearchUrl } from "./maps_search_url.js";
import { getCategories } from "./categories.js";
import { placesCsv } from "./store.js";
import { categoryCountries, db, listUserCategories, migrate, postgresStore, saveUserCategory, searchPlaces } from "./db.js";
import { authenticate, closeSession, createAccount, getAccount, openSession, readCredentials } from "./auth.js";

const port = Number(process.env.PORT ?? 4310);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT tidak valid.");
const publicPort = Number(process.env.PUBLIC_PORT ?? port);
if (!Number.isInteger(publicPort) || publicPort < 1 || publicPort > 65535) throw new Error("PUBLIC_PORT tidak valid.");
const bindHost = process.env.HOST ?? "127.0.0.1";
const publicOrigin = new URL(process.env.PUBLIC_ORIGIN ?? `http://127.0.0.1:${publicPort}`);
if (!["http:", "https:"].includes(publicOrigin.protocol) || publicOrigin.username || publicOrigin.password ||
    publicOrigin.pathname !== "/" || publicOrigin.search || publicOrigin.hash) {
  throw new Error("PUBLIC_ORIGIN harus berupa origin HTTP/HTTPS tanpa path atau kredensial.");
}
const host = publicOrigin.host;
const origin = publicOrigin.origin;
const secureCookie = publicOrigin.protocol === "https:";
const countries = ["id", "ae", "us"].map((code) => {
  const { countryName, tiles } = loadCountry(code);
  return {
    code,
    name: countryName,
    regions: allStateCodes(code).map((value) => ({
      value, label: code === "id" ? tiles.find((tile) => tile.code === value)?.name ?? value : value,
    })),
    pilot: defaultPilotStates(code),
  };
});
const build = new URL("../dist/dashboard/", import.meta.url);
const files = new Map([
  ["/", { body: readFileSync(new URL("index.html", build)), type: "text/html" }],
]);
for (const name of readdirSync(new URL("assets/", build))) {
  const type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : null;
  if (type) files.set(`/assets/${name}`, { body: readFileSync(new URL(`assets/${name}`, build)), type });
}

type Action = "scrape" | "enrich";
type Job = {
  action: Action;
  country: string;
  category: string;
  categoryLabel?: string;
  status: "running" | "complete" | "captcha" | "failed";
  log: string;
};
const jobs = new Map<string, Job>();
let authWindow = Date.now();
let authAttempts = 0;

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readOptions(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers["content-type"] !== "application/json") {
    throw new RequestError(415, "Format permintaan harus JSON.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      req.resume();
      throw new RequestError(413, "Permintaan terlalu besar.");
    }
    chunks.push(chunk);
  }
  try {
    const options: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (options && typeof options === "object" && !Array.isArray(options)) {
      return options as Record<string, unknown>;
    }
  } catch {
    throw new RequestError(400, "JSON tidak valid.");
  }
  throw new RequestError(400, "Pengaturan tidak valid.");
}

function selection(options: Record<string, unknown>) {
  const country = countries.find(({ code }) => code === options.country);
  const category = options.category;
  if (!country || typeof category !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(category)
      || !Object.hasOwn(getCategories(), category)) {
    throw new RequestError(400, "Pilih negara dan kategori yang tersedia.");
  }
  return { country, category };
}

async function availableCategories(owner: string) {
  const categories = new Map((await listUserCategories(owner)).map((entry) => [entry.slug, entry]));
  for (const { slug, label } of Object.values(getCategories())) categories.set(slug, { slug, label });
  return [...categories.values()].sort((a, b) => a.label.localeCompare(b.label, "id"));
}

function normalizeCategory(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

async function categoryPicker(owner: string, value: unknown) {
  if (typeof value !== "string" || value.length > 80 || /[\x00-\x1f\x7f]/.test(value) || !value.trim()) {
    throw new RequestError(400, "Isi nama kategori hingga 80 karakter.");
  }
  const normalized = normalizeCategory(value);
  const category = (await availableCategories(owner)).find(
    ({ slug, label }) => [slug, label].some((entry) => normalizeCategory(entry) === normalized),
  );
  return category ?? {
    slug: `custom-${createHash("sha256").update(normalized).digest("hex").slice(0, 32)}`,
    label: value.trim().replace(/\s+/g, " "),
  };
}

async function downloadCsv(res: ServerResponse, owner: string, country: string, category: string) {
  const places = await postgresStore(owner, country, category).loadPlaces();
  if (!places.length) {
    throw new RequestError(404, "Belum ada data untuk pilihan ini. Jalankan scraper terlebih dahulu.");
  }
  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${country ? `${country}-` : ""}${category}.csv"`,
    "X-Row-Count": places.length,
  });
  res.end(placesCsv(places));
}

function startJob(owner: string, action: Action, country: string, category: string, flags: string[], categoryLabel?: string) {
  const child = spawn(process.execPath, [
    "--import", import.meta.resolve("tsx"),
    fileURLToPath(new URL("./cli.ts", import.meta.url)),
    action, "--country", country, "--category", category, ...flags,
  ], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GMAP_OWNER_ID: owner } });

  const current: Job = { action, country, category, categoryLabel, status: "running", log: "" };
  jobs.set(owner, current);
  const append = (line: string) => {
    // shortcut: keep only the latest log output in memory, use persistent logs if run history is needed.
    current.log = (current.log + line).slice(-32_000);
  };
  child.stdout.setEncoding("utf8").on("data", append);
  child.stderr.setEncoding("utf8").on("data", append);
  child.once("error", (error) => append(`${error.message}\n`));
  child.once("close", (code) => {
    current.status = code === 0 ? "complete" : action === "scrape" && code === 2 ? "captcha" : "failed";
  });
  return current;
}

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    if (req.headers.host?.toLowerCase() !== host.toLowerCase() || (req.headers.origin && req.headers.origin !== origin)) {
      throw new RequestError(403, `Buka dashboard dari ${origin}.`);
    }
    const url = new URL(req.url ?? "/", origin);
    const path = url.pathname;
    if (req.method === "GET") {
      const file = files.get(path) ?? (["/login", "/register", "/admin", "/data"].includes(path) ? files.get("/") : undefined);
      if (file) {
        res.writeHead(200, { "Content-Type": `${file.type}; charset=utf-8` });
        res.end(file.body);
        return;
      }
    }

    if (req.method === "POST" && (path === "/api/login" || path === "/api/register")) {
      const options = await readOptions(req);
      if (Date.now() - authWindow >= 60_000) {
        authWindow = Date.now();
        authAttempts = 0;
      }
      if (++authAttempts > 30) throw new RequestError(429, "Terlalu banyak percobaan. Tunggu satu menit.");
      const credentials = readCredentials(options.email, options.password);
      if (!credentials) throw new RequestError(400, "Masukkan email valid dan kata sandi 12–128 karakter.");
      const { email, password } = credentials;
      const registering = path === "/api/register";
      const account = registering ? await createAccount(email, password) : await authenticate(email, password);
      if (!account) {
        if (registering) throw new RequestError(409, "Email ini sudah terdaftar. Silakan masuk.");
        throw new RequestError(401, "Email atau kata sandi salah.");
      }
      await openSession(req, res, account, secureCookie);
      return send(res, registering ? 201 : 200, account);
    }

    if (req.method === "POST" && path === "/api/logout") {
      await readOptions(req);
      await closeSession(req, res, secureCookie);
      return send(res, 200, { ok: true });
    }

    const account = await getAccount(req);
    if (req.method === "GET" && path === "/api/session") return send(res, 200, account ?? null);
    if (!account) throw new RequestError(401, "Masuk terlebih dahulu untuk mengakses dashboard.");

    if (req.method === "GET") {
      if (path === "/api/admin/accounts") {
        if (account.role !== "admin") throw new RequestError(403, "Halaman ini hanya untuk administrator.");
        const { rows } = await db.query("SELECT id,email,role,created_at FROM gmap_app.users ORDER BY created_at DESC");
        return send(res, 200, rows);
      }
      if (path === "/api/data") {
        const country = url.searchParams.get("country") ?? "";
        const category = url.searchParams.get("category") ?? "";
        const query = (url.searchParams.get("q") ?? "").trim();
        const contact = url.searchParams.get("contact") ?? "";
        const missingPhone = url.searchParams.get("missingPhone") ?? "";
        const website = url.searchParams.get("website") ?? "";
        const page = Number(url.searchParams.get("page") ?? "1");
        if ((country && !/^[a-z]{2}$/.test(country)) ||
            (category && !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(category)) ||
            query.length > 150 || query.includes("\0") ||
            !["", "email", "phone", "none"].includes(contact) ||
            !["", "1"].includes(missingPhone) || !["", "yes", "no"].includes(website) ||
            !Number.isSafeInteger(page) || page < 1) {
          throw new RequestError(400, "Filter data tidak valid.");
        }
        return send(res, 200, await searchPlaces(account.id, { country, category, query, contact, missingPhone: missingPhone === "1", website, page }));
      }
      if (path === "/api/places") {
        resetScraperConfigCache();
        const { country, category } = selection({ country: url.searchParams.get("country"), category: url.searchParams.get("category") });
        const after = url.searchParams.get("after") ?? "";
        if (after.length > 1024 || after.includes("\0")) throw new RequestError(400, "Halaman hasil tidak valid.");
        return send(res, 200, await postgresStore(account.id, country.code, category).listPlaces(after));
      }
      if (path === "/api/config") {
        resetScraperConfigCache();
        return send(res, 200, {
          countries: [...countries, { code: "xx", name: "Negara tidak ditentukan" }], categories: await availableCategories(account.id),
          defaultCountry: getDefaultCountry(), defaultCategory: getDefaultCategory(),
        });
      }
      if (path === "/api/job") return send(res, 200, jobs.get(account.id) ?? null);
    }

    if (req.method === "POST" && (path === "/api/job" || path === "/api/export")) {
      const options = await readOptions(req);
      resetScraperConfigCache();
      const picker = options.categoryName !== undefined;
      const selected = picker ? null : selection(options);
      const picked = selected
        ? getCategories()[selected.category]
        : await categoryPicker(account.id, options.categoryName);
      const country = selected?.country;
      const { slug: category, label } = picked;
      if (path === "/api/export") return await downloadCsv(res, account.id, country?.code ?? "", category);

      const { action, region, maxPlaces, headed, mapsUrl } = options;
      if (action !== "scrape" && action !== "enrich") {
        throw new RequestError(400, "Pilih tindakan yang tersedia.");
      }
      const flags: string[] = [];
      if (action === "scrape") {
        if (picker || mapsUrl !== undefined) {
          try {
            flags.push("--maps-url", parseMapsSearchUrl(mapsUrl).url);
          } catch (error) {
            throw new RequestError(400, error instanceof Error ? error.message : "Tautan Google Maps tidak valid.");
          }
        } else if (country) {
          if (typeof region !== "string" ||
              (region !== "pilot" && region !== "all" && !country.regions.some(({ value }) => value === region))) {
            throw new RequestError(400, "Pilih wilayah yang tersedia.");
          }
          if (region !== "pilot") flags.push("--states", region);
        }
        if (maxPlaces !== undefined) {
          if (typeof maxPlaces !== "number" || !Number.isSafeInteger(maxPlaces) || maxPlaces < 1) {
            throw new RequestError(400, "Batas hasil harus berupa bilangan bulat positif.");
          }
          flags.push("--max-places", String(maxPlaces));
        }
        if (headed === true) flags.push("--headed");
      } else {
        const scopes = await categoryCountries(account.id, category);
        if (!scopes.length || (country && !scopes.includes(country.code))) {
          throw new RequestError(404, "Belum ada data untuk pilihan ini. Jalankan scraper terlebih dahulu.");
        }
        if (picker) flags.push("--all-countries");
      }
      if (jobs.get(account.id)?.status === "running") {
        throw new RequestError(409, "Tunggu hingga proses akun ini selesai.");
      }
      if (action === "scrape") await saveUserCategory(account.id, category, label);
      if (jobs.get(account.id)?.status === "running") {
        throw new RequestError(409, "Tunggu hingga proses akun ini selesai.");
      }
      return send(res, 202, startJob(account.id, action, country?.code ?? "xx", category, flags, label));
    }
    throw new RequestError(404, "Halaman tidak ditemukan.");
  } catch (error) {
    if (error instanceof RequestError) return send(res, error.status, { error: error.message });
    console.error(error);
    send(res, 500, { error: "Terjadi kesalahan di dashboard. Periksa terminal, lalu coba lagi." });
  }
});

await migrate();
server.listen(port, bindHost, () => console.log(`Dashboard scraper tersedia di ${origin}`));
