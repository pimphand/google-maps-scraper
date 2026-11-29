# Evaluasi RYUX · Google Maps Scraper

Dashboard memakai blok `login-04` dan `sidebar-07` dari shadcn-vue. Login dan pendaftaran berbagi formulir dua panel yang menumpuk menjadi satu panel pada ponsel. Navigasi ruang kerja memisahkan pencarian pribadi dan daftar akun administrator. Data daftar akun dan hasil pencarian dimuat dari PostgreSQL.

Menu **Data** menyediakan tabel hasil lintas pencarian per akun. Nama, kategori, dan lokasi tetap terbaca pada layar sempit. Detail kontak dan kolom lainnya tersedia dalam panel. PostgreSQL menerapkan filter negara, kategori, kontak, dan kata kunci sebelum membagi hasil menjadi halaman berisi 25 baris.

Form pencarian memakai tautan Google Maps untuk area dan satu kolom kategori yang bisa dipilih atau diketik. Kategori yang dipakai tersimpan per akun. Pengayaan dan CSV merangkum hasil dari kategori yang dipilih, termasuk hasil lama dari beberapa negara.

Tabel Data menampilkan kota dan wilayah dari alamat Maps, rating bintang dan jumlah ulasan, tautan situs dengan ikon platform, email, serta ikon telepon atau WhatsApp sesuai tipe yang dikenali. Checkbox untuk nomor, email, dan situs dapat digabungkan. Nomor seluler mendapat pintasan WhatsApp tanpa pemeriksaan status akun WhatsApp. Rating dan ulasan diambil dari label aksesibilitas Google Maps jika tersedia.

Dockerfile menjalankan dashboard dan Chromium; Compose menghubungkan database PostgreSQL host melalui `host.docker.internal`. Dashboard container memberi HTTP 200 pada port uji. Lightpanda opsional bisa membuka hasil Maps, tetapi label rating tidak ditemukan di halaman detail yang dicoba, jadi Chromium tetap browser default.

## Keputusan desain

**Alur.** Pengguna masuk atau membuat akun, memilih area, menjalankan scraper, memeriksa status, dan mengunduh hasilnya. Daftar hasil menunjukkan nama dan kota dengan rincian yang bisa dibuka. Membuka semua kolom sekaligus mempermudah perbandingan di desktop tetapi memerlukan gulir horizontal di ponsel. Rincian per baris menjaga nama dan kontak tetap dapat dibaca pada 320 px. CSV menyediakan seluruh kolom untuk perbandingan lanjutan.

**Akses.** Administrator melihat daftar akun di panel khusus. Ruang kerja administrator tetap memakai isolasi yang sama dengan akun lain. Tautan Google Maps menggantikan pilihan wilayah, sementara negara dan kategori tetap mengelompokkan hasil.

**Pengujian pengguna.** Minta seorang pengguna baru membuat akun, menemukan pencarian Semarang dan menampilkan nomor telepon dari rincian hasil. Minta administrator menemukan daftar akun dan menjelaskan lokasi hasil yang diimpor. Hasil uji dengan pengguna belum tersedia.

## Rincian

```text
PRODUCT        PASS · Kebutuhan dan peran berasal dari permintaan serta alur scraper yang ada
UX             PASS · Daftar, masuk, keluar, pencarian pribadi, dan daftar akun diuji
CONTENT        PASS · Bahasa Indonesia · formulir memakai label yang terlihat dan tindakan yang tersedia
UI             PASS · login-04 dan sidebar-07 dipasang dari registry dan disesuaikan untuk ruang kerja
DESIGN SYSTEM  PASS · Kontrol, kartu, sidebar, dan token warna bersama
ACCESSIBILITY  NOT VERIFIED · Navigasi dan kontrol sidebar diperiksa dengan keyboard · pembaca layar belum diuji
RESPONSIVE     PASS · Playwright pada 320, 390, dan 1280 px tanpa gulir horizontal pada login dan admin
EDGE CASES     PASS · Akses tanpa sesi, penolakan akun biasa, data yang terisolasi, dan kegagalan worker diuji
CODE QUALITY   NOT VERIFIED · Typecheck dan build UI lulus; build Docker Chromium berhenti saat unduhan browser dari CDN tidak menunjukkan progres
VISUAL QA      NOT VERIFIED · Render Playwright diperiksa · executable RYUX scan tidak tersedia
UNSLOP         PASS · Isi UI memakai kategori, hasil, dan akun nyata dari aplikasi
FINAL          NOT VERIFIED
```

| Alur | Menunggu | Kosong | Gagal | Berhasil |
|---|---|---|---|---|
| Autentikasi | Pesan pemeriksaan sesi atau proses formulir | Login tersedia saat sesi kosong | Kesalahan formulir dan tombol coba lagi untuk koneksi | Halaman pencarian terbuka |
| Hasil pencarian | Pesan memuat | Arahan memulai scraping | Pesan kesalahan dan tombol coba lagi | Rincian dan CSV milik akun |
| Administrasi | Pesan memuat akun | Pesan daftar kosong | Akun biasa mendapat halaman akses khusus | Administrator melihat daftar akun |

Scraping melalui Chromium di image Docker belum diverifikasi karena build terhenti saat CDN Chromium macet. Lightpanda membuka hasil pencarian dan halaman detail Maps, tetapi label rating tidak ditemukan di halaman detail yang dicoba. Uji worker sebelumnya memakai respons gagal terkontrol saat Chromium scraper sengaja dibuat tidak tersedia dan menjalankan pengayaan terhadap data uji PostgreSQL.
