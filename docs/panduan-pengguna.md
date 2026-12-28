# Panduan penggunaan pandawapex

Panduan ini untuk developer Tim PANDAWA yang membuat dan mengubah aplikasi di **builder** pandawapex, dan untuk
pengguna yang menjalankan aplikasinya. Belum terpasang? Ikuti [install-lokal.md](install-lokal.md) dulu.

Baru pertama kali memakai builder? Baca bagian 1, lalu kerjakan tutorial di bagian 2 dari awal sampai akhir.

Isi:

1. [Konsep dasar](#1-konsep-dasar)
2. [Tutorial: aplikasi pertama dari tabel sendiri](#2-tutorial-aplikasi-pertama-dari-tabel-sendiri)
3. [Masuk ke builder](#3-masuk-ke-builder)
4. [Mengelola akun](#4-mengelola-akun)
5. [Membuat aplikasi dari tabel](#5-membuat-aplikasi-dari-tabel)
6. [Menambah halaman](#6-menambah-halaman)
7. [Mengubah halaman di Page Designer](#7-mengubah-halaman-di-page-designer)
8. [Properti aplikasi](#8-properti-aplikasi)
9. [Ekspor, impor, dan riwayat versi](#9-ekspor-impor-dan-riwayat-versi)
10. [Menjalankan aplikasi (pengguna)](#10-menjalankan-aplikasi-pengguna)
11. [Perintah CLI](#11-perintah-cli)
12. [Catatan untuk developer APEX](#12-catatan-untuk-developer-apex)
13. [Pertanyaan umum](#13-pertanyaan-umum)

## 1. Konsep dasar

| Istilah | Arti | Padanan di APEX |
| --- | --- | --- |
| **Workspace** | wadah aplikasi, developer, dan pengguna aplikasi; terhubung ke satu atau beberapa skema PostgreSQL | workspace |
| **Skema** | skema PostgreSQL tempat tabel aplikasi; kode aplikasi berjalan sebagai role workspace (`ws_<nama>`) | parsing schema |
| **Aplikasi** | kumpulan halaman dengan alias, mis. `demo`; dibuka di `/r/<workspace>/<alias>` | application |
| **Halaman** | bernomor (1, 2, 100, …); berisi region, validasi, proses, branch | page |
| **Region** | blok di halaman: teks/HTML, classic report, Interactive Report, form, grafik, list, content row, kartu, tab, dynamic content | region |
| **Item** | isian di region, bernama `P<halaman>_<NAMA>`, mis. `P2_NAMA` | page item |
| **Developer** | akun untuk builder (`/builder`) | developer / workspace admin |
| **Pengguna aplikasi** | akun untuk login ke aplikasi; berlaku untuk semua aplikasi di workspace; akses diatur lewat **grup** | end user + group |
| **Spec** | definisi aplikasi dalam YAML; builder menyimpan setiap perubahan sebagai spec baru di riwayat versi | export file / APEXlang |

Akun developer dan akun pengguna aplikasi terpisah. Developer yang ingin mencoba aplikasinya sendiri perlu membuat akun
pengguna aplikasi untuk dirinya (bagian 4).

## 2. Tutorial: aplikasi pertama dari tabel sendiri

Dalam tutorial ini Anda membuat aplikasi **Stok Barang** dari nol: satu workspace baru, satu tabel, lalu aplikasinya dibuat
lewat builder. Waktu sekitar 20 menit. Syarat: pandawapex sudah terpasang dan aplikasi contoh bisa dibuka
([install-lokal.md](install-lokal.md)).

Langkah 1–4 memakai terminal (sekali saja per workspace). Langkah 5–11 dilakukan di browser.

### Langkah 1. Buka terminal di folder repo dan isi `DATABASE_URL`

Pakai perintah yang sesuai cara instalasi Anda:

| Cara instalasi | Perintah |
| --- | --- |
| Cmder + PostgreSQL portable | `cd /d D:\pandawapex` lalu `set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"` |
| PowerShell + installer | `cd C:\pandawapex` lalu `$env:DATABASE_URL = "postgres://postgres:<katasandi>@localhost:5432/rpx"` |
| Linux / macOS | `cd pandawapex` lalu `export DATABASE_URL="postgres://$USER@/rpx?host=/var/run/postgresql"` (macOS: `postgres://$USER@localhost/rpx`) |
| Docker | `cd pandawapex`. Tidak perlu `DATABASE_URL`; perintah `npm run rpx -- …` di bawah diganti `docker compose run --rm rpx …` |

PostgreSQL harus sudah menyala.

### Langkah 2. Buat workspace dan skema

Workspace adalah wadah aplikasi, developer, dan pengguna. Skema adalah tempat tabel aplikasi di PostgreSQL.

```bash
npm run rpx -- ws create latihan --schema latihan_app
```

Hasil: `workspace latihan ready (role ws_latihan)`. Perintah ini membuat skema `latihan_app` dan role `ws_latihan`.
Kode aplikasi nanti berjalan sebagai role itu, sehingga hanya bisa menyentuh tabel di skema `latihan_app`.

### Langkah 3. Buat tabel

Buka psql:

| Cara instalasi | Perintah |
| --- | --- |
| Cmder + PostgreSQL portable | `"D:\Software\PGSQL\bin\psql.exe" -h localhost -U postgres -d rpx` |
| PowerShell + installer | `& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -d rpx` |
| Linux / macOS | `psql rpx` |
| Docker | `docker compose exec db psql -U postgres -d rpx` |

Tempel SQL berikut, lalu tekan Enter:

```sql
create table latihan_app.barang (
  id      integer generated always as identity primary key,
  nama    varchar(100) not null,
  stok    integer not null default 0,
  harga   numeric(12,2),
  aktif   boolean not null default true
);
insert into latihan_app.barang (nama, stok, harga) values ('Kertas A4', 20, 55000), ('Tinta printer', 5, 120000);
```

Hasil: `CREATE TABLE` dan `INSERT 0 2`. Keluar dari psql dengan `\q`.

Dua hal penting:
- **Primary key memakai `generated always as identity`** (nomor otomatis). Tabel dengan primary key yang diisi manual
  hanya bisa dibuatkan report, belum form.
- Tabel dibuat oleh user yang sama dengan yang menjalankan `ws create` (`postgres`), sehingga role `ws_latihan` otomatis
  mendapat hak baca dan tulis. Kalau tabel dibuat oleh user lain, berikan hak sendiri:
  `grant select, insert, update, delete on latihan_app.barang to ws_latihan;`

### Langkah 4. Buat akun developer untuk workspace ini

Ganti `budi` dan kata sandinya dengan milik Anda (kata sandi minimal 10 karakter):

```bash
npm run rpx -- dev add --ws latihan --username budi --password "sandi-budi-123" --admin
```

Hasil: `developer budi ready in workspace latihan; sign in at /builder`. `--admin` membuat Anda administrator workspace,
sehingga bisa menambah developer lain dari builder.

### Langkah 5. Pastikan server berjalan dan masuk ke builder

1. Jalankan server bila belum (`start-lokal.cmd`, `npm start`, atau Docker sudah berjalan).
2. Buka http://localhost:8080/builder.
3. Isi **Workspace** `latihan`, **Nama pengguna** `budi`, **Kata sandi** dari langkah 4, klik **Masuk**.

Hasil: halaman **Beranda** workspace latihan, dengan 0 aplikasi.

### Langkah 6. Buat aplikasi dari tabel

1. Klik **Buat aplikasi**.
2. **Nama aplikasi**: `Stok Barang`. **Alias** terisi sendiri menjadi `stok-barang`.
3. **Skema parsing**: `latihan_app` (satu-satunya pilihan).
4. **Batasi ke grup**: biarkan kosong.
5. Di daftar tabel, centang **barang**. Kolom *Yang dibuat* harus berbunyi **Report + form**.
6. Klik **Buat aplikasi**.

Hasil: beranda aplikasi dengan pesan *Aplikasi Stok Barang dibuat: 2 halaman dari 1 tabel*. Halaman 1 adalah report
**Barang**, halaman 2 adalah **Form barang** (dialog). Ada juga peringatan bahwa workspace belum punya pengguna aplikasi:
itu dikerjakan di langkah berikutnya.

### Langkah 7. Buat akun pengguna aplikasi

Akun developer tidak bisa dipakai untuk login ke aplikasi. Buat akun pengguna:

1. Menu kiri **Pengguna aplikasi → Tambah pengguna**.
2. **Nama pengguna** `sri`, **Kata sandi** dan **Ulangi kata sandi** minimal 10 karakter. Email dan grup boleh kosong.
3. Klik **Tambah pengguna**.

Hasil: pesan *Pengguna sri ditambahkan*.

### Langkah 8. Jalankan aplikasinya

1. Menu kiri **Aplikasi** → klik **Stok Barang** → tombol **Jalankan** (kanan atas). Aplikasi terbuka di
   `http://localhost:8080/r/latihan/stok-barang`.
2. Login sebagai `sri`.
3. Report **Barang** menampilkan dua baris: Kertas A4 dan Tinta printer.
4. Klik **Tambah**. Form terbuka sebagai dialog dengan isian Nama, Stok, Harga, dan Aktif. Isi `Map plastik`, stok `50`,
   harga `3500`, lalu **Simpan**.

Hasil: dialog tertutup, report memuat tiga baris, dan pesan sukses tampil. Coba juga klik nomor di kolom pertama untuk
mengubah baris, **Cari**, dan **CSV**.

### Langkah 9. Ubah label di Page Designer

1. Kembali ke tab builder, buka beranda aplikasi **Stok Barang**.
2. Di region **Halaman**, klik **Form barang** (halaman 2). Page Designer terbuka: pohon komponen di kiri, properti di kanan.
3. Di pohon, klik **Item P2_HARGA**.
4. Ubah **Label** menjadi `Harga satuan (Rp)`, isi **Bantuan** dengan `Harga per satuan, tanpa titik ribuan.`
5. Klik **Simpan**. Hasil: pesan *Item P2_HARGA disimpan*.
6. Di tab aplikasi, buka lagi form barang: label dan teks bantuan baru sudah tampil.

### Langkah 10. Simpan spec aplikasi

Di beranda aplikasi, klik **Ekspor YAML**. File `stok-barang.yaml` terunduh: seluruh definisi aplikasi dalam satu file teks.
Simpan di repositori Git proyek Anda. File ini bisa diimpor ulang di server lain (bagian 9).

### Langkah 11. Selanjutnya

- Tambah halaman report dari query SQL atau halaman kosong: [bagian 6](#6-menambah-halaman).
- Batasi menu atau halaman untuk grup tertentu: buat aturan otorisasi di [Properti aplikasi](#8-properti-aplikasi), lalu
  beri grup ke pengguna di **Pengguna aplikasi**.
- Tabel lain: buat di psql seperti langkah 3, lalu di beranda aplikasi **Tambah halaman → Report + form**.

Menghapus hasil latihan: di beranda aplikasi paling bawah, hapus aplikasi dengan mengetik aliasnya. Tabel di
`latihan_app` tetap ada; hapus dengan `drop schema latihan_app cascade;` di psql bila tidak diperlukan lagi.

## 3. Masuk ke builder

1. Buka `http://<server>:8080/builder` (di laptop: http://localhost:8080/builder).
2. Isi **Workspace**, **Nama pengguna**, dan **Kata sandi** akun developer.

Aturan login:

- Salah kata sandi 5 kali → akun developer dikunci. Administrator membukanya di menu **Developer**, atau lewat CLI
  `rpx dev add` (bagian 11).
- Sesi builder berakhir setelah 1 jam tanpa aktivitas atau 8 jam sejak login. Mengetik dan mengeklik di halaman builder
  terhitung aktivitas, jadi sesi tidak habis selama Anda sedang mengisi form; tab yang hanya terbuka tetap berakhir.
  Setelah login lagi, Anda kembali ke halaman yang sedang dibuka, tetapi perubahan yang belum disimpan hilang.
- Lupa kata sandi developer: administrator workspace mengatur ulang di menu **Developer**, atau dari terminal
  `npm run rpx -- dev add --ws <workspace> --username <nama> --password "<sandi-baru>"` (sekaligus membuka kunci).
  Untuk akun admin tambahkan `--admin`; tanpa itu akunnya turun menjadi developer biasa.
- Di server demo publik, builder hanya bisa dibuka dari hostname tertentu (pengaturan `RPX_BUILDER_HOSTS`). Di alamat lain
  `/builder` menjawab *Halaman tidak ditemukan*.
- **Keluar** di kanan atas mengakhiri sesi. Nama Anda di kanan atas membuka **Akun saya** (ganti kata sandi).

Menu kiri:

| Menu | Isi |
| --- | --- |
| **Beranda** | ringkasan workspace: jumlah aplikasi, halaman, skema, developer; aplikasi yang terakhir diubah |
| **Aplikasi** | daftar aplikasi dengan pencarian; buat, impor, jalankan, ekspor |
| **Pengguna aplikasi** | akun login aplikasi dan grupnya |
| **SQL Commands** | menjalankan perintah SQL di skema workspace (lihat [SQL Commands](#sql-commands)) |
| **Object Browser** | melihat tabel, view, fungsi, dan sequence di skema workspace (lihat [Object Browser](#object-browser)) |
| **Developer** | akun developer (hanya terlihat oleh administrator) |

### SQL Commands

Menjalankan satu perintah SQL langsung dari builder, tanpa psql atau DBeaver. Padanannya di APEX adalah *SQL Workshop →
SQL Commands*. Semua developer workspace boleh memakainya.

**Langkah 1. Buka.** Menu kiri **SQL Commands**. Pilih **Skema** bila workspace punya lebih dari satu.

**Langkah 2. Tulis satu perintah** di **Perintah SQL**, mis.

```sql
select empno, nama, gaji
  from karyawan
 where aktif
 order by gaji desc
```

Yang bisa dijalankan: query (`select`, `with`, `values`, `table`), DML (`insert`, `update`, `delete`, `merge`), DDL
(`create`, `alter`, `drop`, `comment`, `grant`), dan blok `do $$ … $$`. Titik koma di akhir boleh.

**Langkah 3. Jalankan** dengan tombol **Jalankan** atau **Ctrl+Enter**.

| Perintah | Yang tampil |
| --- | --- |
| query | tabel hasil dan jumlah barisnya; paling banyak 500 baris pertama. Nilai tampil seperti ditulis PostgreSQL (`t`/`f` untuk boolean, `2026-12-27` untuk tanggal); kosong tampil *(null)*; kolom `bytea` tampil ukurannya |
| DML | jumlah baris yang ditambah/diubah/dihapus; baris `returning` ikut tampil |
| DDL, `do` | *CREATE berhasil*, *DO berhasil*, dan seterusnya |
| gagal | pesan PostgreSQL, **baris dan kolom** tempat kesalahannya, petunjuk bila ada, dan kodenya |

**Langkah 4. Simpan perubahan bila memang mau.** Setiap perintah berjalan dalam transaksinya sendiri dan **dibatalkan
(rollback) sesudah dijalankan**, kecuali **Simpan perubahan (commit)** dicentang. Hasilnya tetap ditampilkan, jadi cara
amannya: jalankan dulu tanpa centang, periksa hasilnya (mis. *3 baris diubah · dibatalkan (rollback)*), lalu centang dan
jalankan lagi. Hasil yang tersimpan tertulis *disimpan (commit)*.

**Unduh CSV** menjalankan query yang sama dan mengunduh hasilnya, sampai 10.000 baris. Hanya untuk query; perintah lain
tidak dijalankan lewat tombol ini.

**Riwayat.** Perintah yang Anda jalankan tercatat di region **Riwayat** (yang terbaru di atas), hanya untuk Anda:
waktu, skema, perintah, hasil (jumlah baris, gagal, *commit* atau *rollback*), dan durasi. Isi baris hasilnya tidak
disimpan. **Pakai lagi** mengembalikan perintah itu ke editor. Yang disimpan 200 perintah terakhir; **Hapus riwayat**
menghapus semuanya.

Hal yang perlu diketahui:

- **Berjalan sebagai role workspace** (`ws_<workspace>`), sama dengan kode aplikasi: hanya menjangkau skema workspace
  ini. Tabel pandawapex (`rpx.*`) dan workspace lain tidak bisa dibaca.
- **Satu perintah setiap kali.** Dua perintah dipisah titik koma ditolak (*cannot insert multiple commands…*), dan tidak
  ada yang dijalankan. Tulis beberapa perintah dalam satu blok `do $$ … $$` bila perlu.
- `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `SET ROLE`, dan sejenisnya tidak dijalankan: kotak **Simpan perubahan
  (commit)** yang menentukan.
- Perintah dihentikan setelah 30 detik (pengaturan `RPX_SQL_TIMEOUT`, lihat [operasional.md](operasional.md)).
- **Tabel yang dibuat di SQL Commands dimiliki role workspace.** Tabel buatan `postgres` (mis. lewat psql) tetap bisa
  dipakai seperti biasa. Sejak migrasi `0020`, role workspace boleh membuat objek di skemanya sendiri; artinya kode
  aplikasi (proses PL/pgSQL) juga boleh, sama seperti *parsing schema* di APEX.
- Nilai yang diketik di perintah tidak dicatat di activity log aplikasi; perintahnya hanya tercatat di riwayat Anda.

### Object Browser

Melihat isi skema workspace tanpa menulis query: tabel, view, materialized view, fungsi, prosedur, dan sequence, lengkap
dengan kolom, contoh data, index, constraint, dan DDL-nya. Padanannya di APEX adalah *SQL Workshop → Object Browser*.
Semua developer workspace boleh memakainya. Object Browser hanya untuk melihat; perubahan dibuat di SQL Commands.

**Langkah 1. Buka.** Menu kiri **Object Browser**. Daftar objek skema pertama tampil, urut nama.

**Langkah 2. Saring bila perlu.** **Skema** dan **Jenis** langsung memuat ulang daftar; **Nama berisi** diterapkan dengan
Enter atau **Tampilkan**. Angka di pilihan Jenis adalah jumlah objek jenis itu. **Atur ulang** menghapus saringan.

| Kolom daftar | Isi |
| --- | --- |
| Nama | nama objek; fungsi dan prosedur dengan argumennya, sehingga fungsi bernama sama tampil terpisah |
| Jenis | Tabel, View, Materialized view, Fungsi, Prosedur, Sequence. Sequence milik kolom identity/serial bertanda *milik tabel.kolom* |
| Perkiraan baris | dari statistik PostgreSQL. Tabel yang belum pernah di-`analyze` tertulis *belum dianalisis*; PostgreSQL mengisinya sendiri (autovacuum) setelah tabel cukup sering berubah. Jumlah persisnya: tab **Data** atau `select count(*)` di SQL Commands |
| Keterangan | `comment on table …` |

**Langkah 3. Klik nama objek.** Isi halaman tergantung jenisnya:

| Jenis | Tab |
| --- | --- |
| Tabel | **Kolom**, **Data**, **Index**, **Constraint** (termasuk *Dirujuk oleh*: foreign key dari tabel lain), **DDL** |
| View, materialized view | **Kolom**, **Data**, (**Index** untuk materialized view), **DDL** |
| Fungsi, prosedur | **Rincian** (argumen, hasil, bahasa, volatilitas, security definer), **DDL** |
| Sequence | **Rincian** (nilai terakhir, mulai, langkah, batas, milik kolom), **DDL** |

- **Kolom**: tipe, wajib (not null), nilai bawaan (termasuk identity), PK/FK dengan tabel rujukannya, dan keterangan kolom.
- **Data**: 25 baris pertama, urut primary key. Dibaca sebagai role workspace (sama seperti kode aplikasi), jadi tabel
  yang tidak boleh dibaca role itu menampilkan pesan *permission denied*. **Query di SQL Commands** membuka SQL Commands
  dengan `select * from <tabel>` di editor; perintahnya belum dijalankan.
- **DDL**: perintah `create` yang membangun ulang objek itu, dibaca dari katalog PostgreSQL: kolom, constraint, index
  tambahan, trigger, dan `comment`. Untuk dibaca dan disalin, bukan pengganti backup.

**Buat halaman dari tabel ini.** Di atas tab tabel dan view ada region yang menyebut apa yang akan dibuat wizard
(**Report + form** atau **Report saja**, dengan alasannya), lalu tombol:

- **Aplikasi** + **Tambah halaman**: pilih aplikasi (hanya aplikasi yang skema parsing-nya skema ini), lalu klik. Wizard
  **Tambah halaman** aplikasi itu terbuka dengan tabel itu sudah terpilih.
- **Buat aplikasi dari tabel ini**: wizard **Buat aplikasi** dengan skema dan tabel itu sudah dicentang.

Hal yang perlu diketahui:

- Hanya skema workspace ini yang bisa dibuka. Tabel pandawapex (`rpx.*`), skema sistem, dan skema workspace lain menjawab
  *Objek tidak ditemukan*.
- Objek bawaan extension (mis. fungsi dari `pgcrypto`) tidak ditampilkan.
- Alamat halaman objek memakai nomor internal PostgreSQL (oid). Setelah objek di-`drop` lalu dibuat ulang, alamat lama
  tidak berlaku lagi; buka lagi dari daftar.

## 4. Mengelola akun

### Pengguna aplikasi

**Pengguna aplikasi → Tambah pengguna**: isi nama pengguna, email (opsional), kata sandi (minimal 10 karakter), dan grup.

- **Grup** menentukan akses. Daftar grup yang ditawarkan diambil dari aturan otorisasi aplikasi di workspace (jenis
  `group_member`), lengkap dengan nama aplikasi yang memakainya. Grup lain bisa diketik di **Grup lain**, dipisah koma.
- Perubahan grup langsung berlaku, pengguna tidak perlu login ulang.
- **Atur ulang kata sandi** mengeluarkan pengguna dari semua sesinya.
- **Kunci akun** menolak login dan mengakhiri sesi yang terbuka. **Buka kunci** juga mengosongkan hitungan salah sandi.
- **Hapus akun**: ketik nama penggunanya untuk konfirmasi. Data yang pernah dibuat pengguna di tabel aplikasi tidak tersentuh.
- Akun SSO muncul sendiri setelah login pertama. Grupnya ditimpa klaim dari IdP setiap login.

Peran yang disimpan di tabel aplikasi sendiri (mis. REQUESTER/MANAGER di aplikasi DEMO) tetap diatur dari halaman
administrasi aplikasi itu, bukan dari builder.

### Developer (khusus administrator)

**Developer → Tambah developer**: nama, email, kata sandi, dan centang **Administrator workspace** bila developer itu juga
boleh mengelola developer lain. Di halaman developer: jadikan administrator / developer biasa, atur ulang kata sandi,
kunci, hapus. Akun sendiri tidak bisa dikunci, diturunkan, atau dihapus dari sini.

### Akun saya

Ganti kata sandi sendiri: isi kata sandi sekarang, kata sandi baru, dan ulangi. Sesi builder Anda di perangkat lain berakhir.

## 5. Membuat aplikasi dari tabel

**Aplikasi → Buat aplikasi** (atau tombol yang sama di Beranda):

1. **Nama aplikasi**. Alias terisi otomatis dari nama (huruf kecil, angka, `-`, `_`); bisa diubah. Alias menjadi alamat
   `/r/<workspace>/<alias>` dan tidak bisa diganti setelah aplikasi dibuat.
2. **Skema parsing**. Mengganti skema memuat ulang daftar tabel.
3. **Batasi ke grup** (opsional): hanya anggota grup ini yang bisa membuka aplikasi.
4. **Halaman dari tabel**: centang tabel atau view (maksimal 10). Kolom **Yang dibuat** menjelaskan hasilnya:

| Label | Arti | Kapan |
| --- | --- | --- |
| **Report + form** | Interactive Report + form dialog untuk tambah, ubah, hapus | tabel punya primary key dengan nilai default (identity, serial, atau `default gen_random_uuid()`), dan role workspace punya hak INSERT, UPDATE, DELETE |
| **Report saja** | Interactive Report tanpa form | view; tabel tanpa primary key; primary key tanpa default (diisi manual); tanpa hak tulis; kolom wajib bertipe yang belum didukung |
| **Tidak bisa** | tidak bisa dipilih | role workspace tidak punya hak SELECT; nama tabel memakai huruf besar atau karakter khusus |

5. **Buat aplikasi**. Tanpa tabel yang dicentang, aplikasi berisi satu halaman beranda kosong.

Yang dibuat untuk tiap tabel: halaman report (nomor ganjil: 1, 3, 5, …), halaman form dialog (nomor genap berikutnya),
dan satu entri menu. Isian form mengikuti tipe kolom:

| Tipe kolom | Isian |
| --- | --- |
| `int` | angka |
| `numeric`, `float` | angka berformat (`format: number`): diketik dan tampil `7.250.000` atau `1.234,5` |
| `date` | tanggal |
| `timestamp`, `timestamptz` | tanggal dan jam |
| `boolean` | switch |
| `varchar` lebih dari 250 karakter | teks panjang (textarea) |
| enum | daftar pilihan dari nilai enum |
| foreign key | daftar pilihan dari tabel rujukan; di report tampil namanya, bukan nomornya |
| `bytea` | upload berkas (item `file`); kolom `<kolom>_nama` dan `<kolom>_mime` di sebelahnya dipakai untuk nama dan tipe berkas. Ketiganya tidak tampil di report dan grid |
| `json`, array | tidak dipakai di form |
| kolom generated | tampil di report, tidak diedit |

Kolom `NOT NULL` tanpa default menjadi wajib diisi. Setelah dibuat, beranda aplikasi memberi tahu bila workspace belum
punya pengguna aplikasi.

## 6. Menambah halaman

Di beranda aplikasi, region **Halaman → Tambah halaman**. Pilih jenisnya:

| Jenis | Hasil | Isian yang dipakai |
| --- | --- | --- |
| **Report + form** | Interactive Report + form dialog; memakai nomor N dan N+1 | tabel |
| **Report** | Interactive Report hanya baca | tabel, atau **query SQL** |
| **Kartu** | region kartu dari tabel atau query, hanya baca | tabel, atau **query SQL** |
| **Form** | form satu baris tabel, sebagai dialog atau halaman biasa | tabel, **Buka sebagai dialog**, **Setelah simpan atau batal, kembali ke** |
| **Interactive Grid** | tabel yang diedit langsung di sel, opsional dengan grid detail di bawahnya | tabel, **Tabel detail** (pilihan) |
| **Halaman kosong** | satu region teks | nama halaman |

Isian umum: **Nama halaman** (kosong = nama tabel), **Nomor halaman** (terisi nomor bebas berikutnya), **Tambahkan ke menu navigasi**.

**Report dari query SQL**:

- Harus diawali `SELECT` atau `WITH`, satu perintah saja. Titik koma di akhir boleh.
- Item boleh dipakai sebagai bind, mis. `where :P20_CARI is null or nama ilike '%' || :P20_CARI || '%'`. Nilainya selalu teks; cast
  bila perlu (`:P20_ID::int`).
- Setiap kolom harus punya nama sederhana yang unik. Beri alias untuk ekspresi: `count(*) as jumlah`, bukan `count(*)` saja
  bila ada lebih dari satu.
- Saat **Tambah halaman**, query dicoba dulu sebagai role workspace tanpa mengambil data, lalu dibatalkan. Kesalahan
  (kolom tidak ada, tanpa hak akses) ditampilkan dengan pesan PostgreSQL dan halaman tidak dibuat.

**Interactive Grid**:

- Tabelnya harus punya primary key dan boleh dipakai untuk form (bukan tabel report saja). Kolom kunci tidak bisa diedit,
  kolom foreign key menjadi pilihan dari LOV, kolom `NOT NULL` tanpa default menjadi wajib, sisanya mengikuti tipenya
  (angka, tanggal, switch untuk boolean). Paling banyak 12 kolom; tambah sisanya di Page Designer (tombol **Kolom**).
- **Tabel detail** (pilihan): tabel yang punya tepat satu foreign key ke primary key tabel utama, mis. `karyawan` untuk
  `departemen`. Halaman lalu berisi dua grid: memilih baris di grid utama menampilkan baris detail miliknya (lihat
  [master-detail](#langkah-7-pilihan-grid-master-detail)). Tabel tanpa foreign key itu ditolak dengan alasannya.
- Siapa pun yang bisa membuka halaman bisa mengubah datanya; batasi lewat authorization halaman atau `operations`.

## 7. Mengubah halaman di Page Designer

Buka dari beranda aplikasi: klik **nama halaman** di region Halaman. Tombol **Jalankan** di baris yang sama membuka
halaman itu di aplikasi.

**Kiri: struktur halaman.** Pohon berisi halaman → region (dengan item, tombol, kolom) → validasi, proses, branch, computation.
Klik komponen untuk mengeditnya. Tombol **Tambah region**, **Item**, **Tombol**, **Tambah validasi**, **Tambah proses**,
**Tambah branch**, **Tambah computation** membuat komponen baru dengan nilai awal, lalu langsung membukanya. Pilihan
**Halaman** di atas pohon berpindah ke halaman lain.

**Kanan: editor properti.** Semua atribut komponen bisa diubah. Nama kunci spec tampil kecil di samping label
(mis. `col_span`) agar mudah dicocokkan dengan file YAML.

| Kontrol | Untuk |
| --- | --- |
| pilihan dengan **(bawaan)** | nilai tetap; **(bawaan)** berarti memakai default engine |
| ya / tidak / (bawaan) | atribut boolean |
| isian angka | nomor halaman tujuan, lebar kolom (1–12), panjang maksimal |
| kotak teks panjang | SQL, HTML, kode PL/pgSQL, ekspresi validasi |
| kotak **YAML** | struktur bersarang; kosongkan untuk menghapus |

Contoh isi kotak YAML:

```yaml
# Kondisi: tampil hanya saat mengubah data
item_not_null: P2_ID
```

```yaml
# Kondisi: hanya untuk tombol tertentu
request_in: [SIMPAN, HAPUS]
```

```yaml
# Link kolom report / tujuan tombol
page: 2
items: { P2_ID: "#ID#" }
clear_cache: "2"
```

```yaml
# Daftar pilihan (LOV) langsung di item; atau tulis nama LOV bersama, mis. DEPARTEMEN
sql: select nama as d, deptno as r from departemen order by 1
```

Tombol di atas editor:

- **Naik / Turun** mengubah urutan (urutan region di halaman, urutan proses dan validasi saat dijalankan).
- **Hapus …** menghapus komponen. Komponen yang masih dirujuk tempat lain (mis. item yang dipakai link report) tidak
  dihapus; pesannya menyebut letak rujukannya.
- **Hapus halaman** (saat halaman dipilih): ketik nomor halaman. Halaman beranda tidak bisa dihapus; halaman yang masih
  dirujuk link, branch, atau menu juga ditolak dengan daftar rujukannya.

Setiap **Simpan** diperiksa seperti impor dan masuk riwayat versi. Bila aplikasi yang sama diubah setelah Anda membuka
halaman ini (oleh developer lain, atau oleh Anda sendiri di tab lain), simpan Anda ditolak dengan pesan *Aplikasi sudah diubah
di tab lain atau oleh developer lain*. Isian Anda tetap di formulir. Pilih salah satu:

- **Simpan** lagi: isian Anda menimpa versi terbaru (perubahan orang lain pada komponen ini hilang);
- muat ulang halaman untuk melihat versi terbaru dulu, lalu ulangi perubahan Anda.

Hal yang sama berlaku untuk **Properti aplikasi** dan wizard **Tambah halaman**.

### Tata letak (seret dan ubah lebar)

Di atas editor ada dua tab: **Properti** (editor di atas) dan **Tata letak**. Tab **Tata letak** menggambar halaman di
grid 12 kolom yang sama dengan aplikasinya: setiap baris bergaris putus-putus, setiap region satu kotak, dan item form
ada di dalam regionnya. Angka `6/12` di kanan kotak adalah lebarnya (12 = selebar halaman). Padanannya di APEX adalah
panel *Layout* di Page Designer.

**Dengan mouse (atau jari di tablet):**

1. **Memindah:** tekan ikon titik-titik di kiri judul kotak, seret, lalu lepas di samping region lain. Garis biru
   menunjukkan tempat jatuhnya (kiri atau kanan kotak itu). Lepas di celah antara dua baris (berwarna saat menyeret)
   untuk membuat **baris baru** di situ. Item hanya bisa dipindah di dalam regionnya sendiri.
2. **Mengubah lebar:** tarik garis kecil di tepi kanan kotak ke kiri atau ke kanan. Lebarnya melompat per kolom dan
   angkanya ikut berubah.
3. Lepas: perubahan **langsung disimpan**. Tekan **Esc** sebelum melepas untuk membatalkan.

**Dengan keyboard (atau tanpa JavaScript):** setiap kotak punya tombol:

| Tombol | Fungsi |
| --- | --- |
| ← / → | pindah satu tempat ke sebelum / sesudahnya. Region pertama sebuah baris pindah ke ujung baris di atasnya; region terakhir pindah ke awal baris di bawahnya |
| − / + | sempitkan / lebarkan satu kolom (1–12) |
| **Baris baru** | region ini memulai baris baru (tombolnya tampak ditekan). Tekan lagi pada region pertama sebuah baris untuk menggabungkannya ke baris di atas |

Setelah setiap tombol, halaman dimuat ulang dan fokus kembali ke tombol yang sama, jadi tombol bisa ditekan berulang.
Klik judul kotak untuk membuka propertinya di tab **Properti**.

Hal yang perlu diketahui:

- Setiap perubahan masuk riwayat versi seperti **Simpan** lainnya, dan ditolak bila halaman dikunci developer lain.
- Bila jumlah lebar dalam satu baris lebih dari 12, region yang tidak muat turun ke bawah, di tata letak maupun di
  aplikasi. Kotak itu diberi catatan *Baris ini memakai … dari 12 kolom*.
- Region yang tampil sebagai tab (di dalam region selector) tidak punya kotak sendiri; namanya tertulis di kotak
  selector-nya.
- Di layar ponsel semua kotak selebar layar, sama seperti aplikasinya. Mengubah lebar dengan menarik hanya ada di layar
  lebar; tombol − / + tetap ada.
- Di spec, hasilnya adalah urutan `regions`, `col_span`, dan `new_row` (region), serta urutan dan `col_span` item.

### Kunci halaman

Saat mengerjakan satu halaman cukup lama, kunci halamannya supaya developer lain tidak menyimpan perubahan di halaman
yang sama. Padanannya di APEX adalah *Page Locks*.

1. Buka halamannya di Page Designer. Di kanan atas (sebaris dengan tab), isi **Catatan kunci** bila perlu, mis.
   *merapikan form gaji*, lalu klik **Kunci halaman**.
2. Selama terkunci, Anda mengubah halaman seperti biasa. Di beranda aplikasi, halaman itu bertanda *Dikunci Anda*.
3. Selesai: klik **Buka kunci**.

Yang dilihat developer lain:

- Peringatan *Halaman ini dikunci oleh …* beserta waktu dan catatannya. Isian dan tombol **Simpan** tidak aktif, tombol
  tambah dan hapus tidak ada, dan tab **Tata letak** hanya untuk dilihat.
- Di beranda aplikasi, halaman itu bertanda *Dikunci <nama>*.
- Simpan yang tetap dikirim (dari tab lama, atau lewat **Impor** spec yang mengubah halaman itu) ditolak dengan pesan
  *Halaman N dikunci oleh …: perubahan pada halaman itu tidak disimpan*. Perubahan di halaman lain, terjemahan,
  tampilan, dan properti aplikasi tetap bisa disimpan.

Kunci hanya bisa dibuka oleh pemiliknya atau oleh **administrator workspace** (tombol **Buka kunci milik …**, dengan
konfirmasi). Kunci tidak berakhir sendiri; buka kunci setelah selesai. Kunci halaman yang dihapus hilang dengan
sendirinya. Perintah `rpx app import` dari terminal (dipakai saat deploy) tidak memeriksa kunci.

### Region list, content row, dan kartu

Tiga jenis region ini menampilkan **kumpulan entri**, bukan tabel. Cocok untuk ringkasan, daftar pintasan, atau daftar
terbaru. Contohnya ada di aplikasi emp, halaman 5 **Ringkasan**.

| Jenis | Tampilan | Cocok untuk | Padanan APEX |
| --- | --- | --- | --- |
| `list` | baris ringkas; seluruh baris adalah link | menu pintasan, navigasi di dalam halaman | List region |
| `content_row` | baris dengan avatar, judul ber-link, deskripsi, keterangan kecil, badge | daftar terbaru, kotak masuk, aktivitas | Content Row |
| `cards` | kartu dalam grid (1–4 per baris); judul ber-link menutupi seluruh kartu | ringkasan per kategori, katalog | Cards region |

**Langkah 1. Tulis query-nya.** `content_row` dan `cards` selalu dari `source.sql`. `list` boleh dari `source.sql` atau
dari entri tetap (`entries`). Setiap kolom query bisa dipakai di tampilan dengan `#NAMA_KOLOM#`.

**Langkah 2. Isi tampilannya (`display`).** Setiap bagian adalah teks yang boleh berisi `#KOLOM#` dan `&ITEM.`:

| Bagian | Isi | Contoh |
| --- | --- | --- |
| `title` (wajib) | judul | `"#NAMA#"` |
| `subtitle` | baris kedua, abu-abu | `"#JABATAN# · #DEPARTEMEN#"` |
| `body` | isi (kartu dan content row); baris baru ikut tampil | `"Gaji per bulan: Rp #TOTAL_GAJI#"` |
| `badge` | label kecil di kanan | `"#JUMLAH# orang"` |
| `meta` | keterangan kecil (tanggal, dsb.) | `"Masuk #TGL#"` |
| `icon` | nama ikon, atau `#KOLOM#` berisi nama ikon | `building-2` |
| `initials` | bila tanpa ikon: huruf awal dua kata pertama | `"#NAMA#"` → `AP` |
| `link` | tujuan saat judul diklik, sama seperti link kolom report | `{ page: 2, items: { P2_EMPNO: "#EMPNO#" }, clear_cache: "2" }` |
| `per_row` | khusus kartu: jumlah kartu per baris di layar lebar (bawaan 3) | `2` |

Contoh kartu per departemen:

```yaml
- static_id: departemen
  title: Departemen
  type: cards
  source:
    sql: |
      select d.nama, d.lokasi, count(k.empno) as jumlah
      from departemen d left join karyawan k on k.deptno = d.deptno and k.aktif
      group by d.nama, d.lokasi order by d.nama
  display:
    title: "#NAMA#"
    subtitle: "#LOKASI#"
    badge: "#JUMLAH# orang"
    icon: building-2
```

Contoh list dengan entri tetap (tanpa query):

```yaml
- static_id: pintasan
  title: Pintasan
  type: list
  entries:
    - { label: Daftar karyawan, description: Cari dan unduh data karyawan, icon: users, target: { page: 1 } }
    - { label: Tambah karyawan, icon: user-plus, target: { page: 2, clear_cache: "2" }, authorization: pengelola_sdm }
```

Hal yang perlu diketahui:

- **Semua nilai tampil sebagai teks**, tidak pernah sebagai HTML. Nilai dari tabel yang berisi `<b>` atau `&ITEM.` tampil
  apa adanya.
- **Link mengikuti hak akses.** Bila pengguna tidak boleh membuka halaman tujuan, judul tampil sebagai teks biasa. Pada list
  dengan entri tetap, entrinya disembunyikan (sama seperti menu). Entri juga boleh diberi `authorization` dan `condition`.
- **Paging** sama seperti report: `page_size` entri per halaman (bawaan 15), dengan tombol sebelumnya/berikutnya. List dengan
  entri tetap tidak berpaging.
- **Ikon** yang tersedia: `users`, `user`, `user-plus`, `building-2`, `briefcase`, `calendar`, `chart-column`, `mail`,
  `phone`, `folder`, `package`, `clipboard-list`, `star`, `tag`, `map-pin`, `wallet`, `house`, `info`, `pencil`, `list`,
  `layout-grid`, `file-text`, `chart-line`, dan beberapa lagi. Nama yang tidak dikenal (misalnya dari data) diganti inisial judul.
- Di ponsel, kartu selalu satu per baris.
- Di Page Designer, bagian `display` tampil sebagai isian terpisah (**Tampilan: judul**, **Tampilan: subjudul**, …,
  **Kartu per baris**). `link` dan `entries` diisi sebagai YAML.
- Wizard **Tambah halaman** punya jenis **Kartu**: dari tabel atau query SQL, kolom teks pertama menjadi judul, kolom teks
  berikutnya subjudul, dan dua kolom lain menjadi isi. Ubah sesudahnya di Page Designer.

#### Gambar, tombol aksi, dan kotak cari

Kartu dan content row bisa menampilkan **gambar** per entri dan sampai **tiga tombol aksi**. Ketiga jenis region dari query
juga bisa diberi **kotak cari**. Contohnya di aplikasi emp, halaman 10 **Direktori** (kartu) dan halaman 5 **Ringkasan**
(content row *Karyawan terbaru*).

**Langkah 1. Ambil kolom gambar di query.** Gambar diambil dari kolom `bytea` tabel, misalnya kolom foto yang diisi item
*file* di form (lihat [Isian angka/tanggal berformat dan upload berkas](#isian-angkatanggal-berformat-dan-upload-berkas)).
Pilih juga kolom penanda baris (biasanya primary key) dan, bila ada, kolom tipe berkasnya:

```sql
select k.empno, k.nama, k.jabatan, k.foto, k.foto_mime
from karyawan k
where k.aktif
order by k.nama
```

**Langkah 2. Isi `display.image`.**

```yaml
display:
  title: "#NAMA#"
  subtitle: "#JABATAN#"
  image: { column: FOTO, key: EMPNO, mime_column: FOTO_MIME, alt: "Foto #NAMA#" }
```

| Isian | Arti |
| --- | --- |
| `column` (wajib) | kolom `bytea` berisi gambar |
| `key` (wajib) | kolom penanda baris, dipakai untuk mengambil gambar baris itu |
| `mime_column` | kolom tipe berkas (`image/png`, `image/jpeg`); bila tidak cocok dengan isi berkas, gambar tidak ditampilkan |
| `alt` | teks untuk pembaca layar, boleh `#KOLOM#`; kosong (`""`) bila gambar hanya hiasan |
| `position` | khusus kartu: `top` (bawaan, gambar di atas) atau `start` (di kiri; di ponsel tetap di atas) |
| `fit` | `cover` (bawaan, dipotong supaya penuh) atau `contain` (gambar utuh) |

Kartu yang barisnya tanpa gambar mendapat bingkai kosong dengan ikon, supaya kartu tetap sejajar. Content row tanpa gambar
kembali menampilkan avatar (ikon atau inisial).

**Langkah 3. Tambah tombol aksi (opsional).** Setiap tombol adalah link dengan `#KOLOM#` dari barisnya:

```yaml
display:
  actions:
    - { label: Ubah, icon: pencil, link: { page: 2, items: { P2_EMPNO: "#EMPNO#" }, clear_cache: "2" }, authorization: pengelola_sdm }
    - { label: Usulkan gaji, icon: wallet, style: ghost, link: { page: 9, items: { P9_EMPNO: "#EMPNO#" } }, authorization: pengelola_sdm }
```

`style` boleh `primary`, `ghost`, atau `danger` (bawaan: tombol biasa). Tombol yang `authorization`-nya tidak terpenuhi,
atau menuju halaman yang tidak boleh dibuka pengguna, tidak tampil. Tujuan berupa halaman dialog terbuka sebagai dialog.
Tombol aksi tidak tersedia di region `list`.

**Langkah 4. Tambah kotak cari (opsional).** Sebut kolom yang dicari:

```yaml
display:
  search: [NAMA, JABATAN, DEPARTEMEN]
```

Kotak cari muncul di atas region. Pencarian tidak membedakan huruf besar/kecil, mencari teks di bagian mana pun
(`gudang` menemukan *Gudang Bahan Baku*), dan diingat selama sesi untuk halaman dan region itu. Tanda `%` dan `_` dicari
sebagai teks biasa. **Atur ulang** menghapus pencarian.

Hal yang perlu diketahui:

- **Gambar hanya untuk baris yang dikembalikan query region itu.** Alamat gambar membawa tanda tangan yang berlaku untuk
  sesi itu saja, jadi alamatnya tidak bisa dipakai di sesi lain atau diubah ke baris lain. Bila baris itu sudah tidak
  dikembalikan query (mis. karyawan dinonaktifkan), gambarnya juga tidak bisa dibuka lagi.
- Gambar yang didukung: PNG, JPEG, GIF, WebP, AVIF. **SVG tidak didukung** karena bisa berisi skrip.
- Gambar dari alamat situs lain (URL) belum didukung; halaman aplikasi hanya memuat gambar dari server pandawapex.
- Query dengan kolom gambar membaca isi berkas untuk setiap baris yang tampil. Pakai `page_size` yang wajar (mis. 8–12).
- Di Page Designer, **Tampilan: gambar**, **Tampilan: tombol aksi**, dan **Tampilan: kolom yang dicari** diisi sebagai YAML.

| APEX | pandawapex |
| --- | --- |
| Cards: Media (BLOB Column, Primary Key Column) | `display.image` (`column`, `key`, `mime_column`) |
| Cards: Media Position (First, Body, Background) | `position: top` atau `start` |
| Cards: Actions (Button, Full Card) | `display.actions` (tombol); `display.link` (seluruh kartu) |
| Search bar di atas Cards / Content Row | `display.search` |

#### Pilihan baris di content row

Content row bisa diberi **kotak centang per baris**. Pengguna mencentang beberapa baris, lalu menekan satu tombol yang
memproses semuanya sekaligus. Contohnya di aplikasi emp halaman 11 **Peserta pelatihan**: centang beberapa karyawan,
pilih pelatihan, lalu tekan **Daftarkan yang dipilih**.

**Langkah 1. Buat item hidden untuk menampung pilihan.** Taruh di region lain di halaman yang sama, misalnya region
static yang berisi tombol prosesnya. Jangan isi `protection` (lihat catatan di bawah).

```yaml
- static_id: pelatihan
  title: Pelatihan
  type: static
  items:
    - { name: P11_PELATIHAN, type: select, label: Pelatihan, required: true, lov: { static: [ ... ] } }
    - { name: P11_PILIH, type: hidden }
  buttons:
    - { name: DAFTAR, label: Daftarkan yang dipilih, hot: true }
```

**Langkah 2. Isi `display.selection` di content row.** `key` adalah kolom query penanda baris, biasanya primary key.

```yaml
- static_id: calon
  title: Pilih peserta
  type: content_row
  source:
    sql: select k.empno, k.nama, k.jabatan from karyawan k where k.aktif order by k.nama
  display:
    title: "#NAMA#"
    subtitle: "#JABATAN#"
    selection: { item: P11_PILIH, key: EMPNO }
```

| Isian | Arti |
| --- | --- |
| `item` (wajib) | item hidden di halaman ini yang menampung pilihan |
| `key` (wajib) | kolom query penanda baris; nilainya menjadi nilai kotak centang |
| `multiple` | `true` (bawaan): kotak centang, boleh beberapa baris; `false`: tombol radio, satu baris saja |

**Langkah 3. Pakai pilihan di validasi dan proses.** Nilai item berisi kunci baris yang dicentang, dipisah titik dua,
misalnya `3:5:7`. Bila tidak ada yang dicentang, item kosong (null).

```yaml
validations:
  - { name: ada_yang_dipilih, type: not_null, item: P11_PILIH, when_button: DAFTAR, error_msg: Centang minimal satu karyawan. }
processes:
  - name: daftarkan
    type: plpgsql
    when_button: DAFTAR
    code: |
      insert into peserta_pelatihan (pelatihan, empno, didaftar_oleh)
      select :P11_PELATIHAN, x::int, rpx_rt.app_user()
      from unnest(string_to_array(:P11_PILIH, ':')) as x
      on conflict do nothing;
      perform rpx_rt.set_item('P11_PILIH', null);   -- centang kosong lagi sesudah berhasil
```

Yang dilihat pengguna:

- Kotak centang di awal setiap baris. Klik kotaknya mencentang baris, tidak membuka link judul. Baris yang dicentang
  diberi latar berwarna.
- Di atas daftar: **Pilih semua di halaman ini** dan jumlah yang dicentang (*2 dipilih*). Keduanya diperbarui saat
  mencentang; pembaca layar ikut membacakan jumlahnya.
- Bila validasi gagal, centang tetap seperti yang dikirim.

Hal yang perlu diketahui:

- **Pilihan berlaku untuk baris di halaman yang sedang tampil.** Pindah halaman (tombol ‹ ›) atau mencari membuang
  centang yang belum dikirim. Untuk memilih banyak baris sekaligus, perbesar `page_size` atau persempit query.
- **Kunci diperiksa ulang di server.** Saat halaman dikirim, setiap kunci dicocokkan dengan query region (dijalankan
  sebagai role workspace). Kunci yang tidak dikembalikan query, misalnya karyawan yang baru dinonaktifkan atau angka
  yang diubah lewat alat developer browser, ditolak dengan pesan dan proses tidak dijalankan. Karena itu item pilihan
  tidak memakai checksum (`protection`); import menolak bila diisi.
- Kotak hanya muncul bila item pilihan boleh tampil (`authorization`/`condition` item itu terpenuhi).
- `display.selection` hanya untuk `content_row`. Untuk kartu dan report, pakai tombol aksi per baris.
- Tanpa JavaScript kotak tetap berfungsi; yang hilang hanya **Pilih semua** dan jumlah yang diperbarui langsung.

| APEX | pandawapex |
| --- | --- |
| Content Row: Row Selection (Multiple/Single) | `display.selection` (`multiple: true/false`) |
| Content Row: Current Selection Page Item | `display.selection.item` (item hidden) |
| Content Row: Select All | **Pilih semua di halaman ini** (otomatis untuk pilihan ganda) |

### Region grafik

Region `chart` menggambar grafik dari satu query. Grafik dibuat di server sebagai gambar SVG, tanpa library tambahan.
Setiap grafik punya **Tampilkan sebagai tabel** untuk angka persisnya, dan nilai tampil saat kursor diarahkan ke grafik.
Contohnya di aplikasi emp halaman 12 **Grafik karyawan** (menu *Grafik*).

| `chart.type` | Bentuk | Query mengembalikan | Cocok untuk |
| --- | --- | --- | --- |
| `bar` | batang mendatar, satu warna | label, nilai | membandingkan beberapa kategori |
| `pie` | donat dengan legenda dan persen | label, nilai | bagian dari keseluruhan, sampai 8 bagian |
| `line` | garis, satu atau beberapa seri | label, lalu satu kolom per seri | perubahan dari waktu ke waktu |
| `area` | garis dengan bayangan di bawahnya | label, lalu satu kolom per seri | jumlah yang terus bertambah (kumulatif) |
| `stacked_bar` | batang tegak bertumpuk | label, lalu satu kolom per seri | total per kategori beserta rinciannya |

**Langkah 1. Tulis query-nya.** Kolom pertama adalah label (sumbu bawah), urut sesuai urutan tampil. Kolom berikutnya
adalah nilai, satu kolom per seri. Contoh garis dengan dua seri per tahun:

```sql
select t.tahun::text as tahun
     , count(k.empno) filter (where extract(year from k.tgl_masuk) = t.tahun) as masuk
     , (select count(*) from karyawan x where extract(year from x.tgl_masuk) <= t.tahun) as total
from (select generate_series(2012, 2023) as tahun) t
left join karyawan k on extract(year from k.tgl_masuk) = t.tahun
group by t.tahun
order by t.tahun
```

Tahun tanpa data tetap perlu muncul sebagai baris (di sini lewat `generate_series`); bila tidak, garis melompati tahun itu
tanpa terlihat. Nilai `null` memutus garis di titik itu.

**Langkah 2. Isi `chart`.**

```yaml
- static_id: masuk_per_tahun
  title: Karyawan masuk per tahun
  type: chart
  chart:
    type: line
    format: integer
    value_label: Orang
    series:
      - { column: masuk, label: Masuk tahun itu }
      - { column: total, label: Total sampai tahun itu }
  source:
    sql: ...
```

| Isian | Arti |
| --- | --- |
| `type` (wajib) | `bar`, `pie`, `line`, `area`, atau `stacked_bar` |
| `format` | `number` (bawaan, sampai 2 desimal) atau `integer` (bilangan bulat; sumbu tidak memakai angka pecahan) |
| `value_label` | arti nilai, mis. `Orang` atau `Rp`; di garis/area/batang bertumpuk tampil di atas sumbu nilai |
| `series` | khusus garis, area, batang bertumpuk: kolom yang digambar, urut, dan namanya di legenda. Tanpa `series`, semua kolom sesudah label digambar dengan nama kolom query |

Yang dilihat pengguna pada garis, area, dan batang bertumpuk:

- **Legenda** di atas grafik bila ada dua seri atau lebih. Warna seri mengikuti urutan tetap: seri pertama selalu biru,
  kedua oranye, dan seterusnya.
- **Satu sumbu nilai**, mulai dari nol (garis dan area turun di bawah nol bila ada nilai negatif). Angka besar diringkas
  (`20 jt`).
- Arahkan kursor ke grafik: kolom di bawah kursor diberi latar, dan muncul semua nilai seri di label itu.
- Titik di setiap nilai bila paling banyak 12 label; lebih dari itu hanya titik terakhir. Label bawah paling banyak sekitar
  8; di ponsel separuhnya.
- Pembaca layar membacakan jenis grafik, judul, nama seri, dan rentang label, lalu menunjuk ke tabel.

Hal yang perlu diketahui:

- **Paling banyak 8 seri.** Lebih dari itu, gabungkan sisanya menjadi satu kolom *Lainnya* di query. Warna seri ke-9 tidak
  dibuat-buat karena akan sulit dibedakan.
- **Satu grafik, satu satuan.** Jangan campur jumlah orang dengan rupiah di satu grafik; buat dua region grafik.
- Pada batang bertumpuk, nilai negatif dihitung nol di gambar (tabel tetap menampilkan angka aslinya).
- Kolom di `series` yang tidak ada di query, atau lebih dari 8 kolom nilai, tampil sebagai pesan di region itu; halaman
  lain tetap jalan.
- Di mode gelap (lihat [Tampilan (theme)](#tampilan-theme)), warna grafik ikut berganti ke versi gelapnya.
- `bar` dan `pie` hanya memakai satu kolom nilai, jadi tidak menerima `series`.

| APEX | pandawapex |
| --- | --- |
| Chart type Bar / Pie / Donut | `chart.type: bar` / `pie` (donat) |
| Chart type Line / Area | `chart.type: line` / `area` |
| Chart type Bar, Stack: On | `chart.type: stacked_bar` |
| Series (satu query per seri) | satu query, satu kolom per seri (`chart.series`) |
| Value Format Mask | `chart.format` |

### Region selector (tab) dan dynamic content

Dua jenis region untuk merapikan halaman yang isinya banyak. Contohnya ada di aplikasi emp: halaman 5 **Ringkasan**
(tab **Rincian**) dan halaman 3 **Tentang aplikasi** (tautan **Isi halaman**).

| Jenis | Fungsi | Padanan APEX |
| --- | --- | --- |
| `region_selector` | menampilkan beberapa region sebagai **tab** (satu tampil sekaligus), atau sebagai **tautan** yang melompat ke region | Region Display Selector |
| `dynamic_content` | isi region adalah HTML yang dibuat kode PL/pgSQL | Dynamic Content (PL/SQL Function Body returning CLOB) |

#### Tab

**Langkah 1. Buat region-region isinya seperti biasa**, masing-masing dengan `title`. Judul region menjadi label tab.
Jangan isi `col_span` atau `new_row` pada region itu: ia tampil di dalam tab, jadi lebarnya mengikuti region tab.

**Langkah 2. Tambah region `region_selector`** dan sebutkan static_id region-region tadi di `regions`, sesuai urutan tab:

```yaml
- static_id: rincian
  title: Rincian
  type: region_selector
  regions: [per_jabatan, sorotan]   # region tab pertama, kedua, ...
- static_id: per_jabatan
  title: Per jabatan                # label tab
  type: classic_report
  source: { sql: "select jabatan, count(*) as jumlah from karyawan group by 1" }
- static_id: sorotan
  title: Masa kerja terlama
  type: dynamic_content
  source:
    plpgsql: |
      begin
         return '<p>Isi tab kedua.</p>';
      end;
```

Region tab tampil **di tempat region `region_selector`**, bukan di tempatnya sendiri. Letak dan lebar diatur di region
`region_selector` (`col_span`, `new_row`).

Perilaku di browser:

- Satu tab terbuka sekaligus. Klik tab, atau dengan keyboard: Tab ke daftar tab, lalu panah kiri/kanan, **Home**, **End**.
- Browser mengingat tab terakhir di halaman itu selama tab browser terbuka. Matikan dengan `remember: false`.
- Tab tetap sama setelah dialog ditutup atau region dimuat ulang.
- Alamat yang menunjuk region di dalam tab (mis. `…/5#sorotan`, atau link paging report di tab kedua) langsung membuka
  tab itu. Bila simpan gagal karena field di tab lain, tab yang berisi field itu dibuka.
- Region yang tidak boleh dilihat pengguna (otorisasi atau kondisi) tidak mendapat tab. Bila tidak ada yang tersisa,
  region tab tidak tampil.
- Tanpa JavaScript semua region tampil berurutan, dan tab menjadi tautan biasa.

#### Tautan ke region (mode scroll)

Untuk halaman panjang: `mode: scroll` menampilkan **tautan** ke region, sedangkan region-region itu tetap tampil di
tempatnya masing-masing. Letakkan region ini di atas.

```yaml
- static_id: isi_halaman
  title: Isi halaman        # dibacakan screen reader sebagai nama navigasi
  type: region_selector
  mode: scroll
  regions: [info, cara_pakai, bantuan]
```

Pada mode scroll, region yang disebut tetap memakai `col_span` dan `new_row`-nya sendiri.

#### Dynamic content

Isi region dibuat oleh **body fungsi PL/pgSQL** di `source.plpgsql` yang mengembalikan teks HTML (`return …;`). Kode
berjalan sebagai role workspace, sama seperti proses PL/pgSQL. Item dibaca dengan `:P5_X` atau `rpx_rt.v('P5_X')`.

```yaml
- static_id: sorotan
  title: Masa kerja terlama
  type: dynamic_content
  empty_text: Belum ada karyawan aktif.     # tampil bila kode mengembalikan null atau teks kosong
  source:
    plpgsql: |
      declare
         l_html text := '';
         r      record;
      begin
         for r in (select nama, tgl_masuk from karyawan where aktif order by tgl_masuk limit 5) loop
            l_html := l_html || '<li><strong>' || rpx_rt.esc(r.nama) || '</strong>, sejak '
                   || to_char(r.tgl_masuk, 'DD-MM-YYYY') || '</li>';
         end loop;
         if l_html = '' then
            return null;
         end if;
         return '<ol>' || l_html || '</ol>';
      end;
```

Hal yang perlu diketahui:

- **HTML hasil kode tampil apa adanya.** Nilai dari tabel atau dari isian pengguna **wajib** dibungkus
  `rpx_rt.esc(nilai)`, yang mengubah `<`, `>`, `&`, dan tanda kutip menjadi teks. Tanpa itu, nama berisi `<b>` akan
  menjadi tebal, dan isian yang sengaja dibuat bisa merusak tampilan halaman. Ini padanan `apex_escape.html` /
  `htf.escape_sc` di APEX.
- `<script>` di hasil kode tidak dijalankan browser (halaman memakai Content Security Policy).
- Bila kode gagal (`raise exception`, salah ketik nama kolom), region itu menampilkan **Isi region gagal dimuat.** dengan
  alasannya. Region lain tetap tampil.
- Muat ulang isinya tanpa memuat ulang halaman dengan dynamic action `refresh` (boleh dengan `items_to_submit`).
- Di Page Designer kode diisi di **Sumber: kode PL/pgSQL (mengembalikan HTML)**.

### Laporan tersimpan dan pilihan kolom (Interactive Report)

Pengguna interactive report bisa menyimpan pencarian, filter, urutan, dan kolom yang tampil sebagai **laporan
tersimpan**, lalu membukanya lagi kapan saja (padanan *Saved Reports* di APEX). Contohnya di aplikasi **emp**, halaman
**Karyawan**.

Di toolbar laporan ada dua tombol baru di sebelah **Filter**:

- **Kolom**: centang kolom yang ingin ditampilkan, lalu **Terapkan**. Kolom yang tidak dicentang tidak tampil, tidak
  ikut dicari, dan tidak ikut diunduh (CSV/Excel). Chip **Kolom: 5 dari 7** muncul; klik silangnya untuk menampilkan
  semua kolom lagi. Minimal satu kolom harus dipilih.
- **Laporan**: buka laporan yang sudah disimpan, simpan perubahan laporan yang sedang dibuka, ganti namanya, hapus, atau
  simpan pengaturan sekarang sebagai laporan baru.

Ada tiga jenis laporan:

| Jenis | Siapa yang melihat | Siapa yang boleh menyimpan |
| --- | --- | --- |
| **Pribadi** | hanya pemiliknya | setiap pengguna yang masuk (bawaan); satu laporan pribadi bisa ditandai **Buka saat saya masuk** |
| **Publik** | semua pengguna laporan itu | hanya bila diizinkan di spec (`saved_reports.public`); diubah atau dihapus oleh pembuatnya |
| **Laporan utama** | titik awal semua pengguna yang belum memilih laporan lain | developer workspace yang masuk ke builder di browser yang sama (toolbar developer tampil) |

Urutan saat pengguna membuka halaman di sesi baru: laporan pribadi yang ditandai **Buka saat saya masuk**, lalu
laporan utama, lalu pengaturan dari spec (`sort`). **Atur ulang** mengembalikan laporan ke isi yang tersimpan, bukan ke
pengaturan kosong. Menghapus laporan utama mengembalikan semua pengguna ke pengaturan dari spec.

Hak menyimpan diatur dengan `saved_reports` di region interactive report, seperti `operations` di grid:

```yaml
    - static_id: daftar
      type: interactive_report
      saved_reports:
        private: true                                # bawaan; false = pengguna tidak bisa menyimpan laporan pribadi
        public: { authorization: pengelola_sdm }     # bawaan false; di sini hanya grup SDM
```

Catatan:

- Laporan tersimpan ada di tabel `rpx.saved_reports` (migrasi `0012`), terpisah dari spec. Impor ulang spec tidak
  menghapusnya; kolom yang sudah tidak ada di region dilewati saat laporan dibuka. Bila region interactive report
  dihapus atau static ID-nya diganti, laporannya ikut terhapus saat impor.
- Nama laporan unik per jenis (tanpa membedakan huruf besar-kecil): dua laporan publik tidak boleh bernama sama, dan
  laporan pribadi cukup unik untuk pemiliknya.
- Laporan tidak ikut diekspor ke spec. Interactive Grid juga punya laporan tersimpan dengan aturan yang sama (lihat
  [Interactive Grid, Langkah 10](#langkah-10-toolbar-actions-filter-kolom-total-laporan-unduh)).
- Di Page Designer pengaturannya ada di properti **Laporan tersimpan (IR, grid)**.

### Kelompok dan total (control break, agregat)

Pengguna interactive report bisa **mengelompokkan baris** per nilai kolom dan menampilkan **jumlah, rata-rata, minimum,
maksimum, atau banyaknya** nilai, per kelompok dan untuk seluruh laporan. Padanannya di APEX adalah *Actions → Format →
Control Break* dan *Actions → Data → Aggregate*. Tidak perlu diatur di spec: tombolnya ada di setiap interactive report.

**Langkah 1. Kelompokkan.** Klik **Kelompok & total**, pilih kolom di **Kelompokkan per** (mis. *Departemen*), lalu
**Kelompokkan**. Hasilnya:

- baris diurutkan per kelompok; setiap kelompok diawali baris judul, mis. **Departemen: Keuangan**;
- kolom yang dipakai mengelompokkan pindah ke judul kelompok dan tidak tampil sebagai kolom;
- nilai kosong dikelompokkan sebagai **(kosong)**, di urutan paling akhir;
- urutan yang dipilih dengan klik judul kolom berlaku **di dalam** setiap kelompok.

Bisa sampai **dua tingkat**: kelompokkan lagi dengan kolom kedua, judulnya menjadi mis. **Departemen: Produksi · Status:
Aktif**.

**Langkah 2. Tambah agregat.** Di panel yang sama, pilih **Fungsi** dan **Hitung dari**, lalu **Hitung**:

| Fungsi | Untuk kolom | Contoh hasil |
| --- | --- | --- |
| Jumlah | angka | `Jumlah 21.300.000` |
| Rata-rata | angka | `Rata-rata 11.925.000` (dua desimal bila perlu) |
| Minimum, Maksimum | angka, tanggal | `Minimum 19-11-2012` |
| Banyaknya | semua kolom (nilai yang tidak kosong) | `Banyaknya 4` |

Paling banyak 6 agregat. Fungsi yang tidak cocok dengan kolomnya ditolak dengan alasannya, mis. *Rata-rata tidak dapat
dihitung untuk kolom Nama (bukan angka atau tanggal).*

Di mana hasilnya tampil:

- **Subtotal** di bawah setiap kelompok, saat baris terakhir kelompok itu ada di halaman yang sedang dibuka. Kelompok
  yang berlanjut ke halaman berikutnya diberi subtotal di halaman itu (judulnya diulang di atas).
- **Total** seluruh laporan di baris paling bawah halaman **terakhir**.
- Angka dihitung dari **semua baris yang lolos pencarian dan filter**, bukan hanya baris di halaman yang sedang tampil.
- Agregat hanya tampil di kolom yang terlihat. Kolom yang disembunyikan lewat **Kolom** atau dipakai mengelompokkan tidak
  menampilkan agregatnya; chip-nya tetap ada.

**Menghapus.** Setiap kelompok dan agregat tampil sebagai chip (**Kelompok: Departemen**, **Jumlah Gaji (Rp)**); klik
silangnya untuk menghapus. **Atur ulang** kembali ke laporan yang sedang dibuka.

**Menyimpan.** Kelompok dan agregat ikut disimpan di **Laporan** (pribadi, publik, atau laporan utama). Developer bisa
menyimpan laporan utama yang sudah dikelompokkan, sehingga semua pengguna langsung melihat laporan per kelompok
dengan subtotalnya.

**Unduhan.** CSV dan Excel diurutkan per kelompok yang sama dan tetap berisi kolom yang dipakai mengelompokkan; baris
subtotal dan total tidak ikut diunduh.

### Sorot dan ringkasan (highlight, group by, chart)

Dua tombol lain di toolbar interactive report. Padanannya di APEX: *Actions → Format → Highlight* dan *Actions → Group
By / Chart*. Seperti **Kelompok & total**, tidak perlu diatur di spec.

#### Sorot baris atau sel

**Sorot** mewarnai baris (atau satu sel) yang memenuhi syarat, misalnya gaji 10 juta ke atas.

1. Klik **Sorot**.
2. Isi **Kondisi pada** (kolom), **Syarat** (=, ≠, <, ≤, >, ≥, berisi, kosong, tidak kosong), dan **Bandingkan dengan**.
   Angka boleh diketik seperti dibaca (`10.000.000`), tanggal `HH-BB-TTTT`.
3. Pilih **Warna** (kuning, hijau, merah, biru) dan **Warnai**: *Seluruh baris* atau *Sel di kolom itu saja*.
4. Klik **Sorot** (atau Enter).

Hasilnya:

- baris yang memenuhi syarat berwarna dengan garis tegas di tepi kiri; sorot sel memberi warna dan garis bawah pada
  selnya saja;
- warna bukan satu-satunya tanda: pembaca layar mendengar *Disorot: Gaji (Rp) ≥ 10.000.000* pada baris atau sel itu;
- bila satu baris memenuhi beberapa sorotan, yang dibuat **lebih dulu** yang dipakai;
- paling banyak 6 sorotan; setiap sorotan tampil sebagai chip berwarna (**Sorot baris: Gaji (Rp) ≥ 10.000.000**), klik
  silangnya untuk menghapus;
- unduhan CSV/Excel tidak berwarna.

Nilai yang tidak cocok dengan kolomnya ditolak dengan alasan, mis. *Nilai sorotan Gaji (Rp) harus angka.* Filter juga
kini menerima angka seperti dibaca (`10.000.000`), dan chip filter menampilkannya dengan titik ribuan.

#### Ringkasan: tabel atau grafik per kelompok

**Ringkasan** mengganti baris laporan dengan satu nilai per kelompok, misalnya *Jumlah Gaji per Departemen*.

1. Klik **Ringkasan**.
2. **Ringkas per**: kolom pengelompok (mis. *Departemen*).
3. **Ukuran**: Banyaknya, Jumlah, Rata-rata, Minimum, atau Maksimum.
4. **Yang dihitung**: kolom yang diukur. Untuk **Banyaknya**, pilih *(baris, untuk Banyaknya)* untuk menghitung baris.
5. **Tampilkan sebagai**: *Tabel*, *Grafik batang*, atau *Grafik lingkaran*. Klik **Tampilkan**.

| Bentuk | Urutan | Catatan |
| --- | --- | --- |
| Tabel | menurut kolom pengelompok | semua ukuran, termasuk minimum/maksimum tanggal |
| Grafik batang | nilai terbesar di atas | hanya ukuran berupa angka |
| Grafik lingkaran | nilai terbesar dulu; lebih dari 8 kelompok digabung jadi **Lainnya** | hanya ukuran berupa angka |

Hal yang perlu diketahui:

- Dihitung dari **semua baris yang lolos pencarian dan filter**. Ubah filter saat ringkasan terbuka, ringkasannya ikut
  berubah.
- Paling banyak 50 kelompok ditampilkan; sisanya disebut di bawah grafik.
- Grafik punya **Tampilkan sebagai tabel** untuk angka persisnya; arahkan kursor ke batang untuk melihat nilainya.
- **Kembali ke baris laporan** (atau silang pada chip **Ringkasan**) mengembalikan baris laporan.
- Unduhan CSV/Excel tetap berisi baris laporan, bukan ringkasan.

**Menyimpan.** Sorotan dan ringkasan ikut disimpan di **Laporan**. Laporan utama yang dibuka sebagai grafik membuat semua
pengguna langsung melihat grafik itu.

### Faceted search (saring dengan facet)

Faceted search menaruh **pilihan saringan di samping laporan**: pengguna mencentang nilai (mis. departemen *Keuangan*),
dan laporannya langsung menyusut. Di sebelah setiap nilai tampil **berapa baris yang tersisa** bila nilai itu dipilih.
Padanannya di APEX adalah region *Faceted Search*. Contohnya di aplikasi emp, menu **Cari karyawan** (halaman 8).

Bedanya dengan **Filter** di Interactive Report: facet ditulis developer di spec, selalu tampil, dan pengguna cukup
mengeklik; filter IR dibuat sendiri oleh pengguna.

#### Langkah 1. Siapkan region yang disaring

Region yang disaring harus membaca baris dari `source.sql`: `interactive_report`, `classic_report`, `cards`,
`content_row`, `list` dari query, atau `chart`. Pastikan kolom yang ingin dijadikan facet ada di query-nya, dengan nama
biasa (mis. `d.nama as departemen`).

#### Langkah 2. Tambah region `faceted_search`

Letakkan di halaman yang sama, biasanya di kiri (`col_span: 3`) dengan laporan di kanan (`col_span: 9`,
`new_row: false`):

```yaml
- static_id: saring
  title: Saring
  type: faceted_search
  col_span: 3
  filtered_region: hasil_cari          # static_id region yang disaring
  facets:
    - { name: P8_CARI, label: Cari nama atau jabatan, type: search, columns: [NAMA, JABATAN] }
    - { name: P8_DEPARTEMEN, label: Departemen, type: checkbox, column: DEPARTEMEN }
    - { name: P8_STATUS, label: Status, type: radio, column: STATUS }
    - name: P8_GAJI
      label: Gaji (Rp)
      type: range
      column: GAJI
      format: integer
      ranges:
        - { label: Di bawah 7 juta, to: "7000000" }
        - { label: 7–10 juta, from: "7000000", to: "10000000" }
        - { label: 10 juta ke atas, from: "10000000" }
- static_id: hasil_cari
  title: Karyawan
  type: interactive_report
  col_span: 9
  new_row: false
  source:
    sql: |
      select k.empno, k.nama, k.jabatan, d.nama as departemen, k.tgl_masuk, k.gaji
           , case when k.aktif then 'Aktif' else 'Nonaktif' end as status
      from karyawan k left join departemen d on d.deptno = k.deptno
```

#### Langkah 3. Pilih jenis facet

| Jenis | Tampilan | Isian wajib | Isian pilihan |
| --- | --- | --- | --- |
| `checkbox` | daftar nilai kolom dengan jumlah baris; boleh pilih beberapa (digabung dengan **atau**) | `column` | `lov`, `order`, `max_values`, `format` |
| `radio` | sama, tetapi satu nilai saja | `column` | `lov`, `order`, `max_values`, `format` |
| `range` | rentang tetap (dengan jumlah baris) dan/atau kotak **Dari**–**Sampai** | `column`, lalu `ranges` atau kotak isian | `data_type: date`, `manual: false`, `format` |
| `search` | kotak teks; mencari di kolom-kolom yang disebut, tanpa membedakan huruf besar-kecil | `columns` | |

Isian lain:

- `name`: dinamai seperti item, `P<halaman>_...`, dan tidak boleh sama dengan nama item lain di aplikasi.
- `label`: judul facet. `help`: teks bantuan di bawah judul.
- `lov` (checkbox, radio): nama LOV bersama atau LOV langsung, untuk menampilkan nama alih-alih kode (mis. kolom
  `deptno` tampil sebagai nama departemen).
- `order`: `label` (bawaan, urut abjad) atau `count` (yang barisnya paling banyak di atas).
- `max_values`: berapa nilai yang langsung tampil (bawaan 10); sisanya di **Tampilkan N lainnya**.
- `ranges` (range): `from` termasuk, `to` tidak termasuk (`from ≤ nilai < to`). Salah satu boleh dikosongkan untuk
  rentang terbuka. Angka ditulis polos (`"7000000"`), tanggal `"2021-01-01"`.
- Kotak **Dari**–**Sampai** (range): tampil kecuali `manual: false`. Kedua ujungnya termasuk. Pengguna mengetik angka
  seperti dibaca (`9.700.000`) atau tanggal `HH-BB-TTTT`.

Facet yang berbeda digabung dengan **dan**: Departemen *Keuangan* **dan** Gaji *7–10 juta*.

#### Langkah 4. Impor dan coba

Impor spec (atau ubah di Page Designer: pilih jenis region **faceted_search**, pilih **Region yang disaring** dari
daftar, lalu isi **Facet** sebagai YAML). Buka halamannya:

- Mencentang atau memilih nilai langsung memuat ulang facet dan laporannya, tanpa memuat ulang halaman. Kotak teks
  diterapkan dengan Enter atau tombol **Terapkan**.
- Jumlah di sebelah nilai menghitung baris yang tersisa **bila nilai itu dipilih**, dengan facet lain tetap berlaku.
  Nilai yang tidak menyisakan baris disembunyikan, kecuali yang sedang dipilih.
- **N hasil** di atas facet menyebut jumlah baris laporan sekarang; pembaca layar juga mengumumkannya.
- **Hapus** di bawah facet melepas facet itu; **Hapus semua** melepas semuanya.
- Laporan kembali ke halaman 1 setiap kali facet berubah. Pencarian, urutan, filter, dan unduhan Interactive Report tetap
  berjalan di atas baris yang sudah disaring facet.
- Tanpa JavaScript: pilih nilai, lalu tekan **Terapkan**.

Hal yang perlu diketahui:

- **Nilai facet disimpan di session state dengan nama facet**, seperti item halaman. Pilihan tetap ada saat pengguna
  kembali ke halaman itu, dan bisa dibaca di SQL lain sebagai bind (`:P8_DEPARTEMEN`). Checkbox menggabungkan nilainya
  dengan `:` (`Keuangan:Produksi`), sama seperti checkbox group. `clear_cache` halaman itu juga mengosongkan facet.
- Nilai yang mengandung `:` dan nilai kosong (null) tidak ditawarkan di checkbox.
- Nilai facet selalu dikirim sebagai bind, tidak pernah ditempel ke SQL.
- Satu region hanya boleh disaring oleh satu faceted search.
- Laporan tersimpan Interactive Report tidak menyimpan facet.

### Interactive Grid (edit langsung di tabel)

Interactive Grid menampilkan isi **satu tabel** yang bisa diubah langsung di selnya, tanpa membuka form per baris.
Semua perubahan (ubah, tambah, hapus) dikirim sekaligus saat tombol **Simpan** ditekan. Contohnya ada di aplikasi
**emp**, menu **Edit cepat** (halaman 6, hanya untuk peran pengelola SDM).

#### Langkah 1. Tulis region di spec

```yaml
- page: 6
  name: Edit cepat
  authorization: pengelola_sdm          # yang bisa membuka halaman ini bisa mengubah datanya
  regions:
    - static_id: grid_karyawan
      title: Karyawan
      type: interactive_grid
      page_size: 10
      sort: { column: NAMA, dir: asc }  # urutan awal
      source: { table: karyawan }       # wajib nama tabel, bukan query SQL
      columns:
        - { name: EMPNO, label: No., is_pk: true }                     # kunci baris, tidak bisa diedit
        - { name: NAMA, label: Nama, required: true, max_length: 120 }
        - { name: DEPTNO, label: Departemen, edit: select, lov: DEPARTEMEN }
        - { name: TGL_MASUK, label: Tanggal masuk, edit: date, required: true }
        - { name: GAJI, label: Gaji pokok (Rp), edit: number, required: true, format: number }
        - { name: AKTIF, label: Aktif, edit: switch }
```

Aturan kolom:

| Atribut | Arti |
| --- | --- |
| `name` | nama kolom **di tabel** (huruf besar boleh) |
| `is_pk: true` | wajib tepat satu kolom; dipakai untuk menemukan baris, tidak diedit |
| `edit` | jenis isian: `text`, `textarea`, `number`, `date`, `datetime`, `select`, `switch`, `display_only` (tampil saja). Kosong = mengikuti tipe kolom di database (angka → `number`, date → `date`, boolean → `switch`, lainnya `text`) |
| `lov` | wajib untuk `select`: nama LOV bersama, atau daftar langsung |
| `required` | sel tidak boleh kosong |
| `max_length` | panjang maksimal, hanya untuk `text` dan `textarea` |
| `format` | cara menampilkan nilai saat tidak diedit (`number`, `integer`, `date`, …) |
| `link` | kolom link: nilainya tampil sebagai tautan ke halaman lain untuk baris itu dan tidak diedit (lihat langkah 9) |

Kolom tabel yang tidak disebut di `columns` tidak tampil dan tidak diubah. Bila tabel punya kolom wajib yang tidak
disebut, berikan nilai default di database supaya baris baru bisa disimpan.

#### Langkah 2. Impor dan buka halamannya

Impor spec seperti biasa (atau tambahkan region lewat Page Designer: pilih jenis **interactive_grid**, lalu atur
**Cara mengedit sel (grid)** di setiap kolom). Buka halamannya sebagai pengguna aplikasi.

#### Langkah 3. Mengedit dengan keyboard atau mouse

| Tombol | Aksi |
| --- | --- |
| Panah, Home/End, Ctrl+Home/End | pindah sel |
| Enter, F2, atau langsung mengetik | mulai mengedit sel |
| Enter (saat mengedit) | simpan isi sel, kembali ke mode navigasi |
| Tab / Shift+Tab (saat mengedit) | simpan isi sel, langsung edit sel berikutnya / sebelumnya |
| Esc | batalkan isi sel |
| Spasi | ganti nilai switch |
| Delete / Backspace | kosongkan sel |

Dengan mouse: klik sekali untuk memilih sel, klik dua kali untuk mengedit. **Tambah baris** membuat baris kosong di
atas; **Hapus** di ujung baris menandai baris untuk dihapus (tekan lagi untuk membatalkan). Sel yang berubah diberi
tanda sampai disimpan.

#### Langkah 4. Simpan

Tekan **Simpan**. Semua perubahan disimpan dalam **satu transaksi**:

- Bila ada sel yang salah (wajib kosong, bukan angka, tanggal salah, terlalu panjang, pilihan tidak ada di LOV),
  **tidak ada yang disimpan**. Sel yang salah ditandai merah dan didaftar di atas tabel; klik masalahnya untuk pindah ke
  selnya.
- Bila database menolak satu baris (mis. constraint), pesannya tampil pada baris itu dan semua perubahan dibatalkan.
- Bila baris yang Anda ubah **sudah diubah atau dihapus orang lain** sejak halaman dibuka, simpan ditolak dengan pesan
  agar halaman dimuat ulang. Ini mencegah perubahan orang lain tertimpa diam-diam.

Setelah berhasil, tabel dimuat ulang dan tampil pesan seperti **1 baris disimpan (1 diubah).** Bila Anda mengklik urut,
pindah halaman, atau menutup tab sebelum menyimpan, browser meminta konfirmasi dulu.

Tanpa JavaScript grid tampil sebagai tabel baca saja.

#### Langkah 5 (pilihan). Batasi tambah, ubah, dan hapus

Secara bawaan, siapa pun yang bisa membuka halaman boleh menambah, mengubah, dan menghapus baris. Atur per operasi
dengan `operations` di region grid. Tiap operasi bisa `true` (boleh), `false` (mati), atau dibatasi authorization scheme:

```yaml
    - static_id: grid_karyawan
      type: interactive_grid
      operations:
        insert: true
        update: true
        delete: { authorization: admin_sdm }   # hanya admin SDM yang boleh menghapus
```

Yang tidak berhak tidak ditawari tombolnya: tanpa hak hapus tidak ada tombol **Hapus** pada baris yang sudah tersimpan
(baris baru yang belum disimpan tetap bisa dibuang), tanpa hak ubah sel baris lama tidak bisa diedit, tanpa hak tambah
tidak ada **Tambah baris**. Bila tidak ada operasi yang boleh sama sekali, grid tampil sebagai tabel baca saja. Server
memeriksa hak yang sama: kiriman yang memuat operasi terlarang ditolak seluruhnya (403) dan tidak ada yang tersimpan.

Di contoh emp, akun utama demo masuk grup **SDM** dan **SDM_ADMIN** sehingga boleh semuanya. Akun **staf** (grup SDM
saja, kata sandi sama) boleh menambah dan mengubah, tetapi tidak menghapus.

#### Langkah 6 (pilihan). Validasi per baris

Validasi halaman bisa dipasang pada grid dengan `region` (static id grid) dan `column` (kolom tempat pesan
ditampilkan). Validasi ini berjalan **sekali untuk setiap baris baru atau yang diubah** saat **Simpan**; baris yang
dihapus tidak divalidasi. Di dalamnya setiap kolom grid bisa dipakai sebagai bind variable dengan nama kolomnya
(`:NAMA`, `:DEPTNO`), berisi nilai baris itu setelah diedit (kolom yang tidak diubah tetap berisi nilai yang tersimpan).
`:APEX$ROW_STATUS` berisi `C` untuk baris baru dan `U` untuk baris yang diubah.

```yaml
  validations:
    - name: nama_unik
      region: grid_karyawan
      column: NAMA
      type: sql_not_exists
      expression: "select 1 from karyawan where lower(nama) = lower(:NAMA) and empno is distinct from :EMPNO::int"
      error_msg: Nama ini sudah dipakai karyawan lain.
    - name: manajer_punya_departemen
      region: grid_karyawan
      column: JABATAN
      type: sql_expression
      expression: ":JABATAN not ilike 'manajer%' or :DEPTNO is not null"
      error_msg: Manajer harus punya departemen.
```

Aturannya:

- Semua jenis validasi bisa dipakai. `not_null`, `regex`, `is_numeric`, `is_date`, dan `is_timestamp` wajib punya
  `column`; jenis lain boleh tanpa `column` (pesannya lalu tampil di sel pertama baris).
- Seperti validasi item, validasi SQL dilewati bila nilai di `column` kosong. Karena itu pasang aturan pada kolom yang
  nilainya diperiksa (pada contoh di atas: `JABATAN`, bukan `DEPTNO`).
- `condition` bisa memakai kolom baris, misalnya `{ item_not_null: JABATAN }`.
- `when_button` dan `item` tidak berlaku untuk validasi grid.
- Bila ada satu saja pesan, **tidak ada yang disimpan**. Pesan tampil di sel yang ditandai dan di daftar atas tabel,
  sama seperti sel yang salah. Baris yang selnya sudah salah (misalnya bukan angka) tidak divalidasi lebih lanjut sampai
  diperbaiki.
- Validasi tidak pernah mengubah data: apa pun yang dijalankan di dalamnya dibatalkan.

#### Langkah 7 (pilihan). Grid master-detail

Dua grid di halaman yang sama bisa berpasangan: grid **detail** hanya menampilkan baris milik baris yang dipilih di
grid **master**. Contohnya emp halaman 7 **Departemen dan tim**: pilih departemen, timnya tampil di bawah.

```yaml
    - static_id: grid_departemen
      title: Departemen
      type: interactive_grid
      source: { table: departemen }
      columns:
        - { name: DEPTNO, label: No., is_pk: true }
        - { name: NAMA, label: Nama, required: true, max_length: 80 }
    - static_id: grid_tim
      title: Tim
      type: interactive_grid
      source: { table: karyawan }
      master: { region: grid_departemen, column: DEPTNO }   # DEPTNO karyawan berisi key departemen
      columns:
        - { name: EMPNO, label: No., is_pk: true }
        - { name: DEPTNO, label: Departemen, hidden: true }
        - { name: NAMA, label: Nama, required: true }
```

Cara kerjanya:

- Setiap baris master punya tombol **Tim** (judul grid detail). Klik atau tekan Enter di sel itu untuk memilih baris;
  baris terpilih ditandai dan judul detail menyebutnya, mis. "Departemen: Riset". Pilihan diingat selama sesi. Tanpa
  pilihan, baris pertama yang tampil yang dipilih.
- Kolom penghubung (`DEPTNO` di atas) tidak bisa diedit. Baris baru di detail otomatis menjadi milik baris master yang
  dipilih.
- Server memeriksa ulang saat **Simpan**: baris master harus masih ada, dan baris detail yang diubah atau dihapus harus
  milik baris master itu. Bila tidak, tidak ada yang disimpan dan Anda diminta memuat ulang.
- Bila ada perubahan yang belum disimpan, memilih baris master lain meminta konfirmasi dulu. Setelah grid master
  disimpan, grid detail ikut dimuat ulang.
- Pengguna yang tidak boleh melihat grid master juga tidak melihat isi detailnya.

Aturan spec: `master` hanya untuk `interactive_grid`; grid master harus ada di halaman yang sama dan punya tepat satu
kolom `is_pk`; `column` adalah kolom grid detail yang berisi key master (bukan primary key detail itu sendiri); master
tidak boleh saling menunjuk. Pelanggaran ditolak saat impor dengan pesan yang menyebut region dan kolomnya.

Di Page Designer, region grid punya tombol **Kolom** (sebagai ganti **Item** dan **Tombol**) untuk menambah kolom tabel
yang belum ada di grid, dengan cara edit sesuai tipenya. Properti **Grid master** dan **Kolom penghubung ke master**
tampil di region detail.

#### Langkah 8 (pilihan). Proses per baris saat grid disimpan

Proses `plpgsql` yang diberi `region` berisi static id grid menjadi **proses per baris**: ia tidak berjalan saat halaman
dikirim, melainkan saat **Simpan** di grid, **sekali untuk setiap baris yang ditambah, diubah, atau dihapus**. Padanan
APEX-nya proses *Execute Code* dengan *Editable Region* = grid. Contohnya emp halaman 6: setiap baris yang disimpan
dicatat ke tabel `riwayat_karyawan`, dan region **Riwayat perubahan** di bawah grid menampilkannya.

```yaml
  processes:
    - name: catat_riwayat
      type: plpgsql
      region: grid_karyawan
      code: |
        insert into riwayat_karyawan (empno, aksi, nama, gaji, oleh)
        values (:EMPNO::int, :APEX$ROW_STATUS, :NAMA, :GAJI::numeric, :APP_USER);
```

Isi bind di dalam kodenya:

| Bind | Isi |
| --- | --- |
| `:NAMA`, `:GAJI`, … (nama kolom grid) | nilai baris itu. Baris baru: nilai **sesudah disimpan**, jadi nomor baru dari identity sudah ada di `:EMPNO`. Baris diubah: nilai tersimpan dengan perubahan di atasnya. Baris dihapus: nilai sebelum dihapus |
| `:APEX$ROW_STATUS` | `C` (baru), `U` (diubah), atau `D` (dihapus) |
| `:APP_USER` dan item halaman | seperti proses biasa |

Penyimpanan baris grid sendiri (insert, update, delete bawaan) juga sebuah proses, jenis `ig_dml`. Bila spec tidak
menyebutnya, ia berjalan **pertama**, lalu proses per baris lain sesuai urutan di spec. Sebutkan `ig_dml` bila urutannya
perlu diatur, atau bila penyimpanannya ingin diganti kode sendiri (padanan *Target Type: PL/SQL Code* pada proses
*Interactive Grid - Automatic Row Processing (DML)*):

```yaml
  processes:
    - name: cek_gaji                      # berjalan sebelum baris disimpan
      type: plpgsql
      region: grid_karyawan
      condition: { sql_expression: ":APEX$ROW_STATUS = 'U'" }
      error_msg: Gaji tidak bisa disimpan.
      code: |
        if :GAJI::numeric < 1000000 then
           raise exception 'gaji % di bawah batas untuk %', :GAJI, :NAMA;
        end if;
    - name: simpan_baris                  # tanpa code: insert/update/delete bawaan
      type: ig_dml
      region: grid_karyawan
    - name: catat_riwayat                 # sesudah baris disimpan
      type: plpgsql
      region: grid_karyawan
      success_msg: Riwayat dicatat.
      code: |
        insert into riwayat_karyawan (empno, aksi, nama, gaji, oleh)
        values (:EMPNO::int, :APEX$ROW_STATUS, :NAMA, :GAJI::numeric, :APP_USER);
```

`ig_dml` dengan `code` menyimpan baris dengan kode itu, bukan dengan insert/update/delete bawaan. Misalnya baris yang
dihapus cukup dinonaktifkan: `if :APEX$ROW_STATUS = 'D' then update karyawan set aktif = false where empno = :EMPNO::int; …`.
Pada cara ini nomor baris baru tidak kembali ke `:EMPNO` untuk proses sesudahnya.

Aturannya:

- Proses per baris berjalan sesudah semua sel dan validasi per baris lolos. Satu baris dikerjakan sampai semua prosesnya
  selesai, baru baris berikutnya.
- `condition` dinilai per baris dengan kolom baris dan `:APEX$ROW_STATUS`, mis. `{ sql_expression: ":APEX$ROW_STATUS = 'D'" }`.
- Bila satu proses gagal (error database atau `raise exception`), **tidak ada yang disimpan** dari semua baris. Pesannya
  tampil pada baris itu di daftar atas tabel; bila proses punya `error_msg`, pesannya `error_msg (pesan error)`.
- `success_msg` ditambahkan pada pesan sesudah simpan, mis. "1 baris disimpan (1 diubah). Riwayat dicatat."
- Hanya `plpgsql` dan `ig_dml` yang boleh memakai `region` grid; satu grid paling banyak satu `ig_dml`; `when_button`
  dan `point: before_header` tidak berlaku. Pelanggaran ditolak saat impor.
- Di Page Designer: tambah **Proses**, pilih jenis `plpgsql` atau `ig_dml`, lalu pilih grid di **Region** (daftar region
  form dan grid di halaman itu).

#### Langkah 9 (pilihan). Kolom link

Kolom dengan `link` tampil sebagai tautan ke halaman lain, dengan nilai baris itu (padanan kolom *Link* di APEX).
Di emp halaman 6, nomor karyawan membuka form lengkapnya:

```yaml
      columns:
        - { name: EMPNO, label: No., is_pk: true, link: { page: 2, items: { P2_EMPNO: "#EMPNO#" }, clear_cache: "2" } }
```

- `#KOLOM#` diganti nilai kolom grid di baris itu, seperti kolom link di report.
- Kolom link **tidak diedit** dan tidak dikirim saat simpan; jangan beri `edit` (kecuali `display_only`), `required`,
  `max_length`, atau `lov`.
- Halaman tujuan modal (seperti form karyawan) terbuka sebagai dialog di atas grid. Setelah form disimpan, halaman
  dimuat ulang; karena itu, bila grid punya perubahan yang belum disimpan, browser meminta konfirmasi dulu. Tujuan
  halaman biasa juga meminta konfirmasi itu.
- Dengan keyboard: pindah ke sel link (panah atau Home), lalu Enter.
- Bila pengguna tidak boleh membuka halaman tujuan, nilainya tampil sebagai teks biasa.

#### Langkah 10. Toolbar Actions: Filter, Kolom, Total, Laporan, unduh

Toolbar grid punya alat yang sama dengan Interactive Report (padanan menu *Actions* di APEX). Tidak perlu menulis
apa pun di spec; semuanya langsung ada. Coba di emp halaman 6:

1. **Filter**: pilih kolom, operator, dan nilai, lalu **Terapkan**. Filter tampil sebagai chip di bawah toolbar; klik
   ✕ pada chip untuk melepasnya. Kolom yang memakai daftar pilihan (mis. *Departemen*) tidak ditawarkan, karena selnya
   menampilkan nama sedangkan isinya kode.
2. **Kolom**: hapus centang kolom yang tidak ingin dilihat. Kolom kunci (`is_pk`) dan kolom `required` selalu
   tampil (tercentang dan tidak bisa diubah), karena baris baru butuh nilainya. Kolom yang disembunyikan tidak bisa
   diedit; baris baru mendapat nilai bawaan tabel untuk kolom itu.
3. **Total**: pilih fungsi (Jumlah, Rata-rata, Minimum, Maksimum, Banyaknya) dan kolomnya, lalu **Hitung**. Baris
   *Total* tampil di bawah tabel pada halaman terakhir, dihitung dari semua baris yang lolos pencarian dan filter
   (pada grid detail: hanya baris milik baris master yang dipilih).
4. **Laporan**: simpan pengaturan (pencarian, filter, urutan, kolom, total) sebagai laporan pribadi atau publik,
   persis seperti laporan tersimpan Interactive Report. Siapa yang boleh menyimpan diatur dengan `saved_reports`:

   ```yaml
         saved_reports:
           private: true                            # bawaan: setiap pengguna yang masuk
           public: { authorization: admin_sdm }     # bawaan: false
   ```

5. **CSV** dan **Excel** mengunduh baris dan kolom yang sedang tampil (semua halaman, paling banyak
   `max_download_rows`). Kolom daftar pilihan diunduh sebagai namanya. Grid detail mengunduh baris milik baris master
   yang terakhir dipilih.

Catatan:

- Kelompok (control break), Sorot, dan Ringkasan hanya ada di Interactive Report.
- Bila grid punya perubahan yang belum disimpan, setiap form toolbar (Cari, Filter, Kolom, Total, Laporan) dan chip
  meminta konfirmasi dulu, karena halaman dimuat ulang. Simpan dulu bila perubahan ingin dipertahankan.
- **Atur ulang** muncul bila ada chip atau urutan yang berubah; kembali ke laporan utama (atau laporan yang dibuka).

Yang belum ada untuk grid: kolom link tanpa kolom tabel (teks atau ikon saja), filter dan total pada kolom daftar
pilihan.

### Isian angka/tanggal berformat dan upload berkas

Dua hal yang sering diminta pengguna form: mengetik angka seperti yang biasa dibaca (`7.250.000`) dan melampirkan
berkas. Contohnya ada di aplikasi emp, halaman 2 (*Form karyawan*): **Gaji per bulan**, **Tanggal masuk**, dan **Foto**.

#### Angka dan tanggal yang diketik seperti dibaca

Pasang `format` pada item `number`, `date`, atau `datetime`:

```yaml
- { name: P2_GAJI, type: number, format: integer, label: Gaji per bulan (Rp), source: { column: gaji } }
- { name: P2_TGL_MASUK, type: date, format: date, label: Tanggal masuk, source: { column: tgl_masuk } }
- { name: P4_BERLAKU, type: datetime, format: datetime, label: Berlaku mulai }
```

| Item | `format` | Pengguna mengetik | Disimpan |
| --- | --- | --- | --- |
| `number` | `integer` | `7.250.000` atau `7250000` | `7250000` (desimal ditolak: "harus bilangan bulat") |
| `number` | `number` | `1.234,5`, `1234,5`, atau `1234.5` | `1234.5` |
| `date` | `date` | `13-12-2026`, `13/12/2026`, `13122026`, atau `2026-12-13` | `2026-12-13` |
| `datetime` | `datetime` | `13-12-2026 08:30` | `2026-12-13 08:30` |

Aturan titik: titik dianggap pemisah ribuan hanya bila setiap kelompok berisi tiga angka (`7.250` = 7250). `12.5`
tetap 12,5. Kotak isian menampilkan nilai tersimpan dengan cara yang sama (`8.900.000`, `08-01-2018`), dan
`rpx.js` merapikannya saat pengguna pindah field. Tanpa JavaScript pun server menerima bentuk-bentuk di atas.

Tanpa `format`, item tetap seperti sebelumnya: angka memakai titik desimal, tanggal memakai pemilih tanggal browser.

Di Interactive Grid, kolom `edit: number` dengan `format: number` atau `integer` juga menerima `7.250.000,5` saat diedit.

Di Page Designer: pilih item, isi properti **Format**.

#### Upload berkas (item `file`)

Item `file` menyimpan berkas ke kolom `bytea` di tabel form. Nama berkas dan tipenya boleh disimpan di kolom lain
supaya bisa ditampilkan dan diunduh dengan nama aslinya.

**Langkah 1. Siapkan kolom di tabel.**

```sql
alter table karyawan add column if not exists foto      bytea;
alter table karyawan add column if not exists foto_nama text;
alter table karyawan add column if not exists foto_mime text;
```

**Langkah 2. Tambah item di region form.**

```yaml
- name: P2_FOTO
  type: file
  label: Foto
  col_span: 12
  source: { column: foto }
  file: { filename_column: foto_nama, mime_column: foto_mime, max_size_kb: 512, accept: "image/png,image/jpeg" }
  help: PNG atau JPG.
```

| Properti | Arti |
| --- | --- |
| `source.column` | kolom `bytea` tempat isi berkas (wajib; item file hanya di region form) |
| `file.filename_column` | kolom teks untuk nama berkas; nama ini menjadi tautan unduh |
| `file.mime_column` | kolom teks untuk tipe berkas (mis. `image/png`) |
| `file.max_size_kb` | ukuran maksimal dalam KB; bawaan 2048 (2 MB), paling besar 20480 (20 MB) |
| `file.accept` | tipe yang diterima, seperti atribut `accept` HTML: `.pdf,.docx` atau `image/*`; kosong = semua |

Di Page Designer: ubah **Jenis** item menjadi `file`, isi **Sumber: kolom**, lalu properti **Berkas: …**.

**Langkah 3. Coba di aplikasi.** Buka form, pilih berkas, klik **Simpan**. Buka lagi: di bawah kotak berkas tampil
"Berkas tersimpan: *nama berkas*". Klik namanya untuk mengunduh.

Yang terjadi di server:

- Berkas lebih besar dari `max_size_kb`, tipe di luar `accept`, atau berkas kosong ditolak dengan pesan di bawah field;
  tidak ada yang tersimpan.
- Simpan tanpa memilih berkas baru: berkas lama tidak berubah.
- Untuk item yang **tidak wajib**, di bawah berkas tersimpan ada kotak **Hapus berkas tersimpan**. Centang lalu
  **Simpan**: isi, nama, dan tipe berkas dikosongkan. Bila sekaligus memilih berkas baru, berkas baru yang disimpan.
  Bila simpan gagal karena isian lain, berkas tetap ada.
- Bila orang lain mengganti berkas sejak form dibuka, simpan Anda ditolak (sama seperti perubahan data lain).
- Tautan unduh hanya bekerja untuk pengguna yang boleh membuka halaman dan item itu, dan hanya untuk baris yang sedang
  dibuka di form. Berkas selalu diunduh, tidak dibuka di browser.
- Item file tidak bisa dipakai di `items_to_submit`/`items_to_return` dynamic action.

Wizard **Tambah halaman** (form atau report + form) dan **Buat aplikasi** membuat item `file` sendiri untuk kolom
`bytea`. Kolom teks bernama `<kolom>_nama`, `_name`, `_filename`, atau `_nama_file` dipakai sebagai kolom nama berkas,
dan `<kolom>_mime`, `_mimetype`, `_mime_type`, `_content_type`, `_tipe`, atau `_type` sebagai kolom tipe; kedua kolom
itu tidak menjadi isian sendiri. Kolom `bytea` dan kedua kolom itu tidak tampil di report dan grid.

Padanan APEX: item *File Browse* dengan *Storage Type* "BLOB column specified in Item Source attribute", plus
*MIME Type Column* dan *Filename Column*.

### Dynamic actions (aksi di browser)

Dynamic action menjalankan aksi **di browser, tanpa mengirim halaman**. Contohnya: menyembunyikan field saat pilihan
tertentu dipilih, mengisi field dari field lain, mengosongkan isian, memuat ulang satu region, menanyakan konfirmasi
sebelum mengirim, atau menjalankan kode PL/pgSQL di server lalu menampilkan hasilnya. Ini padanan *Dynamic Actions* di
APEX.

Bagian ini adalah referensi lengkap. Urutannya:

1. [Cara kerja singkat](#cara-kerja-singkat)
2. [Membuat dynamic action di Page Designer](#membuat-dynamic-action-di-page-designer)
3. [Referensi: event, kondisi, aksi](#referensi-event-kondisi-aksi)
4. [Contoh per kasus](#contoh-per-kasus)
5. [Event lain dan file JavaScript aplikasi](#event-lain-dan-file-javascript-aplikasi)
6. [Padanan istilah APEX](#padanan-istilah-apex)
7. [Keamanan dan batasan](#keamanan-dan-batasan)
8. [Daftar uji untuk tim](#daftar-uji-dynamic-action-untuk-tim)

#### Cara kerja singkat

Setiap dynamic action punya empat bagian:

| bagian | pertanyaan yang dijawab | kunci di YAML |
| --- | --- | --- |
| **Event** | kapan berjalan? | `event:` (+ `items:`, `button:`, `regions:`, atau `custom_event:`) |
| **Kondisi** (opsional) | dalam keadaan apa? | `when:` |
| **Aksi bila benar** | apa yang dilakukan? | `actions:` |
| **Aksi bila salah** (opsional) | apa yang dilakukan bila kondisi salah? | `else:` |

Aksi dijalankan berurutan dari atas ke bawah. Bila tidak ada kondisi, yang berjalan selalu `actions:`; `else:` tidak
pernah berjalan.

Saat halaman dibuka, browser menerima daftar dynamic action halaman itu (tanpa kode server). Semua yang terjadi di
browser hanya kenyamanan bagi pengguna; aturan yang melindungi data tetap di server (lihat
[Keamanan dan batasan](#keamanan-dan-batasan)).

#### Membuat dynamic action di Page Designer

**Langkah 1. Tambah dynamic action.** Di Page Designer, pohon kiri punya kelompok **Dynamic action**. Klik
**Tambah dynamic action**. Yang dibuat adalah contoh awal (saat halaman dibuka, tampilkan region pertama) dan langsung
terbuka di editor kanan.

**Langkah 2. Isi formulirnya.** Contoh: karyawan magang tidak diisi keahliannya (aplikasi contoh emp, halaman 2).

1. **Nama**: `magang_tanpa_keahlian` (unik di halaman ini, huruf kecil dan garis bawah).
2. **Kapan berjalan**: *Item berubah*. Lalu di **Item yang diawasi** pilih `P2_STATUS_KERJA`
   (Ctrl/Cmd + klik untuk memilih lebih dari satu).
3. **Kondisi**: *Item sama dengan*, **Item kondisi** `P2_STATUS_KERJA`, **Nilai kondisi** `MAGANG`.
4. **Aksi 1**: **Jenis aksi** *Sembunyikan*, **Dijalankan bila** *kondisi benar*, **Item** `P2_KEAHLIAN`.
5. Klik **Tambah aksi**. **Aksi 2**: *Tampilkan*, **Dijalankan bila** *kondisi salah (else)*, **Item** `P2_KEAHLIAN`.
6. Klik **Simpan**.

**Langkah 3. Jalankan halamannya.** Pilih *Magang*: grup Keahlian hilang. Pilih *Tetap*: muncul lagi. Saat halaman
dibuka untuk karyawan yang sudah magang, grup itu langsung tersembunyi (lihat `on_load` di bawah).

Hal yang perlu diketahui tentang formulir:

- Formulir hanya menampilkan isian yang berlaku untuk pilihan Anda. Misalnya **Kode PL/pgSQL** baru muncul setelah
  jenis aksi *Jalankan kode di server* dipilih, dan **Pesan** hanya untuk *Minta konfirmasi* dan *Tampilkan pesan*.
- Tombol **Naik**, **Turun**, dan **Hapus** di setiap aksi mengubah daftar aksi tanpa menyimpan. Perubahan baru
  tersimpan setelah **Simpan**.
- Urutan dan hapus dynamic action sendiri ada di tombol di atas editor, sama seperti komponen lain.
- Bila ada yang salah (nama item salah ketik, aksi tanpa target), simpan ditolak. Pesannya menyebut dynamic action dan
  aksinya, sama seperti saat impor spec. Isian Anda tidak hilang. Pesan pemeriksaan spec berbahasa Inggris (sama dengan
  `rpx app check`); buka **Arti istilah dalam pesan** di bawah daftarnya untuk penjelasan istilah yang sering muncul.
- Bila developer lain menyimpan halaman yang sama lebih dulu, simpan Anda ditolak dengan pesan bentrok dan isian Anda
  tetap di formulir. Klik **Simpan** sekali lagi bila memang ingin menimpa, atau buka ulang halaman untuk melihat
  perubahan rekan Anda.

**Lebih suka menulis YAML?** Buka **Ubah sebagai YAML** di bawah formulir, ubah, lalu **Simpan YAML**. Di file spec,
dynamic action ditulis di bawah halaman dengan kunci `dynamic_actions:` (sejajar dengan `regions:` dan `processes:`).
Hasil langkah 2 dalam YAML:

```yaml
dynamic_actions:
  - name: magang_tanpa_keahlian         # nama unik di halaman ini
    event: change                       # kapan berjalan
    items: [P2_STATUS_KERJA]            # item yang diawasi
    when: { item_equals: { item: P2_STATUS_KERJA, value: MAGANG } }   # kondisi (boleh tidak ada)
    actions:                            # dijalankan bila kondisi benar
      - { action: hide, items: [P2_KEAHLIAN] }
    else:                               # dijalankan bila kondisi salah
      - { action: show, items: [P2_KEAHLIAN] }
```

Label di formulir dan nama di YAML:

| formulir Page Designer | YAML |
| --- | --- |
| Item berubah / Mengetik di item / Tombol diklik / Halaman dibuka | `change` / `key_release` / `click` / `page_load` |
| Tampilkan / Sembunyikan | `show` / `hide` |
| Aktifkan / Nonaktifkan | `enable` / `disable` |
| Isi nilai / Kosongkan | `set_value` / `clear` |
| Muat ulang region | `refresh` |
| Minta konfirmasi / Tampilkan pesan | `confirm` / `alert` |
| Pindahkan kursor ke item | `focus` |
| Kirim halaman | `submit_page` |
| Jalankan kode di server | `execute_server_code` |
| Dijalankan bila: kondisi benar / kondisi salah (else) | di bawah `actions:` / di bawah `else:` |
| Kondisi: Selalu / Item sama dengan / tidak sama dengan / salah satu dari / bukan salah satu dari / kosong / terisi | tanpa `when:` / `item_equals` / `item_not_equals` / `item_in` / `item_not_in` / `item_null` / `item_not_null` |

#### Referensi: event, kondisi, aksi

**Event** (`event:`)

| event | berjalan saat | wajib diisi |
| --- | --- | --- |
| `change` | nilai salah satu item berubah (juga saat diubah oleh `set_value`/`clear` dynamic action lain) | `items: [...]` |
| `key_release` | tombol keyboard dilepas di item teks (setiap ketikan) | `items: [...]` |
| `click` | tombol diklik | `button: NAMA`; tombolnya harus ber-`action: defined_by_da` |
| `page_load` | halaman selesai dibuka | — |
| `get_focus` | kursor masuk ke item (klik atau Tab) | `items: [...]` |
| `lose_focus` | kursor keluar dari item | `items: [...]` |
| `after_refresh` | region selesai dimuat ulang: aksi `refresh`, cari/urut/halaman Interactive Report, facet, simpan grid | `regions: [static_id, ...]` |
| `dialog_closed` | dialog modal yang dibuka dari halaman ini ditutup **sesudah disimpan** (proses `close_dialog`); tidak berjalan bila dialog dibatalkan | — |
| `custom` | event buatan sendiri dipicu aksi `trigger_event` atau `rpx.trigger(...)` di file JavaScript aplikasi | `custom_event: nama-event` |

Berpindah antarpilihan di satu radio group atau checkbox group tidak dihitung sebagai `get_focus`/`lose_focus`.

**Kondisi** (`when:`, opsional, dicek di browser terhadap nilai item saat itu)

| kondisi | benar bila | contoh |
| --- | --- | --- |
| `item_equals` / `item_not_equals` | nilai item sama / tidak sama dengan `value` | `{ item_equals: { item: P2_STATUS, value: "Y" } }` |
| `item_in` / `item_not_in` | nilai item ada / tidak ada di `values` | `{ item_in: { item: P2_STATUS, values: [A, B] } }` |
| `item_null` / `item_not_null` | item kosong / terisi | `{ item_null: P2_CATATAN }` |

Nilai dibandingkan sebagai teks, sama seperti yang dikirim ke server: switch/checkbox bernilai `on_value`/`off_value`
(bawaan `Y`/`N`), checkbox group digabung dengan `:` (mis. `SQL:K3`), item kosong = `""`. Tulis nilai angka dalam
tanda kutip bila perlu (`value: "10"`).

**Aksi** (`actions:` dan `else:`, dijalankan berurutan)

| aksi | target | isian lain | saat halaman dibuka (`on_load` bawaan) | keterangan |
| --- | --- | --- | --- | --- |
| `show` / `hide` | `items`, `regions`, `buttons` | | ya | region ditulis dengan `static_id`-nya |
| `enable` / `disable` | `items`, `buttons` | | ya | field yang di-disable tetap ikut terkirim saat submit |
| `set_value` | `items` | `value: teks` **atau** `from_item: P1_X` | tidak (boleh `true`) | memicu `change` pada item tujuan |
| `clear` | `items` | | tidak (boleh `true`) | mengosongkan; checkbox jadi tidak dicentang |
| `refresh` | `regions` | `items_to_submit` (opsional) | tidak pernah | memuat ulang region dari server tanpa mengganggu isian lain |
| `confirm` | — | `message: teks` | tidak pernah | **Batal** menghentikan aksi-aksi berikutnya |
| `alert` | — | `message: teks` | tidak pernah | menampilkan pesan; aksi berikutnya berjalan setelah **OK** |
| `focus` | `items` (tepat satu item) | | tidak pernah | memindahkan kursor ke item itu; radio: pilihan yang tercentang atau yang pertama |
| `submit_page` | — | `request: NAMA` (opsional) | tidak pernah | mengirim halaman; proses dan branch melihat `NAMA` sebagai REQUEST |
| `execute_server_code` | — | `code`, `items_to_submit`, `items_to_return` | tidak pernah | menjalankan PL/pgSQL di server tanpa mengirim halaman |
| `trigger_event` | — | `custom_event: nama-event` | tidak pernah | menjalankan dynamic action ber-`event: custom` dengan nama itu |
| `execute_javascript` | `items`, `regions` (opsional) | `function: nama` | tidak pernah | memanggil fungsi dari file JavaScript aplikasi; fungsi yang gagal atau mengembalikan `false` menghentikan aksi berikutnya |

`on_load: true/false` pada aksi menentukan apakah aksi itu juga dijalankan saat halaman dibuka. Kolom "saat halaman
dibuka" di atas adalah bawaannya; `on_load` hanya boleh diisi untuk `show`, `hide`, `enable`, `disable`, `set_value`,
dan `clear` (di formulir: **Juga saat halaman dibuka**). Aksi `show`/`hide`/`enable`/`disable` bawaannya `true` agar
halaman langsung tampil dalam keadaan yang benar, misalnya saat membuka data yang sudah tersimpan.

Dynamic action ber-`event: page_load` berbeda: semua aksinya dijalankan saat halaman dibuka (kecuali `submit_page` dan
`confirm`, yang tidak boleh ada di sana), jadi `alert`, `focus`, dan `execute_server_code` pun boleh dipakai.

Aturan yang dicek saat menyimpan (pesan error menyebut aksinya):

- Setiap item, region, dan tombol yang disebut harus ada di halaman ini.
- `focus` hanya untuk tepat satu item; `message` hanya untuk `confirm` dan `alert`.
- `items_to_submit` hanya untuk `execute_server_code` dan `refresh`; item *display only* tidak bisa dikirim.
- `request` pada `submit_page` tidak boleh nama tombol lain di halaman.
- Dynamic action `page_load` tidak boleh berisi `submit_page` atau `confirm`.
- `after_refresh` tidak boleh memuat ulang region yang diawasinya sendiri, dan `custom` tidak boleh memicu event-nya
  sendiri (keduanya akan berulang terus).
- `function` pada `execute_javascript` harus didaftarkan file JavaScript aplikasi dengan `rpx.define('nama', ...)`.
- Nama event buatan sendiri: huruf kecil, angka, `-` atau `_`, diawali huruf (mis. `stok-berubah`).

#### Contoh per kasus

Kasus 1, 4, dan 7 ada di aplikasi contoh **emp** (`examples/emp/app.yaml`), jadi bisa langsung dicoba. Kasus lain
diambil dari aplikasi uji otomatis `e2e/da-app.yaml`; salin polanya ke halaman Anda dan sesuaikan nama item, region,
dan tombolnya.

**Kasus 1. Sembunyikan/tampilkan field berdasarkan pilihan.** Lihat contoh `magang_tanpa_keahlian` di atas. Pola
umumnya: `event: change`, kondisi pada item yang sama, `hide` di `actions:` dan `show` di `else:`.

**Kasus 2. Aktifkan field hanya bila switch menyala.**

```yaml
- name: email_jika_kirim
  event: change
  items: [P1_KIRIM]
  when: { item_equals: { item: P1_KIRIM, value: "Y" } }
  actions:
    - { action: enable, items: [P1_EMAIL] }
  else:
    - { action: disable, items: [P1_EMAIL] }
```

**Kasus 3. Isi field dari field lain sambil mengetik.** `from_item` menyalin nilai; `value` mengisi teks tetap.

```yaml
- name: sapaan_dari_nama
  event: key_release
  items: [P1_NAMA]
  actions:
    - { action: set_value, items: [P1_SAPAAN], from_item: P1_NAMA }
```

**Kasus 4. Tombol yang bertanya dulu lalu mengosongkan isian.** Tombol biasa langsung mengirim halaman. Bila tombol
harus bertanya dulu atau hanya mengubah isian di browser, beri `action: defined_by_da` lalu buat dynamic action
`event: click` untuknya. Contoh dari halaman 4 (Mutasi):

```yaml
regions:
  - static_id: mutasi
    # ...
    buttons:
      - { name: KOSONGKAN, label: Kosongkan isian, style: ghost, action: defined_by_da }
dynamic_actions:
  - name: kosongkan_isian
    event: click
    button: KOSONGKAN
    actions:
      - { action: confirm, message: Kosongkan semua isian tujuan mutasi? }
      - { action: clear, items: [P4_DEPT_TUJUAN, P4_JABATAN_BARU, P4_BERLAKU, P4_KEAHLIAN, P4_SETUJU] }
      - { action: set_value, items: [P4_STATUS], value: TETAP }
      - { action: focus, items: [P4_DEPT_TUJUAN] }
```

Tombol `defined_by_da` boleh diletakkan di posisi mana pun (termasuk header region) dan juga berfungsi di halaman
dialog (modal).

**Kasus 5. Tanya dulu, lalu kirim halaman.**

```yaml
- name: kirim
  event: click
  button: KIRIM
  actions:
    - { action: confirm, message: Kirim sekarang? }
    - { action: submit_page }
```

Bila `submit_page` tidak diberi `request`, REQUEST-nya nama tombol itu (`KIRIM`), jadi proses cukup memakai
`when_button: KIRIM` seperti tombol biasa. `request` lain boleh dipakai (mis. `CATAT`); di proses gunakan
`condition: { request_equals: CATAT }`.

**Kasus 6. Saring report saat pilihan berubah.** `refresh` dengan `items_to_submit` menyimpan nilai item di browser
ke session state dulu, baru region dimuat ulang. Report yang query-nya memakai `:P1_DEPT` langsung tersaring.

```yaml
- name: saring_departemen
  event: change
  items: [P1_DEPT]
  actions:
    - { action: refresh, regions: [jumlah], items_to_submit: [P1_DEPT] }
```

Item yang mengikuti item lain (`cascade: [P1_DEPT]`) sudah dimuat ulang otomatis; tidak perlu dynamic action untuk itu.
Keadaan disable/enable yang diatur dynamic action tetap berlaku setelah item itu dimuat ulang.

**Kasus 7. Ambil nilai dari database tanpa mengirim halaman (`execute_server_code`).** Misalnya menampilkan jabatan
saat karyawan dipilih. Contoh dari halaman 4 (Mutasi):

```yaml
- name: posisi_karyawan
  event: change
  items: [P4_EMPNO]
  actions:
    - action: execute_server_code
      items_to_submit: [P4_DEPT_ASAL, P4_EMPNO]   # nilai di browser yang dikirim lebih dulu
      items_to_return: [P4_POSISI]                 # item yang nilainya dikirim balik ke browser
      code: |
        declare
           l_posisi text;
        begin
           select coalesce(k.jabatan, '-') || ' di ' || coalesce(d.nama, '-') into l_posisi
           from karyawan k left join departemen d on d.deptno = k.deptno
           where k.empno = :P4_EMPNO::int;
           perform rpx_rt.set_item('P4_POSISI', l_posisi);
        end;
```

Cara kerjanya, langkah demi langkah:

1. Browser mengirim nilai item di `items_to_submit` ke server. Nilainya dicek seperti saat submit (angka harus angka,
   pilihan harus ada di daftar), lalu disimpan ke session state.
2. Kode dijalankan sebagai role workspace, sama seperti proses PL/pgSQL. Baca item dengan `:P4_EMPNO`, ubah item dengan
   `perform rpx_rt.set_item('P4_POSISI', nilai)`. Perubahan data (insert/update) disimpan (commit).
3. Nilai item di `items_to_return` dikirim balik dan langsung tampil di halaman. Item *display only* juga bisa, dan
   tampil dengan formatnya (mis. angka `1.100`). Nilai yang dikembalikan memicu `change`, jadi dynamic action lain yang
   mengawasi item itu ikut berjalan.
4. Aksi berikutnya di dynamic action yang sama baru berjalan setelah server selesai.

Bila kode gagal (`raise exception 'Pesan.'`) atau nilai yang dikirim tidak valid, semua perubahan dibatalkan, session
state tetap seperti sebelumnya, pesan **Aksi tidak berhasil.** beserta alasannya tampil di atas formulir, dan aksi-aksi
berikutnya tidak dijalankan. Pesan ditampilkan sebagai teks biasa, jadi aman walaupun berisi tanda `<` atau `>`. Item di
`items_to_return` dikosongkan di layar, karena nilai lamanya milik panggilan sebelumnya dan tidak lagi sesuai dengan
isian yang sekarang.

Hal yang perlu diingat:

- Item yang lupa dicantumkan di `items_to_submit` dibaca dari session state, yaitu nilai terakhir yang tersimpan, bukan
  yang sedang terlihat di layar. Untuk popup LOV yang mengikuti item lain (cascade), sertakan juga item induknya, seperti
  `P4_DEPT_ASAL` di contoh.
- Tidak bisa dikirim: item *display only* dan *hidden* yang terlindungi. Tidak bisa dikembalikan: popup LOV dan
  *hidden* yang terlindungi.
- `key_release` dengan `execute_server_code` memanggil server di setiap ketikan; pakai `change` bila cukup.
- Bila sesi pengguna sudah habis saat dynamic action memanggil server, halaman diarahkan ke login lalu kembali ke
  halaman yang sama setelah masuk.
- Bila aplikasi diimpor ulang saat halaman sedang terbuka: kode yang diubah langsung berlaku pada panggilan berikutnya;
  dynamic action yang dihapus atau diganti namanya ditolak dengan pesan *Muat ulang halaman*.

**Kasus 8. Pesan dan kursor.** `alert` cocok untuk memberi tahu sesuatu tanpa menghentikan alur; `focus` membawa
pengguna ke isian berikutnya.

```yaml
- name: gaji_kosong
  event: change
  items: [P1_GAJI]
  when: { item_null: P1_GAJI }
  actions:
    - { action: alert, message: Gaji pokok belum diisi. }
    - { action: focus, items: [P1_GAJI] }
```

**Rantai `set_value`.** `set_value` dan `clear` memicu `change` pada item tujuan, sehingga dynamic action lain bisa
berjalan berantai. Bila dua dynamic action saling mengisi (A mengisi B, B mengisi A), rantai berhenti sendiri setelah
beberapa langkah; halaman tidak macet. Tetap hindari pola ini karena hasilnya sulit ditebak.

#### Event lain dan file JavaScript aplikasi

Contohnya di aplikasi **emp**: halaman 2 merapikan nama saat kursor keluar dari isian **Nama lengkap**
(`lose_focus` + fungsi JavaScript), dan halaman 6 memuat ulang **Riwayat perubahan** setiap kali grid selesai disimpan
(`after_refresh`). Semua event dan aksi baru juga ada di aplikasi uji `e2e/da2-app.yaml`.

**Contoh A. Muat ulang region lain sesudah grid disimpan (`after_refresh`).**

```yaml
    dynamic_actions:
      - name: riwayat_ikut_grid
        event: after_refresh
        regions: [grid_karyawan]          # region yang diawasi
        actions:
          - { action: refresh, regions: [riwayat] }
```

Di Page Designer: **Kapan berjalan** = *Region selesai dimuat ulang*, pilih region di **Region yang diawasi**.

**Contoh B. Satu kejadian, beberapa dynamic action (`custom` + `trigger_event`).** Berguna bila beberapa tombol atau
item harus menjalankan langkah yang sama: tulis langkahnya sekali di dynamic action `custom`, lalu picu dari mana saja.

```yaml
      - name: hitung_ulang
        event: custom
        custom_event: hitung-ulang
        actions:
          - { action: refresh, regions: [ringkasan], items_to_submit: [P5_DEPT] }
      - name: dept_berubah
        event: change
        items: [P5_DEPT]
        actions:
          - { action: trigger_event, custom_event: hitung-ulang }
```

**Contoh C. Fungsi JavaScript sendiri (`execute_javascript`).** Kode JavaScript tidak ditulis di dynamic action,
melainkan di **satu file JavaScript per aplikasi**. Dynamic action hanya menyebut nama fungsinya.

1. Beranda aplikasi → **JavaScript**.
2. Tulis (atau unggah file `.js`) yang mendaftarkan fungsi dengan `rpx.define`:
   ```js
   rpx.define('hitung_total', (ctx) => {
     const qty = Number(ctx.get('P4_QTY') || 0);
     const harga = Number(ctx.get('P4_HARGA') || 0);
     ctx.set('P4_TOTAL', String(qty * harga));
   });
   ```
3. **Simpan**. File diperiksa tata bahasanya (tidak dijalankan di server); kesalahan disebut dengan nomor barisnya.
   Region **Fungsi terdaftar** menampilkan fungsi yang dikenali dan halaman yang memakainya.
4. Di Page Designer, tambah aksi **Jalankan fungsi JavaScript** dan pilih fungsinya, mis. pada event *Item berubah*
   untuk `P4_QTY` dan `P4_HARGA`. Di YAML:
   ```yaml
         - { name: hitung, event: change, items: [P4_QTY, P4_HARGA], actions: [ { action: execute_javascript, function: hitung_total } ] }
   ```

Fungsi menerima satu argumen `ctx`:

| isi `ctx` | arti |
| --- | --- |
| `ctx.get('P1_X')`, `ctx.set('P1_X', 'nilai')` | membaca dan mengisi item di layar; `set` juga menjalankan dynamic action *Item berubah* item itu |
| `ctx.items`, `ctx.regions` | item dan region yang dipilih di aksi (boleh kosong) |
| `ctx.element` | elemen yang memicu (item, tombol, region), atau `null` |
| `ctx.data` | data dari `rpx.trigger(nama, data)`, atau `{ region: 'static_id' }` pada `after_refresh` |
| `ctx.refresh('static_id')`, `ctx.trigger('nama-event', data)` | memuat ulang region; memicu event buatan sendiri |
| `ctx.announce('teks')` | teks yang dibacakan pembaca layar |

Fungsi `async` ditunggu sampai selesai. Mengembalikan `false` menghentikan aksi berikutnya (seperti **Batal** pada
`confirm`). Bila fungsi melempar error, pesan *Fungsi JavaScript "nama" gagal: …* tampil di atas form dan aksi
berikutnya tidak dijalankan. Kode lain di file yang sama juga boleh memanggil `rpx.trigger('nama-event', data)`,
`rpx.get`, `rpx.set`, dan `rpx.refresh` di luar dynamic action.

Hal yang perlu diketahui tentang file JavaScript:

- Dimuat di **setiap halaman** aplikasi (juga halaman login), sesudah skrip pandawapex, dari alamat
  `/r/<workspace>/<alias>/app.js?v=…`. Browser menyimpannya sampai isinya berubah.
- Ikut **Ekspor YAML** sebagai `javascript:` dan ikut riwayat versi, jadi bisa dibandingkan dan dipindah ke UAT/PROD
  bersama aplikasinya. Paling besar 256 KB.
- **Isinya terlihat oleh semua pengguna aplikasi.** Jangan taruh kata sandi, kunci API, atau aturan keamanan di sini.
- Halaman tetap memakai Content Security Policy yang ketat: `eval`, `new Function`, `onclick="…"`, dan `<script>` di
  dalam HTML tetap diblokir. Pasang pendengar event lewat `addEventListener`.
- Fungsi yang masih dipakai dynamic action tidak bisa dihapus dari file; simpan ditolak dengan pesan yang menyebut
  dynamic action-nya.

#### Padanan istilah APEX

| APEX | pandawapex (YAML) | catatan |
| --- | --- | --- |
| Dynamic Action | `dynamic_actions:` di bawah halaman | |
| When > Event: Change | `event: change` | |
| When > Event: Key Release | `event: key_release` | |
| When > Event: Click | `event: click` + `button:` | tombolnya ber-Action *Defined by Dynamic Action* (`action: defined_by_da`) |
| When > Event: Page Load | `event: page_load` | |
| When > Event: Get Focus / Lose Focus | `event: get_focus` / `lose_focus` | |
| When > Event: After Refresh | `event: after_refresh` + `regions:` | |
| When > Event: Dialog Closed | `event: dialog_closed` | halaman pemanggil tetap di-refresh otomatis dulu, lalu dynamic action ini berjalan |
| When > Event: Custom | `event: custom` + `custom_event:` | dipicu `trigger_event` atau `rpx.trigger` |
| Selection Type: Item(s) / Button | `items: [...]` / `button: NAMA` | |
| Client-side Condition | `when:` | jenis: equals, not equals, in list, not in list, null, not null |
| True actions | `actions:` | |
| False actions | `else:` | |
| Fire on Initialization | `on_load: true/false` | |
| Show / Hide | `show` / `hide` | |
| Enable / Disable | `enable` / `disable` | |
| Set Value (Static Assignment / Item) | `set_value` + `value:` / `from_item:` | Set Value dengan SQL/PL/SQL → pakai `execute_server_code` |
| Clear | `clear` | |
| Refresh | `refresh` | Items to Submit → `items_to_submit` |
| Confirm | `confirm` + `message:` | |
| Alert | `alert` + `message:` | |
| Set Focus | `focus` | |
| Submit Page | `submit_page` + `request:` | |
| Execute Server-side Code | `execute_server_code` + `code:` | PL/pgSQL, bukan PL/SQL; `apex_util.set_session_state` → `rpx_rt.set_item` |
| Items to Submit / Items to Return | `items_to_submit` / `items_to_return` | |
| Affected Elements: Item(s) / Region / Button | `items` / `regions` (static_id) / `buttons` | |
| Execute JavaScript Code | `execute_javascript` + `function:` | kodenya di file JavaScript aplikasi (`rpx.define`), bukan di dynamic action |
| Static Application Files (JS), Function and Global Variable Declaration | beranda aplikasi → **JavaScript** (`javascript:` di spec) | satu file per aplikasi |
| `apex.event.trigger` / Trigger Event | `trigger_event` / `rpx.trigger(nama, data)` | |
| `apex.item('P1_X').getValue()` / `setValue()` | `ctx.get` / `ctx.set` (atau `rpx.get` / `rpx.set`) | |

#### Keamanan dan batasan

- **Browser bukan tempat aturan.** Menyembunyikan atau men-disable field di browser hanya kenyamanan bagi pengguna;
  orang yang paham bisa mengubahnya. Yang melindungi data tetap aturan di server: `read_only`, `condition`,
  `authorization`, dan validasi.
- **Kode tidak pernah dikirim ke browser.** Browser hanya menyebut nama dynamic action dan urutan aksinya. Server menolak
  dynamic action yang tidak dikirim bersama halaman itu, dan menolak aksi yang bukan `execute_server_code` atau
  `refresh` dengan `items_to_submit`.
- **Tombol tersembunyi tetap tersembunyi.** Tombol yang tidak tampil karena kondisi/otorisasinya, dynamic action kliknya
  juga tidak dikirim ke browser, dan REQUEST-nya ditolak server.
- **Setiap panggilan server dicek** seperti submit halaman biasa: token CSRF, tanda tangan halaman, dan validitas nilai.
- **Pesan error ditampilkan sebagai teks**, bukan HTML.

- **Kode JavaScript aplikasi berjalan di browser pengguna**, sama seperti kode developer lain: ia bisa membaca dan
  mengubah apa pun yang tampil di halaman. Server tetap memeriksa setiap kiriman seperti biasa.

Yang belum didukung: kondisi berupa ekspresi JavaScript, event *Selection Change* dan event milik komponen tertentu
(mis. grid, kalender), dan *Set Value* langsung dari SQL (pakai `execute_server_code`).

#### Daftar uji dynamic action untuk tim

Pakai aplikasi contoh **emp** (masuk sebagai pengguna demo). Centang setiap baris; bila hasilnya beda, catat langkah
dan tangkapan layarnya.

| # | langkah | hasil yang diharapkan |
| --- | --- | --- |
| 1 | Halaman 2, ubah *Status kerja* ke Magang lalu ke Tetap | grup Keahlian hilang, lalu muncul lagi |
| 2 | Buka karyawan berstatus Magang dari daftar | grup Keahlian langsung tersembunyi saat halaman dibuka |
| 3 | Halaman 4, pilih karyawan | isian *Posisi* langsung terisi jabatan dan departemen, tanpa halaman berkedip |
| 4 | Halaman 4, isi beberapa field lalu klik **Kosongkan isian**, pilih **Batal** | tidak ada yang berubah |
| 5 | Ulangi, pilih **OK** | isian tujuan kosong, Status kembali Tetap, kursor di Departemen tujuan |
| 6 | Lakukan langkah 4–5 hanya dengan keyboard (Tab, Spasi, Enter) | semua bisa dijalankan tanpa mouse |
| 7 | Buka halaman 4 di lebar layar ponsel (DevTools, 390 px) | tombol dan pesan konfirmasi tetap terbaca dan bisa diklik |
| 8 | Page Designer: buat dynamic action baru, simpan, jalankan halamannya | perilaku sesuai yang diisi |
| 9 | Page Designer: isi nama item yang salah lalu **Simpan** | ditolak dengan pesan yang menyebut aksinya; isian tidak hilang |
| 10 | Buka halaman yang sama di dua tab Page Designer, simpan di tab 1 lalu di tab 2 | tab 2 mendapat pesan bentrok; isian tab 2 tetap ada |
| 11 | Biarkan aplikasi terbuka sampai sesi habis, lalu pilih karyawan di halaman 4 | diarahkan ke login, lalu kembali ke halaman 4 |
| 12 | Ubah kode `posisi_karyawan` agar `raise exception 'Coba gagal.'`, simpan, pilih karyawan | pesan **Aksi tidak berhasil.** dengan alasan *Coba gagal.*; data tidak berubah |
| 13 | Halaman 2, ketik `  budi   santoso ` di **Nama lengkap**, tekan Tab | isian menjadi `Budi Santoso` |
| 14 | Halaman 6 (Edit cepat), ubah satu nama di grid lalu **Simpan** | region **Riwayat perubahan** langsung memuat baris baru, tanpa memuat ulang halaman |
| 15 | Builder → beranda emp → **JavaScript**, hapus isi file lalu **Simpan** | ditolak: fungsi `rapikan_nama` masih dipakai halaman 2 |

Uji otomatisnya ada di `test/da.test.ts`, `test/da-server.test.ts`, `test/da-events.test.ts`, `test/b5.test.ts`
(editor), `e2e/da.spec.ts` (aplikasi uji `e2e/da-app.yaml`, termasuk dialog modal, tombol di header, cascade, rantai
`set_value`, dan sesi habis), dan `e2e/da-events.spec.ts` (aplikasi uji `e2e/da2-app.yaml`: fokus, event buatan
sendiri, region dimuat ulang, dialog ditutup, fungsi JavaScript).

### Collections (daftar sementara per sesi)

Collection adalah **daftar bernama yang disimpan untuk satu sesi pengguna**. Pemakaiannya mirip keranjang belanja: kumpulkan
beberapa baris dulu, tampilkan di report, lalu simpan sekaligus ke tabel. Padanannya di APEX adalah `APEX_COLLECTION`.

Setiap anggota collection berupa satu objek `jsonb` dan punya nomor urut `seq_id`. Collection milik satu sesi: pengguna
lain (atau tab lain dengan login lain) tidak melihatnya. Begitu sesi berakhir (keluar, atau habis), collection-nya ikut hilang.

**Contoh di aplikasi emp: halaman 9 Usulan gaji** (menu **Usulan gaji**, untuk grup SDM).

1. Pilih karyawan, isi kenaikan (mis. `7,5`), klik **Tambah ke daftar**. Usulan masuk ke collection `USULAN_GAJI`
   dan tampil di **Daftar usulan**. Belum ada yang tersimpan ke tabel.
2. Tambah karyawan lain. Bila karyawan yang sama ditambah lagi, usulan lamanya diganti.
3. **Hapus dari daftar** membuang usulan karyawan yang dipilih; **Kosongkan daftar** membuang semuanya.
4. **Ajukan semua** menyimpan semua usulan ke tabel `usulan_gaji` sekaligus, lalu mengosongkan daftar.

#### Langkah membuat sendiri

**Langkah 1. Tambah anggota dari proses PL/pgSQL.** Di Page Designer, buat proses `plpgsql` untuk tombol **Tambah**:

```sql
declare
   l_nama text;
begin
   if not rpx_rt.collection_exists('KERANJANG') then
      perform rpx_rt.collection_create('KERANJANG');
   end if;
   select nama into l_nama from barang where id = :P10_BARANG::int;
   perform rpx_rt.collection_add('KERANJANG', jsonb_build_object(
      'barang_id', :P10_BARANG::int, 'nama', l_nama, 'jumlah', :P10_JUMLAH::numeric));
end;
```

**Langkah 2. Tampilkan isinya di report.** Sumber SQL region (classic report, interactive report, kartu, dan lainnya)
membaca view `rpx_rt.collections`:

```sql
select c.seq_id, c.data ->> 'nama' as nama, (c.data ->> 'jumlah')::numeric as jumlah
from rpx_rt.collections c
where c.collection_name = 'KERANJANG'
order by c.seq_id
```

Nilai di `data` selalu dibaca sebagai teks (`->>`). Cast sendiri bila perlu angka atau tanggal, sama seperti bind.

**Langkah 3. Simpan sekaligus.** Proses untuk tombol **Simpan**:

```sql
insert into pesanan_baris (barang_id, jumlah)
select (c.data ->> 'barang_id')::int, (c.data ->> 'jumlah')::numeric
from rpx_rt.collections c
where c.collection_name = 'KERANJANG';
perform rpx_rt.collection_delete('KERANJANG');
```

Proses berjalan dalam satu transaksi. Bila insert gagal, collection tidak ikut terhapus.

**Langkah 4. Periksa isinya saat mencoba.** Di toolbar developer, klik **Session**. Bagian **Collection** menampilkan
setiap collection sesi itu, jumlah anggotanya, dan 20 anggota pertama.

#### Daftar fungsi

Semua fungsi ada di skema `rpx_rt` dan dipanggil dari kode PL/pgSQL halaman (proses, validasi, computation, dynamic
action *execute server code*, dynamic content). Nama collection tidak membedakan huruf besar/kecil (`keranjang` =
`KERANJANG`) dan disimpan dalam huruf besar. Nama harus diawali huruf; boleh berisi huruf, angka, dan garis bawah.

| Fungsi | Gunanya | Bila tidak sesuai |
| --- | --- | --- |
| `collection_create(nama)` | membuat collection kosong | error bila sudah ada |
| `collection_create_or_truncate(nama)` | membuat, atau mengosongkan bila sudah ada | — |
| `collection_create_from_query(nama, 'select ...')` | membuat (dari kosong) dengan satu anggota per baris query; nama kolom menjadi kunci; hasilnya jumlah anggota | error dari query |
| `collection_exists(nama)` | `true` bila ada (walaupun kosong) | — |
| `collection_count(nama)` | jumlah anggota | `0` bila belum ada |
| `collection_add(nama, jsonb)` | menambah anggota; hasilnya `seq_id` baru | error bila collection belum ada |
| `collection_add_member(nama, 'a', 'b', ...)` | menambah anggota bergaya APEX: nilai menjadi `c001`, `c002`, ... (maks. 50) | sama |
| `collection_get(nama, seq_id)` | isi satu anggota (`jsonb`) | `null` bila tidak ada |
| `collection_update(nama, seq_id, jsonb)` | mengganti seluruh isi anggota | error bila anggota tidak ada |
| `collection_set(nama, seq_id, 'kunci', 'nilai')` | mengubah satu atribut; nilai `null` menghapus atributnya | error bila anggota tidak ada |
| `collection_delete_member(nama, seq_id)` | menghapus satu anggota | — |
| `collection_truncate(nama)` | mengosongkan | error bila belum ada |
| `collection_delete(nama)` | menghapus collection beserta anggotanya | — (tidak error bila sudah tidak ada) |

View `rpx_rt.collections` berisi kolom `collection_name`, `seq_id`, `data` (`jsonb`), `c001`–`c050` (teks, untuk
anggota dari `collection_add_member`), dan `updated_at`, hanya untuk sesi yang sedang berjalan.

`seq_id` dimulai dari 1 dan selalu satu di atas nomor tertinggi yang ada. Nomor tidak dirapatkan setelah anggota dihapus.

#### Padanan APEX

| APEX | pandawapex | catatan |
| --- | --- | --- |
| `APEX_COLLECTION.CREATE_COLLECTION` | `rpx_rt.collection_create` | |
| `CREATE_OR_TRUNCATE_COLLECTION` | `rpx_rt.collection_create_or_truncate` | |
| `CREATE_COLLECTION_FROM_QUERY` | `rpx_rt.collection_create_from_query` | query berjalan sebagai role workspace |
| `COLLECTION_EXISTS` / `COLLECTION_MEMBER_COUNT` | `collection_exists` / `collection_count` | |
| `ADD_MEMBER(p_c001 => ...)` | `collection_add_member(nama, ...)` atau `collection_add(nama, jsonb)` | `jsonb` lebih jelas: kunci bernama, bukan `c001` |
| `UPDATE_MEMBER` / `UPDATE_MEMBER_ATTRIBUTE` | `collection_update` / `collection_set` | |
| `DELETE_MEMBER` / `TRUNCATE_COLLECTION` / `DELETE_COLLECTION` | `collection_delete_member` / `collection_truncate` / `collection_delete` | |
| view `APEX_COLLECTIONS` | view `rpx_rt.collections` | `n001`, `d001`, `clob001`, `blob001` → simpan di `data`, cast saat dibaca |

Belum ada: `MOVE_MEMBER_UP/DOWN`, `RESEQUENCE_COLLECTION`, `SORT_MEMBERS`, dan collection berisi berkas (BLOB).

#### Batasan dan keamanan

- Paling banyak **100 collection per sesi**, **10.000 anggota per collection**, dan **64 KB per anggota**. Lewat dari
  itu, fungsi menolak dengan pesan yang menyebut batasnya.
- Collection hanya bisa dipakai di dalam sesi aplikasi. Kode yang berjalan di luar sesi (mis. dari psql) mendapat
  pesan *Collection hanya bisa dipakai di dalam sesi aplikasi.*
- Kode developer tidak bisa membaca tabel collection secara langsung, hanya lewat fungsi dan view di atas. Collection
  sesi lain tidak pernah terlihat.
- Collection tidak ikut backup (sama seperti sesi) dan hilang saat sesi berakhir. Jangan menyimpan data yang tidak
  boleh hilang di collection; simpan ke tabel.

Uji otomatisnya ada di `test/collections.test.ts` dan `e2e/collections.spec.ts`.

### Penanganan error (error handling)

Saat proses, simpan grid, atau kode dynamic action ditolak database, pengguna biasanya membaca pesan teknis seperti
*duplicate key value violates unique constraint "departemen_nama_key"*. Dengan **penanganan error**, Anda menentukan
pesan yang lebih jelas, sekali untuk seluruh aplikasi. Padanannya di APEX adalah *Error Handling Function*.

Penanganan error berlaku untuk:

- proses PL/pgSQL dan proses form (simpan, ubah, hapus);
- simpan Interactive Grid, termasuk proses per baris;
- dynamic action *execute server code*.

Kesalahan validasi tidak termasuk, karena pesannya sudah Anda tulis sendiri di validasi.

**Langkah 1. Buka Properti aplikasi.** Beranda aplikasi → **Properti aplikasi** → isian **Penanganan error** (YAML).
Bisa juga langsung di file spec, dengan kunci `error_handling:` di tingkat aplikasi.

**Langkah 2. Pesan per constraint (cara paling mudah).** Tulis nama constraint dan pesannya. Nama constraint ada di pesan
asli (di antara tanda kutip), atau di psql dengan `\d nama_tabel`.

```yaml
error_handling:
  constraints:
    departemen_nama_key: Nama departemen sudah dipakai. Pakai nama lain.
    karyawan_gaji_check: Gaji harus lebih dari 0.
```

**Langkah 3. Fungsi untuk aturan umum (opsional).** Kode PL/pgSQL yang membaca `rpx_rt.error()` lalu mengembalikan pesan,
atau `null` untuk memakai pesan bawaan. Contoh dari aplikasi emp: semua pelanggaran foreign key (data masih dipakai) di
halaman mana pun mendapat satu pesan.

```yaml
error_handling:
  function: |
    if rpx_rt.error() ->> 'code' = '23503' then
       return 'Data ini masih dipakai oleh data lain, jadi belum bisa dihapus atau diubah.';
    end if;
    return null;
```

Isi `rpx_rt.error()` (jsonb):

| Kunci | Isi | Contoh |
| --- | --- | --- |
| `code` | kode SQLSTATE PostgreSQL | `23505` (unik), `23503` (foreign key), `23514` (check), `23502` (not null), `P0001` (`raise exception`) |
| `message`, `detail`, `hint` | pesan asli database | `duplicate key value violates…` |
| `constraint`, `table`, `column`, `schema` | yang dilanggar, bila ada | `departemen_nama_key`, `departemen` |
| `component` | asal kesalahan | `process simpan_data`, `grid grid_karyawan`, `dynamic action posisi_karyawan` |
| `page`, `request` | nomor halaman dan tombol | `2`, `SIMPAN` |

**Langkah 4. Sembunyikan pesan database (untuk produksi, opsional).**

```yaml
error_handling:
  hide_database_messages: true
```

Pesan database yang tidak tertangani langkah 2–3 diganti dengan *Data tidak dapat diproses. Sampaikan kode referensi
1A2B3C4D kepada pengelola aplikasi.* Pesan aslinya tercatat di log server dan di log debug dengan kode yang sama, jadi
developer bisa mencarinya. Pesan yang Anda tulis sendiri dengan `raise exception 'Stok tidak cukup.'` tetap tampil apa
adanya.

Urutannya: pesan constraint dulu, lalu fungsi, lalu pesan bawaan (atau kode referensi). Di halaman, judul pesan menjadi
**Data belum tersimpan.**, atau **Pesan error** proses itu bila diisi, dan isinya pesan dari penanganan error.

Hal yang perlu diketahui:

- Fungsi berjalan sebagai role workspace setelah transaksi yang gagal dibatalkan, dengan batas waktu 3 detik. Apa pun
  yang diubahnya tidak disimpan, jadi fungsi hanya untuk membaca dan menyusun pesan.
- Bila fungsi itu sendiri gagal, pesan bawaan yang dipakai, dan kegagalannya tercatat di log server dan log debug.
- Nyalakan debug (toolbar developer) untuk melihat pesan asli di balik setiap pesan yang diganti.

| APEX | pandawapex |
| --- | --- |
| Application Attributes > Error Handling Function | `error_handling.function` |
| `apex_error.t_error` (`p_error.ora_sqlcode`, `p_error.message`, …) | `rpx_rt.error() ->> 'code'`, `->> 'message'`, … |
| `apex_error.extract_constraint_name` + tabel pesan | `error_handling.constraints` |
| `p_error.is_internal_error` → pesan umum | `hide_database_messages: true` |

Uji otomatisnya ada di `test/error-handling.test.ts`.

### Terjemahan (ID/EN)

Satu aplikasi bisa tampil dalam beberapa bahasa, misalnya bahasa Indonesia dan Inggris untuk anak perusahaan. Spec
ditulis dalam satu bahasa (bahasa utama); untuk bahasa lain Anda mengisi terjemahan setiap teks. Padanannya di APEX adalah
*Translate Application* dan *Text Messages*. Contohnya di aplikasi emp: klik **EN** di kanan atas.

**Langkah 1. Sebutkan bahasanya.** Beranda aplikasi → **Properti aplikasi** → isian **Bahasa** (YAML):

```yaml
primary: id          # bahasa teks di spec ini
available: [id, en]  # bahasa yang bisa dipilih pengguna (termasuk bahasa utama)
```

Simpan. Mulai sekarang setiap halaman aplikasi punya pilihan **ID · EN** di kanan atas (juga di halaman login).

**Langkah 2. Isi terjemahannya.** Beranda aplikasi → **Terjemahan**. Halaman ini mendaftar setiap teks yang dibaca
pengguna: nama halaman, judul region, label dan bantuan item, tombol, menu, judul kolom, pesan validasi dan proses,
pesan otorisasi, nilai daftar pilihan statis, teks kartu (`display`), facet, dan HTML region statis.

1. Pilih bahasa (bila lebih dari satu).
2. Centang **Hanya yang belum diterjemahkan** untuk melihat sisanya saja.
3. Isi kolom **Terjemahan**, lalu **Simpan** (50 teks per halaman). Biarkan kosong untuk memakai teks asli.
4. **Jalankan dalam English** membuka aplikasi dalam bahasa itu.

Di spec, hasilnya tersimpan seperti ini:

```yaml
translations:
  en:
    Karyawan: Employees
    "Masuk #TGL#": "Joined #TGL#"
    "Data karyawan &P2_NAMA. tersimpan.": "Employee &P2_NAMA. saved."
```

Satu terjemahan berlaku untuk teks yang **sama persis** di semua tempat. `#KOLOM#` dan `&ITEM.` ditulis apa adanya di
terjemahan; nilainya diisi saat halaman tampil. Dari terminal, daftar teks yang belum diterjemahkan bisa dibuat sebagai
blok YAML siap diisi:

```cmd
npm run rpx -- app texts emp --ws demo --lang en --out teks-en.yaml
```

**Langkah 3. Teks dari kode: pesan teks.** Teks yang dibuat kode PL/pgSQL (dynamic content, proses, fungsi penanganan
error) tidak ada di daftar terjemahan. Tulis teksnya di **Properti aplikasi → Pesan teks**:

```yaml
SEJAK:
  id: sejak %0
  en: since %0
BANTUAN:
  id: Ada pertanyaan tentang aplikasi ini? Hubungi tim IT &COMPANY..
  en: Questions about this application? Contact the &COMPANY. IT team.
```

Lalu bacalah sesuai bahasa pengguna:

| Di mana | Cara | Contoh |
| --- | --- | --- |
| PL/pgSQL | `rpx_rt.msg('NAMA', nilai, ...)`; `%0`, `%1`, … diganti nilai | `rpx_rt.msg('SEJAK', to_char(tgl_masuk, 'DD-MM-YYYY'))` |
| teks di spec (HTML, label, pesan) | `&APP_TEXT$NAMA.` | `<p>&APP_TEXT$BANTUAN.</p>` |
| SQL dan PL/pgSQL | bahasa sekarang: `:APP_LANG` atau `rpx_rt.lang()` | `case when :APP_LANG = 'en' then nama_en else nama end` |

Pesan yang tidak punya teks untuk bahasa itu memakai teks bahasa utama; nama yang tidak ada dikembalikan apa adanya.

**Bahasa yang dipakai.** Pilihan pengguna (ID/EN di kanan atas) disimpan di browser untuk aplikasi itu selama setahun.
Sebelum pengguna memilih, bahasa browser yang dipakai bila tersedia (browser berbahasa Inggris mendapat EN); selain itu
bahasa utama.

Hal yang perlu diketahui:

- **Data dari tabel tidak diterjemahkan** (mis. nama jabatan, status *Tetap* yang dibaca dari kolom). Bila perlu, simpan
  kolom per bahasa dan pilih dengan `:APP_LANG` di query, atau ubah dengan `case`.
- **Teks bawaan pandawapex** ikut bahasa halaman tanpa perlu diisi: tombol *Cari*, *Atur ulang*, *Keluar*, *Simpan*,
  toolbar laporan (Filter, Kolom, Kelompok & total, Sorot, Ringkasan, Laporan), nomor baris dan halaman, pesan
  validasi bawaan (*wajib diisi*, *harus berupa angka*), halaman login dan halaman error, serta teks grid dan dialog di
  browser. Lihat [Mengganti teks bawaan](#mengganti-teks-bawaan) bila ingin kata lain.
- Nilai yang disimpan tidak berubah: pilihan *Permanent* tetap tersimpan sebagai `TETAP`.
- Atribut `lang` halaman mengikuti bahasa yang dipakai, supaya pembaca layar membaca dengan lafal yang benar.

#### Mengganti teks bawaan

Pakai kata lain untuk teks bawaan pandawapex di satu aplikasi, misalnya *Clear* dan bukan *Reset*: tambahkan teks
bawaan itu, **persis seperti bahasa Indonesianya**, di blok terjemahan bahasa itu.

```yaml
translations:
  en:
    Atur ulang: Clear          # tombol Atur ulang di laporan
    Keluar: Log out
```

Berlaku untuk bahasa selain bahasa utama. Teks bawaan yang tidak disebut tetap memakai terjemahan pandawapex. Daftar
lengkap teks bawaan dan bahasa Inggrisnya ada di `src/engine/ui-text-en.ts`; teks yang berisi `%0`, `%1` diisi nilai
saat tampil, jadi tulis `%0` di tempat yang sama di terjemahan Anda.

Yang tetap berbahasa Indonesia: toolbar developer, halaman session state, log debug, dan halaman Aktivitas (alat
developer di builder), serta pesan pemeriksaan spec (bahasa Inggris, sama dengan `rpx app check`).

| APEX | pandawapex |
| --- | --- |
| Application Globalization: Primary Language, Language Derived From | `languages.primary`, `languages.available`; pilihan pengguna lalu bahasa browser |
| Translate Application (XLIFF, seed, publish) | halaman **Terjemahan** atau `translations:` di spec; berlaku begitu disimpan |
| Text Messages, `APEX_LANG.MESSAGE`, `&APP_TEXT$NAMA.` | `text_messages:`, `rpx_rt.msg`, `&APP_TEXT$NAMA.` |
| pesan bawaan APEX dalam bahasa lain (*Translate* pesan internal) | sudah termasuk; ganti kata dengan `translations` (lihat di atas) |
| `:BROWSER_LANGUAGE`, `APEX_UTIL.GET_SESSION_LANG` | `:APP_LANG`, `rpx_rt.lang()` |

Uji otomatisnya ada di `test/i18n.test.ts`, `test/ui-text.test.ts`, dan `e2e/i18n.spec.ts`.

### Tampilan (theme)

Setiap aplikasi bisa punya tampilan sendiri: warna utama, mode terang atau gelap, kepadatan, sudut, warna navigasi, dan
logo. Padanannya di APEX adalah *Theme Roller* dan *theme style*. Yang berubah hanya warna dan ukuran (token desain);
susunan halaman, komponen, dan aksesibilitasnya tetap sama. Contohnya di aplikasi emp: warna hijau toska, logo di kiri
nama aplikasi, dan mode yang mengikuti perangkat.

**Langkah 1. Buka halaman Tampilan.** Beranda aplikasi → **Tampilan**. Kiri formulir, kanan pratinjau.

**Langkah 2. Isi formulirnya.** Pratinjau berubah saat Anda mengetik, sebelum disimpan.

| Isian | Arti |
| --- | --- |
| **Warna utama** | warna tombol utama, tautan, menu terpilih, dan garis fokus. Tulis `#rrggbb` atau pilih dari kotak warna di sebelahnya. Kosong = biru bawaan |
| **Warna utama mode gelap** | biasanya dikosongkan: pandawapex mencerahkan warna utama sampai terbaca di latar gelap |
| **Mode** | *Terang*, *Gelap*, atau *Ikuti perangkat* (terang atau gelap sesuai pengaturan ponsel/laptop pengguna) |
| **Header dan navigasi** | *Gelap* (bawaan) atau *Terang* |
| **Kepadatan** | *Lega* (bawaan) atau *Rapat*: isian dan jarak lebih kecil, lebih banyak baris terlihat |
| **Sudut** | tanpa sudut, kecil, sedang (bawaan), atau besar |
| **Logo** | PNG, JPEG, atau WebP, paling besar 64 KB. Tampil di kiri nama aplikasi dan di halaman login. SVG tidak diterima karena bisa berisi skrip |

Pilihan **Terang/Gelap** di atas pratinjau hanya berlaku untuk mode *Ikuti perangkat*: untuk melihat kedua keadaannya.

**Langkah 3. Perhatikan bagian Kontras.** Setiap warna diperiksa terhadap standar aksesibilitas WCAG, minimal **4,5:1**
untuk teks dan tautan:

- warna utama di atas latar putih dan di atas baris terpilih;
- teks di tombol utama;
- di mode gelap: warna utama di atas latar gelap.

Warna yang kurang terang/gelap **ditolak saat simpan**, dengan saran warna terdekat yang lolos, misalnya *theme.accent
#f59e0b: kontras 1,9:1 … Coba #956007*. Kuning dan hijau muda biasanya perlu digelapkan untuk mode terang.

**Langkah 4. Simpan, lalu jalankan aplikasinya.** **Kembalikan bawaan** menghapus semua pengaturan tampilan.

Di spec, hasilnya tersimpan seperti ini:

```yaml
theme:
  accent: "#0f766e"
  mode: auto                 # light | dark | auto
  density: compact           # comfortable | compact
  radius: large              # none | small | medium | large
  navigation: light          # dark | light
  logo:
    image: "data:image/png;base64,iVBORw0KGgo..."
    alt: ""                  # kosong bila logo hanya hiasan di samping nama aplikasi
```

Hal yang perlu diketahui:

- **Mode gelap memakai palet gelap pandawapex** yang sudah diperiksa kontrasnya (teks minimal 7:1, warna status minimal
  7:1). Warna grafik ikut berganti ke versi gelap dari delapan warna yang sama (kontras minimal 3:1 terhadap latar gelap).
- Tampilan berlaku untuk semua halaman aplikasi, dialog, halaman login, dan halaman error. Builder tetap memakai tampilan
  bawaan.
- Stylesheet tampilan dibuat dari spec dan berversi: setelah disimpan, pengguna langsung mendapat tampilan baru tanpa
  Ctrl+F5.
- Logo disimpan di dalam spec (sebagai teks base64), jadi ikut ekspor/impor. Pakai gambar kecil, misalnya 96×96 px.
- Data di tabel tidak berubah warna; teks yang Anda tulis sendiri dengan warna tetap di HTML region statis juga tidak.

| APEX | pandawapex |
| --- | --- |
| Theme Roller: warna utama (Primary/Accent) | **Tampilan → Warna utama** (`theme.accent`) |
| Theme style Vita / Vita - Dark / Redwood Light | `theme.mode: light`, `dark`, atau `auto` (pilihan pengguna lewat perangkatnya) |
| Theme Roller: Border Radius | `theme.radius` |
| Navigation Bar / Side Navigation style | `theme.navigation` |
| Application logo (image) | `theme.logo` |
| Template options per region/tombol, CSS sendiri | belum; tampilan diatur per aplikasi lewat token |

Uji otomatisnya ada di `test/theme.test.ts` dan `e2e/theme.spec.ts`.

### Aktivitas aplikasi (activity log)

Builder mencatat **setiap permintaan semua pengguna aplikasi**: halaman yang dibuka atau dikirim, dynamic action, simpan
grid, dan unduhan CSV/Excel. Padanannya di APEX adalah *Monitor Activity*. Berbeda dengan log debug, activity log selalu
nyala, untuk semua pengguna, tetapi hanya mencatat ringkasan setiap permintaan (tanpa langkah dan SQL).

**Langkah 1. Buka halamannya.** Di builder, buka beranda aplikasi lalu klik **Aktivitas**.

**Langkah 2. Baca ringkasannya.** Empat angka di atas berlaku untuk periode dan saringan yang dipilih:

| Angka | Arti |
| --- | --- |
| **Permintaan** | banyaknya permintaan yang tercatat |
| **Pengguna** | banyaknya pengguna berbeda, dan banyaknya sesi login |
| **Rata-rata durasi** | waktu server rata-rata; di bawahnya batas yang tidak dilewati 95% permintaan |
| **Gagal** | permintaan berstatus 400 ke atas (ditolak, tidak ditemukan, isian salah), dan berapa di antaranya kesalahan server (500) |

Di bawahnya:

- **Per halaman**: halaman yang paling sering dipakai, berapa pengguna, durasi rata-rata dan terlama, dan berapa yang
  gagal. Klik halaman untuk menyaring semua tabel ke halaman itu; klik angka gagal untuk melihat yang gagal saja.
- **Per pengguna**: siapa yang memakai aplikasi, berapa halaman berbeda, dan kapan terakhir. Klik nama untuk menyaring.
- **Permintaan terbaru**: 50 per halaman, terbaru di atas. **Jenis** menyebut *Tampil*, *Kirim* (dengan nama tombolnya),
  *Dynamic action*, *Simpan grid*, atau *Unduh*. *Tampil* dengan keterangan *perintah laporan* adalah klik urut, filter,
  atau facet di laporan. **Keterangan** menjelaskan permintaan yang gagal, mis. *Isian ditolak validasi* atau
  *Akses ditolak: …*.

**Langkah 3. Saring.** Pilih **Periode** (24 jam, 7 hari, atau 30 hari terakhir), **Halaman**, **Pengguna**, dan/atau
**Hanya yang gagal**, lalu **Terapkan**. **Atur ulang** kembali ke 7 hari terakhir untuk semua halaman.

Contoh pemakaian:

- *Halaman mana yang lambat?* Lihat kolom **Terlama** di **Per halaman**, lalu buka halaman itu dengan debug nyala untuk
  melihat SQL mana yang lama (lihat [Developer toolbar dan debug](#developer-toolbar-dan-debug)).
- *Pengguna melapor "error" tetapi tidak ingat kapan.* Saring dengan namanya dan **Hanya yang gagal**. Kesalahan server
  menyebut **kode referensi** yang sama dengan halaman error yang dilihat pengguna dan dengan log server.
- *Apakah halaman lama masih dipakai?* Pilih 30 hari terakhir dan lihat **Per halaman**.

Hal yang perlu diketahui:

- **Nilai isian tidak pernah dicatat**, hanya halaman, jenis, nama tombol atau dynamic action, pengguna, status, dan
  durasi. Sesi disimpan sebagai sidik pendek, bukan nomor sesinya.
- Catatan disimpan 30 hari, lalu dihapus otomatis. Ubah dengan `RPX_ACTIVITY_DAYS` (`0` = tidak dicatat); lihat
  [operasional.md](operasional.md).
- Hanya developer workspace aplikasi itu yang bisa membuka halaman Aktivitas.
- Login, logout, dan percobaan login yang gagal belum dicatat di sini.

### Developer toolbar dan debug

Saat menjalankan aplikasi dari builder, di bawah setiap halaman muncul **toolbar developer**: baris gelap berisi
pintasan ke builder dan alat untuk memeriksa halaman. Padanannya di APEX adalah *Developer Toolbar* dan *View Debug*.

**Siapa yang melihatnya.** Hanya developer workspace aplikasi itu yang sedang masuk ke builder **di browser yang sama**.
Pengguna aplikasi biasa tidak pernah melihatnya. Developer workspace lain juga tidak. Di dalam dialog (form modal)
toolbar tidak tampil; tutup dialognya dulu.

**Langkah 1. Masuk ke builder**, buka aplikasinya, lalu klik **Jalankan**. Login sebagai pengguna aplikasi seperti biasa.
Toolbar muncul di bawah halaman. Bila tidak muncul, buka satu halaman builder lagi (misalnya beranda aplikasi), lalu
muat ulang halaman aplikasi. Login builder yang dibuat sebelum versi ini perlu membuka satu halaman builder dulu.

**Langkah 2. Pakai tombolnya.**

| Tombol | Fungsi |
| --- | --- |
| **Aplikasi** | membuka beranda aplikasi di builder |
| **Ubah halaman N** | membuka halaman yang sedang dilihat di Page Designer |
| **Session** | menampilkan isi session state sesi ini: item halaman ini, item halaman lain, item aplikasi. Item kata sandi disembunyikan; nilai internal (token formulir, pilihan grid) tidak ditampilkan |
| **Debug: mati / nyala** | menyalakan atau mematikan pencatatan debug untuk sesi ini |
| **Lihat debug** | membuka log debug halaman ini di builder |

**Langkah 3. Mencatat debug.**

1. Klik **Debug: mati**. Tombolnya berubah menjadi **Debug: nyala** dan berwarna kuning.
2. Pakai aplikasinya seperti biasa: buka halaman, simpan form, jalankan dynamic action, simpan grid.
3. Klik **Lihat debug**. Daftar berisi setiap permintaan yang tercatat: waktu, halaman, jenis (*Tampil*, *Kirim*,
   *Dynamic action*, *Simpan grid*), request, pengguna, status, dan durasi.
4. Klik waktunya untuk melihat pesannya, berurutan dengan milidetik sejak permintaan dimulai:
   - langkah halaman: halaman dibuka/dikirim, nilai yang diterima, validasi yang gagal, proses yang dijalankan atau
     dilewati (dan alasannya), branch yang dipilih;
   - setiap region beserta lama tampilnya;
   - setiap perintah SQL yang dijalankan, jumlah parameternya, dan lamanya.
5. Matikan lagi dengan **Debug: nyala** bila sudah selesai, karena setiap permintaan sesi itu terus dicatat.

Contoh membaca log: form karyawan gagal disimpan tanpa pesan yang jelas. Nyalakan debug, simpan lagi, buka lognya.
Baris `validation P2_NAMA gagal: …` menunjukkan validasi mana yang menolak; baris `process … gagal` beserta pesan
PostgreSQL menunjukkan proses yang gagal; baris `sql` sebelumnya menunjukkan query yang dijalankan.

Hal yang perlu diketahui:

- **Nilai item tidak pernah dicatat**, hanya namanya, dan SQL dicatat tanpa nilai parameternya. Log aman dibuka bersama
  tim walaupun aplikasinya berisi data pribadi.
- Log disimpan paling banyak 500 permintaan terakhir per aplikasi; yang lebih lama terhapus sendiri. Log ikut terhapus saat
  sesi pengguna berakhir dan dibersihkan. Tombol **Hapus semua log debug aplikasi ini** ada di bawah daftar.
- Debug berlaku per sesi: menyalakannya di satu browser tidak memengaruhi pengguna lain.
- Log juga bisa dibuka dari beranda aplikasi di builder: tombol **Log debug**.
- Keluar dari builder menghilangkan toolbar dari halaman aplikasi.

## 8. Properti aplikasi

Beranda aplikasi → **Properti aplikasi**. Berisi atribut tingkat aplikasi: nama, versi, skema parsing, halaman beranda,
zona waktu, substitution strings, autentikasi, otorisasi aplikasi, menu navigasi, daftar pilihan bersama (LOV), aturan
otorisasi, application items, dan computations aplikasi. Alias tidak bisa diubah di sini.

Contoh:

```yaml
# Substitution strings: dipakai di teks sebagai &COMPANY.
COMPANY: KCSI
KOTA: Kudus
```

```yaml
# Aturan otorisasi (Otorisasi): dipasang di halaman/region/item/tombol/menu dengan nama
- name: pengelola_sdm
  type: group_member
  source: SDM
  error_msg: Halaman ini hanya untuk tim SDM.
```

```yaml
# Menu navigasi
- { label: Karyawan, icon: users, page: 1 }
- { label: Mutasi, icon: pencil, page: 4, authorization: pengelola_sdm }
```

## 9. Ekspor, impor, dan riwayat versi

- **Ekspor YAML** (beranda aplikasi, atau tombol Ekspor di daftar aplikasi) mengunduh spec aplikasi saat ini. File ini
  cocok disimpan di Git.
- **Aplikasi → Impor**: pilih file YAML atau tempel isinya. Bila alias sudah ada, centang **Ganti aplikasi bila alias sudah
  ada**. Workspace tujuan selalu workspace Anda. Data di tabel dan sesi pengguna tidak tersentuh.
- **Riwayat impor** di beranda aplikasi mencatat setiap perubahan: dari impor, wizard, maupun Page Designer, beserta siapa
  yang mengubah (`dev:<nama>`). **Unduh** memberi teks persis versi itu.
- **Bandingkan** melihat apa yang berubah antara dua versi (lihat [Bandingkan versi](#bandingkan-versi)).
- **Mengembalikan perubahan**: unduh versi lama dari riwayat, lalu impor dengan opsi Ganti. Bandingkan dulu untuk
  melihat apa saja yang akan kembali.
- **Memindahkan aplikasi** (DEV → UAT → PROD): ekspor di server asal, impor di server tujuan, atau lewat CLI
  `rpx app export` / `rpx app import`.
- **Hapus aplikasi** (beranda aplikasi, paling bawah): ketik alias. Tabel dan data di skema tidak disentuh.

### Bandingkan versi

Melihat apa yang berubah antara dua versi aplikasi di **Riwayat impor**: halaman dan komponen yang ditambah, dihapus,
atau diubah, beserta baris spec yang berbeda. Berguna untuk memeriksa perubahan developer lain sebelum dipindah ke UAT,
atau untuk mencari kapan sebuah label atau query berubah. Hanya untuk melihat; tidak ada yang diubah.

**Langkah 1. Buka.** Di beranda aplikasi, region **Riwayat impor**:

- tombol **Bandingkan** di sebuah baris membandingkan versi itu dengan versi sebelumnya;
- tombol **Bandingkan versi** di kanan atas region membandingkan versi aktif dengan versi sebelumnya.

Tombol tidak muncul selama aplikasi baru punya satu versi.

**Langkah 2. Pilih versinya bila perlu.** Di region **Versi yang dibandingkan**:

| Isian | Isi |
| --- | --- |
| **Versi lama**, **Versi baru** | waktu dan siapa yang menyimpan; versi yang sedang dipakai bertanda *(aktif)*. Pilihan memuat 100 versi terakhir |
| **Bandingkan** | **Isi spec (dirapikan seperti Ekspor)**: kedua versi dibaca ulang lalu ditulis persis seperti **Ekspor YAML**, sehingga komentar, waktu ekspor di baris pertama, tanda kutip, urutan kunci, dan nilai bawaan yang ditulis lengkap (mis. `col_span: 12`) tidak terhitung sebagai perubahan. **Teks persis seperti diimpor**: teks apa adanya, termasuk komentar |
| **Baris yang ditampilkan** | perubahan dengan 3 baris di sekitarnya, atau semua baris |

Klik **Bandingkan**. **Tukar** membalik versi lama dan versi baru.

**Langkah 3. Baca hasilnya.**

- **Ringkasan perubahan**: jumlah baris yang ditambah dan dihapus, lalu daftar per komponen, mis.
  *Diubah · Halaman 2 · Form karyawan › Region form › Item P2_NAMA (label, help)*. Label **Ditambah**, **Dihapus**,
  **Diubah**; di dalam kurung nama properti yang berubah. *urutan items* berarti urutan komponen berubah. Perubahan di
  tingkat aplikasi (nama, LOV, otorisasi, terjemahan) tertulis tanpa nama halaman.
- **Perbedaan**: baris spec yang berbeda. Kolom pertama nomor baris di versi lama, kolom kedua di versi baru. Baris
  bertanda **−** (merah) hanya ada di versi lama, **+** (hijau) hanya di versi baru. Judul abu-abu *Baris 5–12 → 5–15*
  menyebut bagian spec yang ditampilkan.
- **Unduh .diff** mengunduh perbedaan dalam format *unified diff* (sama dengan `git diff`), untuk dilampirkan di
  permintaan perubahan atau dibuka di editor.

Hal yang perlu diketahui:

- Setiap **Simpan** di Page Designer, Tata letak, wizard, Terjemahan, Tampilan, dan setiap Impor menambah satu versi,
  jadi riwayatnya cukup rinci. Perubahan data di tabel tidak tercatat di sini.
- Bila **Versi baru** lebih tua dari **Versi lama**, halaman memberi peringatan karena tanda + dan − terbalik.
- Versi yang tidak bisa dibaca ulang oleh pandawapex versi ini (mis. skema atau tabelnya sudah tidak ada) tetap
  dibandingkan, dengan catatan *Sebagian versi dirapikan seadanya*: nilai bawaan yang ditulis lengkap bisa tampil sebagai
  perubahan. Versi yang bukan YAML sama sekali dibandingkan sebagai teks, tanpa ringkasan per komponen.
- Paling banyak 3.000 baris perbedaan ditampilkan di layar; unduhan .diff memuat semuanya.

| APEX | pandawapex |
| --- | --- |
| membandingkan dua file ekspor (`f100.sql`, APEXlang) di Git | **Bandingkan versi** di beranda aplikasi, langsung dari riwayat |
| *Application Comparison* / laporan perbedaan aplikasi | **Ringkasan perubahan** per halaman dan komponen |

## 10. Menjalankan aplikasi (pengguna)

Alamat aplikasi: `/r/<workspace>/<alias>`, mis. http://localhost:8080/r/pandawa/demo. Pengguna login dengan akun
pengguna aplikasi (atau tombol SSO bila aplikasi memakai SSO).

**Interactive Report**

- **Cari** mencari di semua kolom.
- Klik judul kolom untuk mengurutkan; klik lagi untuk membalik.
- **Filter** menambah syarat per kolom (angka, tanggal, teks); syarat tampil sebagai chip yang bisa dihapus satu per satu.
- **Atur ulang** mengembalikan tampilan awal. Pencarian, urutan, dan filter diingat selama sesi.
- **Kelompok & total** mengelompokkan baris per kolom dan menampilkan jumlah, rata-rata, minimum, maksimum, atau
  banyaknya (lihat [Kelompok dan total](#kelompok-dan-total-control-break-agregat)).
- **Sorot** mewarnai baris atau sel yang memenuhi syarat; **Ringkasan** menampilkan satu nilai per kelompok sebagai tabel
  atau grafik (lihat [Sorot dan ringkasan](#sorot-dan-ringkasan-highlight-group-by-chart)).
- **CSV** dan **Excel** mengunduh data sesuai filter dan urutan di layar.

**Faceted search** (mis. menu **Cari karyawan** di emp): centang nilai di panel **Saring**; laporan di sebelahnya langsung
menyusut, dan angka di sebelah setiap nilai menyebut berapa baris yang tersisa. **Hapus semua** melepas semua pilihan
(lihat [Faceted search](#faceted-search-saring-dengan-facet)).

**Form**

- Link di kolom report atau tombol **Tambah** membuka form, biasanya sebagai dialog. **Esc** atau **Batal** menutup tanpa menyimpan.
- Field wajib bertanda `*`. Kesalahan tampil di bawah field dan diringkas di atas form.
- Bila data diubah orang lain sejak form dibuka, simpan ditolak agar perubahan orang lain tidak tertimpa. Buka ulang lalu ulangi.
- Daftar pilihan panjang memakai dialog pencarian (popup LOV): ketik untuk menyaring, panah atas/bawah, Enter untuk memilih.
- Angka berformat boleh diketik dengan titik ribuan dan koma desimal (`7.250.000`, `1.234,5`); saat pindah field, angka
  dirapikan sendiri. Tanggal berformat diketik `13122026` dan tanda pisah muncul sendiri (`13-12-2026`).
- Field berkas: klik **Choose File**/**Pilih File**, pilih berkas, lalu **Simpan**. Berkas yang sudah tersimpan tampil
  sebagai tautan untuk diunduh. Tanpa memilih berkas baru, berkas lama tetap. Bila simpan gagal karena field lain salah,
  pilih berkasnya lagi (browser tidak bisa mengisi ulang kotak berkas).

**Sesi**: berakhir setelah lama tanpa aktivitas (bawaan 1 jam). Mengetik atau mengeklik di halaman terhitung aktivitas,
jadi sesi tidak habis di tengah mengisi form panjang. Setelah sesi berakhir, pengguna diminta login lagi lalu kembali ke
halaman semula.

## 11. Perintah CLI

Dijalankan dari folder repo dengan `npm run rpx -- <perintah>` (Docker: `docker compose run --rm rpx <perintah>`).
Butuh `DATABASE_URL` (user PostgreSQL superuser/owner). Backup dan restore dijelaskan langkah demi langkah di
[operasional.md](operasional.md).

| Perintah | Fungsi |
| --- | --- |
| `db migrate` | pasang migrasi database terbaru |
| `ws create <nama> --schema <skema>` | buat workspace dan role `ws_<nama>` dengan akses ke skema |
| `ws login <nama>` | beri role `ws_<nama>` kata sandi login baru (mis. setelah restore ke server lain); lihat [operasional.md](operasional.md#5-role-workspace) |
| `app import <file.yaml> --ws <ws>` | impor atau ganti aplikasi dari spec |
| `app export <alias> --ws <ws> [--out file]` | ekspor spec aplikasi |
| `app check <file.yaml>` | periksa spec tanpa database |
| `app texts <alias> --ws <ws> --lang en [--all] [--out file]` | teks aplikasi yang belum diterjemahkan ke bahasa itu, sebagai blok `translations:` siap diisi |
| `user add --ws <ws> --username <u> --password <p> [--group G]` | tambah atau perbarui pengguna aplikasi |
| `dev add --ws <ws> --username <u> --password <p> [--admin]` | tambah developer; dijalankan ulang = atur ulang kata sandi, buka kunci, dan tetapkan lagi hak admin (tanpa `--admin` = bukan admin) |
| `backup [--dir folder] [--keep n]` | backup database dan role ke folder (bawaan `backups`); `--keep` menyimpan n backup terakhir |
| `restore <file.dump> --to <database>` | pulihkan backup ke database baru atau kosong; tidak pernah menimpa database yang berisi |
| `session purge` | hapus session kedaluwarsa (server melakukannya otomatis tiap 15 menit) |
| `demo setup` / `pilot setup` | pasang ulang aplikasi contoh emp (workspace `demo`) / DEMO (workspace `pandawa`) beserta developer `admin` |

## 12. Catatan untuk developer APEX

- **Bind selalu teks** (seperti VARCHAR2). Cast sendiri: `where empno = :P2_EMPNO::int`.
- **String kosong = NULL**, sehingga `:P1_CARI is null` berperilaku seperti di APEX.
- **Form wajib punya primary key**; PostgreSQL tidak punya ROWID.
- **Kode PL/pgSQL**: baca item dengan `:P1_X`, tulis dengan `perform rpx_rt.set_item('P1_X', nilai)`.
- **Hak kode**: semua SQL dan PL/pgSQL halaman berjalan sebagai role workspace (`ws_<workspace>`), seperti *parsing schema* di APEX. `reset role` atau `set role` tidak bisa mengubahnya; tabel di skema lain perlu `grant` ke role itu.
- **Error Handling Function** → `error_handling:` di spec (lihat [Penanganan error](#penanganan-error-error-handling)).
- **Translate Application / Text Messages** → `translations:` dan `text_messages:`, halaman **Terjemahan**, `rpx_rt.msg` (lihat [Terjemahan](#terjemahan-iden)).
- **APEX_COLLECTION** → `rpx_rt.collection_*` dan view `rpx_rt.collections` (lihat [Collections](#collections-daftar-sementara-per-sesi)).
- **Substitusi** `&ITEM.` selalu di-escape; `&ITEM!RAW.` hanya untuk HTML yang dipercaya.
- **Pola porting** Oracle → PostgreSQL (package, variabel package, `APP_USER`, trigger audit, `merge`, `raise_application_error`)
  ada di [examples/demo-permintaan/PORTING.md](../examples/demo-permintaan/PORTING.md).
- Aturan spec lengkap: [README](../README.md#aturan-spec-yang-perlu-diketahui-developer-apex).

## 13. Pertanyaan umum

**Saya sudah login ke builder tapi tidak bisa login ke aplikasi.** Akun developer dan pengguna aplikasi terpisah. Buat akun
di **Pengguna aplikasi**.

**Tabel saya hanya mendapat "Report saja".** Lihat alasannya di kolom **Yang dibuat**. Paling sering: primary key diisi manual
(tanpa identity/serial/default). Form untuk primary key manual belum didukung.

**Tabel tidak muncul di wizard.** Pastikan tabel ada di skema yang dipilih dan role workspace (`ws_<workspace>`) punya hak
SELECT: `grant select on <skema>.<tabel> to ws_<workspace>;`. Tabel yang dibuat setelah `ws create` mendapat hak otomatis
lewat default privileges bila dibuat oleh user yang sama.

**Perubahan saya hilang setelah `demo setup` / `pilot setup`.** Kedua perintah memasang ulang aplikasi contoh emp dan DEMO.
Ekspor dulu bila perubahannya ingin disimpan. Aplikasi buatan sendiri tidak tersentuh.

**Bisakah dua developer mengubah aplikasi yang sama?** Bisa, bergantian. Bila bertabrakan, simpan yang kedua ditolak tanpa
menimpa yang pertama. Untuk pekerjaan yang lama, kunci halamannya dulu (lihat [Kunci halaman](#kunci-halaman)).

**Builder menjawab *Halaman tidak ditemukan*.** Server dijalankan dengan `RPX_BUILDER_HOSTS` (mode demo publik). Buka
builder lewat hostname yang terdaftar, atau, di laptop sendiri, jalankan server di jendela terminal baru tanpa variabel itu.

**Saya mengubah aplikasi contoh lalu perubahannya hilang setelah memperbarui pakai Docker.** Docker menjalankan
`demo setup` dan `pilot setup` setiap kali image dibangun ulang. Ekspor aplikasi contoh sebelum memperbarui, atau buat
aplikasi sendiri.

**Kartu dengan foto?** Bisa, dari kolom `bytea` (lihat [Gambar, tombol aksi, dan kotak cari](#gambar-tombol-aksi-dan-kotak-cari)).

**Interactive Grid?** Sudah bisa edit langsung di tabel, dengan validasi per baris dan hak tambah/ubah/hapus terpisah (lihat [Interactive Grid](#interactive-grid-edit-langsung-di-tabel)); juga master-detail dan wizard **Tambah halaman → Interactive Grid**. **Drag-drop tata letak?** Ada, di tab **Tata letak** Page Designer (lihat [Tata letak](#tata-letak-seret-dan-ubah-lebar)). Yang masih belum ada: bagian "Yang belum ada" di
[checkpoint-fase8.md](checkpoint-fase8.md#yang-belum-ada).

**Bisa menjalankan SQL atau melihat tabel tanpa psql/DBeaver?** Bisa, dari menu **SQL Commands** dan **Object Browser**
di builder (lihat [SQL Commands](#sql-commands) dan [Object Browser](#object-browser)). **Apa yang berubah sejak versi
kemarin?** Beranda aplikasi → **Riwayat impor** → **Bandingkan** (lihat [Bandingkan versi](#bandingkan-versi)).
