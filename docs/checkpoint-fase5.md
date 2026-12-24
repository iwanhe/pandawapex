# Checkpoint 5: alat developer, laporan tersimpan, dan Interactive Grid lengkap

2026-12-20 · Iwan Herdian

Checkpoint kelima, setelah [checkpoint 4](checkpoint-fase4.md). Paket A selesai. Isi checkpoint ini:

- **Isian yang ramah pengguna Indonesia**: angka diketik `7.250.000` dan tanggal diketik `13-12-2026`.
- **Upload berkas** ke kolom `bytea`.
- **Toolbar developer** dan **log debug**.
- **Laporan tersimpan** di Interactive Report.
- **Interactive Grid** lengkap: proses per baris dan kolom link.

Semua 30 must-have tetap terpenuhi. Referensinya ada di [panduan-pengguna.md](panduan-pengguna.md): bagian *Laporan
tersimpan*, *Interactive Grid* (langkah 8–9), *Isian angka/tanggal berformat dan upload berkas*, dan *Developer toolbar
dan debug*.

| Ukuran | Checkpoint 4 (2026-12-11) | Checkpoint 5 (2026-12-20) |
| --- | --- | --- |
| Repo | PR #27–#34 (main `c642f1d`) | + PR #35–#40 |
| Tes integrasi (`npm test`) | 333 lulus | **395 lulus**, 0 gagal |
| Tes browser (Playwright, 1440 + 390 px) | 168 lulus, 2 dilewati | **186 lulus**, 2 sengaja dilewati, axe WCAG 2.2 AA bersih |
| Feature parity | 75.0 / 100 | **81.2 / 100** |
| Must-have | 30 dari 30 | **30 dari 30** |
| Cakupan komponen APEX nyata (sensus 35 aplikasi contoh) | 85.2% | 85.2% (lihat catatan di bawah) |
| Migrasi database terakhir | `0010` | **`0012_saved_reports.sql`** |

Cakupan sensus tidak bergerak karena yang dikerjakan di checkpoint ini adalah perilaku di dalam komponen yang sudah
dihitung. Contohnya Interactive Report dan Interactive Grid tetap dihitung *parsial* sampai control break, agregat,
dan menu Actions ada. *File browse* kini dihitung didukung, tetapi tidak muncul di 35 aplikasi contoh itu.

## Yang ada di checkpoint ini

| PR | Isi |
| --- | --- |
| #35 | Tindak lanjut checklist checkpoint 4 bagian D: jenis **Kartu** dengan Query SQL memunculkan kotak query (BUG-013); judul grid master dari wizard; **Tabel detail** hanya menawarkan tabel yang merujuk tabel utama; kolom LOV rata kiri; pesan saat semua kolom sudah ada |
| #36 | **Format isian**: `format` pada item number/date/datetime dan kolom grid, diketik seperti dibaca (`7.250.000`, `1.234,5`, `13-12-2026`). **Upload berkas**: item `file` ke kolom `bytea` dengan nama, tipe, batas ukuran, dan tautan unduh. Pilihan grid master disimpan per halaman (BUG-014). Paket baru `@fastify/multipart` |
| #37 | **Toolbar developer** di bawah halaman aplikasi untuk developer yang masuk ke builder di browser yang sama: Aplikasi, Ubah halaman, **Session**, **Debug**, **Lihat debug**. **Log debug** di builder: langkah halaman, region, SQL, dan durasi, tanpa nilai item. Migrasi `0011` |
| #38 | **Laporan tersimpan** di Interactive Report: tombol **Kolom** dan **Laporan** (buka, simpan, ganti nama, hapus, simpan baru); laporan pribadi, publik, dan laporan utama dari developer. Migrasi `0012` |
| #39 | **Sisa Interactive Grid**: proses PL/pgSQL **per baris** saat grid disimpan (`:APEX$ROW_STATUS`, `ig_dml`) dan **kolom link**. Item file: kotak **Hapus berkas tersimpan**; wizard membuat item file untuk kolom `bytea`. Contoh emp halaman 6 dengan **Riwayat perubahan** |
| #40 | Dokumen ini |

