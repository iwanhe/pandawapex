# Checkpoint 4: region tambahan dan Interactive Grid

2026-12-11 · Iwan Herdian

Checkpoint keempat, setelah [checkpoint 3](checkpoint-fase3.md). Halaman sekarang punya **region list, content row,
kartu, tab, dan dynamic content**, serta **Interactive Grid**: tabel yang diedit langsung di selnya, dengan validasi per
baris, hak tambah/ubah/hapus terpisah, dan pasangan master-detail. Halaman grid bisa dibuat dari wizard **Tambah
halaman**. Dengan ini **semua 30 must-have** terpenuhi. Referensinya ada di
**[panduan-pengguna.md → Interactive Grid](panduan-pengguna.md#interactive-grid-edit-langsung-di-tabel)** dan bagian
region di atasnya.

| Ukuran | Checkpoint 3 (2026-11-21) | Checkpoint 4 (2026-12-11) |
| --- | --- | --- |
| Repo | PR #17–#26 (main `f068525`) | + PR #27–#34 |
| Tes integrasi (`npm test`) | 220 lulus | **333 lulus**, 0 gagal |
| Tes browser (Playwright, 1440 + 390 px) | 132 lulus, 2 dilewati | **168 lulus**, 2 sengaja dilewati, axe WCAG 2.2 AA bersih |
| Feature parity | 71.0 / 100 | **75.0 / 100** |
| Must-have | 29 dari 30 | **30 dari 30** |
| Cakupan komponen APEX nyata (sensus 35 aplikasi contoh) | 82.1% | **85.2%** |
| Migrasi database terakhir | `0007` | **`0010_grid_columns.sql`** |

## Yang ada di checkpoint ini

| PR | Isi |
| --- | --- |
| #27 | Teks dari kotak isian builder disimpan dengan LF, bukan CRLF (BUG-011) |
| #28 | Tindak lanjut checklist checkpoint 3: `items_to_return` dikosongkan saat kode server gagal; arti istilah di bawah daftar masalah spec |
| #29 | **Region list, content row, dan kartu**; jenis halaman **Kartu** di wizard; contoh emp halaman 5 *Ringkasan*; lebar kolom grid 1–12 (BUG-012). Migrasi `0008` |
| #30 | **Region selector** (tab atau tautan ke region) dan **dynamic content** (HTML dari PL/pgSQL); contoh emp halaman 5 (tab Rincian) dan 3 (Isi halaman). Migrasi `0009` |
| #31 | **Interactive Grid** yang bisa diedit: ubah sel, tambah baris, tandai hapus, simpan sekali dalam satu transaksi, perubahan orang lain tidak tertimpa; contoh emp halaman 6 *Edit cepat*. Migrasi `0010` |
| #32 | Grid yang aman disimpan: hak tambah/ubah/hapus per operasi (`operations`), validasi halaman per baris grid; akun contoh `staf` |
| #33 | **Master-detail**: grid detail mengikuti baris yang dipilih di grid master; wizard **Tambah halaman → Interactive Grid** (opsional dengan tabel detail); tombol **Kolom** di Page Designer; contoh emp halaman 7 *Departemen dan tim* |
| #34 | Dokumen ini |

Bug baru sejak checkpoint 3: BUG-011 dan BUG-012, keduanya sudah diperbaiki (lihat `replica/bugs.md`).

## Memperbarui dari checkpoint 3

Untuk laptop Windows (Cmder + PostgreSQL portable) yang sudah memakai checkpoint 3. Data dan aplikasi buatan sendiri
tetap ada.

1. **Buka Cmder dan masuk ke folder repo.**
   ```cmd
   cd /d D:\pandawapex
   ```
2. **Ambil versi terbaru dan pasang dependensinya.**
   ```cmd
   git checkout main
   git pull
   npm install
   ```
   Hasil `npm install`: `up to date` atau `added/changed ... packages`, tanpa `EBADENGINE`.
3. **Nyalakan PostgreSQL** (bila belum).
   ```cmd
   D:\Software\PGSQL\start-pg.bat
   ```
4. **Pasang migrasi database.** Langkah ini **wajib**: tanpa migrasi `0008`–`0010`, halaman dengan kartu, tab, dynamic
   content, atau grid gagal dimuat.
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `applied 0008_region_content_row.sql`, `0009_region_selector_dynamic.sql`, `0010_grid_columns.sql` (yang
   belum terpasang saja), atau `database is up to date` bila sudah pernah dijalankan.
5. **Pasang ulang aplikasi contoh emp** supaya halaman 5–7 dan akun `staf` ikut.
   ```cmd
   set "RPX_DEMO_PASSWORD=coba-lokal-123"
   npm run rpx -- demo setup
   ```
   Hasil: `demo ready: ...` yang menyebut akun `admin` (grup SDM, SDM_ADMIN), `staf`, dan `tamu`. Perintah ini menimpa
   perubahan Anda pada **aplikasi contoh emp** saja; aplikasi buatan sendiri dan aplikasi DEMO tidak tersentuh.
6. **Jalankan.**
   ```cmd
   start-lokal.cmd
   ```
   Hasil: `Server listening at http://127.0.0.1:8080`. Biarkan jendela ini terbuka.
7. **Muat ulang browser dengan Ctrl+F5** supaya `rpx.js` dan CSS terbaru dipakai, bukan versi lama dari cache.

Bila langkah 4 menampilkan `PostgreSQL tidak bisa dihubungi`, PostgreSQL belum menyala; ulangi langkah 3.

Instalasi dari nol tetap mengikuti langkah 1–8 di [checkpoint-fase1.md](checkpoint-fase1.md#instalasi-sekali-saja),
lalu langkah 4–6 di atas.

## Alamat dan akun

| Yang dibuka | Alamat | Login |
| --- | --- | --- |
| Builder | http://localhost:8080/builder | workspace `demo`, user `admin`, kata sandi `RPX_DEMO_PASSWORD` |
| Data Karyawan | http://localhost:8080/r/demo/emp | `admin` (boleh semua), `staf` (grid tanpa hapus), `tamu` (hanya lihat); kata sandi sama |
| DEMO Permintaan Barang | http://localhost:8080/r/pandawa/demo | lihat checkpoint 1 |

## Checklist checkpoint 4

Centang setelah dicoba di laptop. Sekitar 25 menit.

**Region baru (pengguna, login `admin`)**

- [ ] Menu **Ringkasan** (halaman 5): kartu per departemen dengan jumlah orang dan total gaji, daftar *Karyawan terbaru*
- [ ] Di halaman 5, region *Rincian*: pindah tab *Per jabatan* / *Masa kerja terlama* dengan klik dan dengan panah kiri/kanan; tab *Masa kerja terlama* berisi HTML dari PL/pgSQL (dynamic content)
- [ ] **Tentang aplikasi** (halaman 3): tautan di region *Isi halaman* menggulir ke region yang dipilih
- [ ] Buka halaman 5 di DevTools mode ponsel (390 px): kartu tersusun satu kolom dan tetap terbaca

**Interactive Grid (pengguna)**

- [ ] **Edit cepat** (halaman 6): ubah nama dan gaji dua karyawan, tambah satu baris, tandai satu untuk dihapus, **Simpan**: pesan jumlah baris yang disimpan
- [ ] Kerjakan satu perubahan hanya dengan keyboard: panah ke sel, Enter untuk edit, Tab ke sel berikutnya, Esc batal
- [ ] Kosongkan Nama lalu **Simpan**: tidak ada yang tersimpan, sel ditandai merah, klik pesannya pindah ke sel itu
- [ ] Beri dua karyawan nama yang sama: ditolak dengan pesan *Nama ini sudah dipakai karyawan lain.*
- [ ] Buka halaman 6 di dua tab, ubah baris yang sama dan simpan di keduanya: tab kedua ditolak dan diminta memuat ulang
- [ ] Ubah satu sel lalu klik menu lain: browser meminta konfirmasi
- [ ] Logout, login sebagai `staf`: bisa menambah dan mengubah, tidak ada tombol **Hapus** pada baris lama
- [ ] Login sebagai `tamu`: menu Edit cepat dan Departemen dan tim tidak tampil

**Master-detail (pengguna, login `admin`)**

- [ ] **Departemen dan tim** (halaman 7): baris departemen pertama terpilih, grid Tim di bawahnya hanya berisi anggotanya
- [ ] Klik tombol **Tim** pada departemen lain: judul detail dan isinya berganti; pilihan tetap setelah muat ulang
- [ ] Tambah baris di grid Tim, simpan: karyawan baru masuk ke departemen yang dipilih (cek di halaman Karyawan)
- [ ] Ubah satu sel Tim tanpa menyimpan, lalu klik **Tim** di departemen lain: browser meminta konfirmasi
- [ ] Coba halaman 7 di mode ponsel (390 px): kedua grid bisa digulir ke samping dan tetap bisa diedit

**Builder (developer)**

- [ ] Builder → aplikasi buatan sendiri → **Tambah halaman → Interactive Grid** dari satu tabel: halaman jalan, kolom wajib dan pilihan LOV sesuai tipe tabel
- [ ] Ulangi dengan **Tabel detail** yang punya foreign key ke tabel pertama: halaman berisi dua grid master-detail
- [ ] Pilih tabel detail tanpa foreign key ke tabel utama: ditolak dengan alasannya, tidak ada halaman dibuat
- [ ] Buka halaman grid di Page Designer: region grid punya tombol **Kolom**; tambah satu kolom, **Jalankan halaman**: kolom baru tampil
- [ ] Tambah halaman **Kartu** dari query SQL: kartu tampil dengan judul dari kolom teks pertama

Catatan yang muncul saat mencoba bisa langsung ditulis di chat; perbaikannya dikerjakan sebelum langkah berikutnya.

## Yang belum ada

| Belum | Sementara |
| --- | --- |
| Gambar/media dan aksi per kartu; pilihan "tampilkan semua" di tab | kartu teks dengan link; tab satu per satu |
| Event dynamic action lain (*focus*, *lose focus*, *after refresh*, *custom*) | `change` atau tombol `defined_by_da` |
| *Execute JavaScript* | sengaja tidak didukung (Content Security Policy); pakai aksi bawaan atau `execute_server_code` |
| Versi pada alamat `rpx.js`/CSS (*cache busting*) | **Ctrl+F5** sekali setelah setiap pembaruan |
| Drag-drop tata letak; saved report di Interactive Grid; lebar dan urutan kolom laporan | Lebar kolom + Naik/Turun; saved report di Interactive Report (#38) |
| Activity log semua pengguna (bukan hanya sesi yang di-debug) | log debug per sesi dari toolbar developer |

## Tag checkpoint

Tag dibuat **setelah PR #34 (dokumen ini) di-merge**. Bila sesi Claude tidak bisa membuat tag di GitHub, buat dari
laptop:

```cmd
cd /d D:\pandawapex
git checkout main
git pull
git log -1 --oneline
git tag -a fase4-checkpoint -m "Checkpoint 4: region tambahan dan Interactive Grid (PR #27-#34)"
git push origin fase4-checkpoint
```

`git log -1` harus menampilkan commit merge PR #34. Untuk kembali melihat kode pada checkpoint ini nanti:
`git checkout fase4-checkpoint` (kembali ke versi terbaru dengan `git checkout main`).

## Setelah checkpoint 4

| PR | Isi |
| --- | --- |
| #39 | **Sisa Interactive Grid**: **proses per baris** (proses `plpgsql` dengan `region` grid berjalan saat grid disimpan, sekali per baris baru/ubah/hapus, kolom baris sebagai bind dan `:APEX$ROW_STATUS`; `ig_dml` mengatur urutan atau mengganti penyimpanan baris dengan kode sendiri) dan **kolom link** (sel membuka halaman lain atau dialog untuk barisnya). Item file: kotak **Hapus berkas tersimpan**; wizard membuat item file untuk kolom `bytea`. Contoh emp halaman 6: nomor karyawan membuka form, setiap simpan grid tercatat di **Riwayat perubahan** (tabel baru `riwayat_karyawan` di `seed.sql`). Tidak ada migrasi: lihat langkah di bawah tabel |
| #38 | **Laporan tersimpan** di Interactive Report (padanan Saved Reports): tombol **Kolom** (pilih kolom yang tampil) dan **Laporan** (buka, simpan perubahan, ganti nama, hapus, simpan baru). Laporan **pribadi** (bisa dibuka otomatis saat masuk), **publik** (bila diizinkan `saved_reports.public`), dan **laporan utama** oleh developer. **Ada migrasi `0012`**: lihat langkah di bawah tabel |
| #37 | **Toolbar developer** di bawah setiap halaman aplikasi (hanya untuk developer workspace yang masuk ke builder di browser yang sama): pintasan ke builder dan Page Designer halaman itu, **Session** (isi session state), **Debug** nyala/mati; **log debug** di builder (langkah halaman, region, SQL, durasi; tanpa nilai item). **Ada migrasi `0011`**: lihat langkah di bawah tabel |
| #36 | **Angka/tanggal diketik seperti dibaca** (`7.250.000`, `13-12-2026`) lewat `format` pada item number/date/datetime dan kolom grid; **upload berkas** (item `file`, berkas di kolom `bytea`, tautan unduh); pilihan baris grid master, pencarian, dan halaman grid kini **disimpan per halaman** (halaman lain dengan static ID sama tidak ikut berubah). Contoh emp halaman 2 memakai ketiganya. Tidak ada migrasi, tetapi ada paket baru dan kolom contoh baru: lihat langkah di bawah tabel |
| #35 | Tindak lanjut checklist bagian D: jenis **Kartu** dengan Query SQL kini memunculkan kotak query (BUG-013); grid master dari wizard berjudul nama tabel; **Tabel detail** hanya menawarkan tabel yang merujuk tabel utama; kolom pilihan LOV rata kiri; tombol **Kolom** saat semua kolom sudah ada memberi pesan di Page Designer. Tidak ada migrasi; cukup `git pull`, `start-lokal.cmd`, lalu Ctrl+F5 |

**Memperbarui laptop untuk #39** (Cmder, folder repo `D:\pandawapex`). Tidak ada migrasi dan tidak ada paket baru.

1. Ambil kode terbaru:
   ```cmd
   cd /d D:\pandawapex
   git checkout main
   git pull
   ```
2. Nyalakan PostgreSQL bila belum (`D:\Software\PGSQL\start-pg.bat`). Pasang ulang aplikasi contoh emp supaya tabel
   `riwayat_karyawan`, proses per baris, dan kolom link halaman 6 ikut:
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   set "RPX_DEMO_PASSWORD=coba-lokal-123"
   npm run rpx -- demo setup
   ```
   Hasil: `demo ready: ...`. Hanya aplikasi contoh emp yang ditimpa.
3. Jalankan `start-lokal.cmd`, buka aplikasi emp sebagai `admin`, lalu **Ctrl+F5**.
4. Coba di **Edit cepat** (halaman 6): ubah gaji satu karyawan, **Simpan**, lalu muat ulang halaman. Region **Riwayat
   perubahan** di bawah grid menampilkan baris "Diubah" dengan nama dan gaji barunya. Tambah satu baris dan hapus satu
   baris lain, simpan: riwayatnya "Ditambah" (dengan nomor karyawan barunya) dan "Dihapus".
5. Masih di halaman 6: klik nomor di kolom **No.**: form karyawan itu terbuka sebagai dialog. Tutup dengan **Batal**.
   Ubah satu sel tanpa menyimpan, lalu klik nomor lagi: browser meminta konfirmasi dulu.
6. Buka satu karyawan yang punya foto di halaman **Karyawan**: di bawah tautan berkas ada kotak **Hapus berkas
   tersimpan**. Centang, **Simpan**, buka lagi: foto sudah tidak ada.
7. Builder: **Tambah halaman → Report + form** pada tabel yang punya kolom `bytea` (mis. `karyawan`): form-nya berisi
   item **Foto** jenis file, tanpa isian terpisah untuk `foto_nama` dan `foto_mime`.

**Memperbarui laptop untuk #38** (Cmder, folder repo `D:\pandawapex`). Migrasi **wajib**: tanpa `0012`, halaman
yang memuat interactive report gagal dimuat.

1. Ambil kode terbaru:
   ```cmd
   cd /d D:\pandawapex
   git checkout main
   git pull
   ```
2. Nyalakan PostgreSQL bila belum (`D:\Software\PGSQL\start-pg.bat`), lalu pasang migrasi:
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `applied 0012_saved_reports.sql`.
3. Pasang ulang aplikasi contoh emp supaya laporan publik diizinkan di halaman Karyawan:
   ```cmd
   set "RPX_DEMO_PASSWORD=coba-lokal-123"
   npm run rpx -- demo setup
   ```
   Hasil: `demo ready: ...`.
4. Jalankan `start-lokal.cmd`, buka aplikasi emp sebagai `staf`, lalu **Ctrl+F5**.
5. Coba di halaman **Karyawan**: **Kolom**, hilangkan centang *Tanggal masuk* dan *Status*, **Terapkan**. Tambah filter
   Gaji ≥ 10000000. Buka **Laporan**, isi nama "Gaji tinggi", pilih **Publik**, **Simpan**: chip "Laporan: Gaji tinggi"
   tampil. Masuk sebagai `tamu` di jendela *incognito*: "Gaji tinggi" ada di **Laporan > Buka laporan**, tetapi `tamu`
   hanya bisa menyimpan laporan pribadi. Laporan utama: masuk ke builder dulu di browser yang sama (toolbar developer
   tampil), atur laporan, lalu **Laporan > Simpan sebagai laporan baru > Laporan utama**.

**Memperbarui laptop untuk #37** (Cmder, folder repo `D:\pandawapex`). Migrasi **wajib**: tanpa `0011`, halaman
aplikasi gagal dimuat saat debug dinyalakan.

1. Ambil kode terbaru:
   ```cmd
   cd /d D:\pandawapex
   git checkout main
   git pull
   npm install
   ```
2. Nyalakan PostgreSQL bila belum (`D:\Software\PGSQL\start-pg.bat`), lalu pasang migrasi:
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `applied 0011_debug_views.sql`.
3. Jalankan `start-lokal.cmd`. Masuk ke builder (http://localhost:8080/builder), buka aplikasi emp, klik **Jalankan**,
   login sebagai pengguna aplikasi, lalu **Ctrl+F5**.
4. Coba: toolbar gelap muncul di bawah halaman. Klik **Session**: tampil isi session state. Kembali, klik
   **Debug: mati** (menjadi **Debug: nyala**), buka halaman **Ringkasan**, lalu **Lihat debug**: permintaan tadi ada di
   daftar; klik waktunya untuk melihat region dan SQL-nya. Matikan lagi debug-nya.
5. Buka aplikasi di jendela *incognito* tanpa masuk ke builder: toolbar tidak ada.

**Memperbarui laptop untuk #36** (Cmder, folder repo `D:\pandawapex`):

1. Ambil kode dan paket baru (`@fastify/multipart` untuk upload):
   ```cmd
   cd /d D:\pandawapex
   git pull
   npm install
   ```
   Hasil `npm install`: `added 1 package` atau sejenisnya, tanpa `ERR!`.
2. Nyalakan PostgreSQL bila belum (`D:\Software\PGSQL\start-pg.bat`), lalu cek migrasi:
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `database is up to date` (PR ini tidak membawa migrasi).
3. Pasang ulang aplikasi contoh emp supaya kolom `foto`, `foto_nama`, `foto_mime` dan form barunya ikut:
   ```cmd
   set "RPX_DEMO_PASSWORD=coba-lokal-123"
   npm run rpx -- demo setup
   ```
   Hasil: `demo ready: ...`. Hanya aplikasi contoh emp yang ditimpa.
4. Jalankan `start-lokal.cmd`, buka aplikasi emp, lalu **Ctrl+F5**.
5. Coba: buka satu karyawan, ketik gaji `7250000` lalu Tab (menjadi `7.250.000`), ketik tanggal `03022025` (menjadi
   `03-02-2025`), pilih foto PNG di bawah 512 KB, **Simpan**. Buka lagi: tampil "Berkas tersimpan: …" dan namanya bisa
   diunduh. Pilih berkas di atas 512 KB: muncul pesan "Foto terlalu besar: maksimal 512 KB."

## Langkah berikutnya

Sudah dilanjutkan di [checkpoint 5](checkpoint-fase5.md) (PR #35–#40).

1. ~~Catatan dari checklist di atas diperbaiki lebih dulu.~~ Selesai di #35.
2. ~~Format angka/tanggal saat input, upload file (±1 sesi).~~ Selesai di #36.
3. ~~Developer toolbar dan debug.~~ Selesai di #37. ~~Saved report (±1 sesi).~~ Selesai di #38 (Interactive Report).
4. ~~Sisa Interactive Grid: proses per baris dan link kolom (±1 sesi).~~ Selesai di #39, bersama hapus berkas dan
   item file dari wizard.
