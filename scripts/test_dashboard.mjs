import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { db, listUserCategories, migrate, postgresStore } from "../src/db.ts";
import { createAccount } from "../src/auth.ts";
import { fetchPublicWebsite } from "../src/public_web.ts";
import { placeLocation } from "../src/place_location.ts";
import { phoneLink, websiteLink } from "../web/lib/place-links.ts";

const port = process.env.TEST_PORT ?? "4397";
const origin = "http://127.0.0.1:" + port;
const scratch = await mkdtemp(join(tmpdir(), "gmap-auth-test-"));
const login = randomBytes(8).toString("hex");
const password = randomBytes(24).toString("base64url");
const emailA = `test-${login}@gmap.local`;
const emailB = `test-${login}-b@gmap.local`;
const emailAdmin = `test-${login}-admin@gmap.local`;
const scope = { country: "id", category: "sekolah" };
let server;
let browser;

function checkView(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
}
const post = (api, path, data) => api.post(origin + path, { data });

try {
  assert.deepEqual(placeLocation("Jl. Contoh, Kecamatan Tembalang, Kota Semarang, Jawa Tengah 50275, Indonesia"),
    { country: "ID", city: "Kota Semarang", state: "Jawa Tengah" });
  assert.deepEqual(placeLocation("Jl. Contoh, Kota Semarang, Jawa Tengah 50231", "ae"),
    { country: "ID", city: "Kota Semarang", state: "Jawa Tengah" });
  assert.deepEqual(placeLocation("Business Bay - Dubai - United Arab Emirates"),
    { country: "AE", city: "Dubai", state: "Dubai" });
  assert.equal(placeLocation("Jl. Contoh, Jawa Tengah, lokasi tidak dikenal").country, "");
  assert.equal(websiteLink("https://instagram.com.example.test/a")?.label, "Situs web");
  assert.equal(websiteLink("javascript:alert(1)"), undefined);
  assert.equal(phoneLink("081234567890", "ID")?.href, "https://wa.me/6281234567890");
  assert.equal(phoneLink("02112345678", "ID")?.href, "tel:+622112345678");
  await migrate();
  const admin = await createAccount(emailAdmin, password, "admin");
  await assert.rejects(fetchPublicWebsite("http://127.0.0.1/", {}), /situs publik/);
  await assert.rejects(fetchPublicWebsite("http://[::ffff:127.0.0.1]/", {}), /situs publik/);
  await assert.rejects(fetchPublicWebsite("http://localhost/", {}));
  server = spawn(process.execPath, ["--import", "tsx", "src/dashboard.ts"], {
    env: { ...process.env, PORT: port, PLAYWRIGHT_BROWSERS_PATH: join(scratch, "uninstalled") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const ready = await Promise.race([once(server.stdout, "data"), once(server, "exit")]);
  assert.match(String(ready[0]), /Dashboard scraper tersedia/);
  browser = await chromium.launch();
  const accountA = await browser.newContext({ acceptDownloads: true });
  const accountB = await browser.newContext();
  const adminBrowser = await browser.newContext();
  const a = await accountA.newPage();
  const b = await accountB.newPage();
  const adminPage = await adminBrowser.newPage();
  const clientErrors = [];
  for (const page of [a, b, adminPage]) page.on("pageerror", (error) => clientErrors.push(error));
  const query = "/api/places?country=id&category=sekolah";
  assert.equal((await accountA.request.get(origin + query)).status(), 401);
  assert.equal((await accountA.request.get(origin + "/api/data")).status(), 401);
  assert.equal((await post(accountA.request, "/api/export", scope)).status(), 401);
  assert.equal((await accountA.request.get(origin + "/api/job")).status(), 401);
  assert.equal((await accountA.request.get(origin + "/api/admin/accounts")).status(), 401);

  await a.goto(origin);
  await a.getByRole("heading", { name: "Masuk ke dashboard" }).waitFor();
  for (const width of [320, 390, 1280]) {
    await a.setViewportSize({ width, height: 920 });
    assert.ok(await checkView(a));
    await a.screenshot({ path: join(tmpdir(), `gmap-auth-${width}.png`) });
  }
  await a.getByRole("link", { name: "Daftar" }).click();
  await a.getByLabel("Email").fill(emailA);
  await a.getByLabel("Kata sandi").fill(password);
  await a.getByRole("button", { name: "Buat akun" }).click();
  await a.getByRole("heading", { name: "Temukan calon klien" }).waitFor();
  const me = await (await accountA.request.get(origin + "/api/session")).json();
  assert.equal(me.role, "user");
  const bRegistration = await post(accountB.request, "/api/register", { email: emailB, password, role: "admin" });
  assert.equal(bRegistration.status(), 201);
  assert.match(bRegistration.headers()["set-cookie"], /HttpOnly; SameSite=Strict/);
  const other = await bRegistration.json();
  assert.equal(other.role, "user");
  assert.equal((await accountB.request.get(origin + "/api/admin/accounts")).status(), 403);
  assert.equal((await accountA.request.post(origin + "/api/job", {
    data: {}, headers: { Origin: "https://example.invalid" },
  })).status(), 403);

  const place = { place_id: "same-id", name: "=A only, LLC", email: null, emails: [], country: "id", phone: "0211234",
    address: "Jl. Contoh", website: null, category: "Sekolah", city: "Semarang", state: null,
    maps_url: "https://www.google.com/maps/place/School", tile_id: "SMG",
    scraped_at: new Date().toISOString(), enriched_at: null };
  await postgresStore(me.id, scope.country, scope.category).writePlaces([place]);
  await postgresStore(other.id, scope.country, scope.category).writePlaces([{ ...place, name: "B only" }]);
  const storeA = postgresStore(me.id, scope.country, scope.category);
  const checkpoint = await storeA.loadProgress();
  await storeA.saveProgress({ ...checkpoint, completedTiles: ["SMG"], placeCount: 1 });
  assert.deepEqual((await storeA.loadProgress()).completedTiles, ["SMG"]);
  assert.deepEqual((await postgresStore(other.id, scope.country, scope.category).loadProgress()).completedTiles, []);
  const connection = await db.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL ROLE gmap_app_data");
    await connection.query("SELECT set_config('gmap.owner_id',$1,true)", [me.id]);
    const { rows } = await connection.query("SELECT owner_id FROM gmap_app.gmap_places");
    assert.deepEqual(rows.map(({ owner_id }) => owner_id), [me.id]);
  } finally {
    await connection.query("ROLLBACK");
    connection.release();
  }
  const bData = await (await accountB.request.get(origin + query + "&ownerId=" + me.id)).json();
  assert.deepEqual(bData.items.map(({ name }) => name), ["B only"]);
  const bCsv = await post(accountB.request, "/api/export", { ...scope, ownerId: me.id });
  assert.equal(bCsv.status(), 200);
  assert.match(await bCsv.text(), /B only/);
  assert.doesNotMatch(await bCsv.text(), /A only/);

  assert.equal(await a.locator("#country, #region").count(), 0);
  await a.locator("#category").fill("Sekolah");
  await a.locator("summary").filter({ hasText: "=A only, LLC" }).click();
  await a.getByText("0211234").waitFor();
  const [download] = await Promise.all([a.waitForEvent("download"), a.getByRole("button", { name: "Unduh CSV" }).click()]);
  assert.equal(download.suggestedFilename(), "sekolah.csv");
  const csv = await readFile(await download.path(), "utf8");
  assert.match(csv, /name,email,emails,phone/);
  assert.match(csv, /"'=A only, LLC",,,0211234/);
  assert.doesNotMatch(csv, /B only/);

  await a.getByRole("button", { name: "Perkaya kontak" }).click();
  await a.getByText("Selesai", { exact: true }).waitFor();
  assert.ok((await postgresStore(me.id, scope.country, scope.category).loadPlaces())[0].enriched_at);
  assert.equal((await postgresStore(other.id, scope.country, scope.category).loadPlaces())[0].enriched_at, null);
  assert.equal(await (await accountB.request.get(origin + "/api/job")).json(), null);
  const privateCategory = `Klinik Uji ${login}`;
  assert.equal((await post(accountA.request, "/api/job", { action: "scrape", categoryName: privateCategory })).status(), 400);
  assert.ok(!(await listUserCategories(me.id)).some(({ label }) => label === privateCategory));
  await a.locator("#category").fill(privateCategory);
  await a.locator("#maps-url").fill("https://www.google.com/maps/search/sekolah/@-7.0004812,110.4478955,12z/?entry=ttu");
  await a.getByRole("button", { name: "Mulai scraping" }).click();
  await a.getByText("Gagal", { exact: true }).waitFor();
  assert.match(await a.locator("#log").innerText(), /country=xx.*sekolah.*110.4478955/);
  const savedCategory = (await listUserCategories(me.id)).find(({ label }) => label === privateCategory);
  assert.match(savedCategory.slug, /^custom-/);
  assert.ok(!(await listUserCategories(other.id)).some(({ label }) => label === privateCategory));
  const bConfig = await (await accountB.request.get(origin + "/api/config")).json();
  assert.ok(!bConfig.categories.some(({ slug }) => slug === savedCategory.slug));
  await a.reload();
  await a.waitForFunction((label) => Array.from(document.querySelectorAll("#category-options option")).some((option) => option.value === label), privateCategory);
  assert.equal(await a.locator("#category").inputValue(), privateCategory);

  await storeA.writePlaces(Array.from({ length: 26 }, (_, index) => ({
    ...place,
    place_id: `data-page-${String(index).padStart(2, "0")}`,
    name: `Prospek uji ${index}`,
    email: index === 0 ? "kontak@example.com" : null,
    phone: index === 1 ? "081234567890" : index === 2 ? "02112345678" : null,
    website: ["https://www.instagram.com/klinik", "https://www.tiktok.com/@klinik", "https://klinik.example.com"][index] ?? null,
  })));
  const otherData = await (await accountB.request.get(origin + "/api/data?q=Prospek")).json();
  assert.deepEqual(otherData.items, []);
  assert.equal((await accountA.request.get(origin + "/api/data?page=0")).status(), 400);
  await a.getByRole("link", { name: "Data", exact: true }).click();
  await a.getByRole("heading", { name: "Data scraping" }).waitFor();
  await a.getByRole("table").waitFor();
  assert.equal(await a.locator("tbody tr").count(), 25);
  await a.getByRole("button", { name: "Berikutnya" }).click();
  await a.getByText("Halaman 2", { exact: true }).waitFor();
  await a.getByRole("table").waitFor();
  assert.equal(await a.locator("tbody tr").count(), 2);
  await a.getByLabel("Cari data").fill("kOnTaK@eXaMpLe");
  await a.getByLabel("Negara", { exact: true }).selectOption("id");
  await a.getByLabel("Kategori", { exact: true }).selectOption("sekolah");
  await a.getByRole("checkbox", { name: "Punya email" }).check();
  await a.getByRole("checkbox", { name: "Tanpa nomor HP/telepon" }).check();
  await a.getByRole("checkbox", { name: "Punya website" }).check();
  await a.getByRole("button", { name: "Terapkan filter" }).click();
  await a.getByRole("table").getByText("Prospek uji 0", { exact: true }).waitFor();
  assert.equal(await a.locator("tbody tr").count(), 1);
  assert.equal(await a.getByRole("link", { name: "Instagram: instagram.com" }).getAttribute("href"), "https://www.instagram.com/klinik");
  assert.equal(await a.getByRole("link", { name: "Email: kontak@example.com" }).getAttribute("href"), "mailto:kontak@example.com");
  for (const width of [320, 390, 1280]) {
    await a.setViewportSize({ width, height: 920 });
    assert.ok(await checkView(a));
    await a.screenshot({ path: join(tmpdir(), `gmap-data-${width}.png`) });
  }
  await a.getByRole("button", { name: "Detail Prospek uji 0" }).click();
  await a.getByRole("dialog").getByText("kontak@example.com").waitFor();
  await a.keyboard.press("Escape");
  await a.getByRole("dialog").waitFor({ state: "hidden" });
  await a.getByLabel("Cari data").fill("hasil tidak ada");
  await a.getByRole("button", { name: "Terapkan filter" }).click();
  await a.getByText("Tidak ada hasil yang cocok. Ubah atau reset filter.").waitFor();
  await a.getByRole("button", { name: "Reset", exact: true }).click();
  await a.getByRole("table").waitFor();
  assert.equal(await a.locator("tbody tr").count(), 25);
  assert.equal(await a.getByRole("link", { name: "TikTok: tiktok.com" }).getAttribute("href"), "https://www.tiktok.com/@klinik");
  assert.equal(await a.getByRole("link", { name: "WhatsApp: 081234567890" }).getAttribute("href"), "https://wa.me/6281234567890");
  assert.equal(await a.getByRole("link", { name: "Telepon kabel: 02112345678" }).getAttribute("href"), "tel:+622112345678");
  assert.equal(await a.getByRole("link", { name: "Situs web: klinik.example.com" }).getAttribute("href"), "https://klinik.example.com/");
  const noWebsite = await (await accountA.request.get(origin + "/api/data?website=no&missingPhone=1")).json();
  assert.ok(noWebsite.items.length > 0 && noWebsite.items.every(({ record }) => !record.website && !record.phone));
  const address = "Jl. Contoh, Kota Semarang, Jawa Tengah 50231";
  await postgresStore(me.id, "xx", scope.category).writePlaces([{
    ...place, ...placeLocation(address), address, place_id: "location-from-maps", name: "Lokasi dari Maps",
  }]);
  const inferred = await (await accountA.request.get(origin + "/api/data?country=id&q=Lokasi+dari+Maps")).json();
  assert.equal(inferred.items[0].record.state, "Jawa Tengah");
  assert.equal(inferred.items[0].country, "id");

  await b.goto(origin + "/admin");
  await b.getByRole("heading", { name: "Akses khusus administrator" }).waitFor();
  await adminPage.goto(origin + "/login");
  await adminPage.getByLabel("Email").fill(emailAdmin);
  await adminPage.getByLabel("Kata sandi").fill(password);
  await adminPage.getByRole("button", { name: "Masuk", exact: true }).click();
  await adminPage.getByRole("link", { name: "Kelola akun" }).click();
  await adminPage.getByRole("heading", { name: "Kelola akun" }).waitFor();
  await adminPage.getByText(emailB, { exact: true }).waitFor();
  const adminData = await (await adminBrowser.request.get(origin + query)).json();
  assert.equal(adminData.items.length, 0);
  for (const width of [320, 390, 1280]) {
    await adminPage.setViewportSize({ width, height: 920 });
    assert.ok(await checkView(adminPage));
    await adminPage.screenshot({ path: join(tmpdir(), `gmap-admin-${width}.png`) });
  }
  await adminPage.getByRole("button", { name: "Tampilkan atau sembunyikan navigasi" }).focus();
  await adminPage.keyboard.press("Enter");
  await adminPage.keyboard.press("Enter");
  await adminPage.getByRole("button", { name: "Keluar" }).click();
  await adminPage.getByRole("heading", { name: "Masuk ke dashboard" }).waitFor();
  assert.equal((await adminBrowser.request.get(origin + "/api/admin/accounts")).status(), 401);
  assert.deepEqual(clientErrors, []);
  console.log("Lulus: registrasi, login, logout, panel admin, RLS, isolasi hasil/log/CSV, pengayaan PostgreSQL, tautan, dan viewport 320/390/1280.");
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await db.query("DELETE FROM gmap_app.users WHERE email = ANY($1)", [[emailA, emailB, emailAdmin]]);
  await db.end();
  await rm(scratch, { recursive: true, force: true });
}