Bug baru sejak checkpoint 4: BUG-013 dan BUG-014 (keduanya S3), sudah diperbaiki dengan tes. Tidak ada S1/S2 yang
terbuka (lihat `replica/bugs.md`).

## Memperbarui dari checkpoint 4

Untuk laptop Windows (Cmder + PostgreSQL portable) yang sudah memakai checkpoint 4. Data dan aplikasi buatan sendiri
tetap ada.

1. **Buka Cmder dan masuk ke folder repo.**
   ```cmd
   cd /d D:\pandawapex
   ```
2. **Ambil versi terbaru dan pasang dependensinya.** Ada paket baru untuk upload berkas.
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
4. **Pasang migrasi database.** Langkah ini **wajib**: tanpa `0012`, halaman yang memuat Interactive Report gagal
   dimuat; tanpa `0011`, halaman gagal saat debug dinyalakan.
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `applied 0011_debug_views.sql` dan `applied 0012_saved_reports.sql` (yang belum terpasang saja), atau
   `database is up to date` bila sudah pernah dijalankan.
5. **Pasang ulang aplikasi contoh emp.** Langkah ini menambah kolom foto, tabel `riwayat_karyawan`, laporan publik, dan
   halaman 6 yang baru.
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

## Checklist checkpoint 5

Centang setelah dicoba di laptop. Sekitar 30 menit. Bagian E (builder) bisa dijalankan bersama Claude lewat browser
bawaan Claude desktop seperti di checkpoint 4.

**A. Format isian dan berkas (login `admin`, halaman Karyawan → buka satu karyawan)**

- [ ] Gaji tampil dengan titik ribuan (mis. `8.900.000`), tanggal masuk tampil `HH-BB-TTTT` (mis. `08-01-2018`)
- [ ] Ketik gaji `7250000` lalu Tab: menjadi `7.250.000`. Ketik tanggal `03022025`: tanda pisah muncul sendiri (`03-02-2025`). **Simpan**, buka lagi: nilainya tersimpan benar
- [ ] Ketik gaji `1.234,5`: ditolak dengan pesan *harus bilangan bulat*; ketik tanggal `31-02-2025`: ditolak
- [ ] Pilih foto PNG di bawah 512 KB, **Simpan**. Buka lagi: tampil "Berkas tersimpan: …"; klik namanya untuk mengunduh
- [ ] Pilih berkas di atas 512 KB atau berkas `.txt`: ditolak dengan pesan, foto lama tetap
- [ ] Centang **Hapus berkas tersimpan**, **Simpan**, buka lagi: foto sudah tidak ada

**B. Toolbar developer dan debug**

- [ ] Masuk ke builder, buka aplikasi emp, klik **Jalankan**, login sebagai `admin`: toolbar gelap tampil di bawah halaman
- [ ] **Ubah halaman 1** membuka Page Designer halaman itu; **Session** menampilkan isi session state per halaman
- [ ] Klik **Debug: mati** (menjadi **Debug: nyala**), buka **Ringkasan**, klik **Lihat debug**: permintaannya ada; klik waktunya untuk melihat region dan SQL. Matikan lagi debug-nya
- [ ] Buka aplikasi di jendela *incognito* tanpa masuk builder: toolbar tidak ada

**C. Laporan tersimpan (login `staf`, halaman Karyawan)**

