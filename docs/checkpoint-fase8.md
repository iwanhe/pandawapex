# Checkpoint 8: alat developer

2026-12-28 · Iwan Herdian

Checkpoint kedelapan, setelah [checkpoint 7](checkpoint-fase7.md). Isinya tiga alat developer di builder, padanan SQL
Workshop dan perbandingan ekspor di APEX:

- **SQL Commands**: menjalankan satu perintah SQL atau PL/pgSQL sebagai role workspace, dibatalkan (rollback) kecuali
  kotak commit dicentang, dengan riwayat per developer.
- **Object Browser**: melihat tabel, view, fungsi, prosedur, dan sequence di skema workspace beserta kolom, data, index,
  constraint, dan DDL-nya, lalu langsung membuat halaman dari tabel itu.
- **Bandingkan versi**: melihat apa yang berubah antara dua versi aplikasi di riwayat impor, per halaman dan komponen,
  beserta baris spec yang berbeda.

Ketiganya hanya untuk developer workspace dan tidak memengaruhi pengguna aplikasi. Referensinya ada di
[panduan-pengguna.md](panduan-pengguna.md): bagian 3 (*SQL Commands*, *Object Browser*) dan bagian 9 (*Bandingkan
versi*).

| Ukuran | Checkpoint 7 (2026-12-24) | Checkpoint 8 (2026-12-28) |
| --- | --- | --- |
| Repo | PR #56–#59 | + PR #60–#64 |
| Tes integrasi (`npm test`) | 523 lulus | **549 lulus**, 0 gagal |
| Tes browser (Playwright, 1440 + 390 px) | 230 lulus, 2 dilewati | **236 lulus**, 2 sengaja dilewati, axe WCAG 2.2 AA bersih |
| Feature parity | 93.2 / 100 | **95.2 / 100** |
| Must-have | 30 dari 30 | **30 dari 30** |
| Fitur *should* | semua `yes` | **semua `yes`** |
| Cakupan komponen APEX nyata (sensus 35 aplikasi contoh) | 87.3% (region 82.3%) | **87.3%** (region 82.3%; alat developer bukan komponen aplikasi) |
| Migrasi database terakhir | `0019_page_locks.sql` | **`0020_sql_history.sql`** |
| Bug S1/S2 terbuka | 0 | **0** |

## Yang ada di checkpoint ini

| PR | Isi |
| --- | --- |
| #60 | **SQL Commands** (`/builder/sql`): satu perintah per jalan, query lewat cursor (500 baris di layar, CSV sampai 10.000), DML/DDL di-rollback kecuali dicentang commit, pesan error dengan baris dan kolom, batas waktu `RPX_SQL_TIMEOUT`, riwayat per developer (`rpx.sql_history`). Migrasi `0020` juga memberi role workspace hak `create` di skemanya, supaya DDL bisa dijalankan |
| #61 | Hasil checklist manual SQL Commands: **BUG-017** (riwayat tidak urut setelah 10 perintah) diperbaiki; query dengan kotak commit tidak lagi ditandai *commit*; pesan penolakan `SET ROLE` dan `VACUUM` diperjelas |
| #62 | **Object Browser** (`/builder/objects`): daftar objek per skema workspace, tab Kolom, Data, Index, Constraint, DDL; pilihan **Aplikasi** + **Tambah halaman** dan **Buat aplikasi dari tabel ini** membuka wizard dengan tabel terpilih; **Query di SQL Commands** |
| #63 | **Bandingkan versi** (beranda aplikasi → Riwayat impor): ringkasan perubahan per halaman dan komponen, diff baris dengan nomor baris lama dan baru, isi spec dirapikan atau teks persis, **Unduh .diff** |
| #64 | Dokumen ini |
| #65 | Hasil checklist checkpoint 8: **BUG-018** (Bandingkan versi menampilkan nilai bawaan sebagai perubahan) diperbaiki; Object Browser menulis *belum dianalisis* untuk tabel tanpa statistik |

Bug baru sejak checkpoint 7: BUG-017 (S3), diperbaiki di PR #61, dan BUG-018 (S3), diperbaiki di PR #65 (lihat
`replica/bugs.md`).

## Memperbarui dari checkpoint 7

Untuk laptop Windows (Cmder + PostgreSQL portable) yang sudah memakai checkpoint 7 atau PR sesudahnya. Data dan
aplikasi buatan sendiri tetap ada. Langkah ini aman dijalankan berulang.

1. **Buka Cmder dan masuk ke folder repo.**
   ```cmd
   cd /d D:\pandawapex
   ```
2. **Ambil versi terbaru.** Tidak ada paket baru, tetapi `npm install` tetap aman dijalankan.
   ```cmd
   git checkout main
   git pull
   npm install
   ```
   Hasil `npm install`: `up to date`, tanpa `ERR!`.
