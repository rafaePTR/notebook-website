# Notebook

## Favicon / logo

Ada placeholder `favicon.png` (512x512, rasio 1:1) di folder ini. Ganti file itu
dengan logo kamu sendiri — nama file dan ukuran (rasio 1:1) harus tetap sama
supaya sidebar, tab browser, dan ikon PWA otomatis ikut update.

## Cara pakai

1. Buka `index.html` lewat local server (bukan langsung double-click file),
   karena service worker (untuk mode offline) butuh dijalankan dari http/https,
   bukan `file://`. Cara paling gampang:
   - Kalau ada Node.js: `npx serve .`
   - Kalau ada Python: `python3 -m http.server 8080`
2. Buka di Chrome/Edge, lalu klik ikon "Install" di address bar (atau menu
   titik tiga > "Install app / Cast, save, and share").
3. Setelah diinstall, app ini muncul sebagai aplikasi Windows terpisah dan
   tetap bisa dibuka walau offline.

## Data

Semua data (tugas & jurnal) disimpan lokal di browser (localStorage). Kalau
mau data kesinkron antar device (misal HP dan laptop), pakai fitur Sync di
bawah — kalau gak di-setup, aplikasi tetap jalan normal 100% offline.

## Setup Sync antar device (opsional)

Sync pakai [Supabase](https://supabase.com) (database gratis) sebagai
penyimpanan bersama, dihubungin lewat kode yang sama di tiap device. Gak ada
sistem login — siapapun yang tahu kodenya bisa akses data itu, jadi pakai
kode yang acak (tombol "Buat baru" di app sudah bikinin otomatis) dan jangan
disebar.

1. Daftar/login di https://supabase.com, klik **New project**, tunggu sampai
   database-nya selesai dibuat (~1-2 menit).
2. Buka **SQL Editor** di project itu, jalankan query ini buat bikin tabel
   penyimpanan datanya:

   ```sql
   create table notebook_sync (
     code text primary key,
     data jsonb not null,
     updated_at timestamptz not null default now()
   );

   alter table notebook_sync enable row level security;

   create policy "allow all for anon"
     on notebook_sync
     for all
     to anon
     using (true)
     with check (true);
   ```

   (Policy ini sengaja dibuka buat siapapun yang punya anon key — karena gak
   ada login, keamanannya bergantung ke kode sync yang acak & rahasia.)

3. Di dashboard Supabase, klik tombol **Connect** (atau Settings > API),
   copy **Project URL** dan **anon/public key** (kalau project baru,
   mungkin namanya "publishable key").
4. Buka app-nya, klik tombol **Sync antar device** di sidebar, tempel URL
   dan key tadi, klik **Buat baru** buat generate kode, lalu **Sambungkan**.
5. Di device kedua, buka app yang sama, isi URL + key yang sama, tapi
   ketik manual kode yang sama persis (jangan generate baru), lalu
   **Sambungkan**. Kedua device sekarang nyinkron data yang sama.

## Deploy ke Vercel

Website ini statis murni (HTML/CSS/JS, gak ada build step), jadi deploy-nya
gampang:

1. Push folder ini ke repo GitHub (atau pakai Vercel CLI: `npx vercel` dari
   dalam folder ini, kalau ada Node.js).
2. Di https://vercel.com, klik **Add New > Project**, pilih repo-nya.
3. Framework preset pilih **Other** (gak perlu build command apa-apa),
   klik **Deploy**.
4. Setelah selesai, Vercel kasih URL `https://nama-project.vercel.app` —
   itu bisa dibuka dari HP atau device manapun, sudah HTTPS otomatis
   (dibutuhin buat mode offline/PWA-nya jalan).