- [ ] **Kolom**: hilangkan centang *Tanggal masuk* dan *Status*, **Terapkan**: kedua kolom hilang, chip *Kolom: … dari …* tampil
- [ ] Tambah filter Gaji ≥ 10000000. **Laporan** → nama "Gaji tinggi", **Publik**, **Simpan**: chip "Laporan: Gaji tinggi" tampil
- [ ] **Atur ulang**, lalu buka lagi "Gaji tinggi" dari **Laporan**: kolom dan filter kembali seperti disimpan
- [ ] Login sebagai `tamu` di jendela *incognito*: "Gaji tinggi" ada di **Laporan > Buka laporan**; `tamu` hanya bisa menyimpan laporan pribadi
- [ ] **CSV** saat laporan "Gaji tinggi" terbuka: hanya kolom dan baris yang tampil yang ikut terunduh

**D. Interactive Grid (login `admin`, Edit cepat = halaman 6)**

- [ ] Ubah gaji satu karyawan dengan `7.500.000`, **Simpan**: tersimpan; region **Riwayat perubahan** menampilkan baris "Diubah"
- [ ] Tambah satu baris dan hapus satu baris lain, **Simpan**: riwayat "Ditambah" (dengan nomor barunya) dan "Dihapus"
- [ ] Klik nomor di kolom **No.**: form karyawan itu terbuka sebagai dialog; tutup dengan **Batal**
- [ ] Ubah satu sel tanpa menyimpan, lalu klik nomor lagi: browser meminta konfirmasi dulu
- [ ] **Departemen dan tim** (halaman 7) dan halaman lain di **Uji Grid** yang memakai static ID sama: pilihan departemen di satu halaman tidak terbawa ke halaman lain

**E. Builder (developer)**

- [ ] **Tambah halaman → Report + form** pada tabel yang punya kolom `bytea`: form berisi item jenis **file**, tanpa isian terpisah untuk kolom nama dan tipe berkas
- [ ] Page Designer: ubah **Format** item angka menjadi `integer`, **Jalankan halaman**: isian menerima `7.250.000`
- [ ] Page Designer, region grid: tambah proses `plpgsql` dengan **Region** = grid itu; simpan grid di aplikasi: prosesnya berjalan per baris (cek lewat **Lihat debug**)
- [ ] Beranda aplikasi → **Log debug**: daftar permintaan, saring per halaman, buka rinciannya, **Hapus semua log debug**

Catatan yang muncul saat mencoba bisa langsung ditulis di chat; perbaikannya dikerjakan sebelum Paket B dimulai.

## Yang belum ada

| Belum | Sementara |
| --- | --- |
| Control break, agregat, highlight, dan tampilan chart/group by di Interactive Report | query SQL report dengan `group by`; region chart |
| Menu Actions di Interactive Grid (filter, agregat, unduh, laporan tersimpan); lebar dan urutan kolom laporan | cari, urut, dan halaman di grid; laporan tersimpan di Interactive Report |
| Faceted search | filter Interactive Report |
| Gambar/media dan aksi per kartu atau content row; pilihan "tampilkan semua" di tab | kartu teks dengan link; tab satu per satu |
| Event dynamic action lain (*focus*, *lose focus*, *after refresh*, *custom*) | `change` atau tombol `defined_by_da` |
| *Execute JavaScript* | sengaja tidak didukung (Content Security Policy); pakai aksi bawaan atau `execute_server_code` |
| Versi pada alamat `rpx.js`/CSS (*cache busting*) | **Ctrl+F5** sekali setelah setiap pembaruan |
| Activity log semua pengguna; collections (`APEX_COLLECTION`); error handling function per aplikasi | log debug per sesi dari toolbar developer; tabel sendiri; halaman error bawaan |
| Terjemahan ID/EN | teks satu bahasa di spec |
| Template/theme yang bisa dipilih per aplikasi | design system bawaan pandawapex |
| Drag-drop tata letak; kunci halaman antar developer | Lebar kolom + Naik/Turun; simpan kedua ditolak bila bentrok |
| Berkas di object storage (S3/R2) | kolom `bytea` di tabel aplikasi |

## Rencana Paket B

Perkiraan **13–14 sesi**, dari fitur yang masih *no* atau *partial* di `replica/features.csv`. Urutannya bisa diubah
sesuai aplikasi PANDAWA yang paling dekat untuk di-porting.

