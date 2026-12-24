# Checkpoint 6: Paket B selesai

2026-12-24 · Iwan Herdian

Checkpoint keenam, setelah [checkpoint 5](checkpoint-fase5.md). Semua kelompok Paket B sudah selesai:

- **Interactive Report lanjutan**: kelompok dan total, sorot, ringkasan sebagai tabel atau grafik.
- **Faceted search**: saringan dengan jumlah baris per nilai di samping laporan.
- **Runtime**: activity log semua pengguna, collections (padanan `APEX_COLLECTION`), penanganan error per aplikasi.
- **Keamanan**: kode developer kini login sebagai role workspace (BUG-015, S1, ditutup).
- **Multi-bahasa**: terjemahan ID/EN untuk teks developer dan teks bawaan pandawapex.
- **Tampilan**: kartu dan content row dengan foto, tombol aksi, dan kotak cari; tema per aplikasi (warna, mode gelap, logo).
- **Builder**: tata letak seret-dan-lebar di Page Designer dan kunci halaman antar developer.

Semua 30 must-have tetap terpenuhi. Referensinya ada di [panduan-pengguna.md](panduan-pengguna.md), bagian 7 (Tata letak,
Kunci halaman, Kelompok dan total, Sorot dan ringkasan, Faceted search) dan bagian *Collections*, *Penanganan error*,
*Terjemahan*, *Tampilan (theme)*, *Aktivitas*.

| Ukuran | Checkpoint 5 (2026-12-20) | Checkpoint 6 (2026-12-24) |
| --- | --- | --- |
| Repo | PR #35–#40 | + PR #41–#55 |
| Tes integrasi (`npm test`) | 395 lulus | **490 lulus**, 0 gagal |
| Tes browser (Playwright, 1440 + 390 px) | 186 lulus, 2 dilewati | **220 lulus**, 2 sengaja dilewati, axe WCAG 2.2 AA bersih |
| Feature parity | 81.2 / 100 | **92.5 / 100** |
| Must-have | 30 dari 30 | **30 dari 30** |
| Cakupan komponen APEX nyata (sensus 35 aplikasi contoh) | 85.2% | **86.8%** (region 80.8%) |
| Migrasi database terakhir | `0012` | **`0019_page_locks.sql`** |
| Bug S1/S2 terbuka | 0 | **0** |

Sensus naik karena Interactive Report kini dihitung penuh (kelompok, agregat, sorot, ringkasan, laporan tersimpan), kartu
dihitung penuh (gambar, aksi, cari), dan faceted search didukung. Interactive Grid, content row, list, breadcrumb, dan
grafik masih dihitung parsial.

## Yang ada di checkpoint ini

| PR | Isi |
| --- | --- |
| #41 | Wizard: kolom `numeric` di form mendapat `format: number` (catatan checklist checkpoint 5 bagian E) |
| #42 | Catatan bagian E: report dan grid wizard tanpa kolom nama/tipe berkas; **Region** dan **Grid master** dipilih dari daftar di Page Designer |
| #43 | **Kelompok & total** di Interactive Report: control break 2 tingkat, agregat per kelompok dan total |
| #44 | **Sorot** baris/sel dan **Ringkasan** (tabel, grafik batang, lingkaran); filter menerima `10.000.000` |
| #45 | **Faceted search**: checkbox, radio, rentang, cari teks, dengan jumlah baris per nilai. Contoh emp halaman 8 |
| #46 | **Activity log** semua pengguna dan halaman **Aktivitas** di builder. Migrasi `0013` |
| #47 | **Collections** (`rpx_rt.collection_*`, view `rpx_rt.collections`). Contoh emp halaman 9. Perbaikan BUG-016. Migrasi `0014` |
| #48 | **Perbaikan keamanan BUG-015 (S1)**: kode developer login sebagai role workspace. Migrasi `0015`; perintah `rpx ws login` |
| #49 | **Penanganan error** per aplikasi (`error_handling:`); alamat `rpx.js`/CSS berversi, Ctrl+F5 tidak perlu lagi. Migrasi `0016` |
| #50 | **Kartu dan content row lengkap**: foto dari kolom `bytea`, tombol aksi, kotak cari. Contoh emp halaman 10 **Direktori** |
| #51 | **Terjemahan ID/EN**: `languages`, `translations`, `text_messages`, halaman **Terjemahan**, `rpx app texts`. Migrasi `0017` |
| #52 | Teks bawaan pandawapex (±370 teks) ikut bahasa halaman |
| #53 | **Tampilan (theme) per aplikasi**: warna utama, mode terang/gelap/ikuti perangkat, kepadatan, sudut, navigasi, logo. Migrasi `0018` |
| #54 | **Tata letak** seret-dan-lebar di Page Designer dan **kunci halaman**. Migrasi `0019` |
| #55 | Dokumen ini; sensus komponen diperbarui |

