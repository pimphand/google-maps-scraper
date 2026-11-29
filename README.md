# Google Maps Scraper

**Self-hosted Playwright scraper for Google Maps — harvest by category, store results and checkpoints in PostgreSQL, enrich contacts, and export CSV.**

No Monid, Apify, Bright Data, or other paid scrape APIs.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/erikfiala/google-maps-scraper?style=social)](https://github.com/erikfiala/google-maps-scraper)

[Quick Start](#quick-start) · [Output Fields](#output-fields) · [Categories](#configuring-search-categories) · [CLI](#cli-reference) · [Contributing](#contributing)

## Quick start

### Dashboard lokal

Gunakan Node.js 22.12 atau lebih baru. Jika `.env` belum ada, salin `.env.example` ke `.env`, lalu isi `PGPASSWORD`. Konfigurasi lokal memakai `PGHOST=127.0.0.1`, `PGPORT=5433`, `PGDATABASE=gmap`, dan `PGUSER=sammy`. Jika `DATABASE_URL` diisi, gunakan URL koneksi lengkap karena aplikasi memprioritaskannya. Inisialisasi memerlukan hak membuat skema dan role data PostgreSQL.

```bash
npm ci
npx playwright install chromium
npm run ui
```

Buka [http://127.0.0.1:4310](http://127.0.0.1:4310) dan masuk atau buat akun. Pilih negara, kategori, dan wilayah, lalu klik **Mulai scraping**. Aktivitas dan log muncul di halaman yang sama. Setelah proses selesai, gunakan **Perkaya kontak** dan **Unduh CSV** untuk negara dan kategori yang dipilih.

### Docker

Docker Compose menjalankan dashboard dengan Chromium. PostgreSQL tetap memakai server yang sudah ada di host, dengan nilai akun dari `.env`. Jalankan `docker compose up --build -d`, lalu buka [http://127.0.0.1:4310](http://127.0.0.1:4310). Pantau startup dengan `docker compose logs -f app`; `docker compose down` menghentikan layanan tanpa menghapus data PostgreSQL. Pastikan PostgreSQL menerima koneksi dari Docker melalui `host.docker.internal:5433`.

Lightpanda tersedia sebagai opsi uji lewat Playwright CDP. Isi `LIGHTPANDA_CDP_URL=ws://lightpanda:9222` di `.env`, lalu jalankan `docker compose --profile lightpanda up -d --force-recreate app lightpanda`. Mode browser terlihat hanya tersedia saat menjalankan scraper lokal dengan Chromium. Pada uji halaman Maps, Lightpanda dapat memuat daftar hasil, tetapi tidak menampilkan label rating pada detail yang dicoba; Chromium tetap menjadi browser default untuk scraping.

Dashboard memakai kategori dari `config/scraper.json`. Semua kolom hasil dan checkpoint disimpan di PostgreSQL per akun. CSV dashboard menyertakan semua kolom dan baris, termasuk tempat tanpa email. Untuk membuka Chromium saat scraping, centang **Tampilkan jendela Chromium**.

Buka **Data** di sidebar untuk menelusuri hasil dari semua pencarian milik akun. Gunakan kata kunci, negara, kategori, dan checkbox untuk mencari hasil tanpa nomor telepon, dengan email, atau dengan/tanpa website. Daftar menampilkan tautan situs, ikon platform, email, dan nomor. Ikon WhatsApp muncul untuk nomor yang teridentifikasi sebagai seluler. Pilih **Detail** untuk melihat seluruh kolom suatu hasil.

Untuk mencari sekolah di Semarang, pilih kategori **Sekolah** atau ketik kategori sendiri, lalu tempel tautan pencarian Google Maps. Tautan menentukan kata kunci dan area. Kota, wilayah, dan negara dicatat ketika alamat hasil memuat informasi yang dapat dikenali. Kategori tersimpan di PostgreSQL untuk akun yang menjalankan pencarian dan dapat dipilih kembali.

```text
https://www.google.com/maps/search/sekolah/@-7.0004812,110.4478955,12z/
```

Kolom tautan menerima alamat HTTPS `google.com/maps/search/…` atau `www.google.com/maps/search/…`. Pilihan wilayah bawaan tetap dapat digunakan dari CLI.

Biarkan terminal tetap berjalan selama proses aktif. Dashboard dapat dibuka kembali jika tab browser ditutup. Alamat layanan terikat ke loopback. Ubah `PORT` di `.env` jika port 4310 sudah dipakai, lalu mulai ulang dashboard setelah proses aktif selesai.

Administrator dapat membuka **Kelola akun**. Setiap akun, termasuk administrator, hanya dapat melihat dan mengekspor hasil scraping miliknya sendiri. Buat administrator awal dengan menjalankan `npm run ui:admin` setelah menyediakan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` melalui environment. Tambahkan `-- --import-legacy` untuk menyalin hasil dashboard lama dari `data/<country>/<category>/` ke akun administrator. Impor mempertahankan salinan lokal dan tidak menimpa hasil yang sudah ada di database.

Untuk memeriksa login, akses admin, serta isolasi hasil dan CSV dengan akun sementara, jalankan `npm run ui:build` dan `npm run ui:test`.

### Terminal dan pipeline

Perintah terminal dan pipeline memakai PostgreSQL. Hasilnya berada di akun administrator yang dipilih lewat `GMAP_CLI_EMAIL` di `.env`. Dashboard tetap memakai akun yang sedang masuk.

```bash
npm i && npx playwright install chromium
# edit config/scraper.json — categories + country
npm run scrape -- --states all
npm run enrich
npm run --silent export > leads.csv
```

Default country/categories come from `config/scraper.json` (currently **ae** + investment/finance niches). Pilot regions are country-aware (`DXB,AUH` for UAE; `CA,NY` for US) unless you pass `--states all` or a custom list.

Supported countries: `us`, `ae`, `id`. The Indonesian pilot regions are Jakarta (`JKT`) and Semarang (`SMG`).

## Output fields

PostgreSQL menyimpan semua kolom hasil, termasuk nama, alamat, kategori, rating bintang, jumlah ulasan, situs web, telepon, email, URL Maps, ID tempat dan area, serta waktu scraping dan pengayaan. Pengayaan mencari email dan telepon dari situs publik. CSV menyertakan semua baris, termasuk tempat tanpa email.

## Configuring search categories

Same file → `search.categories[]`:

| Property | Meaning |
|----------|---------|
| `slug` | Category key in PostgreSQL |
| `enabled` | Pipeline / default runs only enabled categories when `--category` is omitted |
| `label` | Human label on logs / records |
| `queries` | Google Maps search phrases (tried in order per geo tile) |

**Default shipped**

- `marketing-agency` — queries `marketing agency`, `advertising agency`

Add more categories by copying objects into `search.categories[]`. Starter example:

```json
{
  "slug": "marketing-agency",
  "enabled": true,
  "label": "marketing agency",
  "queries": ["marketing agency", "advertising agency"]
}
```

### Browse all Google Maps categories

A full Places API place-type catalog ships in `config/google_maps_categories.json` (~500 types across Automotive, Services, Food and Drink, Shopping, etc.). Use it to see what you can track, then paste a snippet into `scraper.json`.

```bash
# List groups + counts
npm run categories

# Search by name / id / suggested query
npm run categories -- --search marketing
npm run categories -- --search dentist --snippet

# Filter by group
npm run categories -- --group Services --limit 30
npm run categories -- --group "Food and Drink" --json
```

`--snippet` prints a ready-to-paste `search.categories[]` entry (`slug`, `label`, `suggestedQueries`).
## CLI reference

```bash
# Full US scrape for the default (first enabled) category
npm run scrape -- --states all

# Or an explicit category
npm run scrape -- --country us --category marketing-agency --states all

# Scrape from an explicit Maps link
npm run cli -- scrape --country id --category sekolah --maps-url "https://www.google.com/maps/search/sekolah/"

# Enrich website contacts
npm run enrich -- --country us --category marketing-agency

# Export all fields on demand
npm run --silent export -- --country us --category marketing-agency > leads.csv

# Full pipeline over enabled categories
python3 scripts/run_category_pipeline.py
# Or a subset (ignores enabled flags):
python3 scripts/run_category_pipeline.py marketing-agency
```

### Options

| Flag | Commands | Default | Notes |
|------|----------|---------|-------|
| `--country` | all | `us` | Loads `src/countries/<code>.ts` |
| `--category` | all | first enabled in config | Slug from `config/scraper.json` |
| `--states` | scrape | `CA,NY` | Comma-separated codes, or `all` |
| `--max-places` | scrape | `50000` | Global unique place cap per category |
| `--max-per-tile` | scrape | `120` | Soft cap per geo tile per query |
| `--headed` | scrape | off | Visible browser (debug / CAPTCHA) |
| `--dry-run` | scrape | off | First tile, 5 places, no writes |
| `--concurrency` | enrich | `4` | Parallel website fetches |
| `--timeout` | enrich | `10000` | Per-request timeout (ms) |
| `--search` | categories | — | Substring search over the Maps catalog |
| `--group` | categories | — | Filter by catalog group |
| `--snippet` | categories | off | Print paste-ready `scraper.json` category JSON |
## Penyimpanan PostgreSQL

Di database `gmap`, hasil dan checkpoint tersimpan di `gmap_app.gmap_places` dan `gmap_app.progress`. Pemilik setiap hasil tercatat lewat foreign key `gmap_app.gmap_places.owner_id → gmap_app.users.id`. Jika klien database membuka skema `public`, lihat **Views** dengan role PostgreSQL yang memiliki akses:

```sql
SELECT country, category, count(*) FROM public.gmap_places GROUP BY country, category;
SELECT * FROM public.gmap_progress;
```

Scraping dan pengayaan memakai satu penguncian PostgreSQL per akun. Checkpoint menyimpan area yang sudah selesai dan status jeda. Untuk melanjutkan setelah CAPTCHA, gunakan mode Chromium terlihat (`--headed`). Pipeline UAE lama memakai runner kategori PostgreSQL yang sama secara berurutan.

## Disclaimer

This tool is for educational and legitimate research use. Respect Google’s Terms of Service, applicable laws, and website robots/terms when enriching emails. You are responsible for how you use scraped data (including CAN-SPAM / GDPR / marketing consent). Scraping at scale may trigger rate limits or blocks; be a good citizen.

## Contributing

Contributions are welcome — bug reports, fixes, docs, and small features all help.

1. Fork the repo and create a branch from `main`.
2. Install deps and Chromium: `npm i && npx playwright install chromium`.
3. Make your change. Prefer focused PRs over large catch-alls.
4. Sanity-check locally (TypeScript + a short dry-run when touching scrape/enrich):

```bash
npx tsc --noEmit
npm run scrape -- --dry-run
```

5. Open a pull request against `main` with a short description of the problem and the fix.

**Good fits:** race/data-loss bugs, resume/CAPTCHA edge cases, export/CSV correctness, config/docs clarity, safer defaults, and small CLI UX improvements.

**Please avoid:** scraping paid third-party proxies into the core path, large refactors without a clear win, or changes that ignore Google’s ToS / local laws. Keep secrets and scraped `data/` out of commits (already gitignored).

## Contributors

Thank you to everyone who has contributed to this project:

- [Erik Fiala](https://github.com/erikfiala) — author and maintainer
- [Avres (@Shinzzyak)](https://github.com/Shinzzyak) — critical enrich/scrape data-loss race fix, dry-run caps, fetch memory limit, and CSV injection hardening ([PR #2](https://github.com/erikfiala/google-maps-scraper/pull/2))

If you have contributed and are missing here, open a PR or ping the maintainer — happy to add you.

## Support the author

If this helped you:

- Visit [erikfiala.com](https://erikfiala.com)
- Follow on [X](https://x.com/fialaerik) and [LinkedIn](https://www.linkedin.com/in/erikfiala)
- Share [Audioworm](https://www.audioworm.fm) and [Hausive](https://www.hausive.com) with people who might find them valuable

## License

[MIT](LICENSE) © Erik Fiala