| Kelompok | Isi | Perkiraan |
| --- | --- | --- |
| Interactive Report lanjutan | control break, agregat, highlight; tampilan chart/group by | ±2 sesi |
| Pencarian | faceted search | ±1–2 sesi |
| Runtime | activity log semua pengguna; collections; error handling function per aplikasi | ±2–3 sesi |
| Multi-bahasa | terjemahan ID/EN | ±1–2 sesi |
| Tampilan | template/theme per aplikasi; gambar dan aksi di kartu dan content row | ±2 sesi |
| Builder | drag-drop tata letak di Page Designer; kunci halaman antar developer | ±2 sesi |
| Checkpoint 6 | dokumen dan checklist | 1 sesi |

Belum dihitung, dipilih sesuai kebutuhan: SQL Workshop, email SMTP (`APEX_MAIL`), REST data source, diff antar versi
spec, importer `.apx` dan konverter aplikasi APEX lama, AI pembuat halaman.

## Tag checkpoint

Tag dibuat **setelah PR #40 (dokumen ini) di-merge**. Bila sesi Claude tidak bisa membuat tag di GitHub, buat dari
laptop:

```cmd
cd /d D:\pandawapex
git checkout main
git pull
git log -1 --oneline
git tag -a fase5-checkpoint -m "Checkpoint 5: alat developer, laporan tersimpan, Interactive Grid lengkap (PR #35-#40)"
git push origin fase5-checkpoint
```

`git log -1` harus menampilkan commit merge PR #40. Untuk kembali melihat kode pada checkpoint ini nanti:
`git checkout fase5-checkpoint` (kembali ke versi terbaru dengan `git checkout main`).

## Setelah checkpoint 5

