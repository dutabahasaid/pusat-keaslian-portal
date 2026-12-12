# Pusat Keaslian Surat & Portal Kepesertaan

Portal berbahasa Indonesia untuk verifikasi surat Aksara Global Academy dan Duta Bahasa Cilik, layanan permohonan WhatsApp, serta portal anggota. Antarmuka statis dapat diterbitkan melalui GitHub Pages; autentikasi, data persisten, dan berkas privat disediakan oleh Supabase.

## Menyiapkan Supabase

1. Buat proyek Supabase dan jalankan `supabase/migrations/20261212000000_initial_schema.sql` melalui SQL Editor atau Supabase CLI (`supabase db push`).
2. Salin URL proyek dan **anon/public key** ke `config.js`. Nilai ini memang digunakan pada peramban. Jangan pernah menaruh `service_role` key di berkas situs.
3. Buat akun administrator melalui Authentication → Users. Setelah itu daftarkan UUID akun tersebut di SQL Editor:

   ```sql
   insert into public.admin_users (user_id)
   values ('UUID-AKUN-ADMIN');
   ```

4. Pasang Supabase CLI, tautkan proyek, lalu terbitkan Edge Function:

   ```sh
   supabase login
   supabase link --project-ref REF_PROYEK
   supabase functions deploy manage-participant
   ```

   Fungsi memakai `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` yang disediakan oleh lingkungan Edge Functions. Fungsi memeriksa sesi serta peran admin sebelum membuat akun peserta.
5. Atur nomor WhatsApp tujuan pada menu **Login Admin → Pengaturan**. Nomor disimpan dengan kode negara, hanya angka.
6. Untuk pengujian lokal, sajikan direktori ini melalui server statis (misalnya `python -m http.server 8000`) dan isi konfigurasi Supabase terlebih dahulu.

## Penerbitan GitHub Pages

Workflow `.github/workflows/pages.yml` menerbitkan isi repositori ketika ada push ke `main`. Di pengaturan repositori, buka **Settings → Pages**, pilih **GitHub Actions** sebagai sumber penerbitan. Tautan QR menggunakan URL halaman yang sedang aktif dan parameter `?id=...`, sehingga dapat digunakan pada root domain maupun URL subdirektori GitHub Pages.

## Alur administrasi

- Admin membuat surat; ID verifikasi dan QR dapat langsung diunduh sebelum PDF final tersedia.
- Admin mengunggah PDF dan dapat mengubah status surat. File surat disimpan dalam bucket privat; kebijakan penyimpanan hanya mengizinkan pembacaan selama surat aktif dan terdaftar.
- Admin membuat atau memperbarui akun peserta melalui Edge Function. Kata sandi ditangani Supabase Auth, bukan disimpan dalam tabel profil. Peserta hanya dapat membaca profil dan formulir PDF miliknya setelah masuk dan berstatus aktif.
- Pengaturan WhatsApp dapat dibaca untuk formulir layanan, tetapi hanya admin yang dapat mengubahnya.

**Catatan keamanan:** masukkan UUID admin tepercaya saja ke tabel `admin_users`. Terapkan HTTPS dan kebijakan akses akun admin yang kuat di proyek Supabase. Tautan unduhan PDF verifikasi dan formulir peserta bersifat sementara (30 menit).
