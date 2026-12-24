# Checkpoint 7: Paket C pelengkap runtime

2026-12-24 · Iwan Herdian

Checkpoint ketujuh, setelah [checkpoint 6](checkpoint-fase6.md). Isinya tiga pelengkap runtime yang diusulkan di
checkpoint 6 (pilihan *Pelengkap runtime*):

- **Pilihan baris di content row**: kotak centang per baris, *Pilih semua*, lalu satu tombol memproses semua baris
  yang dicentang.
- **Grafik garis, area, dan batang bertumpuk**, sampai 8 seri dalam satu grafik.
- **Menu Actions di Interactive Grid**: Filter, Kolom, Total, Laporan tersimpan, dan unduh CSV/Excel di toolbar grid.

Semua 30 must-have tetap terpenuhi, dan kini semua fitur *must* dan *should* di `replica/features.csv` berstatus `yes`.
Referensinya ada di [panduan-pengguna.md](panduan-pengguna.md) bagian 7: *Pilihan baris di content row*, *Region
grafik*, dan *Interactive Grid* Langkah 10.

| Ukuran | Checkpoint 6 (2026-12-24) | Checkpoint 7 (2026-12-24) |
| --- | --- | --- |
| Repo | PR #41–#55 | + PR #56–#59 |
| Tes integrasi (`npm test`) | 490 lulus | **523 lulus**, 0 gagal |
| Tes browser (Playwright, 1440 + 390 px) | 220 lulus, 2 dilewati | **230 lulus**, 2 sengaja dilewati, axe WCAG 2.2 AA bersih |
| Feature parity | 92.5 / 100 | **93.2 / 100** |
| Must-have | 30 dari 30 | **30 dari 30** |
| Fitur *should* | 1 parsial | **semua `yes`** |
| Cakupan komponen APEX nyata (sensus 35 aplikasi contoh) | 86.8% (region 80.8%) | **87.3%** (region 82.3%) |
| Migrasi database terakhir | `0019_page_locks.sql` | **`0019_page_locks.sql`** (tidak ada migrasi baru) |
| Bug S1/S2 terbuka | 0 | **0** |

Sensus naik karena Interactive Grid (72 region di aplikasi contoh) dan content row (108) kini dihitung penuh. Grafik,
list, dan breadcrumb masih dihitung parsial.

## Yang ada di checkpoint ini

| PR | Isi |
| --- | --- |
| #56 | **Pilihan baris di content row** (`display.selection`): kotak centang atau radio ke item hidden, *Pilih semua di halaman ini*, jumlah terpilih; kunci diperiksa ke query saat submit. Contoh emp halaman 11 **Peserta pelatihan** |
| #57 | **Grafik garis, area, batang bertumpuk** (`chart.type: line`, `area`, `stacked_bar`; `chart.series`): legenda, satu sumbu dari nol, nilai saat kursor diarahkan, warna mode gelap. Contoh emp halaman 12 **Grafik karyawan** |
| #58 | **Menu Actions di Interactive Grid**: Filter, Kolom (kolom kunci dan wajib selalu tampil), Total di bawah tabel, laporan tersimpan (`saved_reports` kini juga untuk grid), CSV/Excel termasuk grid detail. Konfirmasi perubahan belum disimpan kini hanya sekali |
| #59 | Dokumen ini; sensus komponen diperbarui; panduan laporan tersimpan dirapikan |

Tidak ada bug baru sejak checkpoint 6 (lihat `replica/bugs.md`).

## Memperbarui dari checkpoint 6

Untuk laptop Windows (Cmder + PostgreSQL portable) yang sudah memakai checkpoint 6 atau PR sesudahnya. Data dan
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
4. **Periksa migrasi.** Tidak ada migrasi baru; perintah ini hanya memastikan.
   ```cmd
   set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"
   npm run rpx -- db migrate
   ```
   Hasil: `database is up to date`.
5. **Pasang ulang aplikasi contoh emp.** Langkah ini **wajib**: menambah halaman 11 (Pelatihan) beserta tabel
   `peserta_pelatihan`, halaman 12 (Grafik), dan `saved_reports` di grid halaman 6.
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