3. **Nyalakan PostgreSQL** (bila belum).
   ```cmd
   D:\Software\PGSQL\start-pg.bat
   ```
4. **Pasang migrasi `0020`.** Bila SQL Commands sudah pernah dicoba di laptop, migrasi ini sudah terpasang dan perintah
   ini hanya memastikan.
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `applied 0020_sql_history.sql` atau `database is up to date`.
5. **Aplikasi contoh tidak perlu dipasang ulang.** `demo setup` tidak wajib di checkpoint ini; jalankan hanya bila
   aplikasi contoh emp ingin dikembalikan ke bentuk aslinya.
6. **Jalankan.**
   ```cmd
   start-lokal.cmd
   ```
   Hasil: `Server listening at http://127.0.0.1:8080`. Biarkan jendela ini terbuka.

Instalasi dari nol tetap mengikuti langkah 1–8 di [checkpoint-fase1.md](checkpoint-fase1.md#instalasi-sekali-saja),
lalu langkah 4–6 di atas, ditambah `npm run rpx -- demo setup` sekali.

## Alamat dan akun

| Yang dibuka | Alamat | Login |
| --- | --- | --- |
| Builder | http://localhost:8080/builder | workspace `demo`, user `admin`, kata sandi `RPX_DEMO_PASSWORD` |
| Data Karyawan | http://localhost:8080/r/demo/emp | `admin` (boleh semua), `staf`, `tamu`; kata sandi sama |

Skema workspace `demo` adalah `demo_app` (tabel `departemen`, `karyawan`, `jabatan`, dan tabel contoh lain).

## Checklist checkpoint 8

Centang setelah dicoba di laptop. Sekitar 20 menit. Semua di builder, login `admin` workspace `demo`.

**A. SQL Commands (menu kiri SQL Commands)**

Checklist lengkapnya (SQLM-A sampai F) sudah lulus pada 2026-12-27. Setelah memperbarui, cukup tiga pemeriksaan ini:

- [ ] Jalankan `select 1`, lalu `select 2`: di **Riwayat**, `select 2` di paling atas (BUG-017)
- [ ] Centang **Simpan perubahan (commit)**, jalankan `select 3`: hasil tampil, riwayat **tidak** menandainya *commit*. Lepas lagi centangnya
- [ ] Jalankan `set role postgres`: ditolak dengan pesan bahwa perintah selalu berjalan sebagai role workspace

**B. Object Browser (menu kiri Object Browser)**

- [ ] Daftar menampilkan tabel di skema `demo_app` dengan perkiraan jumlah baris (tabel yang belum pernah dianalisis PostgreSQL tertulis *belum dianalisis*). Pilih **Jenis** → *Sequence*: daftar langsung tersaring, setiap sequence identity menyebut tabel pemiliknya
- [ ] Kembalikan **Jenis** ke semua, ketik `kar` di **Nama**, tekan Enter: hanya objek yang namanya berisi `kar`
- [ ] Buka `karyawan`. Tab **Kolom**: `empno` bertanda primary key dan identity, `deptno` bertanda foreign key ke `departemen`
- [ ] Tab **Data**: paling banyak 25 baris, urut `empno`. Tab **Index**: `karyawan_pkey` dan `karyawan_deptno_ix`. Tab **Constraint**: aturan *check* pada `gaji` (lebih dari 0)
- [ ] Tab **DDL**: perintah `create table` lengkap dengan identity, constraint, dan index
- [ ] **Query di SQL Commands**: editor SQL Commands terisi `select * from karyawan`, tetapi **belum** dijalankan
- [ ] Kembali ke `karyawan`. Di **Buat halaman dari tabel ini**, pilih **Aplikasi** *Data Karyawan (emp)*, klik **Tambah halaman**: wizard **Tambah halaman** terbuka dengan tabel `karyawan` sudah terpilih. Klik **Batal** (tidak perlu disimpan)
- [ ] Buka `jabatan`: region pembuatan halaman menulis *Report saja* beserta alasannya
- [ ] Buka `departemen`, tab **Constraint**: region *Dirujuk oleh* menyebut foreign key dari `karyawan`
- [ ] Perkecil jendela browser sampai ±400 px: tab bisa digeser ke samping, halaman tidak perlu digeser horizontal

**C. Bandingkan versi (Aplikasi → Data Karyawan)**

- [ ] Beranda aplikasi, region **Riwayat impor**: ada tombol **Bandingkan versi** di kanan atas dan **Bandingkan** di setiap baris kecuali yang paling bawah
- [ ] Buat satu perubahan: **Page Designer** halaman 2, item `P2_NAMA`, ubah **Label** dari `Nama lengkap` menjadi `Nama karyawan`, **Simpan**
- [ ] Kembali ke beranda aplikasi, klik **Bandingkan versi**: **Ringkasan perubahan** berisi satu baris *Diubah · Halaman 2 · … › Region form › Item P2_NAMA (label)*, dan **Perbedaan** menunjukkan label lama bertanda − (merah) dan label baru bertanda + (hijau)
- [ ] **Bandingkan** → *Teks persis seperti diimpor*, klik **Bandingkan**: selain label, baris komentar pertama (waktu ekspor) juga berbeda. Kembalikan ke *Isi spec*
- [ ] **Unduh .diff**, buka di Notepad: baris pertama `--- emp …`, kedua `+++ emp …`, lalu `@@ … @@`
- [ ] **Tukar**: muncul peringatan *Versi baru lebih tua dari versi lama*
- [ ] Kembalikan perubahan: **Riwayat impor** → **Unduh** pada versi sebelum perubahan tadi → **Aplikasi → Impor**, pilih berkas itu, centang **Ganti aplikasi bila alias sudah ada**, **Impor**. Lalu **Bandingkan versi** lagi: ringkasan menunjukkan label kembali ke `Nama lengkap` (label baru belum punya terjemahan Inggris, jadi memang perlu dikembalikan)

Catatan yang muncul saat mencoba bisa langsung ditulis di chat; perbaikannya dikerjakan sebelum paket berikutnya dimulai.

## Yang belum ada

| Belum | Sementara |
| --- | --- |
| SQL Commands: beberapa perintah sekaligus (script), explain plan grafis, simpan perintah dengan nama | jalankan satu per satu; `explain` biasa; riwayat **Pakai lagi** |
| Object Browser: ubah objek lewat formulir (tambah kolom, index), grant, statistik | perintah `alter table` / `create index` di SQL Commands |
| Bandingkan versi dengan file yang diunggah, aplikasi lain, atau server lain; mengembalikan satu komponen saja | ekspor kedua sisi lalu bandingkan di Git; impor versi lama utuh |
| Filter dan Total pada kolom daftar pilihan di grid (mis. Departemen) | filter di Interactive Report; urut kolom di grid |
| Kelompok, Sorot, Ringkasan di grid; pivot | fitur itu di Interactive Report; satu ukuran per ringkasan |
| Grafik scatter/bubble, kombinasi, gauge, funnel, garis referensi | batang, lingkaran, garis, area, batang bertumpuk |
| Template options per region/tombol; CSS sendiri per aplikasi | tema per aplikasi |
| Format angka/tanggal per bahasa | format id-ID untuk semua bahasa |
| Memindah item antar region di Tata letak; kunci halaman yang berakhir sendiri | ubah `region` lewat spec; buka kunci manual |
| Event dynamic action *focus*, *after refresh*, *custom*; *Execute JavaScript* | `change`, tombol `defined_by_da`; aksi bawaan atau `execute_server_code` |
| REST data source; email SMTP (`APEX_MAIL`) | query tabel; kirim email dari luar pandawapex |
| Plugin / template component sendiri | region dynamic content |
| Importer `.apx` dan konverter aplikasi APEX lama | porting manual (pola di `examples/demo-permintaan/PORTING.md`) |
| Berkas di object storage (S3/R2) | kolom `bytea` |

## Sesudah alat developer

Sisa di `replica/features.csv` tinggal fitur *could*. Urutan yang disepakati di roadmap:

| Urutan | Isi | Perkiraan |
| --- | --- | --- |
| 1 | **Pilot porting kedua**: satu modul kecil aplikasi PANDAWA nyata (SIPP atau FRITS) di-porting ke spec, memakai SQL Commands, Object Browser, dan Bandingkan versi sebagai alat kerja; hasilnya daftar celah yang benar-benar terpakai | ±2–3 sesi |
| 2 | **Dynamic action**: event *focus*, *after refresh*, *custom*; keputusan soal *Execute JavaScript* | ±1 sesi |
| 3 | **Integrasi**: email SMTP (`APEX_MAIL`), REST data source | ±2 sesi |
| 4 | Pelengkap kecil dari celah pilot (filter grid kolom pilihan, grafik lain, format per bahasa) | sesuai temuan |
| 5 | **Importer/konverter** `.apx` dan PL/SQL → PL/pgSQL | proyek tersendiri |

Sebelum pilot porting dimulai, yang dibutuhkan dari Tim PANDAWA: modul mana yang dipilih, ekspor aplikasinya (atau
halaman yang dipilih), dan DDL tabel yang dipakai modul itu (tanpa data produksi).

## Tag checkpoint

Tag dibuat **setelah PR #64 (dokumen ini) di-merge**, dari laptop:

```cmd
cd /d D:\pandawapex
git checkout main
git pull
git log -1 --oneline
git tag -a fase8-checkpoint -m "Checkpoint 8: alat developer (PR #60-#64)"
git push origin fase8-checkpoint
```

`git log -1` harus menampilkan commit merge PR #64. Untuk kembali melihat kode pada checkpoint ini nanti:
`git checkout fase8-checkpoint` (kembali ke versi terbaru dengan `git checkout main`).