| PR | Isi |
| --- | --- |
| #41 | Wizard **Tambah halaman**: kolom `numeric` di form mendapat `format: number` (diketik `7.250.000`), dari catatan checklist bagian E. Kolom `int` tetap tanpa format. Tidak ada migrasi; berlaku untuk halaman yang dibuat **setelah** pembaruan (halaman lama ubah **Format** di Page Designer) |
| #42 | Catatan bagian E: report dan grid dari wizard tidak lagi menampilkan kolom nama dan tipe berkas (mis. `foto_nama`, `foto_mime`). Di Page Designer, **Region** pada proses dan validasi serta **Grid master** dipilih dari daftar region halaman, tidak diketik. Tidak ada migrasi; berlaku untuk halaman wizard yang dibuat setelah pembaruan |
| #43 | **Paket B sesi 1**: **Kelompok & total** di Interactive Report: control break sampai 2 tingkat, agregat (jumlah, rata-rata, minimum, maksimum, banyaknya) per kelompok dan total, ikut laporan tersimpan. Tidak ada migrasi |
| #44 | **Paket B sesi 2**: **Sorot** (warnai baris atau sel yang memenuhi syarat) dan **Ringkasan** (satu nilai per kelompok sebagai tabel, grafik batang, atau lingkaran) di Interactive Report; filter menerima angka seperti dibaca (`10.000.000`). Tidak ada migrasi |
| #45 | **Paket B sesi 3**: **faceted search**. Region `faceted_search` di samping laporan: facet checkbox, radio, rentang (pilihan tetap atau isian dari-sampai), dan cari teks, dengan jumlah baris per nilai. Contoh emp halaman 8 **Cari karyawan**. Tidak ada migrasi |
| #46 | **Paket B runtime sesi 1**: **activity log**. Setiap permintaan semua pengguna aplikasi tercatat (halaman, jenis, pengguna, status, durasi, keterangan gagal, tanpa nilai isian); builder **Aktivitas** dengan ringkasan, per halaman, per pengguna, dan permintaan terbaru. **Migrasi `0013`** (wajib `db migrate`); `RPX_ACTIVITY_DAYS` (bawaan 30) |
| #47 | **Paket B runtime sesi 2**: **collections** (padanan `APEX_COLLECTION`): daftar bernama per sesi pengguna lewat `rpx_rt.collection_*` dan view `rpx_rt.collections`, tampil di **Session** toolbar developer. Contoh emp halaman 9 **Usulan gaji**. Perbaikan `set_item(…, null)` (BUG-016). **Migrasi `0014`** (wajib `db migrate`), lalu `demo setup` untuk halaman 9 |
| #48 | **Perbaikan keamanan BUG-015 (S1)**: kode developer kini login sebagai role workspace (koneksi tersendiri per workspace), sehingga `reset role` atau `set_config('role', …)` tidak bisa lagi berjalan sebagai superuser. **Migrasi `0015`** (wajib `db migrate`); perintah baru `rpx ws login <workspace>`; lihat [operasional.md bagian 5](operasional.md#5-role-workspace) |
| #49 | **Paket B runtime sesi 3**: **penanganan error** per aplikasi (`error_handling:` di spec atau Properti aplikasi: pesan per constraint, fungsi PL/pgSQL dengan `rpx_rt.error()`, kode referensi pengganti pesan database). **Migrasi `0016`** (wajib `db migrate`), lalu `demo setup` untuk contoh emp. Sejak PR ini `rpx.js`/CSS berversi: **Ctrl+F5 tidak perlu lagi** setelah memperbarui |
| #50 | **Paket B tampilan sesi 1**: **kartu dan content row lengkap**: gambar dari kolom `bytea` (`display.image`), sampai 3 tombol aksi per kartu/baris (`display.actions`), dan kotak cari (`display.search`). Contoh emp halaman 10 **Direktori** dan halaman 5. Tidak ada migrasi; jalankan `demo setup` untuk halaman 10 dan foto contoh |
| #51 | **Paket B tampilan sesi 2**: **terjemahan ID/EN**: `languages`, `translations`, dan `text_messages` di spec; pilihan **ID · EN** di kanan atas (diingat per aplikasi, sebelum memilih mengikuti bahasa browser); halaman **Terjemahan** di builder; `rpx_rt.msg`, `&APP_TEXT$NAMA.`, `:APP_LANG`; `rpx app texts`. Contoh emp dengan bahasa Inggris. **Migrasi `0017`** (wajib `db migrate`), lalu `demo setup`. Teks bawaan pandawapex masih bahasa Indonesia |
| #52 | **Paket B tampilan sesi 3**: **teks bawaan pandawapex ikut bahasa halaman** (tombol, toolbar laporan, nomor baris dan halaman, pesan validasi bawaan, login, halaman error, teks grid dan dialog di browser), ±370 teks dengan bahasa Inggris; developer bisa mengganti kata lewat `translations`. Tanpa migrasi |
| #53 | **Paket B tampilan sesi 4**: **tampilan (theme) per aplikasi**: warna utama, mode terang/gelap/ikuti perangkat, kepadatan, sudut, navigasi, logo; halaman **Tampilan** di builder dengan pratinjau langsung dan pemeriksaan kontras. Contoh emp memakai hijau toska, logo, dan mode ikuti perangkat. **Migrasi `0018`** (wajib `db migrate`), lalu `demo setup` |
| #54 | **Paket B builder**: tab **Tata letak** di Page Designer (seret untuk memindah region/item, tarik tepi kanan untuk lebar, tombol langkah demi langkah untuk keyboard; langsung disimpan) dan **kunci halaman** antar developer (catatan, tanda di beranda aplikasi, simpan developer lain ditolak; administrator bisa membuka kunci). **Migrasi `0019`** (wajib `db migrate`) |
| #55 | Checkpoint 6: lihat [checkpoint-fase6.md](checkpoint-fase6.md) |

Sudah dilanjutkan di [checkpoint 6](checkpoint-fase6.md) (PR #41–#55).
