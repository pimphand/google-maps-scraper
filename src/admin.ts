import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createAccount, readCredentials, type Account } from "./auth.js";
import { db, migrate, postgresStore } from "./db.js";
import { loadPlaces, loadProgress } from "./store.js";
import { progressPath } from "./config.js";

try {
  const credentials = readCredentials(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  if (!credentials) throw new Error("Isi ADMIN_EMAIL dan ADMIN_PASSWORD (minimal 12 karakter).");
  await migrate();
  const account = await createAccount(credentials.email, credentials.password, "admin") ??
    (await db.query<Account>("SELECT id,email,role FROM gmap_app.users WHERE email=$1", [credentials.email])).rows[0];
  if (!account || account.role !== "admin") throw new Error("Alamat tersebut sudah dipakai akun biasa.");
  console.log(`Akun administrator tersedia: ${account.email}`);

  if (process.argv.includes("--import-legacy") && existsSync("data")) {
    let count = 0;
    for (const country of readdirSync("data", { withFileTypes: true })) {
      if (!country.isDirectory() || !/^[a-z]{2}$/.test(country.name)) continue;
      for (const category of readdirSync(resolve("data", country.name), { withFileTypes: true })) {
        if (!category.isDirectory()) continue;
        const store = postgresStore(account.id, country.name, category.name);
        const places = loadPlaces(country.name, category.name).filter(
          (p) => p && typeof p.place_id === "string" && p.place_id.length > 0,
        );
        await store.writePlaces(places);
        if (existsSync(progressPath(country.name, category.name))) {
          await store.saveProgress(loadProgress(country.name, category.name), false);
        }
        count += places.length;
      }
    }
    console.log(`${count} baris lama diproses untuk administrator.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.end();
}