Instalasi dari nol tetap mengikuti langkah 1–8 di [checkpoint-fase1.md](checkpoint-fase1.md#instalasi-sekali-saja),
lalu langkah 4–6 di atas.

## Alamat dan akun

| Yang dibuka | Alamat | Login |
| --- | --- | --- |
| Builder | http://localhost:8080/builder | workspace `demo`, user `admin`, kata sandi `RPX_DEMO_PASSWORD` |
| Data Karyawan | http://localhost:8080/r/demo/emp | `admin` (boleh semua), `staf` (grid tanpa hapus, laporan publik tidak), `tamu` (hanya lihat); kata sandi sama |

## Checklist checkpoint 7

Centang setelah dicoba di laptop. Sekitar 20 menit. Login `admin` di aplikasi Data Karyawan, kecuali disebut lain.

**A. Pilihan baris (menu Pelatihan, halaman 11)**

- [ ] Klik **Pilih semua di halaman ini**: semua baris tercentang dan tertulis jumlahnya (mis. *7 dipilih*)
- [ ] Lepas satu centang: jumlah berkurang, kotak *Pilih semua* menjadi setengah tercentang
- [ ] Pilih pelatihan, klik **Daftarkan yang dipilih**: pesan sukses, centang kosong lagi, daftar peserta bertambah
- [ ] Tanpa centang, klik **Daftarkan yang dipilih**: pesan *Centang minimal satu karyawan di "Pilih peserta".*, pelatihan tetap terpilih

**B. Grafik (menu Grafik, halaman 12)**

- [ ] Tiga grafik tampil: garis dua seri dengan legenda, area kumulatif gaji, batang bertumpuk per departemen
- [ ] Arahkan kursor ke satu tahun di grafik garis: kolom itu diberi latar dan nilainya muncul
- [ ] **Tampilkan sebagai tabel** di salah satu grafik: angka persisnya tampil
- [ ] Mode gelap Windows (Settings → Personalization → Colors → *Dark*), muat ulang: warna grafik tetap terbaca. Kembalikan bila perlu

**C. Menu Actions di grid (menu Edit cepat, halaman 6)**

- [ ] **Filter** → *Gaji pokok (Rp)*, `≥`, `10000000`, **Terapkan**: hanya gaji 10 juta ke atas, chip filter tampil
- [ ] **Kolom**: *Nama*, *Tanggal masuk*, *Gaji pokok* tertulis *(selalu tampil)* dan tidak bisa dilepas; lepas *Jabatan*, **Terapkan**: kolom Jabatan hilang
- [ ] **Total** → *Jumlah* dari *Gaji pokok (Rp)*, **Hitung**: baris *Total* di bawah tabel
- [ ] **CSV**: berkas terunduh berisi baris dan kolom yang sedang tampil, Departemen berupa nama
- [ ] **Laporan** → simpan sebagai laporan pribadi "Gaji tinggi", **Atur ulang**, buka lagi lewat **Laporan**: filter, kolom, dan total kembali
- [ ] Ubah satu sel tanpa menyimpan, lalu klik **Cari**: browser bertanya **satu kali**; **Batal** mempertahankan isian, **OK** memuat ulang tanpa pertanyaan kedua
- [ ] Logout, login `staf`: **Laporan** → simpan hanya menawarkan *Pribadi*, dan laporan "Gaji tinggi" milik `admin` tidak terlihat
- [ ] Menu **Departemen dan tim** (halaman 7): pilih satu departemen, **CSV** di grid *Tim*: hanya anggota departemen itu

Catatan yang muncul saat mencoba bisa langsung ditulis di chat; perbaikannya dikerjakan sebelum paket berikutnya dimulai.

## Yang belum ada

| Belum | Sementara |
| --- | --- |
| Filter dan Total pada kolom daftar pilihan di grid (mis. Departemen) | filter di Interactive Report; urut kolom di grid |
| Kelompok, Sorot, Ringkasan di grid | fitur itu di Interactive Report |
| Pivot dan beberapa ukuran sekaligus di Ringkasan | satu ukuran per ringkasan; query SQL sendiri |
| Grafik scatter/bubble, kombinasi, gauge, funnel, garis referensi | batang, lingkaran, garis, area, batang bertumpuk |
| Template options per region/tombol; CSS sendiri per aplikasi | tema per aplikasi |
| Format angka/tanggal per bahasa | format id-ID untuk semua bahasa |
| Memindah item antar region di Tata letak; kunci halaman yang berakhir sendiri | ubah `region` lewat spec; buka kunci manual |
| Event dynamic action *focus*, *after refresh*, *custom*; *Execute JavaScript* | `change`, tombol `defined_by_da`; aksi bawaan atau `execute_server_code` |
| SQL Workshop | psql / DBeaver |
| REST data source; email SMTP (`APEX_MAIL`) | query tabel; kirim email dari luar pandawapex |
| Diff antar versi spec | unduh dua versi dari riwayat, bandingkan di Git |
| Plugin / template component sendiri | region dynamic content |
| Importer `.apx` dan konverter aplikasi APEX lama | porting manual (pola di `examples/demo-permintaan/PORTING.md`) |
| Berkas di object storage (S3/R2) | kolom `bytea` |

## Sesudah Paket C

Sisa di `replica/features.csv` tinggal fitur *could*. Usulan urutan berikutnya:

| Pilihan | Isi | Perkiraan |
| --- | --- | --- |
| Pilot porting kedua | satu bagian kecil aplikasi PANDAWA nyata (mis. SIPP atau FRITS) di-porting ke spec, untuk menemukan celah yang benar-benar terpakai | ±2–3 sesi |
| Dynamic action | event *focus*, *after refresh*, *custom*; *Execute JavaScript* setelah keputusan (berkas statis per aplikasi atau ditunda) | ±1 sesi |
| Integrasi | email SMTP (`APEX_MAIL`); REST data source | ±2 sesi |
| Alat developer | SQL Workshop (SQL Commands, Object Browser); diff antar versi spec | ±2–3 sesi |
| Migrasi | importer `.apx` (bila lisensi APEXlang mengizinkan) dan konverter PL/SQL → PL/pgSQL | proyek tersendiri |

Rekomendasi tetap: **pilot porting kedua** lebih dulu, lalu pilih fitur dari celah yang ditemukan.

## Tag checkpoint

Tag dibuat **setelah PR #59 (dokumen ini) di-merge**, dari laptop:

```cmd
cd /d D:\pandawapex
git checkout main
git pull
git log -1 --oneline
git tag -a fase7-checkpoint -m "Checkpoint 7: Paket C pelengkap runtime (PR #56-#59)"
git push origin fase7-checkpoint
```

`git log -1` harus menampilkan commit merge PR #59. Untuk kembali melihat kode pada checkpoint ini nanti:
`git checkout fase7-checkpoint` (kembali ke versi terbaru dengan `git checkout main`).
