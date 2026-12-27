# Panduan operasional

Panduan ini untuk orang yang menjaga pandawapex tetap berjalan: membuat backup, memulihkan dari backup, dan memahami apa
yang dikerjakan server secara otomatis. Semua langkah ditulis berurutan; kerjakan dari atas ke bawah.

| Hal | Siapa yang mengerjakan | Bagian |
| --- | --- | --- |
| **Backup database** | Anda (dijadwalkan sekali, lalu berjalan sendiri) | [1](#1-backup) |
| **Restore** dari backup | Anda, saat diperlukan | [2](#2-restore) |
| Menghapus session yang kedaluwarsa | server, otomatis tiap 15 menit | [3](#3-session) |
| Menjaga sesi tetap hidup selama pengguna bekerja | browser, otomatis | [3](#3-session) |
| Menyensor nilai di log akses | server, otomatis | [4](#4-log) |
| Login kode developer sebagai role workspace | server, otomatis (perlu `db migrate` sekali) | [5](#5-role-workspace) |

Perintah di panduan ini ditulis untuk empat cara instalasi. Pakai kolom yang sesuai:

| Cara instalasi | Menjalankan perintah `rpx` | Membuka `psql` |
| --- | --- | --- |
| **Cmder** + PostgreSQL portable | `npm run rpx -- <perintah>` setelah `set "DATABASE_URL=postgres://postgres@localhost:5432/rpx"` | `"D:\Software\PGSQL\bin\psql.exe" -h localhost -U postgres -d postgres` |
| **PowerShell** + PostgreSQL installer | `npm run rpx -- <perintah>` setelah `$env:DATABASE_URL = "postgres://postgres:<katasandi>@localhost:5432/rpx"` | `& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -d postgres` |
| **Linux / macOS** | `npm run rpx -- <perintah>` setelah `export DATABASE_URL=...` (lihat [install-lokal.md](install-lokal.md)) | `psql postgres` |
| **Docker** | `docker compose run --rm rpx <perintah>` (tanpa `DATABASE_URL`) | `docker compose exec db psql -U postgres -d postgres` |

Semua perintah dijalankan dari folder repo.

---

## 1. Backup

### Isi backup

Satu backup terdiri dari **dua file yang selalu berpasangan**, bernama sama kecuali akhirannya:

| File | Isi |
| --- | --- |
| `rpx-<database>-<tanggal>-<jam>.dump` | seluruh database: definisi aplikasi, riwayat versi, akun, dan semua tabel aplikasi beserta datanya |
| `rpx-<database>-<tanggal>-<jam>.roles.sql` | role PostgreSQL yang dibutuhkan database itu (`ws_<workspace>`, `rpx_engine`, `rpx_user_code`) |

File kedua diperlukan karena di PostgreSQL role tersimpan di server, bukan di database. Tanpa file itu, backup yang
dipulihkan di server lain kehilangan semua hak akses workspace dan aplikasinya gagal dijalankan.

Yang **tidak** ikut: session yang sedang login (setelah restore semua pengguna login ulang), dan file konfigurasi
(`.env` pada Docker, `/etc/pandawapex.env` pada Ubuntu). Simpan file konfigurasi itu secara terpisah di tempat yang aman.

Backup berisi data aplikasi dan hash kata sandi. Perlakukan folder backup sebagai data rahasia.

### 1.1 Membuat backup sekali (untuk mencoba)

**Cmder + PostgreSQL portable**

```cmd
cd /d D:\pandawapex
backup-lokal.cmd
```

`backup-lokal.cmd` menyalakan PostgreSQL bila belum menyala, lalu menulis backup ke `D:\pandawapex\backups` dan menyimpan
14 backup terakhir. Letak PostgreSQL, folder tujuan, dan jumlah yang disimpan bisa diganti dengan `set` sebelum
menjalankannya: `PGHOME`, `RPX_BACKUP_DIR`, `RPX_BACKUP_KEEP`.

**PowerShell + PostgreSQL installer**

```powershell
cd C:\pandawapex
$env:DATABASE_URL = "postgres://postgres:<katasandi>@localhost:5432/rpx"
$env:PGHOME = "C:\Program Files\PostgreSQL\16"
npm run rpx -- backup --keep 14
```

**Linux / macOS**

```bash
cd pandawapex
export DATABASE_URL="postgres://$USER@/rpx?host=/var/run/postgresql"   # macOS: postgres://$USER@localhost/rpx
npm run rpx -- backup --keep 14
```

**Docker**

```bash
docker compose run --rm rpx backup --keep 14
```

Hasil yang harus terlihat (nama file mengikuti tanggal dan jam):

```
backup selesai: backups/rpx-rpx-20261115-170000.dump (0.2 MB)
role          : backups/rpx-rpx-20261115-170000.roles.sql
Kedua file itu satu pasang. Salin keduanya ke tempat lain selain komputer ini.
```

Kedua file ada di folder `backups` di dalam folder repo. Catatan:

- `--keep 14` menghapus backup yang lebih lama sehingga hanya 14 terakhir yang tersisa. Tanpa `--keep`, tidak ada yang dihapus.
- `--dir <folder>` menulis ke folder lain, mis. `--dir E:\backup-pandawapex`.
- Pada Docker, jam di nama file adalah UTC (WIB dikurangi 7 jam), dan file di folder `backups` dimiliki `root`.
- Aplikasi boleh tetap berjalan dan dipakai selama backup.

### 1.2 Menjadwalkan backup harian

**Windows (Task Scheduler)**. Di Cmder atau Command Prompt:

```cmd
schtasks /create /tn "pandawapex backup" /tr "D:\pandawapex\backup-lokal.cmd" /sc daily /st 17:00
```

Uji sekali, lalu periksa bahwa file baru muncul di `D:\pandawapex\backups`:

```cmd
schtasks /run /tn "pandawapex backup"
dir D:\pandawapex\backups
```

Tugas ini berjalan saat Anda sedang login dan komputer menyala pada jam itu. Pilih jam ketika laptop biasanya menyala.
Menghapus jadwal: `schtasks /delete /tn "pandawapex backup"`.

**Linux (cron)**. Jalankan `crontab -e`, lalu tambahkan satu baris (ganti folder dan `DATABASE_URL` sesuai instalasi):

```cron
0 2 * * * cd /opt/pandawapex && DATABASE_URL='postgres://postgres:<katasandi>@localhost/rpx' npm run -s rpx -- backup --dir /var/backups/pandawapex --keep 14 >> /var/log/pandawapex-backup.log 2>&1
```

**Docker di Linux (cron)**:

```cron
0 2 * * * cd /opt/pandawapex && docker compose run --rm -T rpx backup --keep 14 >> /var/log/pandawapex-backup.log 2>&1
```

### 1.3 Menyalin backup ke tempat lain

Backup di komputer yang sama tidak menolong bila disk komputer itu rusak. Salin folder `backups` secara berkala ke disk
lain, NAS, atau penyimpanan perusahaan. Selalu salin **kedua file** dari satu backup.

### 1.4 Menguji backup

Backup baru terbukti berguna setelah pernah dipulihkan. Sekali sebulan, kerjakan [2.1](#21-memulihkan-ke-database-baru)
dengan backup terbaru, periksa hasilnya, lalu hapus database uji itu:

```sql
drop database rpx_restore;
```

---

## 2. Restore

Restore **tidak pernah menimpa database yang sedang dipakai**. Backup selalu dipulihkan ke database baru (atau database
kosong). Setelah diperiksa, barulah database itu dipakai server ([2.2](#22-memakai-database-hasil-restore)).

### 2.1 Memulihkan ke database baru

Ganti `<file>` dengan nama file `.dump` yang ingin dipulihkan. File `.roles.sql` pasangannya harus ada di folder yang sama.

| Cara instalasi | Perintah |
| --- | --- |
| Cmder | `set "PGHOME=D:\Software\PGSQL"` lalu `npm run rpx -- restore backups\<file>.dump --to rpx_restore` |
| PowerShell | `npm run rpx -- restore backups\<file>.dump --to rpx_restore` (dengan `DATABASE_URL` dan `PGHOME` seperti di 1.1) |
| Linux / macOS | `npm run rpx -- restore backups/<file>.dump --to rpx_restore` |
| Docker | `docker compose run --rm rpx restore backups/<file>.dump --to rpx_restore` |

Hasil yang harus terlihat:

```
database rpx_restore dibuat
semua role sudah ada
data dipulihkan
restore selesai ke database "rpx_restore": 2 workspace, 2 aplikasi, 7 pengguna aplikasi, 2 developer.
Database "rpx_restore" belum dipakai server. Langkah berikutnya: docs/operasional.md, bagian "Memakai database hasil restore".
```

Arti tiap baris:

- `semua role sudah ada` muncul di server yang sama. Di server baru tertulis `role dibuat: ...`. Role yang sudah ada tidak
  pernah diubah, termasuk kata sandinya.
- `data dipulihkan`: seluruh isi backup sudah masuk. Bila ada yang gagal, perintah berhenti dengan pesan error dan data
  yang setengah masuk tidak dibiarkan diam-diam: database yang baru dibuat dihapus lagi, atau pesannya menyebutkan
  apa yang harus dibersihkan sebelum mencoba lagi.
- Bila backup berasal dari versi pandawapex yang lebih lama, migrasi yang lebih baru dipasang otomatis dan disebutkan.
- Angka di baris `restore selesai` adalah isi backup. Cocokkan dengan yang Anda harapkan.

Nama di `--to` harus database yang belum ada, atau database kosong. Bila database itu sudah berisi tabel, perintah menolak
dan tidak mengubah apa pun.

### 2.2 Memakai database hasil restore

Server membaca database bernama `rpx`. Cara paling sederhana adalah menukar nama: database lama menjadi `rpx_lama`,
database hasil restore menjadi `rpx`.

1. **Hentikan server pandawapex.**

   | Cara instalasi | Perintah |
   | --- | --- |
   | Cmder / PowerShell | tekan `Ctrl+C` di jendela `start-lokal.cmd` |
   | Linux dengan systemd | `sudo systemctl stop pandawapex` |
   | Docker | `docker compose stop app` |

2. **Buka psql** (kolom *Membuka psql* di tabel paling atas), lalu jalankan:

   ```sql
   alter database rpx rename to rpx_lama;
   alter database rpx_restore rename to rpx;
   ```

   Hasil: `ALTER DATABASE` dua kali. Keluar dengan `\q`.
   Pesan `database "rpx" is being accessed by other users` berarti server belum berhenti, atau masih ada psql / pgAdmin
   lain yang terhubung ke `rpx`. Tutup dulu, lalu ulangi.

3. **Jalankan server lagi** (`start-lokal.cmd`, `sudo systemctl start pandawapex`, atau `docker compose start app`).

4. **Periksa**: buka aplikasi, login (semua pengguna harus login ulang), lihat datanya.

5. Setelah yakin, **hapus database lama** dari psql: `drop database rpx_lama;`

### 2.3 Memulihkan di server baru

Dipakai saat pindah server atau komputer lama tidak bisa dipakai lagi.

**Tanpa Docker**

1. Pasang pandawapex sampai langkah membuat database `rpx`, **tanpa** `demo setup` dan `pilot setup`
   ([install-lokal.md](install-lokal.md) atau [checkpoint-fase1.md](checkpoint-fase1.md)).
2. Salin kedua file backup ke folder `backups` di folder repo.
3. Pulihkan langsung ke `rpx` (boleh, karena masih kosong):
   `npm run rpx -- restore backups/<file>.dump --to rpx`
4. Jalankan server seperti biasa.

**Docker**

1. Di server baru: `git clone`, salin file `.env` lama (atau buat baru dari `.env.example`), salin kedua file backup ke
   folder `backups`.
2. Nyalakan database saja:
   ```bash
   docker compose up -d db
   ```
3. Pulihkan ke `rpx`:
   ```bash
   docker compose run --rm rpx restore backups/<file>.dump --to rpx
   ```
   Hasil: `role dibuat: rpx_engine, rpx_user_code, ws_...`, lalu `restore selesai ...`.
4. Nyalakan semuanya:
   ```bash
   docker compose up -d --build
   ```
   Pada Docker, langkah ini juga memasang ulang dua aplikasi contoh (emp dan DEMO) dan mengatur ulang kata sandi akun
   contoh ke `RPX_DEMO_PASSWORD`. Aplikasi dan akun buatan sendiri tidak tersentuh.

Role yang dibuat ulang dari file `.roles.sql` hanya mendapat hak login (bila sebelumnya bisa login) dan kata sandinya.
Hak superuser tidak pernah ikut dipulihkan.

---

## 3. Session

**Pembersihan otomatis.** Session aplikasi dan sesi builder yang sudah kedaluwarsa (lewat batas waktu, atau terlalu lama
tidak dipakai) dihapus server tiap 15 menit, bersama isian yang tersimpan di session itu. Tidak ada yang perlu dijadwalkan.

| Keperluan | Cara |
| --- | --- |
| Mengubah selang waktu | variabel `RPX_PURGE_MINUTES` (menit; bawaan 15). Pada Docker: isi di `.env` |
| Mematikan pembersihan otomatis | `RPX_PURGE_MINUTES=0` |
| Menjalankan sekali dengan tangan | `npm run rpx -- session purge` (Docker: `docker compose run --rm rpx session purge`) |

Hasil perintah manual: `removed 3 application session(s), 1 developer session(s) and 0 activity row(s)`. Di log server,
pembersihan yang menghapus sesuatu tercatat sebagai `expired sessions and old activity removed`.

**Collection** (daftar sementara per sesi, `rpx_rt.collection_*`) ikut terhapus bersama sesinya, jadi tidak perlu
dibersihkan sendiri, dan tidak ikut backup.

**Activity log.** Setiap permintaan pengguna aplikasi tercatat di tabel `rpx.activity_log` (migrasi `0013`) dan bisa
dibaca developer di builder: beranda aplikasi → **Aktivitas**. Pembersihan yang sama menghapus catatan yang lebih tua
dari `RPX_ACTIVITY_DAYS` hari.

| Keperluan | Cara |
| --- | --- |
| Menyimpan lebih lama atau lebih singkat | `RPX_ACTIVITY_DAYS` (hari; bawaan 30). Pada Docker: isi di `.env` |
| Tidak mencatat sama sekali | `RPX_ACTIVITY_DAYS=0` (catatan lama terhapus di pembersihan berikutnya) |
| Ukuran tabel | `select pg_size_pretty(pg_total_relation_size('rpx.activity_log'));` di psql. Satu baris sekitar 150 byte |

**Sesi tetap hidup selama pengguna bekerja.** Batas "tidak dipakai" (bawaan 1 jam, untuk aplikasi maupun builder) dihitung
dari **aktivitas terakhir** di halaman: mengetik, mengeklik, atau mengisi form. Halaman mengirim tanda ke server paling
sering tiap 5 menit, hanya bila ada aktivitas. Akibatnya:

- pengguna yang lama mengisi satu form panjang tidak lagi kehilangan isiannya karena sesi habis;
- tab yang hanya terbuka tanpa disentuh tetap berakhir setelah batas waktu;
- batas total sejak login (bawaan 8 jam) tidak berubah.

---

## 4. Log

Server menulis satu baris log per permintaan ke jendela tempat server dijalankan
(Docker: `docker compose logs -f app`; systemd: `journalctl -u pandawapex -f`).

Alamat di log hanya memuat jalur dan **nama** argumen. Nilainya diganti `*`, sehingga nilai item, kata pencarian, dan
kode login SSO tidak pernah tersimpan di log:

```
"url":"/r/pandawa/demo/2?P2_ID=*&cs=*"
```

Isi form dan kata sandi tidak pernah ditulis ke log.

---

## 5. Role workspace

Kode developer (query report, proses PL/pgSQL, validasi, dynamic action) berjalan sebagai **role workspace**
`ws_<workspace>`. Mulai PR #48, server membuka koneksi tersendiri yang **login sebagai role itu**, bukan lagi koneksi
server yang diganti dengan `SET ROLE`. Alasannya: kode yang berjalan di bawah `SET ROLE` bisa membatalkannya sendiri
(`reset role`) lalu berjalan sebagai user server, yang di laptop dan Docker adalah superuser `postgres` (BUG-015).

Yang terjadi otomatis:

- `npm run rpx -- db migrate` (migrasi `0015`) memberi setiap role workspace hak login dan kata sandi acak. Kata sandinya
  disimpan di `rpx.workspaces.db_password`, yang tidak bisa dibaca kode developer. PostgreSQL hanya menyimpan
  sidiknya (SCRAM).
- `npm run rpx -- ws create` melakukan hal yang sama untuk workspace baru.
- Server memakai paling banyak 5 koneksi per workspace (ubah dengan `RPX_WS_POOL_MAX`), selain koneksinya sendiri.
  Hitung `max_connections` PostgreSQL: koneksi server + 5 × jumlah workspace yang aktif.
- Bila kata sandi di PostgreSQL berubah (mis. setelah restore ke server lain), server yang login sebagai superuser
  memperbaruinya sendiri. Server yang login sebagai `rpx_engine` tidak bisa; jalankan
  `npm run rpx -- ws login <workspace>` sebagai superuser. Server yang sedang berjalan langsung memakai kata sandi baru.

Yang perlu dicek sekali per instalasi:

| Cara instalasi | Yang perlu dicek |
| --- | --- |
| Cmder / PowerShell (laptop) | tidak ada; koneksi `localhost` sudah diterima |
| Docker | tidak ada; PostgreSQL di container memeriksa kata sandi dan role workspace punya kata sandi |
| Linux, server tersambung lewat Unix socket | role workspace login lewat TCP `127.0.0.1` (atau `RPX_WS_HOST`). Pastikan `pg_hba.conf` punya baris `host all all 127.0.0.1/32 scram-sha-256` (bawaan Ubuntu) |

**DDL di skema workspace (migrasi `0020`).** Role workspace boleh membuat objek (`create`) di skema workspace-nya, agar
**SQL Commands** di builder bisa menjalankan DDL. Ini sama dengan *parsing schema* di APEX: kode aplikasi juga boleh.
Objek yang dibuat lewat SQL Commands dimiliki role workspace. Perintah SQL Commands dihentikan setelah `RPX_SQL_TIMEOUT`
detik (bawaan 30, 1–600). Riwayatnya ada di `rpx.sql_history`, 200 perintah terakhir per developer, tanpa isi hasilnya.

Untuk darurat saja, `RPX_WS_LOGIN=off` mengembalikan cara lama (`SET ROLE` di koneksi server). Server menulis
peringatan saat mulai, dan lubang BUG-015 terbuka lagi. Matikan lagi setelah masalah koneksinya beres.

---

## Masalah yang sering muncul

| Gejala | Penyebab | Solusi |
| --- | --- | --- |
| `pg_dump tidak ditemukan` | folder PostgreSQL tidak dikenal | isi `PGHOME` dengan folder PostgreSQL, mis. `set "PGHOME=D:\Software\PGSQL"` |
| `pg_dump gagal: ... server version mismatch` | `pg_dump` lebih lama daripada server PostgreSQL | pakai `pg_dump` dari versi PostgreSQL yang sama dengan server (arahkan `PGHOME` ke sana). `pg_dump` yang lebih baru daripada server tidak masalah |
| `database "..." tidak berisi pandawapex` | `DATABASE_URL` menunjuk database yang salah | periksa nama database di akhir `DATABASE_URL` |
| `file role tidak ditemukan` | file `.roles.sql` tidak ikut disalin | taruh file `.roles.sql` pasangannya di folder yang sama dengan `.dump` |
| `database "..." sudah berisi tabel` | nama di `--to` sudah dipakai | pilih nama lain, mis. `--to rpx_restore2`, atau hapus database uji lama |
| `PostgreSQL tidak bisa dihubungi` | PostgreSQL belum menyala | nyalakan dulu (`start-pg.bat`, service PostgreSQL, atau `docker compose up -d db`) |
| Backup terjadwal Windows tidak muncul | laptop mati atau belum login pada jam itu | jalankan `schtasks /run /tn "pandawapex backup"`, atau pindahkan jam jadwal |
| Docker: tidak bisa menghapus file di `backups` | file dimiliki `root` | `sudo rm backups/<file>` |
| Halaman aplikasi gagal: `Role ws_... belum bisa login dan server tidak berhak menyiapkannya` | migrasi `0015` belum dipasang, dan server tidak login sebagai superuser | jalankan `npm run rpx -- db migrate` sebagai superuser, lalu mulai ulang server |
| Halaman aplikasi gagal: `no pg_hba.conf entry for host "127.0.0.1", user "ws_..."` | PostgreSQL tidak menerima login role workspace lewat TCP | tambahkan baris `host all all 127.0.0.1/32 scram-sha-256` di `pg_hba.conf`, lalu `select pg_reload_conf();` |
| Halaman aplikasi gagal: `password authentication failed for user "ws_..."` | kata sandi role diubah di luar pandawapex, dan server bukan superuser | `npm run rpx -- ws login <workspace>` sebagai superuser |