Bug sejak checkpoint 5: BUG-015 (S1, kode developer bisa keluar dari role workspace) dan BUG-016 (S3, `set_item` dengan
null). Keduanya sudah diperbaiki dengan tes. Tidak ada S1/S2 yang terbuka (lihat `replica/bugs.md`).

## Memperbarui dari checkpoint 5

Untuk laptop Windows (Cmder + PostgreSQL portable) yang sudah memakai checkpoint 5 atau PR sesudahnya. Data dan
aplikasi buatan sendiri tetap ada. Langkah ini aman dijalankan berulang.

1. **Buka Cmder dan masuk ke folder repo.**
   ```cmd
   cd /d D:\pandawapex
   ```
2. **Ambil versi terbaru dan pasang dependensinya.** Ada satu paket baru (`pg-connection-string`, dari PR #48).
   ```cmd
   git checkout main
   git pull
   npm install
   ```
   Hasil `npm install`: `added ... packages` atau `up to date`, tanpa `ERR!`.
3. **Nyalakan PostgreSQL** (bila belum).
   ```cmd
   D:\Software\PGSQL\start-pg.bat
   ```
4. **Pasang migrasi database.** Langkah ini **wajib**: tanpa migrasi, halaman aplikasi dan builder gagal dimuat.
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: baris `applied 0013_activity_log.sql` sampai `applied 0019_page_locks.sql` untuk yang belum terpasang, atau
   `database is up to date` bila sudah semua.
5. **Pasang ulang aplikasi contoh emp.** Langkah ini menambah halaman 8–10, foto contoh, terjemahan Inggris, penanganan
   error, dan tema contoh.
   ```cmd
   set "RPX_DEMO_PASSWORD=coba-lokal-123"
   npm run rpx -- demo setup
   ```
   Hasil: `demo ready: ...`. Perintah ini menimpa perubahan Anda pada **aplikasi contoh emp** saja; aplikasi buatan
   sendiri (mis. **Uji Grid**) dan aplikasi DEMO tidak tersentuh.
6. **Jalankan.**
   ```cmd
   start-lokal.cmd
   ```
   Hasil: `Server listening at http://127.0.0.1:8080`. Biarkan jendela ini terbuka. Sejak PR #49, browser mengambil
   `rpx.js` dan CSS terbaru sendiri; Ctrl+F5 tidak perlu lagi.

Bila halaman aplikasi menampilkan kesalahan tentang **kata sandi role workspace** (`password authentication failed for
user "ws_..."`), jalankan `npm run rpx -- ws login demo` (ganti `demo` dengan nama workspace), lalu jalankan ulang
server. Penjelasannya di [operasional.md bagian 5](operasional.md#5-role-workspace).

Instalasi dari nol tetap mengikuti langkah 1–8 di [checkpoint-fase1.md](checkpoint-fase1.md#instalasi-sekali-saja),
lalu langkah 4–6 di atas.

## Alamat dan akun

| Yang dibuka | Alamat | Login |
| --- | --- | --- |
| Builder | http://localhost:8080/builder | workspace `demo`, user `admin`, kata sandi `RPX_DEMO_PASSWORD` |
| Data Karyawan | http://localhost:8080/r/demo/emp | `admin` (boleh semua), `staf` (grid tanpa hapus), `tamu` (hanya lihat); kata sandi sama |
| DEMO Permintaan Barang | http://localhost:8080/r/pandawa/demo | lihat checkpoint 1 |

## Checklist checkpoint 6

Centang setelah dicoba di laptop. Sekitar 45 menit. Bagian E (builder) bisa dijalankan bersama Claude lewat browser
bawaan Claude desktop seperti di checkpoint sebelumnya.

**A. Interactive Report lanjutan (login `admin`, halaman Karyawan)**

- [ ] **Kelompok & total** → Kelompokkan per *Departemen*: baris dikelompokkan dengan judul per departemen. Tambah **Jumlah** dari *Gaji*: subtotal per departemen dan total di halaman terakhir
- [ ] **Sorot** → Gaji ≥ `10.000.000`, warna kuning, seluruh baris: baris itu berwarna, chip sorotan tampil
- [ ] **Ringkasan** → Ringkas per *Departemen*, *Banyaknya*, *Grafik batang*: grafik tampil; **Tampilkan sebagai tabel** memberi angkanya; **Kembali ke baris laporan**
- [ ] **Laporan** → simpan sebagai laporan pribadi "Per departemen", **Atur ulang**, buka lagi: kelompok, sorotan, dan agregat kembali

**B. Faceted search (menu Cari karyawan, halaman 8)**

- [ ] Centang satu departemen: laporan di kanan menyusut tanpa halaman dimuat ulang; angka di sebelah nilai facet lain ikut berubah
- [ ] Gaji **Dari** `7.000.000` **Sampai** `10.000.000`, Enter: hanya gaji dalam rentang itu
- [ ] **Hapus semua**: kembali ke semua baris

**C. Runtime**

- [ ] **Usulan gaji** (halaman 9): tambah usulan untuk dua karyawan, ganti salah satunya, **Ajukan semua**: daftar kosong lagi dan pesan sukses tampil
- [ ] **Departemen dan tim** (halaman 7): hapus departemen yang masih punya karyawan, **Simpan**: pesan ramah dari spec (bukan pesan database)
- [ ] Builder → beranda aplikasi emp → **Aktivitas**: permintaan barusan ada, per halaman dan per pengguna; centang **Hanya yang gagal**

**D. Tampilan dan bahasa**

- [ ] **Direktori** (halaman 10): kartu dengan foto untuk tiga karyawan; cari `gudang`; tombol **Ubah** membuka form karyawan itu sebagai dialog
- [ ] Klik **EN** di kanan atas: judul, menu, tombol (Search, Filter, Sign out) berbahasa Inggris; pilihan tetap di halaman lain; kembali ke **ID**
- [ ] Logo dan warna hijau toska tampil di header. Ubah Windows ke mode gelap (Settings → Personalization → Colors → *Dark*): aplikasi ikut gelap setelah dimuat ulang. Kembalikan bila perlu

**E. Builder (developer)**

- [ ] Beranda aplikasi emp → **Tampilan**: ganti warna utama ke `#f59e0b`: ditolak dengan saran warna yang lolos; pakai sarannya, **Simpan**, buka aplikasi: warnanya berubah. Kembalikan ke `#0f766e`
- [ ] **Terjemahan** → bahasa EN, **Hanya yang belum diterjemahkan**: daftar teks dan progres tampil
- [ ] Page Designer halaman 5 → tab **Tata letak**: seret *Pintasan* ke kiri *Karyawan terbaru*, lalu tarik tepi kanannya; jalankan halaman 5: urutan dan lebarnya mengikuti
- [ ] Tata letak dengan keyboard: Tab ke tombol → pada satu region, Enter dua kali: region pindah dua langkah, fokus tetap di tombol
- [ ] **Developer** → tambah developer `budi` (bukan administrator). Di jendela *incognito* login builder sebagai `budi`, buka halaman 5, isi **Catatan kunci**, **Kunci halaman**
- [ ] Kembali sebagai `admin`: halaman 5 bertanda *Dikunci budi* di beranda aplikasi; Page Designer halaman 5 baca saja; **Buka kunci milik budi** membukanya

Catatan yang muncul saat mencoba bisa langsung ditulis di chat; perbaikannya dikerjakan sebelum paket berikutnya dimulai.

## Yang belum ada

| Belum | Sementara |
| --- | --- |
| Pilihan baris (checkbox) di content row | tombol aksi per baris |
| Menu Actions di Interactive Grid (filter, agregat, unduh, laporan tersimpan) | cari, urut, halaman di grid; fitur itu di Interactive Report |
| Pivot dan beberapa ukuran sekaligus di Ringkasan | satu ukuran per ringkasan; query SQL sendiri |
| Jenis grafik selain batang dan lingkaran | region chart batang/lingkaran |
| Template options per region/tombol; CSS sendiri per aplikasi | tema per aplikasi |
| Format angka/tanggal per bahasa | format id-ID untuk semua bahasa |
| Memindah item antar region di Tata letak; kunci halaman yang berakhir sendiri | ubah `region` lewat spec; buka kunci manual |
| SQL Workshop | psql / DBeaver |
| REST data source; email SMTP (`APEX_MAIL`) | query tabel; kirim email dari luar pandawapex |
| Diff antar versi spec | unduh dua versi dari riwayat, bandingkan di Git |
| Plugin / template component sendiri | region dynamic content |
| Importer `.apx` dan konverter aplikasi APEX lama | porting manual (pola di `examples/demo-permintaan/PORTING.md`) |
| Event dynamic action *focus*, *after refresh*, *custom*; *Execute JavaScript* | `change`, tombol `defined_by_da`; aksi bawaan atau `execute_server_code` |
| Berkas di object storage (S3/R2) | kolom `bytea` |

## Sesudah Paket B

Semua fitur *must* dan hampir semua *should* sudah ada. Sisa di `replica/features.csv` adalah satu *should* parsial
(content row) dan fitur *could*. Usulan urutan berikutnya, dipilih menurut aplikasi PANDAWA yang paling dekat untuk
di-porting:

| Pilihan | Isi | Perkiraan |
| --- | --- | --- |
| Pilot porting kedua | satu aplikasi APEX PANDAWA nyata (mis. bagian kecil SIPP atau FRITS) di-porting ke spec, untuk menemukan celah yang benar-benar terpakai | ±2–3 sesi |
| Pelengkap runtime | pilihan baris content row; menu Actions Interactive Grid; grafik garis dan area | ±2–3 sesi |
| Integrasi | email SMTP (`APEX_MAIL`); REST data source | ±2 sesi |
| Alat developer | SQL Workshop (SQL Commands, Object Browser); diff antar versi spec | ±2–3 sesi |
| Migrasi | importer `.apx` (bila lisensi APEXlang mengizinkan) dan konverter PL/SQL → PL/pgSQL | proyek tersendiri |

Rekomendasi: mulai dari **pilot porting kedua**. Fitur yang tersisa lebih baik dipilih dari celah yang ditemukan saat
porting daripada dari daftar fitur APEX.

## Tag checkpoint

Tag dibuat **setelah PR #55 (dokumen ini) di-merge**, dari laptop:

```cmd
cd /d D:\pandawapex
git checkout main
git pull
git log -1 --oneline
git tag -a fase6-checkpoint -m "Checkpoint 6: Paket B selesai (PR #41-#55)"
git push origin fase6-checkpoint
```

`git log -1` harus menampilkan commit merge PR #55. Untuk kembali melihat kode pada checkpoint ini nanti:
`git checkout fase6-checkpoint` (kembali ke versi terbaru dengan `git checkout main`).
