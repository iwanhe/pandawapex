# Build log

Satu baris per screen/milestone. Format: ID · tanggal · status · yang belum · yang lebih sulit dari perkiraan.

## M0: Fondasi (2026-11-13), done

- Migrasi `db/migrations/0001_schema.sql` (dari `replica/schema.sql`) dan `0002_page_attributes.sql` (title/breadcrumb page, atribut tombol, default privileges).
- `rpx db migrate | ws create | app import | app check | user add`.
- Spec YAML v0 + JSON Schema (`src/spec/spec.schema.json`) + pemeriksaan semantik (nama item unik per app, prefix `P{page}_`, form wajib PK, target link/branch/nav harus ada).
- Import mengganti definisi app dalam satu transaksi; session dan session state tetap hidup.

## M1: Vertical slice (2026-11-13)

| ID | status | belum ada | catatan |
| --- | --- | --- | --- |
| S20 Login app | done | OIDC (M5), "lupa kata sandi" | Kata sandi argon2id. Akun terkunci setelah 5 kali gagal. Pesan error sama untuk user tak dikenal/kata sandi salah. Session id baru setelah login. |
| S25 Classic report | partial | Cards, faceted search (should) | Paging `limit n+1` ("Baris 1–5", tanpa count total). Kolom link memakai checksum. Ada empty state untuk "belum ada data" dan "tidak ada yang cocok". |
| S23 Form page | partial | Modal dialog (M4), popup LOV, cascading LOV (M3), lost-update (M2) | Form init/DML (insert/update/delete). Validasi inline + ringkasan error yang difokuskan. Nilai ketikan tetap ada saat error. |
| S27 Error / unauthorized | done | Error handling function per app (M2) | 403 checksum/CSRF, 404, 500 dengan kode referensi. |
| S21 IR, S22, S24, S26, S28 | not started | — | Sesuai urutan di `architecture.md` (M4/M5, Fase 2). |

Verifikasi:
- `npm test`: 27 tes lulus (unit bind translator, validasi spec, flow F04 lengkap, keamanan, proses PL/pgSQL) terhadap PostgreSQL 16 nyata, database baru per file tes.
- Screenshot 1440px dan 390px di `replica/clone-screens/`: S20, S25, S25-empty, S23, S23-error, S27.
- Keyboard saja: login (ketik, Tab, Enter) → Tab ke link baris → Enter → form → Simpan; ringkasan error menerima fokus.
- Tidak ada console error; tidak ada scroll horizontal di 390px (tabel di-scroll di dalam wadahnya).

Lebih sulit dari perkiraan:
- **Inferensi tipe bind.** `:P1_CARI is null` dan `'%' || :P1_CARI` gagal di PostgreSQL ("could not determine data type of parameter"). Solusinya: semua bind di SQL dikirim sebagai `$n::text`, persis seperti session state APEX (VARCHAR2). Konsekuensinya developer wajib melakukan cast eksplisit (`:P2_ID::int`). Ini sudah tercatat di arsitektur dan kini ditegakkan di engine.
- **Item di region static** (pola "parameter + tombol" tanpa tabel) belum terpikir di desain. Sekarang static region bisa memuat item.
- **Argumen URL setelah checksum** sengaja dibuang lewat redirect 303. Tujuannya agar alamat yang di-bookmark tidak membawa checksum milik session lama.

Penyimpangan dari `architecture.md` (disengaja, untuk ditinjau):
- Satu package npm (`src/engine`, `src/spec`, `src/cli`, `src/client`), belum pnpm workspaces. Akan dipecah saat builder Fase 2 masuk.
- Template HTML memakai tagged template TS yang auto-escape (`src/engine/html.ts`), bukan Eta. Hasilnya nol dependensi dan escaping default lebih aman.
- htmx belum dipakai. Paging dan pencarian masih full page (PRG). htmx masuk di M4 untuk refresh region IR.
- Invalidasi cache metadata memakai cek `spec_hash` per request (satu query kecil). `LISTEN rpx_app_changed` menyusul saat ada >1 instance.

## Backend: SSO OIDC + lost update (2026-11-13), done

- `authentication: { scheme: oidc, ... }` di spec. Client secret dibaca dari env var yang **namanya** disebut di spec.
  Discovery di-cache per issuer; discovery yang gagal tidak di-cache.
- Rute `/oidc/start` dan `/oidc/callback`: PKCE S256, state, dan nonce disimpan di session tamu dan dipakai sekali.
  Callback tanpa session yang cocok kembali ke login. Session id baru setelah login.
- User SSO dicocokkan per `(workspace, issuer, sub)` (migrasi 0003 menggantikan unique global). Grup diperbarui tiap login.
  Nama yang bentrok dengan akun lokal ditolak (409), bukan digabung.
- Lost update: token versi baris (hash + HMAC per session) di hidden field `__rv_<region>`; `form_dml` membaca ulang
  `FOR UPDATE` sebelum update/delete.
- Rate limit login & SSO per IP (`@fastify/rate-limit`), halaman 429 yang ramah.
- Tes: 41 lulus (+14), termasuk mock IdP lengkap (discovery, JWKS, PKCE, kode sekali pakai), dua editor bersaing,
  dan rate limit.

Lebih sulit dari perkiraan:
- `@fastify/rate-limit` hanya memasang hook pada rute yang didaftarkan **setelah** plugin selesai dimuat. Semua rute
  dipindah ke child plugin. Tanpa tes 429, ini akan lolos tanpa terlihat.
- Unique `(oidc_issuer, oidc_subject)` dari schema awal salah untuk multi-workspace. Ketahuan saat menulis provisioning.

## Test pass (2026-11-13)

- Playwright e2e (desktop 1440 + mobile 390) dengan pemindaian axe dan guard console/5xx: 50/50 lulus. Integrasi: 43/43.
- 4 bug ditemukan dan diperbaiki (S3×3, S4×1), masing-masing dengan tes yang gagal lebih dulu. Detail di `replica/bugs.md`.
- Page submission token (rencana M2) dibangun lebih awal karena BUG-004.

## M2: authorization, computations, kondisi (2026-11-13), done

| bagian | status | catatan |
| --- | --- | --- |
| Authorization schemes | done | `group_member` (grup akun lokal / klaim SSO), `exists_sql`, `not_exists_sql`, `fn_boolean`; evaluasi `once_per_session` (cache di `sessions.authz_cache`), `once_per_page_view`, `always`; dipasang di app, page, region, item, tombol, menu |
| Link/tombol/menu ke page terlarang | done | otomatis disembunyikan (nama di report jadi teks biasa). Ini lebih ramah daripada menampilkan link yang berakhir 403 |
| Computations | done | app: `on_new_session`, `after_authentication`, `before_header`; page: `before_header` (setelah form init), `after_submit` (sebelum validasi); tipe `static`, `item`, `sql_query`, `sql_expression`, `plpgsql_fn` |
| Application items | done | `restricted` secara default (tidak bisa diisi dari URL/form) |
| Kondisi | done | `item_not_null`, `item_null`, `item_equals`, `request_equals`, `sql_expression`, `sql_exists`, `never` pada region, item, tombol, menu, validasi, proses, branch, computation |
| Escape filter substitusi | done | `&X.` di-escape; `!HTML`, `!ATTR`, `!JS`, `!RAW`, `!STRIPHTML` |
| Akun dikunci | done | session yang masih terbuka langsung berakhir |
| UI builder untuk semua ini | not started | Fase 2 |

Verifikasi: `npm test` 53/53 (+10 tes M2), e2e 52/52 (+F04-N3 user tanpa grup SDM), screenshot S25-readonly, S27-forbidden, S23 (dengan computation masa kerja).

Lebih sulit dari perkiraan:
- **"Item yang dirender" harus diingat lintas request.** Dengan kondisi/otorisasi, item tersembunyi tidak boleh diterima dari POST,
  dan checksum item tersembunyi harus hanya mencakup yang dirender. Solusinya: daftar item & tombol yang dirender ditandatangani di form
  (`__ps`), menggantikan checksum lama. Validasi "tombol tidak dikenal" kini juga berdasarkan daftar ini.
- **PL/pgSQL function body** (`return ...;` seperti di APEX) tidak bisa dijalankan sebagai `DO`. Dibuat fungsi `pg_temp` sesaat
  di dalam savepoint. Butuh hak TEMP di database untuk role `ws_*` (default PostgreSQL: ada).
- Urutan before-header sengaja dibuat: form init → default item → computations, supaya computation bisa memakai baris yang baru diambil
  (contoh: masa kerja dari tanggal masuk).

## M4 (dimajukan): modal dialog + Interactive Report (2026-11-13), done

| ID | status | belum ada | catatan |
| --- | --- | --- | --- |
| S23 sebagai modal | done | ukuran dialog bisa diubah user | `mode: modal`: link (`data-dialog`) membuka `<dialog>` + iframe `?dialog=1`; `close_dialog` menutup lalu me-refresh `#main` di tempat (pesan sukses tampil); Batal / Esc menutup tanpa menyimpan; session habis di dalam dialog membawa seluruh jendela ke login. Tanpa JS tetap jalan sebagai halaman biasa |
| S21 Interactive Report | done (dasar) | saved reports, highlight, control break, aggregate, chart, pilih kolom | cari semua kolom, sort per kolom (`aria-sort`), filter angka/tanggal/teks/boolean + chip, paging, atur ulang, state per session, refresh region via fetch + live region |
| S21 download | done | — | CSV (BOM, netralisasi formula `= + - @`), XLSX (zip XML via `fflate`, angka sebagai angka, header beku), batas `max_download_rows` |
| Format kolom | partial | format mask lengkap (M3) | `format: number | integer | date` untuk tampilan saja (id-ID) |

Verifikasi: `npm test` 66/66 (+13: sort/filter/injeksi/unduhan/dialog), e2e 58/58 lulus, 2 di-skip (F04 ditulis ulang untuk dialog + F05 IR), screenshot S21, S21-390, S23-dialog, S23-dialog-390, tanpa console error.

Lebih sulit dari perkiraan:
- **Form bersarang.** Seluruh page adalah satu form POST, jadi kontrol pencarian/filter IR (GET) tidak boleh ada di dalamnya.
  Solusinya: form GET kosong di luar form utama, dan input memakai atribut `form="…"`.
- **Perintah report di URL.** `?daftar__fc=…` yang dimuat ulang akan menambah filter dua kali. Perintah diterapkan sekali lalu
  dialihkan (303) ke URL bersih; peringatan (mis. "harus angka") dibawa lewat session agar tetap terlihat setelah redirect.
- **Esc di dalam iframe** tidak sampai ke `<dialog>` induk. Halaman dialog meneruskannya lewat `postMessage`.
- `exceljs` membawa dependensi `uuid` lama dengan kerentanan moderat. Diganti XLSX buatan sendiri (± 60 baris) di atas `fflate`.

## M3: item & daftar pilihan (2026-11-13), done

| ID | status | belum ada | catatan |
| --- | --- | --- | --- |
| Item types | done | file upload, rich text, shuttle, select one bergaya combobox | `popup_lov`, `radio`, `checkbox`, `checkbox_group`, `switch`, `datetime`, `display_only` dengan `format`; radio/checkbox group memakai `<fieldset><legend>`, switch = `role="switch"` |
| Shared LOV | done | LOV dinamis dengan kolom tambahan (multi-column popup) | `lovs:` di tingkat app → `rpx.lovs` / `rpx.lov_entries`; item memakai `lov: NAMA` |
| Cascading LOV | done | — | `cascade: [ITEM]`; `GET …/:page/field/:item` merender ulang field anak dengan nilai parent saat itu, nilai anak dikosongkan, cucu ikut berantai |
| Popup LOV | done | multi-select | `GET …/:page/lov/:item?q=&p=` (25 per halaman, `ilike` literal, `<mark>`), dialog `sm` dengan combobox + listbox, panah/Enter/Esc, fokus kembali ke field |
| Cek nilai di server | done | — | nilai list harus ada di daftar (juga untuk SQL LOV), angka, tanggal, tanggal-jam, nilai checkbox/switch |
| Validasi baru | done | — | `fn_boolean`, `fn_returns_error`, `is_numeric`, `is_date`, `is_timestamp` |
| Format tanggal & zona waktu | partial | format mask bebas (`DD-MON-YYYY` dst.) | `datetime-local` + `timezone` app (`set_config('timezone')` per request); tampilan `date`/`datetime` di display only & report |

Verifikasi: `npm test` 79/79 (+13 di `test/m3.test.ts`), e2e +6 (F04-I1..I3 desktop & 390 px, axe bersih dengan dialog LOV terbuka),
screenshot page 4 dan dialog LOV (desktop, 390 px). Contoh: page 2 (switch, radio, checkbox group, shared LOV) dan page 4 "Mutasi"
(popup LOV yang mengikuti departemen asal, jabatan yang mengikuti departemen tujuan, validasi function body).

Lebih sulit dari perkiraan:
- **Browser tidak mengirim apa pun** untuk checkbox yang tidak dicentang atau radio yang tidak dipilih. Karena daftar item yang dirender
  ikut ditandatangani (`__ps`), server tahu item itu ada di form, jadi "tidak terkirim" bisa diartikan kosong / `off_value` dengan aman.
- **Parent cascade dari URL** adalah celah: kalau LOV difilter item tersembunyi (mis. departemen milik user), nilai parent di query string
  bisa melebarkan daftar. Hanya parent yang memang bisa diubah user (bukan hidden, display only, atau restricted) yang diterima.
- **Bentuk SQL LOV tidak diketahui** (1 atau 2 kolom, nama kolom bebas). Kolomnya dibaca sekali lewat `limit 0`, disimpan per versi spec,
  lalu pencarian dan cek keanggotaan dibungkus di sekitarnya.
- **Atribut `hidden`** kalah oleh `display: inline-flex` milik `.r-btn`; ditambah aturan global `[hidden] { display: none !important }`.

## Pilot: porting aplikasi DEMO "Demo Permintaan Barang" dari APEX (2026-11-13), done

Sumber: aplikasi Tim PANDAWA (install.sql Oracle, APEXlang, export f170134). Hasil dan pola terjemahan:
`examples/demo-permintaan/PORTING.md`.

| bagian | status | catatan |
| --- | --- | --- |
| Objek database | done | 5 tabel inti + 4 entitas, 4 package → 4 skema PL/pgSQL, 5 trigger, 10 view; pesan error bisnis identik |
| 17 halaman | done | termasuk 302 master-detail dari export f170134; login memakai login bawaan |
| Engine | done | kondisi `request_in`, item `read_only`, sort default IR, region chart (bar/pie), paginasi disembunyikan bila satu halaman, tabel scroll bisa difokus |
| Celah | dicatat | faceted search, sub-region, metric card, akun login dari UI, format mask bebas |

Verifikasi: `npm test` 93/93 (+10 tes pilot), e2e 72/72 lulus (+2 skenario pilot × 2 viewport), axe bersih di semua layar pilot.

Lebih sulit dari perkiraan:
- **Variabel package** (`g_bypass`) tidak ada di PL/pgSQL. Diganti setting transaksi (`set_config(..., true)`), yang juga
  otomatis hilang saat transaksi batal.
- **Audit di trigger**: PL/pgSQL tidak bisa mengisi field record polimorfik, jadi satu fungsi audit untuk semua tabel
  ditulis sebagai `jsonb_populate_record(new, ...)`.
- **axe menemukan bug a11y baru**: tabel di kolom sempit bisa di-scroll tetapi tidak bisa difokus keyboard. Diperbaiki untuk
  semua report.

## Fase 2 B1: fondasi builder (2026-11-13), done

| layar | status | catatan |
| --- | --- | --- |
| S01 login developer | done | `/builder/login`: workspace + username + sandi; sesi `rpx_dev` (path `/builder`) terpisah dari sesi aplikasi; CSRF double-submit sebelum login, token sesi sesudahnya; rate limit; kunci setelah 5 gagal; sesi 8 jam, idle 1 jam; akun dikunci → sesinya hilang |
| S02 beranda workspace | done | jumlah aplikasi, halaman, skema, developer; 5 aplikasi terakhir diubah |
| S03 daftar aplikasi | done | cari nama/alias (wildcard `%`/`_` dicari harfiah), jalankan, ekspor; dua empty state |
| S04 buat / impor | done | buat aplikasi kosong (1 halaman beranda); impor dari file (FileReader → textarea, form tetap urlencoded) atau tempel; konfirmasi ganti bila alias sudah ada; daftar masalah spec |
| S05 beranda aplikasi | done | ringkasan, daftar halaman, riwayat impor 20 terakhir + unduh teks persis per versi, hapus dengan ketik alias |
| CLI | done | `rpx app export`, `rpx dev add`; `demo setup` / `pilot setup` membuat developer `admin` |

Semua query builder dibatasi ke workspace developer yang login; aplikasi workspace lain dijawab 404, sama dengan yang tidak ada.
`imported_by` dari builder tercatat `dev:<username>`.

Verifikasi: `npm test` 108/108 (+3 ekspor bolak-balik, +12 builder), e2e 76/76 (+2 skenario builder × 2 viewport), axe bersih
di S01–S05, screenshot `replica/clone-screens/S01..S05-{1440,390}.png`.

Lebih sulit dari perkiraan:
- **Ekspor yang bisa diimpor ulang persis sama**: spec dibangun ulang dari tabel metadata, bukan teks impor terakhir, jadi setiap
  nilai default harus dihilangkan dengan aturan yang sama seperti importer mengisinya. Diuji dengan snapshot 16 tabel untuk emp,
  DEMO, dan spec "kitchen sink".
- **Timestamp sebagai teks**: pool engine sengaja mengembalikan `timestamptz` sebagai teks; builder mengubahnya ke Date sendiri.

Belum (B2 dan seterusnya): kelola akun developer dan end user dari UI, Create App wizard dari tabel, Create Page wizard, Page Designer.

## Fase 2 B2: kelola akun dari builder (2026-11-14), done

| layar | status | catatan |
| --- | --- | --- |
| S19 pengguna aplikasi | done | `/builder/users`: daftar + cari + paging 50; tambah (nama, email, kata sandi, grup); detail: grup, atur ulang kata sandi (sesi pengguna diakhiri), kunci / buka kunci, hapus dengan ketik nama |
| S19 developer | done | `/builder/developers`, khusus administrator: tambah, jadikan administrator / developer biasa, atur ulang kata sandi, kunci, hapus; akun sendiri dialihkan ke Akun saya, jadi administrator tidak bisa mengunci atau menurunkan dirinya |
| S19 akun saya | done | `/builder/account`: ganti kata sandi (cek sandi lama, rate limit); sesi lain milik developer itu berakhir, sesi ini tetap |

Grup yang ditawarkan diambil dari authorization scheme `group_member` semua aplikasi di workspace (dengan nama aplikasinya) dan
grup yang sudah dipakai pengguna. Perubahan grup berlaku langsung: cache otorisasi "once per session" milik pengguna itu dikosongkan.
Akun SSO tanpa kata sandi tidak punya form atur ulang, dan halamannya menjelaskan bahwa grup SSO ditimpa klaim IdP saat login.

Verifikasi: `npm test` 117/117 (+9 di `test/b2.test.ts`), e2e 80/80 (+2 skenario × 2 viewport, axe bersih), screenshot
`S19-users`, `S19-user`, `S19-developers`, `S19-account` (1440 dan 390). Parity 58.7 → 59.8, must-have 25/30.

Lebih sulit dari perkiraan:
- **Kolom `citext` dalam array** (`array_agg(alias)`) tidak di-parse driver pg dan datang sebagai teks `{emp}`; perlu cast `::text[]`.
- **Grup harus berlaku tanpa login ulang.** Grup dibaca per request, tetapi hasil scheme `once_per_session` disimpan di sesi;
  tanpa mengosongkan cache itu, pengguna yang baru diberi grup tetap ditolak sampai login ulang.

Belum: wizard Create App dari tabel (B3), wizard Create Page, Page Designer.

## Fase 2 B3: wizard Create App dari tabel (2026-11-15), done

| layar | status | catatan |
| --- | --- | --- |
| S04 wizard | done | satu layar: nama (alias terisi otomatis), skema (daftar tabel dimuat ulang saat skema diganti; tanpa JS lewat tombol), batasi ke grup (opsional), pilih tabel/view dengan keterangan apa yang akan dibuat dan alasannya bila tidak bisa |
| Generator | done | per tabel: Interactive Report (FK ditampilkan sebagai nama dari tabel referensi lewat left join, maks 12 kolom, sort kolom teks pertama) + form dialog (`form_init` / `form_dml` / `close_dialog`, tombol Tambah, Hapus dengan konfirmasi) |
| Tipe kolom → item | done | angka → number, date → date, timestamp → datetime, boolean → switch, varchar > 250 → textarea, enum → select (LOV statis), FK → select (LOV SQL bersama per tabel referensi), bytea/json/array tidak dipakai, kolom generated tidak diedit, NOT NULL tanpa default → wajib |
| Aturan tabel | done | report + form bila ada PK dengan default (identity/serial/uuid default) dan role workspace punya INSERT/UPDATE/DELETE; report saja untuk view, tanpa PK, PK tanpa default, tanpa hak tulis, atau kolom wajib bertipe tak didukung; tidak bisa bila tanpa SELECT atau nama tabel perlu kutip |
| Beranda aplikasi | done | pemberitahuan bila workspace belum punya pengguna aplikasi (akun developer tidak bisa login ke aplikasi) |

Flow F01 diukur di e2e: dari beranda builder sampai Interactive Report hasil wizard tampil = **8 aksi** (buat aplikasi, nama,
centang tabel, buat, jalankan, nama pengguna, kata sandi, masuk), sesuai target recon. Form dialog hasil wizard menambah baris.

Verifikasi: `npm test` 124/124 (+7 di `test/b3.test.ts`, termasuk 11 tabel kasus tepi: enum, uuid, view, tanpa PK, PK komposit,
bytea wajib, tanpa hak SELECT, tanpa hak tulis, nama campur huruf besar), e2e 84/84 (+2 × 2 viewport, axe bersih),
screenshot `S04-wizard`, `S21-generated` (1440 dan 390). Parity 59.8 → 62.0, must-have 26/30.

Lebih sulit dari perkiraan:
- **PK alami** (tanpa default) belum bisa ditambah lewat form, karena engine menganggap PK terisi = ubah baris. Wizard jujur
  membuat report saja dan menulis alasannya; dukungan PK alami dicatat untuk nanti.
- **Hak akses dicek untuk role workspace**, bukan untuk koneksi builder (superuser), termasuk tabel referensi FK; kalau tidak,
  halaman yang dibuat wizard gagal saat dijalankan pengguna.
- **Tes kadang gagal saat teardown**: koneksi pool yang menganggur menerima "terminating connection" saat database tes di-drop,
  dan karena pool tidak punya listener `error`, Node menganggapnya error tak tertangani. Ini juga celah di produksi (restart
  database bisa mematikan server), jadi `createPool` sekarang memasang listener yang mencatat lalu melanjutkan.

Belum: wizard Create Page (B4), Page Designer (B5), dukungan PK alami di form.

## Fase 2 B4: wizard Create Page (2026-11-15), done (tanpa Interactive Grid)

| layar | status | catatan |
| --- | --- | --- |
| S07 wizard | done | dari beranda aplikasi (tombol *Tambah halaman* di region Halaman); jenis halaman sebagai kartu pilihan; field yang tidak relevan disembunyikan dengan JS (tanpa JS semua tampil, server mengabaikan yang tidak dipakai) |
| Report + form | done | dua nomor halaman (N dan N+1), form dialog, link baris + tombol Tambah |
| Report | done | dari tabel (termasuk tabel "report saja") atau dari query SQL; query dicoba dulu sebagai role workspace dengan skema parsing, semua bind `null`, `limit 0`, timeout 5 detik, di transaksi yang di-rollback; kolom dan tipenya diambil dari hasil itu |
| Form | done | dialog atau halaman biasa; setelah simpan/batal kembali ke halaman pilihan |
| Halaman kosong | done | satu region teks |
| Cara menyimpan | done | spec aplikasi diekspor, halaman ditambahkan, lalu diimpor lagi: lewat pemeriksaan yang sama dengan impor biasa dan tercatat di riwayat versi (`dev:<username>`) |

Aturan: nomor halaman 1–99998 dan belum dipakai (report + form butuh dua nomor); alias halaman unik; LOV yang sudah ada dengan nama
sama tetapi isi berbeda tidak ditimpa (LOV baru diberi akhiran, mis. `DEPARTEMEN_2`); query harus diawali SELECT/WITH, tidak boleh
lebih dari satu perintah, setiap kolom harus punya nama sederhana dan unik.

Flow F02 diukur di e2e: dari beranda aplikasi sampai halaman report + form tersimpan = **3 aksi** (tambah halaman, pilih tabel,
tambah), target recon sekitar 6.

Verifikasi: `npm test` 132/132 (+8 di `test/b4.test.ts`: halaman baru dipakai pengguna aplikasi, form normal kembali ke halaman 1,
report SQL dengan bind, 8 query yang ditolak tanpa mengubah data, 10 isian salah, isolasi workspace), e2e 86/86 (+1 × 2 viewport,
axe bersih), screenshot `S07` (1440 dan 390). Parity 62.0 → 63.0; must-have 26/30 selesai + 3 sebagian.

Lebih sulit dari perkiraan:
- **Memeriksa query tanpa menjalankannya.** `limit 0` di dalam subquery + transaksi yang di-rollback + role workspace mencegah
  perubahan data, termasuk CTE `delete … returning` (ditolak PostgreSQL di dalam FROM) dan beberapa perintah sekaligus (ditolak
  protokol extended).
- **Nama aksesibel kartu pilihan** awalnya berisi seluruh deskripsi, sehingga "Report" juga cocok dengan "Report + form" dan
  "query SQL". Judul kartu kini menjadi label, deskripsinya `aria-describedby`.

Belum: Interactive Grid di wizard (menunggu region IG di engine), classic report, hapus/ubah halaman (Page Designer, B5).

## Fase 2 B5: Page Designer + properti aplikasi (2026-11-15), done (tanpa drag-drop)

| layar | status | catatan |
| --- | --- | --- |
| S06 Page Designer | done | `/builder/apps/:alias/pages/:no`; kiri: pohon halaman (region → item, tombol, kolom; validasi, proses, branch, computation) dengan tombol tambah; kanan: editor properti komponen terpilih; pindah halaman lewat pilihan di atas pohon; tombol naik/turun/hapus; hapus halaman dengan ketik nomor |
| Editor properti | done | dibuat dari `spec.schema.json`: enum → select, boolean → (bawaan)/ya/tidak, integer → angka, SQL/HTML/kode → textarea mono, objek kecil (source, sort, chart) dipecah jadi field sendiri, struktur bersarang (kondisi, link, LOV, cascade) sebagai YAML; label dan bantuan dalam bahasa Indonesia, kunci spec ditampilkan kecil di samping label |
| S13 Properti aplikasi | done | `/builder/apps/:alias/properties`: semua atribut tingkat aplikasi kecuali alias dan halaman (menu, LOV, otorisasi, application items, computations, autentikasi sebagai YAML) |
| Beranda aplikasi | done | nama halaman membuka Page Designer, kolom *Jalankan* per halaman, tombol *Properti aplikasi* |

Setiap simpan: spec diekspor, satu komponen diubah, lalu diimpor lagi (pemeriksaan sama dengan impor, satu entri riwayat versi).
**Konflik antar developer** dicegah dengan token versi (spec hash): bila aplikasi berubah sejak form dibuka, simpan ditolak 409 dan isian
tetap di layar. Menghapus komponen yang masih dirujuk (mis. item yang dipakai link report) ditolak dengan daftar letak rujukannya.

Verifikasi: `npm test` 142/142 (+10 di `test/b5.test.ts`), e2e 90/90 (+2 × 2 viewport, axe bersih), screenshot `S06`, `S13`
(1440 dan 390). Parity 63.0 → 68.1; must-have 29/30 (sisa: Create Page wizard tanpa Interactive Grid).

Lebih sulit dari perkiraan:
- **Editor generik tanpa kehilangan data.** Komponen disalin utuh lalu hanya field yang tampil yang ditimpa, sehingga anak (item di
  region, region di halaman) dan atribut lain tidak hilang; urutan kunci dipertahankan agar ekspor tetap rapi.
- **Bug tata letak di HP yang baru terlihat dengan tombol ketiga**: aksi di kepala halaman tidak turun baris dan membuat halaman
  bisa digeser ke samping di 390 px. `.r-page-head__actions` kini `flex-wrap`.
- **Deskripsi di JSON Schema berbahasa Inggris** (untuk penulis spec); editor memakai teks bantuan sendiri.

Belum: drag-drop grid tata letak, kunci halaman eksplisit, undo (riwayat versi bisa diunduh dan diimpor ulang).

## Checkpoint 2 (2026-11-15)

Builder B1–B5 dan perbaikan CLI (PR #9–#16) di-merge. `npm test` 144/144, e2e 90/90 (2 skip), parity 68.1, must-have 29/30.
Dicoba di laptop Windows pengguna (Cmder, PostgreSQL portable): migrasi, setup, dan builder berjalan; satu temuan
(`error:` kosong saat PostgreSQL belum menyala) diperbaiki di #16. Dokumen: `docs/checkpoint-fase2.md` (memperbarui,
checklist, yang belum ada) dan `docs/panduan-pengguna.md` (cara pakai builder dan aplikasi).

## Uji menyeluruh Fase 2: builder B1–B5 (2026-11-15), done

17 kasus edge baru (`test/f2-edge.test.ts`, `e2e/f2-edge.spec.ts`). Dua bug ditemukan dan diperbaiki di `03e4211`:
BUG-009 (S2) penyimpanan bersamaan dari versi yang sama menghapus satu perubahan tanpa pemberitahuan. Sekarang versi dicek di
dalam transaksi impor dengan advisory lock per aplikasi. BUG-010 (S3): setelah sesi berakhir, login kembali ke halaman form,
tidak lagi ke beranda. `npm test` 156/156, e2e 96/96 (2 skip). Tidak ada S1/S2 terbuka.

## Pengerasan operasional (2026-11-15), done

| bagian | status | catatan |
| --- | --- | --- |
| Pembersihan session | done | engine menghapus session aplikasi dan developer yang kedaluwarsa atau idle tiap `RPX_PURGE_MINUTES` (bawaan 15), per batch, satu instance sekaligus; `rpx session purge` untuk cron |
| Log akses | done | nilai argumen URL diganti `*` (item, pencarian, kode OIDC); nama argumen dan jalur tetap |
| Keep-alive | done | `GET /r/:ws/:app/keepalive` dan `/builder/keepalive`; `rpx.js` mengirim paling sering tiap 5 menit dan hanya bila ada ketikan/klik sejak kiriman terakhir; berhenti setelah 401; halaman login tidak mengirim |
| Backup / restore | done | `rpx backup [--dir] [--keep]`, `rpx restore <file> --to <db>`; `backup-lokal.cmd`; service `rpx` (profil tools) di Compose, image memuat `pg_dump` 16 dari PGDG; panduan `docs/operasional.md` |

Verifikasi: `test/ops.test.ts` (10 tes) dan `e2e/ops-keepalive.spec.ts` (3 × 2 viewport, memakai jam palsu Playwright). Alur Docker
dijalankan sungguhan: backup, merusak data, restore ke `rpx_restore`, tukar nama database, lalu restore ke server baru (volume
kosong) yang membuat ulang role `rpx_engine`, `rpx_user_code`, `ws_demo`, `ws_pandawa`.

Lebih sulit dari perkiraan:
- **Role bukan bagian dari database.** `pg_dump` satu database tidak membawa role, sehingga restore di server lain kehilangan
  semua grant ke `ws_*` dan aplikasinya gagal. `pg_dumpall --roles-only` membawa semua role cluster dan, saat dipulihkan,
  menimpa kata sandi role yang sudah ada (termasuk `postgres`). Jadi file role dibuat sendiri dari `pg_shdepend`: hanya role
  yang dirujuk database ini, dibuat bila belum ada, tanpa SUPERUSER/CREATEROLE/CREATEDB, dan role yang sudah ada tidak disentuh.
- **Bentuk `DATABASE_URL` lewat socket** (`postgres://user@/db?host=/dir`, dipakai di panduan Linux) ditolak `new URL()`.
  Koneksi untuk `pg_dump` kini diurai oleh `pg` sendiri.
- **`pg_dump` harus sama versinya dengan server.** Debian di image `node:22-slim` membawa klien 15, server 16; image kini
  memasang klien 16 dari repositori PGDG.
- **`pg_restore` yang lebih baru daripada server** (di CI: klien 17/18, server 16) membuka koneksi dengan `SET
  transaction_timeout`, yang tidak dikenal server 16. Dalam satu transaksi itu membatalkan semuanya. Restore mencoba dulu
  secara atomik; bila gagal hanya karena parameter tak dikenal, diulang per perintah dan diterima hanya bila itu
  satu-satunya jenis error. Error lain menggagalkan restore dan database yang baru dibuat dihapus lagi.
- **Keep-alive tanpa melemahkan batas idle.** Mengirim tanda selama tab terbuka akan membuat laptop yang ditinggal tetap
  login sampai 8 jam. Tanda hanya dikirim bila ada aktivitas sejak kiriman sebelumnya.

`backup-lokal.cmd` dijalankan di laptop Windows pengguna (2026-11-15): berhasil. Temuan: `start-pg.bat` diakhiri `pause`,
yang akan menahan backup terjadwal; skrip kini memanggilnya dengan `< nul`. Belum: jadwal Task Scheduler.

## Dynamic Actions tahap 1 (2026-11-17), done (tanpa execute server code)

Event `change`, `key_release`, `click` (tombol `defined_by_da`), `page_load`; kondisi di browser (`item_equals`,
`item_not_equals`, `item_in`, `item_not_in`, `item_null`, `item_not_null`) dengan cabang `actions`/`else`; aksi `show`, `hide`,
`enable`, `disable`, `set_value` (nilai tetap atau dari item lain), `clear`, `refresh`, `confirm`, `submit_page`; `on_load`.
Disimpan di tabel `rpx.dynamic_actions`/`rpx.da_actions` yang sudah ada sejak 0001 (tidak ada migrasi baru), ikut ekspor/impor,
dan bisa diubah sebagai YAML di Page Designer. Sensus komponen: 78.2% → 82.1%.

Verifikasi: `npm test` 195/195 (+24 di `test/da.test.ts`, kitchen sink ekspor dengan dynamic action, Page Designer), e2e 112/112
(+5 × 2 viewport di `e2e/da.spec.ts`, axe bersih). Parity 68.1 → 68.8. Contoh: emp halaman 2 (Magang menyembunyikan Keahlian)
dan halaman 4 (tombol *Kosongkan isian*); aplikasi uji `e2e/da-app.yaml`.

Yang lebih sulit dari perkiraan:

- **REQUEST dari browser.** Server hanya menerima REQUEST dari tombol yang dirender (ditandatangani di form). Request
  `submit_page` ikut ditandatangani, tetapi hanya untuk dynamic action yang tombolnya memang tampil; nama tombol lain
  tidak boleh dipakai sebagai request, supaya kondisi dan otorisasi tombol itu tidak bisa dilewati.
- **Field yang di-disable.** Browser tidak mengirim field disabled; untuk checkbox itu berarti "dikosongkan" di server.
  Field yang di-disable dynamic action diaktifkan lagi tepat sebelum submit, jadi nilainya tetap terkirim.
- **Keadaan setelah halaman dimuat ulang sebagian.** Setelah dialog ditutup (refresh isi halaman) dan setelah cascading
  LOV mengganti field, aksi `on_load` dijalankan lagi supaya field yang tersembunyi tidak muncul kembali.

Belum (DA2): `execute_server_code` dengan items to submit/return, refresh dengan nilai item terbaru, editor formulir.

## Dynamic Actions tahap 2 (2026-11-18), done (tanpa editor formulir)

`execute_server_code` dengan `code`, `items_to_submit`, `items_to_return`; `refresh` dengan `items_to_submit`. Disimpan di
kolom `items_to_submit`/`items_to_return` dan `attributes.code` tabel `rpx.da_actions` (sudah ada sejak 0001, tanpa migrasi).
Endpoint baru `POST /r/:ws/:app/:page/da` (JSON). Contoh: emp halaman 4 (posisi karyawan saat dipilih), aplikasi uji
`e2e/da-app.yaml` (total gaji, filter report).

Verifikasi: `npm test` 211/211 (+16 di `test/da-server.test.ts`), e2e 118/118 (+3 × 2 viewport, axe bersih).
Parity 68.8 → 70.3.

Yang lebih sulit dari perkiraan:

- **Siapa boleh memanggil apa.** Browser hanya menyebut nama dynamic action dan urutan aksinya; kode diambil dari definisi
  halaman. Daftar dynamic action yang dikirim ke browser ikut ditandatangani di form state (`__ps`), sehingga dynamic action
  yang tombolnya tersembunyi (kondisi/otorisasi) tidak bisa dipanggil walau namanya ditebak.
- **Hidden item terlindungi ikut tanda tangan form state.** Panggilan pertama ditolak 403 karena nilainya tidak ikut
  terkirim; `rpx.js` kini selalu menyertakan hidden item halaman.
- **Cascading LOV saat nilai dicek.** Nilai yang dikirim harus sudah ada di session state sebelum dicek, kalau tidak popup LOV
  yang difilter item lain menolak pilihan yang sah. Bila ada yang gagal, session state dikembalikan ke keadaan sebelumnya.

Belum (DA3): editor formulir di Page Designer, aksi `focus` dan `alert`.

## Dynamic Actions tahap 3: editor formulir di Page Designer (2026-11-18), done

Dynamic action menjadi node di pohon Page Designer (kelompok **Dynamic action**, tambah/naik/turun/hapus seperti komponen
lain). Editornya formulir khusus (`src/builder/da-editor.ts`): nama, event, item pemicu atau tombol `defined_by_da`, kondisi
(jenis, item, nilai), lalu daftar aksi; item, region, dan tombol dipilih dari halaman. Kotak **Ubah sebagai YAML** tetap ada.

Verifikasi: `npm test` 214/214, e2e 120/120 (2 skip), axe bersih di formulir. Parity 70.3 → 71.0.

Yang lebih sulit dari perkiraan:

- **Daftar aksi tanpa JavaScript.** Tambah, naik, turun, dan hapus aksi adalah tombol submit yang hanya merender ulang
  formulir dari isian yang dikirim (tidak menyimpan), lalu fokus dipindah ke baris yang bersangkutan. Enter di isian
  teks menjalankan tombol Simpan tersembunyi yang diletakkan paling depan, bukan "Hapus aksi 1".
- **Isian yang tidak berlaku.** Tanpa JavaScript semua isian tampil; server membuang isian yang tidak berlaku untuk jenis
  aksi (mis. nilai tetap pada aksi Nonaktifkan) supaya tidak ditolak pemeriksaan spec. `rpx.js` hanya menyembunyikannya.

Belum: aksi `focus` dan `alert`.

## Dynamic Actions tahap 4: alert dan focus (2026-11-19), done

Aksi `alert` (pesan biasa, aksi berikutnya menunggu OK) dan `focus` (satu item; radio = pilihan tercentang atau yang
pertama; dilewati bila field tersembunyi/disabled). Migrasi `0007_da_focus_alert.sql` memperluas check constraint
`da_actions_type_chk`. Formulir Page Designer: *Tampilkan pesan*, *Pindahkan kursor ke item*. Contoh: emp halaman 4
(kursor ke Departemen tujuan setelah dikosongkan), aplikasi uji (gaji kosong).

## Dynamic Actions: uji menyeluruh dan dokumentasi (2026-11-21), done

Tidak ada perubahan produk. Kasus tepi DA-E1..E8 (dialog modal, tombol header, cascade, rantai `set_value`, sesi
berakhir, impor ulang saat halaman terbuka, dua developer, keyboard/mobile) semuanya lulus tanpa perbaikan. Bagian
dynamic action di `docs/panduan-pengguna.md` disusun ulang jadi referensi lengkap: cara kerja, langkah formulir, tabel
event/kondisi/aksi, contoh per kasus, padanan istilah APEX, keamanan, dan daftar uji untuk tim. Checkpoint 3:
`docs/checkpoint-fase3.md`.

## Tindak lanjut checklist checkpoint 3 (2026-11-30), done

BUG-011 (PR #27): teks builder disimpan dengan LF. Dua catatan "to check": item `items_to_return` dikosongkan saat kode
server gagal; daftar masalah spec di builder diberi keterangan dan arti istilah berbahasa Indonesia (pesannya sendiri tetap
sama dengan `rpx app check`). Dokumen Project (bugs, test-plan, build-log) disinkronkan.

## A1 sesi 1: region list, content row, cards (2026-12-05), done

| bagian | status | catatan |
| --- | --- | --- |
| Spec | done | `type: list / content_row / cards`; `display` (title, subtitle, body, badge, meta, icon, initials, link, per_row) berisi teks dengan `#KOLOM#`; list boleh `entries` tetap dengan `authorization` dan `condition` |
| Engine | done | `src/engine/collection.ts`: query dengan paging seperti report, nilai selalu teks, link mengikuti hak akses, avatar ikon atau inisial, judul ber-link menutupi kartu/baris (`.r-stretch::after`) |
| Database | done | migrasi `0008_region_content_row.sql` (cards dan list sudah ada sejak 0001) |
| Builder | done | Page Designer: `display` sebagai isian terpisah; wizard Tambah halaman: jenis **Kartu** |
| Ikon | done | 15 ikon Lucide baru (building-2, briefcase, calendar, chart-column, mail, phone, folder, package, clipboard-list, star, tag, map-pin, wallet, user-plus, arrow-right) |
| Contoh | done | emp halaman 5 Ringkasan, di menu |

Verifikasi: `npm test` 246/246 (+23 di `test/regions.test.ts`), e2e 140/140 (+4 × 2 viewport, axe bersih), screenshot
`A1-ringkasan` (1440 dan 390). Parity 71.0 → 71.8, sensus komponen 82.1% → 83.2%.

Lebih sulit dari perkiraan:
- **Bug grid lama (BUG-012).** Tangkapan layar desktop memperlihatkan dua region yang menyusut jadi satu kolom: CSS hanya
  punya lebar untuk `col_span` 3, 4, 6, 8, 9, 12. Sudah ada sejak M1, tidak terlihat karena contoh selama ini memakai lebar itu.
- **Urutan kunci jsonb.** PostgreSQL menyimpan kunci objek dengan urutannya sendiri; ekspor menulis ulang `display` dan entri
  dalam urutan yang dipakai orang supaya diff Git tetap rapi.
- **Enum berupa angka** (kartu per baris) di editor Page Designer: pilihan dibandingkan sebagai teks lalu disimpan dengan tipe aslinya.

Belum (A1 sesi 2): tabs (padanan Region Display Selector) dan dynamic content. Belum di kartu: gambar/media, aksi per kartu.

## A1 sesi 2: region selector dan dynamic content (2026-12-10), done

| bagian | status | catatan |
| --- | --- | --- |
| Spec | done | `type: region_selector` dengan `regions` (static_id region lain di halaman), `mode` (`tabs` atau `scroll`), `remember`; `type: dynamic_content` dengan `source.plpgsql` |
| Engine | done | tabs: region anggota dirender di dalam panel selector, bukan di grid; scroll: hanya tautan, region tetap di tempatnya; anggota yang tersembunyi tidak mendapat tab; dynamic content: body fungsi dijalankan sebagai role workspace, hasilnya HTML, error hanya mematikan region itu |
| Browser | done | `rpx.js`: tab list ARIA (panah, Home/End), pilihan diingat di `sessionStorage` (`remember`) dan selama halaman terbuka, alamat `#region` atau field ber-error membuka tab-nya, tetap setelah refresh isi halaman/region; tanpa JS semua panel tampil |
| Database | done | migrasi `0009_region_selector_dynamic.sql`: jenis region baru dan fungsi `rpx_rt.esc()` |
| Builder | done | Page Designer: label dan bantuan untuk `regions`, `mode`, `remember`, `source.plpgsql` (kotak kode) |
| Contoh | done | emp halaman 5 (tab Rincian), halaman 3 (tautan Isi halaman) |

Verifikasi: `npm test` 266/266 (+19 di `test/selector.test.ts`, +1 Page Designer), e2e 148/148 (+4 × 2 viewport, axe bersih),
screenshot `A1-tabs` (1440 dan 390). Parity 71.8 → 72.6, sensus komponen 83.2% → 84.8%.

Lebih sulit dari perkiraan:
- **Tab tanpa JavaScript.** Server merender tautan biasa ke setiap panel dan semua panel tampil; baru `rpx.js` yang
  menjadikannya tab list. Dengan begitu link paging (`…#region`) dan ringkasan error ke field di tab lain tetap bekerja:
  tab yang memuat tujuannya dibuka lebih dulu.
- **Tab yang dipilih bertahan saat isi halaman dimuat ulang** (dialog ditutup, refresh region) walaupun `remember` mati:
  pilihan disimpan di memori halaman, `sessionStorage` hanya untuk reload.
- **Mode scroll** dipakai 66 dari 153 selector di aplikasi contoh, jadi ikut dibuat walaupun rencana awal hanya tab.

Belum: pilihan "tampilkan semua" di tab (22 aplikasi contoh, semuanya mematikannya), tanda tautan aktif saat menggulir.

## A2 sesi 1: interactive grid yang bisa diedit (2026-12-11), done

| bagian | status | catatan |
| --- | --- | --- |
| Spec | done | `type: interactive_grid` dengan `source.table` dan `columns`; per kolom `edit` (text, textarea, number, date, datetime, select, switch, display_only), `lov` (untuk select), `required`, `max_length`; satu kolom `is_pk: true` wajib dan tidak diedit; 15 aturan dicek saat impor |
| Engine | done | `src/engine/grid.ts`: server merender tabel biasa (cari, urut, halaman memakai fungsi Interactive Report); tiap baris membawa token versi bertanda tangan; `POST …/region/:sid/grid` menyimpan semua perubahan dalam satu transaksi sebagai role workspace, savepoint per baris |
| Browser | done | `rpx.js`: grid ARIA (roving tabindex), panah/Home/End/Ctrl, Enter/F2/mengetik untuk mengedit, Esc batal, Tab simpan sel lalu edit sel berikutnya, Spasi untuk switch, Delete mengosongkan; Tambah baris, Hapus per baris (bisa dibatalkan), Simpan; masalah per sel ditandai dan didaftar dengan tautan ke selnya; konfirmasi sebelum meninggalkan perubahan yang belum disimpan |
| Database | done | migrasi `0010_grid_columns.sql`: kolom `edit` (jsonb) di `rpx.region_columns` |
| Builder | done | Page Designer: label dan bantuan untuk `edit`; `lov`, `required`, `max_length` memakai label yang sudah ada; select tanpa LOV ditolak |
| Contoh | done | emp halaman 6 *Edit cepat* (menu, peran pengelola SDM): grid karyawan dengan teks, pilihan departemen, tanggal, angka, switch |

Verifikasi: `npm test` 288/288 (+21 di `test/grid.test.ts`, +1 Page Designer; 4 tes lama menyesuaikan jumlah halaman
contoh), e2e 158/158 (+5 × 2 viewport, axe bersih), typecheck bersih, screenshot `A2-grid` (1440 dan 390).
Parity 72.6 → 73.3, sensus komponen 84.8% → 85.1%.

Lebih sulit dari perkiraan:
- **Perubahan orang lain (lost update).** Setiap baris membawa token `hash.tanda-tangan` dari nilai yang ditampilkan.
  Saat simpan, baris dibaca ulang `for update`; bila nilainya sudah berubah atau baris sudah dihapus, hasilnya 409 dan
  tidak ada yang tersimpan. Token yang dipalsukan ditolak 400.
- **Satu transaksi, banyak baris.** Error database (mis. constraint) dilaporkan pada barisnya; semua baris dibatalkan,
  supaya tidak ada simpan setengah jadi.
- **Tab di dalam grid.** Tab menyimpan sel lalu langsung membuka sel berikutnya untuk diedit (seperti entri data di
  spreadsheet); di luar mode edit, Tab keluar dari grid sesuai pola ARIA grid.

Belum (sesi 2–3): validasi dan proses halaman untuk baris grid, otorisasi per operasi (tambah/ubah/hapus), master-detail,
wizard halaman Interactive Grid, link kolom di grid.

## A2 sesi 2: grid yang aman disimpan (2026-12-11), done

| bagian | status | catatan |
| --- | --- | --- |
| Spec | done | `operations: { insert, update, delete }` di region `interactive_grid`, tiap operasi `true`/`false`/`{ authorization: … }`; validasi halaman dengan `region` (grid) dan `column` (kolom grid tempat pesan); 10 aturan baru dicek saat impor |
| Engine | done | `src/engine/grid.ts`: hak dicek sebelum apa pun (operasi terlarang → 403, tidak ada yang tersimpan); urutan simpan: cek sel → kunci baris dan versi (409) → validasi per baris (422) → DML per savepoint → commit, semua dalam satu transaksi. Validasi berjalan per baris baru/ubah dengan nilai baris di atas session state, `:APEX$ROW_STATUS` = C/U, di dalam savepoint yang selalu dibatalkan |
| Browser | done | `rpx.js`: hak dari metadata grid; sel baris lama tidak bisa diedit tanpa hak ubah, tombol Hapus hanya untuk baris baru tanpa hak hapus, Tambah baris hanya dengan hak tambah; tanpa operasi sama sekali grid dirender sebagai tabel baca saja |
| Database | done | tidak ada migrasi baru: `operations` di `regions.attributes`, validasi grid memakai `validations.region_id` yang sudah ada sejak 0001 |
| Builder | done | Page Designer: label dan bantuan untuk `operations`, `region`, `column` |
| Contoh | done | emp halaman 6: hapus hanya untuk scheme baru `admin_sdm` (grup SDM_ADMIN); validasi `nama_unik` dan `manajer_punya_departemen`; `demo setup` memberi akun utama grup SDM_ADMIN dan membuat akun `staf` (grup SDM) |

Verifikasi: `npm test` 308/308 (+20 di `test/grid-rows.test.ts`; 3 tes lama menyesuaikan jumlah akun contoh), typecheck
bersih, contoh lolos `app check`. E2e (G-V1, G-V2 × 2 viewport) dan screenshot `A2-validasi`, `A2-hak-staf` berjalan di CI:
lingkungan cloud ini memblokir unduhan browser Playwright. Parity tetap 73.3 (fitur IG masih parsial sampai master-detail
di sesi 3); sensus komponen 85.1% → 85.2% (proses IG DML 42 kini dihitung penuh, proses 91.0% → 92.2%).

Lebih sulit dari perkiraan:
- **Baris dibind utuh.** Validasi butuh nilai semua kolom, bukan hanya yang diubah. Untuk baris yang diubah, nilai dibaca
  dari baris yang sudah dikunci (`for update`) lalu ditimpa perubahan; untuk baris baru semua kolom mulai kosong. Karena
  itu cek versi (409) kini terjadi sebelum validasi.
- **Validasi tanpa efek samping.** Fungsi validasi bisa saja menulis ke tabel. Semua validasi satu kiriman berjalan di dalam
  savepoint yang selalu di-rollback, berhasil atau tidak.
- **Kolom kosong melewati validasi SQL** (sama seperti item). Aturan yang memeriksa dua kolom harus dipasang pada kolom yang
  nilainya pasti terisi saat aturan berlaku.
- **Nama bind dengan `$`.** Penerjemah bind kini menerima `$` di nama (`:APEX$ROW_STATUS`).

Belum (sesi 3): master-detail, wizard halaman Interactive Grid, proses halaman per baris grid, link kolom di grid.

## A2 sesi 3: master-detail dan builder (2026-12-11), done

| bagian | status | catatan |
| --- | --- | --- |
| Spec | done | `master: { region, column }` di region `interactive_grid`: grid master di halaman yang sama dengan tepat satu kolom key, kolom detail yang berisi key master; 9 aturan dicek saat impor (termasuk loop) |
| Engine | done | `src/engine/grid.ts`: pemuatan grid dibagi per tampilan halaman sehingga master dan detail memakai hasil yang sama. Pilihan baris master dari tautan `…__sel` disimpan di sesi, hanya bila baris itu tampil di master; selain itu baris pertama. Detail disaring dengan key itu, kolom penghubung tidak diedit, kembali ke halaman 1 saat master berganti. Simpan: grid master harus boleh dilihat (403), baris master harus ada (409), baris baru diisi key master, ubah/hapus baris master lain → 409 |
| Browser | done | `rpx.js`: sel tautan detail jadi satu tab stop di grid, `master` ikut dikirim saat simpan, detail dimuat ulang setelah master disimpan, konfirmasi perubahan belum disimpan berlaku untuk semua grid di halaman |
| Builder | done | Wizard Tambah halaman: jenis **Interactive Grid** dari tabel, opsional tabel detail yang punya foreign key ke primary key tabel itu. Page Designer: tombol **Kolom** pada grid menambah kolom tabel berikutnya; label dan bantuan untuk `master` |
| Database | done | tidak ada migrasi baru: `master` disimpan di `regions.attributes` |
| Contoh | done | emp halaman 7 **Departemen dan tim** (menu, untuk pengelola SDM): grid departemen → grid tim, hapus hanya untuk admin SDM, validasi nama departemen unik |

Verifikasi: `npm test` 333/333 (+25 baru; 3 tes lama menyesuaikan jumlah halaman contoh), typecheck bersih, contoh lolos
`app check` (7 halaman). E2e G-M1, G-M2, B4-H2 × 2 viewport dan screenshot `A2-master-detail`, `S07-grid` berjalan di CI.
Parity 73.3 → **75.0**, must-have **30/30** (Create Page wizard kini lengkap); fitur Master-detail IG kini *yes*. Fitur
Interactive Grid tetap *partial* (belum: proses PL/pgSQL khusus per baris). Sensus komponen tetap 85.2% (region IG tetap
dihitung parsial).

Lebih sulit dari perkiraan:
- **Pilihan master harus baris yang boleh dilihat.** Key dari URL hanya dipakai bila baris itu ada di halaman master yang
  sedang tampil (dengan pencarian dan urutannya), jadi detail tidak bisa dipakai untuk mengintip baris lain.
- **Token versi tidak cukup untuk detail.** Token versi sah untuk baris yang pernah dilihat, jadi simpan detail juga
  memeriksa bahwa baris itu milik baris master yang dikirim.
- **Dua kontrol dalam satu sel.** Tautan detail dan tombol Hapus di sel yang sama tidak bisa dicapai keyboard dengan satu
  tab stop per sel, jadi tautan detail punya sel sendiri.

## Checkpoint 4 (2026-12-11)

Region tambahan (A1, PR #29–#30) dan Interactive Grid (A2, PR #31–#33) selesai; must-have 30/30, parity 75.0, sensus
komponen 85.2%, `npm test` 333, e2e 168 (+2 sengaja dilewati). Migrasi terakhir `0010`. Dokumen: `docs/checkpoint-fase4.md`
(memperbarui dari checkpoint 3, alamat dan akun, checklist ±25 menit, yang belum ada, cara membuat tag `fase4-checkpoint`).
README dan panduan menunjuk ke checkpoint 4.

## Tindak lanjut checklist checkpoint 4 (2026-12-13), done

Checklist bagian A–C dicoba Iwan di laptop, semua sesuai. Bagian D (builder) dijalankan lewat browser bawaan Claude
desktop pada aplikasi uji **Uji Grid**: satu bug dan empat catatan tampilan, semuanya diperbaiki di PR #35.

| temuan | perbaikan |
| --- | --- |
| BUG-013 (S3): jenis Kartu + Query SQL tidak memunculkan kotak query | `rpx.js` membaca jenis yang memakai pilihan sumber dari markup (`data-source-choice`) |
| Grid master dari wizard berjudul nama halaman, jadi detail berbunyi "Departemen dan karyawan: Keuangan" | grid master diberi judul nama tabel bila ada grid detail ("Departemen: Keuangan") |
| Pilihan **Tabel detail** menawarkan tabel yang tidak merujuk tabel utama | setiap pilihan membawa `data-refs`; `rpx.js` hanya mengaktifkan tabel yang merujuk tabel utama dan mengosongkan pilihan yang tidak berlaku (server tetap memeriksa) |
| Kolom pilihan LOV (mis. Departemen) rata kanan walaupun isinya nama | rata kanan hanya untuk angka yang bukan pilihan LOV |
| Tombol **Kolom** saat semua kolom sudah ada membuka halaman error | pesan info di Page Designer, kembali ke region grid |

Verifikasi: `npm test` 333/333 (tes wizard grid diperluas), e2e 170/170 (+B4-H3 × 2 viewport), typecheck bersih. Screenshot
A2 dari sesi 2–3 (sebelumnya hanya dibuat di CI) ikut disimpan.

## Format isian, upload berkas, state grid per halaman (2026-12-14), done

| bagian | isi |
| --- | --- |
| Format isian | `format` kini juga berlaku untuk item `number` (number/integer), `date` (date), `datetime` (datetime). Server menormalkan `7.250.000`, `1.234,5`, `13-12-2026`, `13/12/2026 08:30` sebelum pemeriksaan dan penyimpanan; kotak isian menampilkan nilai tersimpan dalam bentuk id-ID. `rpx.js` merapikan angka saat pindah field dan menambah tanda pisah tanggal saat mengetik. Kolom grid `format: number|integer` membaca dan mengedit dengan cara yang sama |
| Upload berkas | item `file` (padanan File Browse + BLOB column): form menjadi multipart (`@fastify/multipart`, dibaca setelah cek sesi), berkas disimpan ke kolom `bytea` bersama nama dan MIME, batas ukuran per item (bawaan 2 MB, maks 20 MB) dan `accept`. Versi baris memakai `md5` berkas, jadi penggantian oleh orang lain terdeteksi. Unduh lewat `GET …/:page/file/:item` untuk baris yang sedang dibuka, selalu sebagai attachment |
| BUG-014 | kunci state grid/IR di sesi kini memuat nomor halaman |
| Contoh emp | halaman 2: gaji `format: integer`, tanggal masuk `format: date`, item **Foto** (kolom `foto`, `foto_nama`, `foto_mime` di `seed.sql`) |
| Builder | properti **Berkas: …** dan bantuan **Format** di Page Designer (dibangkitkan dari skema) |

Lebih sulit dari perkiraan: kolom `numeric(12,2)` mengembalikan `8500000.00`, sehingga simpan ulang form tanpa perubahan
sempat ditolak sebagai "bukan bilangan bulat". Item integer kini menampilkan tanpa `,00` dan menerima `.00` tersimpan.
Yang belum: wizard belum membuat item file untuk kolom `bytea`; menghapus berkas tanpa menggantinya; versi pada alamat
`rpx.js` (ditunda, tetap Ctrl+F5).

Verifikasi: `npm test` 363/363, e2e 174/174 (+F04-I4, F04-I5 × 2 viewport), typecheck bersih. Screenshot
`A2-format-foto-1440.png` dan `-390.png`.

## Toolbar developer dan debug (2026-12-15), done

| bagian | isi |
| --- | --- |
| Toolbar | `.r-devbar` (primitif desain) di bawah halaman runtime, bila cookie `rpx_dev_rt` (sesi developer, path `/r/<workspace>`, diberikan oleh setiap halaman builder) milik developer workspace aplikasi itu. Isi: Aplikasi, Ubah halaman N, Session, Debug nyala/mati, Lihat debug. Tidak tampil di dialog |
| Session | `GET …/:page/dev/session`: session state per halaman; kata sandi disembunyikan, kunci internal `__*` tidak tampil |
| Debug | `POST …/:page/dev/debug` mengubah `rpx.sessions.debug_level`. Selama nyala, setiap koneksi permintaan diberi `trace`: semua statement (kecuali begin/commit/savepoint dan statement engine) dicatat dengan jumlah parameter dan durasi; runtime menambah langkah halaman, region, validasi, proses, branch. Disimpan per permintaan di `rpx.debug_views` + `rpx.debug_messages` (migrasi `0011`), 500 terakhir per aplikasi |
| Builder | `/builder/apps/:alias/debug` (daftar, saring `?page=`), `/debug/:id` (rincian), hapus semua; tombol **Log debug** di beranda aplikasi |

Lebih sulit dari perkiraan: banyak query dijalankan langsung lewat `c.query` (IR, grid, form), sehingga mencatat di
`runSql` saja tidak cukup. Pencatatan dipindah ke koneksinya (`DebugLog.trace`), dipasang setelah `connect()` dan dilepas
sebelum `release()`. Desain sistem sudah punya `.r-devbar`; aturan baru sempat menimpanya.

Verifikasi: `npm test` 371/371, e2e 178/178 (+DT-H1, DT-N1 × 2 viewport), typecheck bersih. Screenshot
`DT-toolbar-1440/390.png` dan `DT-debug-1440/390.png`.

## Saved report di Interactive Report (2026-12-18), done

| bagian | isi |
| --- | --- |
| Tabel | `rpx.saved_reports` (migrasi `0012`, menggantikan `ir_saved_reports` yang belum terpakai): per aplikasi, nomor halaman, dan static ID region, sehingga laporan tetap ada setelah impor ulang (region dibuat ulang setiap impor). Jenis `primary`, `public`, `private`; nama unik per jenis tanpa membedakan huruf; satu default per pengguna |
| State laporan | `IrState` kini membawa `cols` (kolom yang tampil, urutan spec) dan `report` (laporan yang dibuka). Yang disimpan: pencarian, filter, urutan, kolom. Saat dibuka, isinya diperiksa lagi seperti state lain: filter/kolom yang sudah tidak ada dilewati |
| Titik awal | state sesi, lalu laporan pribadi default, lalu laporan utama, lalu `sort` dari spec. **Atur ulang** kembali ke laporan yang sedang dibuka |
| Kolom | panel **Kolom** (centang, GET seperti filter): kolom yang disembunyikan tidak tampil, tidak dicari, tidak diunduh. `rpx.js` kini mengirim nama yang berulang (kotak centang) |
| Laporan | panel **Laporan**: buka (pilihan Publik/Pribadi), simpan perubahan, Buka saat saya masuk, ganti nama, hapus (konfirmasi), simpan sebagai laporan baru. Perubahan lewat `POST …/:page/region/:sid/report` (CSRF, cek akses halaman/region dengan peran workspace), pengaturan yang disimpan selalu dari sesi, tidak dari form |
| Hak | spec `saved_reports: { private, public }` (bawaan pribadi ya, publik tidak; boleh `{ authorization }`). Laporan utama hanya developer workspace (cookie toolbar developer). Publik diubah/dihapus pembuatnya atau developer |
| Contoh emp | halaman 1 `daftar`: laporan publik untuk `pengelola_sdm` |
| Builder | properti **Laporan tersimpan (IR)** di Page Designer, label dan bantuan |

Lebih sulit dari perkiraan: tombol simpan/hapus berada di luar region (form tidak boleh bersarang) dan tidak ikut
diganti saat laporan dimuat ulang lewat `fetch`, sehingga id laporan sempat tertinggal milik laporan sebelumnya. Id kini
berupa input tersembunyi di dalam region (atribut `form=`), formnya hanya cangkang. Region dibuat ulang setiap impor,
jadi kunci laporan bukan id region melainkan nomor halaman + static ID, dan impor membersihkan laporan region yang hilang.
Yang belum: saved report di Interactive Grid, lebar dan urutan kolom, ekspor laporan publik ke spec, pengguna memilih
laporan publik sebagai default-nya.

Verifikasi: `npm test` 378/378 (+7 di `test/saved-report.test.ts`), typecheck bersih, `rpx app check` contoh emp ok.
E2E baru `e2e/saved-report.spec.ts` (SR-H1, SR-N1 × 2 viewport) dijalankan di CI (lingkungan sesi tidak bisa mengunduh
browser); screenshot `IR-saved-1440/390.png` dan `IR-saved-panel-1440/390.png` dari artefak CI.

## Sisa Interactive Grid: proses per baris, kolom link; hapus berkas, item file dari wizard (2026-12-19), done

| bagian | isi |
| --- | --- |
| Proses per baris | proses `plpgsql` yang `region`-nya grid (padanan *Editable Region*) tidak ikut submit halaman; berjalan di `saveGrid` sesudah semua sel dan validasi lolos, sekali per baris C/U/D, dalam savepoint baris itu. Bind: kolom baris (C: nilai sesudah insert lewat `returning`, jadi key identity ada; U: tersimpan + perubahan; D: sebelum dihapus) dan `:APEX$ROW_STATUS`. `condition` dinilai per baris. Error = pesan di baris (`error_msg (detail)` bila ada), semua dibatalkan; `success_msg` ikut di pesan simpan (`message` di jawaban JSON) |
| `ig_dml` | jenis proses di skema spec (sudah ada di constraint DB sejak `0001`, jadi tanpa migrasi). Tanpa kode: insert/update/delete bawaan pada posisinya di urutan proses; dengan kode: kode yang menyimpan baris. Bila spec tidak menyebutnya, DML bawaan berjalan pertama (grid lama tidak berubah). Satu per grid |
| Kolom link | `link` pada kolom grid (dulu ditolak): sel tampil sebagai `.r-cell-link` dengan `#KOLOM#` dari baris, kolom tidak diedit dan ditolak bila dikirim. Tujuan modal: `data-dialog` + `data-grid-dialog` (listener capture meminta konfirmasi bila grid kotor, karena dialog yang disimpan me-refresh halaman); tujuan biasa: `data-grid-nav`. Halaman yang tidak boleh dibuka: teks biasa. Tab stop sel ikut pola roving tabindex |
| Hapus berkas | item file tidak wajib dengan berkas tersimpan mendapat kotak `__hapus_<ITEM>`; `acceptPage` mencatatnya di `ctx.fileRemovals`, `form_dml` mengosongkan kolom isi, nama, dan MIME. Berkas baru yang dipilih bersamaan menang; submit gagal mengembalikan nilai sesi |
| Wizard | introspeksi memberi `bytea` jenis `binary`: form mendapat item `file` (wajib bila NOT NULL tanpa default), kolom `<kolom>_nama/_name/_filename/_nama_file` dan `<kolom>_mime/_mimetype/_mime_type/_content_type/_tipe/_type` menjadi `filename_column`/`mime_column` dan bukan isian sendiri; report dan grid tetap tanpa kolom bytea. Tabel dengan bytea wajib kini dapat form (dulu report saja) |
| Contoh emp | halaman 6: `EMPNO` link ke form (dialog), proses `catat_riwayat` ke tabel baru `riwayat_karyawan` (`seed.sql`), region classic report **Riwayat perubahan** |
| Builder | bantuan properti `region`, `code`, `link` di Page Designer menjelaskan proses per baris dan kolom link |

Lebih sulit dari perkiraan: DML bawaan dulu satu blok per baris tanpa `returning`, sehingga proses sesudahnya tidak
melihat key baru; kini insert/update mengembalikan baris tersimpan. Klik link dialog dan pembuka dialog sama-sama
listener `document`, sehingga konfirmasi grid kotor harus di fase capture dan menghentikan propagasi.
Yang belum: saved report di grid, kolom link tanpa kolom tabel, proses per baris yang menulis balik nilai ke sel.

Verifikasi: `npm test` 395/395 (+`test/grid-process.test.ts`, hapus berkas di `file-upload.test.ts`, item file di
`b3.test.ts`), typecheck bersih, `rpx app check` contoh emp ok. E2E baru G-P1, G-L1 (`grid.spec.ts`) dan F04-I5
diperluas (hapus foto) × 2 viewport, dijalankan di CI (lingkungan sesi tidak bisa mengunduh browser); screenshot
`A2-riwayat-1440/390.png` dan `A2-link-1440/390.png` dari artefak CI. Parity 81.2 (dari 80.5): Interactive Grid
editable *partial* → *yes*.

## Checkpoint 5 (2026-12-20), done

Dokumen `docs/checkpoint-fase5.md`: ringkasan PR #35–#39, langkah memperbarui dari checkpoint 4 sekali jalan (migrasi
`0011` + `0012`, `demo setup`), checklist A–E (format dan berkas, toolbar dan debug, laporan tersimpan, Interactive Grid,
builder), daftar "Yang belum ada", dan rencana Paket B. Angka: feature parity 81.2, must-have 30/30, sensus komponen
85.2% (tetap; *file browse* kini ditandai didukung di `tools/apex_census.py`), `npm test` 395, e2e 186 (+2 sengaja
dilewati). Migrasi terakhir `0012`. README menunjuk ke checkpoint 5.

## Wizard: format angka untuk kolom numeric (2026-12-21), done

Dari checklist checkpoint 5 bagian E (dicoba lewat browser bawaan pada **Uji Grid**): form dari wizard membuat item gaji
`numeric` tanpa format, sehingga harus diisi manual di Page Designer. Kini kolom `numeric`/`float`/`money` di form
mendapat `format: number`. Kolom `int` sengaja tetap polos (tahun atau kode tidak boleh tampil `2.026`). Report dan grid
sudah memakai format sejak sebelumnya. Verifikasi: `npm test` 395/395 (asersi baru di `b3.test.ts`), e2e B3/B4 10/10,
typecheck bersih.

## Catatan bagian E: kolom berkas di report/grid, pilihan region di Page Designer (2026-12-21), done

Dua catatan lain dari checklist checkpoint 5 bagian E. (1) Report dan grid dari wizard menampilkan `foto_nama` dan
`foto_mime`, padahal kolom itu diisi upload dan tidak tampil di form; kini `fileCompanions` mengeluarkannya dari report
dan grid (grid tetap memuatnya bila kolom itu wajib tanpa default). (2) Properti **Region** pada proses dan validasi serta
**Grid master** di Page Designer adalah kotak teks; kini daftar pilihan dari region halaman (proses: form dan grid;
validasi dan master: grid; grid tidak bisa memilih dirinya). Nilai yang sudah tidak ada tetap tampil sebagai pilihan
bertanda, supaya simpan tidak menghapusnya diam-diam. Verifikasi: `npm test` 396/396 (asersi baru di `b3.test.ts`, tes
baru di `b5.test.ts`), e2e B3/B4/B5/grid 38/38, typecheck bersih.

## Paket B sesi 1: control break dan agregat di Interactive Report (2026-12-22), done

| bagian | isi |
| --- | --- |
| State | `IrState` mendapat `breaks` (kolom, maks 2) dan `aggs` (`{ col, fn }`, maks 6). Ikut disimpan di laporan tersimpan (`toSettings` memeriksa ulang isinya). Kolom yang sudah tidak ada atau tipe yang tidak cocok dilewati saat dipakai (`grouping`) |
| Query | `buildQuery` dipecah: `filtered` (query developer + cari + filter) lalu order: kolom kelompok dulu (`asc nulls last`), baru urutan pilihan pengguna. `aggregateQuery` menghitung agregat dari semua baris yang lolos filter: total (satu baris) atau per kelompok untuk kelompok yang berakhir di halaman (`is not distinct from` per kunci, aman untuk nilai kosong) |
| Tampilan | satu `tbody` per kelompok dengan `th scope="rowgroup"` (judul "Departemen: Keuangan · Status: Aktif"); kolom kelompok keluar dari tabel; baris `.r-table__agg` (Subtotal) sesudah baris terakhir kelompok, Total di `tfoot` pada halaman terakhir. Baris ekstra (`size + 1`) dipakai untuk tahu apakah kelompok berlanjut |
| Panel | **Kelompok & total** di toolbar IR: **Kelompokkan per** + **Kelompokkan**; **Fungsi** + **Hitung dari** + **Hitung**. Chip per kelompok dan agregat dengan tombol hapus. Parameter URL `brk`/`rb`, `ag`+`af`/`ra` |
| Fungsi | Jumlah, Rata-rata (angka), Minimum/Maksimum (angka, tanggal), Banyaknya (semua). Format mengikuti kolom; rata-rata dua desimal; banyaknya bilangan bulat |

Lebih sulit dari perkiraan: judul kelompok semula satu baris `th scope="colgroup"`, sehingga pembaca layar (dan
Playwright) menganggapnya judul kolom; kini satu `tbody` per kelompok dengan `scope="rowgroup"`. Tiga pilihan berlabel
"Kolom" di satu halaman membuat label tidak unik; label di panel baru dibedakan. Tes e2e yang mengandaikan jumlah
halaman tetap diganti menelusuri sampai halaman terakhir (tes lain menambah baris di database e2e).
Yang belum: highlight baris/sel, tampilan chart dan group by (sesi berikutnya); agregat di Interactive Grid; subtotal
di unduhan.

Verifikasi: `npm test` 400/400 (+`test/ir-break.test.ts`), e2e 190/190 (2 sengaja dilewati; +IR-B1, IR-B2 × 2
viewport), typecheck bersih. Screenshot `IR-break-1440/390.png`. Parity 81.8 (dari 81.2).

## Paket B sesi 2: sorot dan ringkasan di Interactive Report (2026-12-22), done

| bagian | isi |
| --- | --- |
| Sorot | `IrState.highlights` (`{ col, op, val, color, scope }`, maks 6). Syarat memakai operator filter (`condSql`, dipisah dari `filtered`); `buildQuery(..., { highlights: true })` menambah kolom boolean `rpx_h<i>` hanya untuk layar (unduhan tetap kolom developer). Baris `tr.r-hl--<warna>` dengan garis tepi, sel `td.r-hl--<warna>` dengan garis bawah; teks *Disorot: …* untuk pembaca layar; sorotan pertama yang menang. Warna = token `*-subtle` status (kuning/hijau/merah/biru) |
| Ringkasan | `IrState.summary` (`{ by, fn, of, as }`). `summaryQuery`: satu kolom pengelompok, satu ukuran (count rows, atau AGGS atas kolom), maks 50 kelompok; tabel urut kelompok, grafik urut nilai. Grafik memakai `chartFigure` dari region chart (dipisah dari `renderChart`): batang atau lingkaran SVG tanpa skrip, dengan tabel alternatif. Grafik hanya untuk ukuran angka |
| Panel | **Sorot** (Kondisi pada, Syarat, Bandingkan dengan, Warna, Warnai) dan **Ringkasan** (Ringkas per, Ukuran, Yang dihitung, Tampilkan sebagai). Label unik terhadap panel Filter. Chip untuk setiap sorotan (dengan contoh warna) dan ringkasan. Parameter `hc/ho/hv/hk/hs`, `rh`; `sb/sf/so/sa`, `rs` |
| Filter | `checkCondition` dipakai filter dan sorotan; angka boleh diketik `10.000.000` (`numberFromId` dari form); chip memakai `conditionText` (angka dan tanggal seperti dibaca) |
| Laporan | `ReportSettings` membawa `highlights` dan `summary`, diperiksa ulang saat dibaca |

Lebih sulit dari perkiraan: form panel ringkasan semula ber-id `ir-<region>-s`, sama dengan form simpan laporan, sehingga
tombol **Tampilkan** mengirim form simpan laporan ("Isi nama laporan…"). Semua form panel IR kini ber-id unik
(`-brk`, `-agg`, `-hl`, `-sum`). Tes e2e dibuat tidak bergantung pada data yang diubah tes lain (urut gaji menurun;
jumlah kelompok minimal).
Yang belum: pivot, beberapa ukuran sekaligus di ringkasan, sorot di Interactive Grid.

Verifikasi: `npm test` 404/404 (+`test/ir-highlight.test.ts`), e2e 194/194 (2 sengaja dilewati; +IR-H1, IR-H2 × 2
viewport), typecheck bersih. Screenshot `IR-highlight-1440/390.png`, `IR-summary-1440/390.png`. Parity 82.9 (dari 81.8).

## Paket B sesi 3: faceted search (2026-12-22), done

| bagian | isi |
| --- | --- |
| Spec | region `faceted_search` dengan `filtered_region` dan `facets` (`checkbox`, `radio`, `range`, `search`); nama facet seperti item (`P<halaman>_...`, satu namespace dengan item); pemeriksaan impor untuk region yang disaring, kolom, rentang, LOV; ekspor bolak-balik. Tidak ada migrasi: `faceted_search` sudah ada di constraint `regions_type_chk` sejak `0009` |
| Query | `facet-sql.ts`: setiap facet menjadi kondisi yang memakai bind bernama facet (`:P8_DEPARTEMEN is null or …`), sehingga query region yang disaring dibungkus **sekali saat aplikasi dimuat** (model) dan semua jalur region itu (tampil, cari, urut, agregat, unduhan) ikut tersaring tanpa diubah. Nilai pengguna tidak pernah menjadi teks SQL |
| Nilai | session state dengan nama facet: checkbox `A:B`, radio `A`, rentang `dari\|sampai` (pilihan tetap, sampai tidak termasuk) atau `dari\|sampai\|i` (isian, termasuk), search teks. `clear_cache` halaman ikut mengosongkannya |
| Tampilan | `facets.ts`: GET `<region>__go` + `<region>__<FACET>`, diterapkan sebelum region digambar lalu redirect ke URL bersih (seperti perintah IR); jumlah baris per nilai dihitung dengan semua facet lain; nilai tanpa baris disembunyikan kecuali yang dipilih; "Tampilkan N lainnya"; Hapus per facet dan Hapus semua; pesan untuk isian salah; IR yang disaring kembali ke halaman 1 |
| Browser | `rpx.js`: memilih nilai langsung mengirim form; facet dan region yang disaring diganti tanpa memuat ulang halaman; fokus kembali ke kotak yang sama (menurut nilai); jumlah hasil diumumkan; pilihan rentang tetap mengosongkan isian dari-sampai |
| Builder | Page Designer: **Region yang disaring** dipilih dari daftar region SQL di halaman; **Facet** sebagai YAML dengan contoh |
| Contoh emp | halaman 8 **Cari karyawan** (menu baru): facet cari, departemen, status, gaji, tanggal masuk di kiri; interactive report di kanan |

Lebih sulit dari perkiraan: jumlah per nilai harus mengabaikan nilai facetnya sendiri (supaya pengguna bisa menambah
departemen lain), sehingga setiap facet punya query hitung sendiri dari query asli dengan facet lain. Tautan **Hapus**
per facet semula diletakkan absolut di fieldset dan menutupi angka baris pertama; dipindah ke bawah daftar.
Yang belum: facet select list, switch, star rating; grafik kecil di facet; chip facet di region yang disaring; facet
dengan pilihan "tampilkan semua nilai termasuk yang nol".

Verifikasi: `npm test` 414/414 (+`test/facet.test.ts`, Page Designer di `b5.test.ts`), e2e 198/198 (2 sengaja dilewati;
+FS-H1, FS-N1 × 2 viewport), typecheck bersih. Screenshot `FS-facets-1440/390.png`. Parity 84.2 (dari 82.9).

## Paket B runtime sesi 1: activity log (2026-12-22), done

| bagian | isi |
| --- | --- |
| Tabel | `rpx.activity_log` (migrasi `0013`): aplikasi, waktu, halaman, jenis (`show`, `accept`, `da`, `grid`, `download`), request, pengguna, sidik sesi (sha256 16 karakter), status, durasi, keterangan. Tabel lama dari `0001` (bentuk lain, tidak pernah diisi) diganti bila kosong |
| Pencatatan | `debugged` di `server.ts` menjadi `tracked`: setiap permintaan halaman, dynamic action, dan simpan grid diukur dan dicatat, juga bila gagal; unduhan CSV/Excel dicatat di rutenya. Kegagalan mencatat tidak pernah menggagalkan permintaan. Perintah laporan/facet bertanda `perintah laporan`. Kesalahan tak terduga mendapat kode referensi di tempat terjadinya (`refOf`), dipakai juga oleh halaman error |
| Retensi | `RPX_ACTIVITY_DAYS` (bawaan 30, `0` = tidak dicatat); `purgeSessions` juga menghapus catatan lama per 5000 baris; `rpx session purge` melaporkannya |
| Builder | `/builder/apps/:alias/activity` dan tombol **Aktivitas** di beranda aplikasi: saringan (periode, halaman, pengguna, gagal), empat angka ringkasan (termasuk persentil 95 durasi), per halaman, per pengguna, permintaan terbaru 50 per halaman |

Lebih sulit dari perkiraan: `0001` sudah membuat `rpx.activity_log` dengan kolom `ts`, sehingga `create table if not
exists` diam-diam melewati tabel baru. Yang belum: login/logout dan login gagal di log; grafik permintaan per waktu;
unduhan log.

Verifikasi: `npm test` 419/419 (+`test/activity.test.ts`), e2e 200/200 (2 sengaja dilewati; +ACT-H1 × 2 viewport),
typecheck bersih. Screenshot `ACT-activity-1440/390.png`. Parity 85.6 (dari 84.2).


## Paket B runtime sesi 2: collections (2026-12-22), done

| bagian | isi |
| --- | --- |
| Tabel | `rpx.collections` (kepala, per sesi dan nama) dan `rpx.collection_members` (`seq_id`, `data jsonb`) di migrasi `0014`; hilang bersama sesi (`on delete cascade`). Tabel `rpx.collections` lama dari `0001` (bentuk lain, tidak pernah diisi) diganti bila kosong |
| API | `rpx_rt.collection_create`, `_create_or_truncate`, `_create_from_query`, `_exists`, `_count`, `_add` (jsonb), `_add_member` (gaya APEX, `c001`..`c050`), `_get`, `_update`, `_set` (satu atribut), `_delete_member`, `_truncate`, `_delete`; view `rpx_rt.collections`. Nama tanpa beda huruf besar/kecil. Pesan kesalahan berbahasa Indonesia dengan petunjuk |
| Keamanan | fungsi yang menyentuh `rpx.*` berjalan sebagai pemiliknya (`security definer`, `search_path` tetap, tanpa SQL dinamis) dan hanya melihat sesi permintaan ini; `collection_create_from_query` menjalankan query sebagai role workspace (`security invoker`). Role workspace tidak bisa membaca tabelnya langsung. Batas: 100 collection per sesi, 10.000 anggota, 64 KB per anggota; baris kepala dikunci saat menambah anggota (dua tab tidak mendapat `seq_id` sama) |
| Toolbar developer | **Session** menampilkan collection sesi itu: nama, jumlah anggota, 20 anggota pertama |
| Contoh emp | halaman 9 **Usulan gaji** (menu baru, grup SDM): tambah/ganti/hapus usulan di collection `USULAN_GAJI`, report dari `rpx_rt.collections`, jumlah dan total tambahan biaya dari computation, **Ajukan semua** ke tabel baru `usulan_gaji` (`seed.sql`) |
| BUG-016 | `rpx_rt.set_item(…, null)` mengosongkan semua item blok itu (`jsonb_set` strict); diperbaiki di `0014` |

Lebih sulit dari perkiraan: saat merancang batas akses fungsi collection, ternyata kode PL/pgSQL developer bisa
`reset role` dan keluar dari role workspace (**BUG-015, S1, terbuka**). Tidak disebabkan oleh collections, tetapi
membuat batas "hanya sesi sendiri" di collections bergantung pada role workspace yang belum bisa dipaksakan. Perbaikannya
(koneksi terpisah yang login sebagai role workspace) diusulkan sebagai PR tersendiri.
Yang belum: pindah/urut ulang anggota (`MOVE_MEMBER_*`, `RESEQUENCE`, `SORT_MEMBERS`), anggota berisi berkas.

Verifikasi: `npm test` 427/427 (+`test/collections.test.ts`, 8), e2e 202/202 (2 sengaja dilewati; +COL-H1 × 2 viewport), typecheck bersih.
Screenshot `COL-usulan-1440/390.png`. Parity 87.0 (dari 85.6).

## BUG-015: kode developer login sebagai role workspace (2026-12-22), done

| bagian | isi |
| --- | --- |
| Masalah | kode developer berjalan di koneksi engine dengan `set local role ws_*`. PL/pgSQL bisa `reset role`, dan query SQL biasa bisa `select set_config('role', 'none', true)`; keduanya lalu berjalan sebagai user login server (`postgres` di laptop dan Docker) |
| Koneksi | `connectUserCode(pool, role)` di `db.ts`: satu pool kecil per role workspace (`RPX_WS_POOL_MAX`, bawaan 5) yang login sebagai role itu. Semua tempat yang menjalankan kode developer (tampil halaman, kirim, dynamic action, simpan grid, field/LOV, unduhan, laporan tersimpan, berkas, `describeSql` di wizard) memakai koneksi ini. `enterUserCode` tetap mengatur search path, timeout, dan konteks |
| Kata sandi | acak, disimpan di `rpx.workspaces.db_password` (kode developer tidak bisa membaca `rpx.*`); role diberi `LOGIN` + sidik SCRAM yang dihitung di Node, jadi teks kata sandi tidak pernah sampai ke log PostgreSQL. Migrasi `0015` mengisi workspace lama; `ws create` workspace baru; `rpx ws login <nama>` untuk memperbarui. Engine superuser memperbarui sendiri bila kosong atau tidak cocok; pool yang gagal autentikasi dibuka ulang |
| Socket | engine yang tersambung lewat Unix socket (autentikasi peer) membuat koneksi role lewat `127.0.0.1` (`RPX_WS_HOST`) |
| Darurat | `RPX_WS_LOGIN=off` kembali ke `SET ROLE` di koneksi engine, dengan peringatan saat server mulai |

Lebih sulit dari perkiraan: lubangnya tidak hanya di PL/pgSQL; `set_config('role', …)` bisa dipanggil dari SELECT biasa,
jadi memblokir kata kunci di kode tidak cukup. Satu-satunya batas yang tidak bisa dibatalkan dari dalam koneksi adalah
user login koneksi itu sendiri. Di lingkungan sesi, PostgreSQL menerima semua koneksi lokal tanpa kata sandi (`trust`),
jadi tes pembaruan kata sandi hanya memeriksa penolakan bila server memang memeriksa kata sandi (CI: `scram-sha-256`).

Verifikasi: `npm test` 432/432 (+`test/workspace-login.test.ts`, 5; `test/deploy.test.ts` engine sebagai `rpx_engine`
tetap lulus), e2e 202/202 (2 sengaja dilewati), typecheck bersih. Tidak ada perubahan tampilan.

## Paket B runtime sesi 3: penanganan error per aplikasi, versi alamat aset (2026-12-23), done

| bagian | isi |
| --- | --- |
| Spec | `error_handling:` di tingkat aplikasi: `constraints` (nama constraint → pesan), `function` (badan fungsi PL/pgSQL yang mengembalikan pesan atau null), `hide_database_messages`. Disimpan di `rpx.applications.error_handling` (migrasi `0016`); ekspor bolak-balik; Properti aplikasi menampilkannya sebagai YAML dengan bantuan |
| Engine | `errors.ts` `userMessage()`: constraint → fungsi → bawaan/kode referensi. Fungsi menerima kesalahan lewat `rpx_rt.error()` (jsonb: code, message, detail, hint, constraint, table, column, schema, component, page, request) dan berjalan di savepoint yang selalu dibatalkan (batas 3 detik). Dipakai di proses halaman (setelah rollback, transaksi tersendiri), simpan grid dan proses per baris (di savepoint baris), dan dynamic action *execute server code* |
| Tampilan | pesan tertangani: judul **Data belum tersimpan.** (atau `error_msg` proses), isi pesan dari spec. `hide_database_messages`: kode referensi 8 karakter, pesan asli ke log server dan log debug; `raise exception` (P0001) tetap tampil |
| Contoh emp | `departemen_nama_key`, `karyawan_gaji_check`, dan fungsi untuk semua foreign key (23503), mis. menghapus departemen yang masih punya karyawan di grid halaman 7 |
| Aset | `rpx.js` dan CSS dirujuk dengan `?v=<hash isi>` (dihitung saat server mulai) dan disajikan `immutable`; tanpa versi tetap 1 jam. Setelah memperbarui, browser mengambil berkas baru sendiri: Ctrl+F5 tidak perlu lagi |

Lebih sulit dari perkiraan: proses halaman gagal di tengah transaksi, sehingga transaksi itu tidak bisa dipakai lagi untuk
menjalankan fungsi penanganan error; fungsi dijalankan sesudah rollback dalam transaksi baru yang juga dibatalkan.
Pengaturan `set_config` di dalam savepoint ikut kembali saat savepoint dibatalkan, jadi `rpx.error` dan batas waktu 3
detik tidak bocor ke kode berikutnya. Yang belum: penanganan error untuk kesalahan saat region dimuat (laporan gagal dimuat).

Verifikasi: `npm test` 439/439 (+`test/error-handling.test.ts` 6, `test/assets.test.ts` 1; asersi pesan constraint di
`test/grid.test.ts` kini pesan dari spec), e2e 202/202 (2 sengaja dilewati), typecheck bersih. Parity 87.7 (dari 87.0).

## Paket B tampilan sesi 1: kartu dan content row lengkap (2026-12-23), done

| bagian | isi |
| --- | --- |
| Spec | `display.image` (`column`, `key`, `mime_column`, `alt`, `position`, `fit`), `display.actions` (maks 3: `label`, `link`, `icon`, `style`, `authorization`), `display.search` (kolom yang dicari). Pemeriksaan impor: gambar dan aksi hanya untuk kartu dan content row, `position` hanya kartu, kolom cari ganda, tujuan dan otorisasi aksi. Ekspor bolak-balik. Tanpa migrasi (atribut region jsonb) |
| Gambar | `GET …/:page/region/:sid/image?k=&s=`: kunci ditandatangani per sesi (`img|halaman|region|kunci`); query region dijalankan lagi sebagai role workspace untuk baris dengan kunci itu, setelah cek akses halaman dan region. Tipe dari isi berkas (PNG, JPEG, GIF, WebP, AVIF; tipe tersimpan harus cocok; SVG ditolak). `Cache-Control: private, max-age=300` |
| Tampilan | kartu: gambar atas (16:9) atau samping, bingkai kosong berikon bila tanpa gambar; content row: gambar 64 px, tanpa gambar kembali ke avatar. Tombol aksi dalam `role="group"` bernama "Aksi <judul>", di atas link judul yang menutupi kartu. Ikon baru `image` (lucide) |
| Cari | `<region>__q` / `<region>__reset` disimpan di session state per halaman dan region, lalu alamat bersih (seperti perintah IR). Kolom dicocokkan tanpa membedakan huruf, `ilike` dengan `%`/`_` di-escape. Status hasil diumumkan; kosong: "Tidak ada yang cocok" |
| Contoh emp | halaman 10 **Direktori** (menu baru): kartu 4 per baris dengan foto, cari, tombol Ubah dan Usulkan gaji. Halaman 5: content row *Karyawan terbaru* dengan foto, cari, dan tombol Mutasi. `seed.sql`: foto contoh (gambar abstrak buatan sendiri) untuk tiga karyawan, hanya bila belum berfoto |
| Builder | label dan bantuan Page Designer untuk ketiga isian (YAML) |

Lebih sulit dari perkiraan: nilai `bytea` dibaca `toText` sebagai `null`, jadi ada-tidaknya gambar dibaca dari nilai
mentah baris. Nama kolom yang dicari dan kolom gambar harus diketahui persis seperti dikembalikan PostgreSQL, jadi query
dijalankan sekali dengan `limit 0` untuk membaca nama kolomnya. Halaman baru nomor 10 menggeser nomor halaman yang dibuat
wizard di tes (kini 11 dan 12). Yang belum: gambar dari URL luar (CSP `img-src 'self'`), pilihan baris (checkbox) di
content row.

Verifikasi: `npm test` 446/446 (+`test/cards.test.ts` 7), e2e 204/204 (2 sengaja dilewati; +CARD-H1 × 2 viewport),
typecheck bersih. Screenshot `CARD-direktori-1440/390.png`. Parity 88.4 (dari 87.7).

## Paket B tampilan sesi 2: terjemahan ID/EN (2026-12-23), done

| bagian | isi |
| --- | --- |
| Spec | `languages` (`primary`, `available`), `translations.<bahasa>` (teks asli → terjemahan; kosong = belum), `text_messages.<NAMA>.<bahasa>`. Pemeriksaan: bahasa utama ada di `available`, tidak ada terjemahan untuk bahasa utama atau bahasa yang tidak ditawarkan, setiap pesan punya teks bahasa utama. Disimpan di `rpx.applications.i18n` (migrasi `0017`); ekspor bolak-balik |
| Engine | `i18n.ts`: satu salinan aplikasi per bahasa (`localize`, cache per versi spec dan bahasa) dengan semua teks yang dibaca pengguna diterjemahkan, lalu `&APP_TEXT$NAMA.` diganti pesan; bagian engine lain tidak berubah. Teks: nama aplikasi/halaman, judul, region statis (HTML), label, bantuan, placeholder, pilihan kosong, LOV statis, tombol, konfirmasi, kolom, kartu (`display`, aksi, alt), entri list, facet, menu, pesan validasi/proses/otorisasi/constraint, pesan dynamic action. SQL, kode, nama, nilai tidak disentuh |
| Bahasa | cookie `rpx_lang` per aplikasi (pilihan pengguna) → `Accept-Language` (urut q, cocok bahasa dasar) → bahasa utama. `GET …/language?l=&return=` menyimpan pilihan dan kembali (alamat di luar aplikasi → beranda). Pilihan ID · EN di header dan halaman login; `<html lang>` mengikuti bahasa |
| Kode | `:APP_LANG`, `rpx_rt.lang()`, `rpx_rt.msg('NAMA', nilai…)` (security definer, aplikasi dari sesi, `%0..%9`, cadangan bahasa utama lalu nama) |
| Builder | halaman **Terjemahan** (beranda aplikasi): pilih bahasa, progres (`<progress>`), hanya yang belum, 50 teks per halaman, simpan menulis `translations` lewat impor (versi dicek, isian tetap bila bentrok). Bahasa dan pesan teks di Properti aplikasi. Ikon `languages` (lucide) |
| CLI | `rpx app texts <alias> --ws --lang [--all] [--out]`: blok `translations:` berisi teks yang belum diterjemahkan |
| Contoh emp | `languages: [id, en]`, terjemahan Inggris untuk 139 teks, 4 pesan teks dipakai di dynamic content, region statis halaman 3, dan fungsi penanganan error |
| Tes e2e | locale browser tes kini `id-ID` (pengguna aplikasi); `I18N-H2` sengaja memakai `en-US` |

Lebih sulit dari perkiraan: menerjemahkan di setiap tempat render akan menyentuh puluhan berkas, jadi terjemahan
diterapkan sekali pada salinan definisi aplikasi (`structuredClone` menjaga objek yang dipakai bersama, mis. item di region
dan di `itemsByName`). Browser Playwright mengirim `en-US`, sehingga setelah contoh emp menawarkan bahasa Inggris semua tes
e2e akan berbahasa Inggris; locale tes ditetapkan `id-ID`. Gaya sebaris dilarang CSP, jadi progres memakai `<progress>`.
Yang belum: teks bawaan engine (tombol dan pesan pandawapex sendiri) dalam bahasa Inggris, format angka/tanggal per bahasa.

Verifikasi: `npm test` 460/460 (+`test/i18n.test.ts` 14), e2e 210/210 (2 sengaja dilewati; +I18N-H1, I18N-H2, I18N-B1 × 2
viewport), typecheck bersih. Screenshot `I18N-en-1440/390.png`, `I18N-builder-1440/390.png`. Parity 89.0 (dari 88.4).

## Paket B tampilan sesi 3: teks bawaan pandawapex dalam bahasa Inggris (2026-12-23), done

| bagian | isi |
| --- | --- |
| Cara kerja | `src/engine/ui-text.ts`: setiap teks bawaan ditulis dalam bahasa Indonesia di dalam `T('...')`, dan teks itu sekaligus kunci terjemahannya. Nilai diisi dengan `%0`, `%1`. Bahasa per permintaan disimpan di `AsyncLocalStorage` (hook `onRequest`), diisi `resolveApp` begitu aplikasi dan bahasa pengguna diketahui; di luar permintaan aplikasi (builder, CLI, tes) hasilnya bahasa Indonesia. Kata yang sama dengan dua padanan Inggris memakai konteks setelah `\|\|` yang tidak pernah tampil (`Kolom\|\|filter`); bentuk tunggal juga begitu (`%0 baris disimpan (%1).\|\|1`) |
| Katalog | `src/engine/ui-text-en.ts`, ±370 teks: header (Keluar), login, halaman error, Interactive Report (toolbar, panel, chip, operator, agregat, warna, ringkasan, laporan tersimpan), grid, kartu/list, facet, item (placeholder tanggal `DD-MM-YYYY`, popup LOV, berkas), pesan validasi bawaan, pesan error engine, grafik |
| Browser | `rpx.js` memakai `T` yang sama; server membaca kunci `T('...')` di `rpx.js` sekali saat mulai, lalu menaruh terjemahannya di halaman sebagai `<script type="application/json" id="rpx-ui">` (tidak dijalankan, aman untuk CSP) hanya bila halaman tidak berbahasa Indonesia |
| Penggantian per aplikasi | `translations.en: { "Atur ulang": "Clear" }` mengganti teks bawaan untuk aplikasi itu |
| Tetap Indonesia | toolbar developer, session state, log debug, Aktivitas, data dari tabel |
| Lain-lain | label tombol SSO bawaan kini mengikuti bahasa; filter boolean menerima `yes`/`no` |

Lebih sulit dari perkiraan: teks tersebar di 15 berkas engine dan `rpx.js`. Teks yang dibuat sekali saat modul dimuat
(label operator, agregat, warna, bentuk ringkasan, pesan login) harus menjadi *getter* agar dibaca dalam bahasa
permintaan. Tes katalog memeriksa setiap `T('...')` (juga kedua sisi `T(x ? 'a' : 'b')`) punya bahasa Inggris dengan
`%n` yang sama, jadi teks baru yang lupa diterjemahkan langsung ketahuan.

Verifikasi: `npm test` 470/470 (+`test/ui-text.test.ts` 10), e2e 212/212 (2 sengaja dilewati; +I18N-H3 × 2 viewport),
typecheck bersih. Screenshot `I18N-en-1440/390.png` diperbarui. Parity 89.7 (dari 89.0).

## Paket B tampilan sesi 4: theme per aplikasi (2026-12-23), done

| bagian | isi |
| --- | --- |
| Spec | `theme:` (`accent`, `accent_dark`, `mode` light/dark/auto, `density`, `radius`, `navigation`, `logo` {image data URI, alt}); disimpan di `rpx.applications.theme` (migrasi `0018`); ekspor bolak-balik. Pemeriksaan impor: warna utama terbaca 4,5:1 di atas putih, di atas tint-nya, dan sebagai latar teks tombol (mode gelap: di atas latar gelap); bila tidak, pesan menyebut kontrasnya dan warna terdekat yang lolos. Logo dikenali dari isinya (PNG/JPEG/WebP, tipe harus cocok, ≤ 64 KB), SVG ditolak |
| Engine | `theme.ts`: hitung kontras WCAG, campuran warna, turunan warna utama (hover, tint, teks tombol), palet gelap lengkap untuk semua token, kepadatan rapat, sudut, navigasi terang. Satu stylesheet per aplikasi `GET /r/<ws>/<app>/theme.css?v=<versi>` (immutable bila versinya cocok), ditautkan semua halaman aplikasi, dialog, login, dan error lewat konteks permintaan (seperti bahasa). Mode `auto` memakai `@media (prefers-color-scheme: dark)`; `color-scheme` diatur agar kontrol bawaan browser ikut gelap. Komponen tidak berubah, CSP tetap tanpa gaya sebaris |
| Header | logo di kiri nama aplikasi (`r-header__logo`) dan di halaman login; teks alternatifnya ikut terjemahan. Teks "Lompat ke konten" dan label navigasi utama kini ikut bahasa |
| Builder | halaman **Tampilan** (beranda aplikasi): warna (kotak teks + pemilih warna), mode, navigasi, kepadatan, sudut, logo (unggah, hapus, teks alternatif), laporan kontras; pratinjau `inert` di samping yang mengikuti isian sebelum disimpan (stylesheet pratinjau dengan selektor `.r-theme-preview` dari server, laporan kontras diambil ulang). Simpan lewat impor (versi dicek, isian tetap bila ditolak). `theme` tidak tampil di Properti aplikasi |
| Contoh emp | `accent: "#0f766e"`, `mode: auto`, logo contoh (gambar buatan sendiri 96×96) |

Lebih sulit dari perkiraan: CSP `style-src 'self'` melarang gaya sebaris, jadi pratinjau tidak bisa mengubah variabel CSS
langsung dari HTML; tautan stylesheet pratinjau diganti oleh `rpx.js` dan server menghasilkan token untuk kotak pratinjau
saja. Formulir multipart (logo) belum punya isi saat pemeriksaan CSRF builder, jadi bagiannya dibaca dulu (dibatasi 64 KB +
1 byte) sebelum sesi diperiksa. Yang belum: template options per region/tombol, CSS tambahan per aplikasi.

Verifikasi: `npm test` 485/485 (+`test/theme.test.ts` 15), e2e 216/216 (2 sengaja dilewati; +THEME-H1, THEME-H2 × 2 viewport, axe di mode gelap
bersih), typecheck bersih. Screenshot `THEME-builder`, `THEME-app-dark`, `THEME-auto-dark` (1440/390). Parity 90.4 (dari 89.7).

## Paket B builder: tata letak seret-dan-lebar, kunci halaman (2026-12-23), done

| bagian | isi |
| --- | --- |
| Tata letak | `src/builder/layout.ts`: tab **Tata letak** (`/builder/apps/:alias/pages/:page/layout`) di samping **Properti**. Region tingkat atas dalam baris seperti `layout()` runtime (`new_row`, `col_span`, kelas `r-row`/`r-col-N` yang sama); region tab di dalam selector-nya; item region di dalam kotaknya (`r-form`). Model `{ rows, spans, items }`; `applyLayout` menulis urutan, `new_row` (pertama baris = bawaan), `col_span` (12 = tidak ditulis), urutan item; region tab tetap di indeksnya |
| Tombol | satu form tersembunyi `layout-op`, setiap tombol `form=` + `name="op"`: `r:<sid>:prev/next/row/wider/narrower`, `i:<region>:<item>:prev/next/wider/narrower`. Langkah yang tidak bisa = tidak ada simpan. Redirect `?op=` → tombol yang sama `autofocus` |
| Seret | `rpx.js`: pointer events (mouse, pen, sentuh) pada pegangan; tanda jatuh kiri/kanan kotak; celah antar baris (`data-layout-gap`, juga jarak antarbaris) = baris baru; tepi kanan = lebar, dibulatkan ke kolom baris itu; Esc membatalkan. Seluruh tata letak dikirim sebagai JSON (`layout`), server memeriksa isinya persis komponen halaman (400 bila tidak) |
| Kunci | migrasi `0019` `rpx.page_locks` (aplikasi, nomor halaman, developer, catatan ≤ 200, waktu). `src/builder/locks.ts`: kunci/buka (pemilik atau administrator). Penegakan di `importText` builder: bila ada kunci developer lain, aplikasi diekspor sebelum dan sesudah impor dalam transaksi yang sama, halaman terkunci dibandingkan; berubah = `SpecError` (pesan menyebut pemilik, waktu, catatan), semua dibatalkan. Kunci halaman yang sudah tidak ada dihapus. Page Designer: peringatan, `fieldset disabled`, tanpa tombol tambah/hapus; beranda aplikasi: lencana *Dikunci* |
| Contoh e2e | aplikasi `tata` (`e2e/layout-app.yaml`, 4 halaman) dan developer `budi` di `e2e/serve.ts` |

Lebih sulit dari perkiraan: celah "baris baru" semula disisipkan saat mulai menyeret, sehingga seluruh kanvas bergeser
dan titik jatuh meleset; kini celah selalu ada sebagai jarak antarbaris. Penegakan kunci tidak bisa membandingkan file
yang diimpor dengan spec tersimpan (format dan nilai bawaan berbeda), jadi yang dibandingkan dua hasil ekspor. Baris yang
lebarnya lebih dari 12 turun ke bawah di runtime; tata letak meniru itu dan memberi catatan. Yang belum: memindah item
antar region, kunci yang berakhir sendiri.

Verifikasi: `npm test` 490/490 (+`test/layout.test.ts` 5), e2e 220/220 (2 sengaja dilewati; +LAYOUT-H1, LOCK-H1 × 2
viewport, axe bersih), typecheck bersih. Screenshot `LAYOUT-1440/390.png`, `LOCK-1440/390.png`. Parity 92.5 (dari 90.4).

## Checkpoint 6 (2026-12-24), done

Dokumen `docs/checkpoint-fase6.md`: ringkasan PR #41–#54, langkah memperbarui dari checkpoint 5 sekali jalan (migrasi
`0013`–`0019`, `npm install` untuk `pg-connection-string`, `demo setup`, `ws login` bila role workspace menolak kata
sandi), checklist A–E (Interactive Report lanjutan, faceted search, runtime, tampilan dan bahasa, builder termasuk tata
letak dan kunci halaman dengan dua developer), daftar "Yang belum ada", dan usulan sesudah Paket B (pilot porting kedua
lebih dulu). Sensus komponen dihitung ulang: `tools/apex_census.py` kini menandai Interactive Report dan kartu *yes*,
faceted search *yes*; cakupan 86.8% (dari 85.2%). Koreksi catatan parity Paket B builder: content row masih *partial*.
Angka: parity 92.5, must-have 30/30, `npm test` 490, e2e 220 (+2 sengaja dilewati). README menunjuk ke checkpoint 6.


## Paket C sesi 1: pilihan baris di content row (2026-12-24), done

| bagian | isi |
| --- | --- |
| Spec | `display.selection: { item, key, multiple? }` khusus `content_row`. Import memeriksa: item ada di halaman yang sama, bertipe `hidden`, tanpa `protection` checksum/restricted, tanpa `source`, satu item untuk satu region |
| Model | `ItemDef.selectionOf` = static id content row yang menampilkan item itu. Item seperti ini tidak digambar sebagai `<input type="hidden">`, tidak masuk nilai terlindungi `__ps`, dan "tidak dikirim" berarti kosong (seperti checkbox group); nilai digabung dengan `:` |
| Runtime | `collection.ts`: kotak centang/radio `name=<item>` `value=<kunci>` di awal baris (di atas link judul yang menutupi baris), label tersembunyi *Pilih <judul>*, bar di atas daftar dengan **Pilih semua di halaman ini** (`hidden` sampai skrip jalan) dan jumlah terpilih (`role="status"`). Item dihitung tampil begitu region tampil, juga saat data kosong. Kolom kunci tidak ada di query = pesan di region |
| Submit | `validate`: kunci yang dikirim dicocokkan ke query region (role workspace, `key::text = any($1)`); ada yang tidak dikembalikan = error, proses tidak jalan. `multiple: false` dengan dua kunci = error |
| Browser | `rpx.js`: pilih semua (tanpa nama, tidak ikut terkirim), status *n dipilih*, `indeterminate` bila sebagian; jalan ulang sesudah refresh region |
| Contoh | emp halaman 11 **Peserta pelatihan** (`peserta_pelatihan` di `seed.sql`), menu *Pelatihan* (SDM) |

Lebih sulit dari perkiraan: item hidden biasanya dilindungi checksum, padahal pilihan memang diubah pengguna; solusinya
pemeriksaan ke query region saat submit, sehingga keamanannya setara dengan LOV (nilai harus ada di daftar). Pilihan
hanya untuk baris di halaman yang tampil; pindah halaman membuang centang yang belum dikirim (dicatat di panduan).

Verifikasi: `npm test` 500/500 (+`test/selection.test.ts` 10; tes jumlah halaman emp disesuaikan karena halaman 11
baru), e2e SEL-H1 dan SEL-N1 × 2 viewport, axe bersih, typecheck bersih. Screenshot `SEL-pilih-1440/390.png`,
`SEL-kosong-1440/390.png`. Parity 93.2 (dari 92.5).

## Paket C sesi 2: grafik garis, area, batang bertumpuk (2026-12-24), done

| bagian | isi |
| --- | --- |
| Spec | `chart.type` kini juga `line`, `area`, `stacked_bar`. `chart.series: [{ column, label }]` (1–8, khusus tiga jenis itu; kolom ganda ditolak). Tanpa `series`: semua kolom sesudah label, nama dari query |
| Gambar | `chart.ts` `xyFigure`: SVG `viewBox 0 0 1000 200` dengan `preserveAspectRatio="none"` dan tinggi CSS 200px, jadi satuan tegak = piksel. Garis 2px dan titik 8px tetap ukurannya lewat `vector-effect: non-scaling-stroke` (titik = garis nol panjang berujung bulat, dengan cincin 2px warna permukaan); batang = stroke tebal 24px (14px di ponsel, lebih tipis bila > 12 label), celah 2px antar bagian. Area = isi 12% warna seri di bawah garis. Teks sumbu berupa HTML di samping/bawah SVG supaya tidak ikut gepeng |
| Sumbu | satu sumbu, `niceTicks` ±4 langkah dari nol (garis/area turun bila ada negatif); `format: integer` tanpa langkah pecahan; angka ≥ 10.000 diringkas (`20 jt`). Label bawah paling banyak ±8, di ponsel separuh bila lebih dari 4; label pindah baris hanya di spasi |
| Interaksi | per label satu pita setinggi plot dengan `<title>` berisi semua seri; pita di bawah kursor diberi latar (CSS, tanpa skrip). Legenda HTML untuk ≥ 2 seri. `aria-label` ringkasan (jenis, judul, seri, rentang) dan tabel yang bisa digulir dengan keyboard |
| Warna | delapan warna tetap; mode gelap: versi gelap yang sama di `theme.ts` (`--r-chart-1..8`), diperiksa validator palet: semua ≥ 3:1 di `#171c23`, CVD ΔE terburuk 10.1 |
| Kesalahan | kolom `series` tidak ada, tidak ada kolom nilai, atau > 8 kolom nilai = pesan di region |
| Builder | `chart` dipecah jadi isian terpisah, `chart.series` sebagai YAML dengan bantuan |
| Contoh | emp halaman 12 **Grafik karyawan** (menu *Grafik*, ikon `chart-line` dari lucide-static 1.72.0): garis dua seri, area kumulatif gaji, batang bertumpuk per departemen menurut tahun masuk |

Lebih sulit dari perkiraan: teks di SVG yang direntangkan ikut gepeng, jadi label sumbu dipindah ke HTML dan disejajarkan
dengan flex (`space-between` untuk sumbu nilai, pita sama lebar untuk label). Sumbu bilangan bulat semula menampilkan
`1, 1, 2, 2` (langkah 0,5 dibulatkan); kini langkah minimal 1. Garis grid menutupi pita hover sehingga hover tidak
sampai; kini grid dan tanda tidak menangkap pointer.

Verifikasi: `npm test` 511/511 (+`test/chart-xy.test.ts` 11; tes jumlah halaman emp disesuaikan karena halaman 12 baru),
e2e CHART-H1 × 2 viewport, axe bersih, typecheck bersih. Screenshot `CHART-xy-1440/390.png`. Parity tetap 93.2 (fitur
*could*, masih `partial`).

## Paket C sesi 3: menu Actions di Interactive Grid (2026-12-24), done

| bagian | isi |
| --- | --- |
| Toolbar | Cari, **Filter**, **Kolom**, **Total**, **Laporan**, Atur ulang, CSV, Excel, lalu Tambah baris dan Simpan. Panel Filter dipindah ke `filterPanel()` di `ir.ts` dan dipakai IR maupun grid; Kolom dan Laporan memakai `columnPanel`/`reportPanel` dari `saved-report.ts` dengan mode grid |
| State | sama dengan IR (`irState` + `applyParams` dengan daftar laporan), kunci sesi yang sama. Control break, sorot, dan ringkasan dibuang dari state grid. Filter/total pada kolom daftar pilihan (`edit: select`) tidak ditawarkan dan dibuang bila datang lewat URL; filter yang gagal dijalankan dilepas dengan pesan |
| Kolom | `gridShown()`: kolom `is_pk` dan `required` selalu tampil (kotak tercentang, nonaktif, tetap terkirim). Kolom tersembunyi tidak ada di tabel maupun meta editor; baris baru memakai nilai bawaan tabel |
| Total | `aggregateQuery` dengan filter master untuk grid detail, di `<tfoot>` pada halaman terakhir, baris *Total* seperti IR |
| Unduh | rute unduh menerima `interactive_grid`: `gridDownloadRows()` (kolom yang tampil, semua halaman sampai `max_download_rows`, nama untuk kolom daftar pilihan; grid detail memakai baris master yang terakhir tampil di sesi dan perlu akses ke region master) |
| Laporan tersimpan | `saved_reports` boleh di `interactive_grid` (impor, ekspor, pembersihan laporan saat impor, rute POST laporan) |
| Browser | form toolbar grid bertanda `data-grid-form`; satu pendengar *submit* (capture) meminta konfirmasi bila ada perubahan belum disimpan, menggantikan pendengar lama yang hanya untuk Cari. Setelah dikonfirmasi, peringatan `beforeunload` tidak muncul lagi (dulu tautan grid bisa bertanya dua kali) |
| Contoh | emp halaman 6: `saved_reports` (pribadi untuk semua, publik untuk `admin_sdm`). Ikon `sigma` dari lucide-static 1.72.0 |

Lebih sulit dari perkiraan: tombol Cari sudah punya pendengar konfirmasi sendiri, sehingga dengan pendengar baru dialog
muncul dua kali dan jawaban kedua membatalkan muat ulang; pendengar lama dihapus. Pendengar baru dipasang di fase
*capture* supaya form laporan (POST) yang dibatalkan tidak mengunci penjaga kirim ganda.

Verifikasi: `npm test` 523/523 (+`test/grid-actions.test.ts` 12), e2e 230/230 (2 dilewati) termasuk GRID-A1 dan GRID-A2
× 2 viewport, axe bersih, typecheck bersih. Screenshot `GRID-actions-1440/390.png`. Parity tetap 93.2.

## Checkpoint 7 (2026-12-24), done

Dokumen `docs/checkpoint-fase7.md`: ringkasan PR #56–#58, langkah memperbarui dari checkpoint 6 (tanpa migrasi baru; `demo
setup` wajib untuk halaman 11–12 dan `saved_reports` grid), checklist A–C (pilihan baris, grafik, menu Actions grid
termasuk `staf` dan grid detail), daftar "Yang belum ada", dan usulan sesudah Paket C (pilot porting kedua lebih dulu).
Sensus komponen dihitung ulang: `tools/apex_census.py` kini menandai Interactive Grid dan content row *yes*; cakupan 87.3%
(dari 86.8%, region 82.3%). Panduan bagian laporan tersimpan IR dirapikan (laporan tersimpan kini juga di grid, label
properti **Laporan tersimpan (IR, grid)**). README menunjuk ke checkpoint 7. Angka: parity 93.2, must-have 30/30,
`npm test` 523, e2e 230 (+2 sengaja dilewati).

## Alat developer PR 1: SQL Commands (2026-12-27), done

| bagian | isi |
| --- | --- |
| Halaman | `/builder/sql` (menu kiri **SQL Commands**, ikon `square-terminal`), untuk semua developer workspace. Skema, editor (Ctrl+Enter menjalankan, `rpx.js` `data-ctrl-enter`), **Simpan perubahan (commit)**, **Jalankan**, **Unduh CSV**; region Hasil dan Riwayat |
| Eksekusi | `src/builder/sql.ts` `runSql`: koneksi `connectUserCode` (login sebagai role workspace), `set local role`, `search_path` skema pilihan + `public`, `statement_timeout` `RPX_SQL_TIMEOUT` (bawaan 30 detik). Perintah dikirim dengan extended protocol (`queryMode: 'extended'`), jadi PostgreSQL sendiri menolak perintah kedua. Query (`select`/`with`/`values`/`table`) dibaca lewat `declare … cursor` + `fetch 501`, sehingga tabel besar tidak terkirim semua; `with` yang mengubah data (cursor ditolak) dijalankan apa adanya. Nilai dibaca sebagai teks PostgreSQL (parser tipe per query) |
| Transaksi | rollback kecuali commit dicentang; hasil tetap tampil. `BEGIN/COMMIT/ROLLBACK/SAVEPOINT/SET ROLE/SESSION AUTHORIZATION/VACUUM/…` ditolak sebelum dijalankan (kata pertama setelah komentar) |
| Pesan | pesan, detail, petunjuk, kode, dan posisi PostgreSQL diubah ke baris/kolom (dikoreksi untuk awalan `declare`); batas waktu = pesan sendiri |
| Riwayat | `rpx.sql_history` (migrasi `0020`): perintah, skema, berhasil/gagal, perintah PostgreSQL, jumlah baris, durasi, commit; 200 terakhir per developer, tanpa isi hasil; **Pakai lagi** (`?h=`, hanya milik sendiri), **Hapus riwayat** |
| Hak DDL | migrasi `0020` dan `ws create` memberi role workspace `create` di skemanya (seperti parsing schema APEX); tanpa itu DDL tidak bisa dijalankan |

Lebih sulit dari perkiraan: role workspace semula hanya punya `usage` di skemanya, jadi DDL dari SQL Commands ditolak
*permission denied for schema*; keputusan: beri `create` (berlaku juga untuk kode aplikasi, sama seperti APEX). Data-modifying
`with` tidak bisa dijadikan cursor, sehingga perlu jalur cadangan dengan savepoint. `send()` builder mengambil kode status
sebagai argumen ketiga, bukan dari `reply.code()`.

Verifikasi: `npm test` 532/532 (+`test/sql-commands.test.ts` 9), e2e 232/232 (2 dilewati) termasuk SQL-H1 × 2 viewport, axe bersih, typecheck bersih. Screenshot
`SQL-commands-1440/390.png`. Parity 93.8 (dari 93.2).

## Checklist manual SQL Commands, BUG-017 (2026-12-27), done

Bagian A dicoba Iwan di laptop; bagian B–F lewat browser bawaan Claude desktop (workspace `demo`). Semua sesuai kecuali
urutan riwayat (BUG-017, S3) dan dua catatan kecil, ketiganya diperbaiki di PR #61:

| temuan | perbaikan |
| --- | --- |
| BUG-017: riwayat tidak urut dari yang terbaru setelah 10 perintah | `order by h.id desc` (bigint), bukan kolom hasil `id::text` |
| query dengan kotak commit tercentang ditandai *commit* di riwayat | `committed` hanya untuk perintah yang bukan query baca (cursor) |
| `SET ROLE` ditolak dengan saran mencentang commit | pesan penolakan per jenis: role/authorization (selalu role workspace), VACUUM dan sejenisnya (tidak bisa di dalam transaksi), kontrol transaksi (pakai kotak commit) |

Verifikasi: `npm test` 532/532 (asersi baru di `test/sql-commands.test.ts`), typecheck bersih.

## Alat developer PR 2: Object Browser (2026-12-27), done

| bagian | isi |
| --- | --- |
| Halaman | `/builder/objects` (menu kiri **Object Browser**, ikon `database`): saring skema dan jenis (langsung, `data-autosubmit`), nama berisi; daftar dengan perkiraan baris dan keterangan. `/builder/objects/:schema/:oid?tab=`: tab sebagai tautan (`r-page-tabs`, bisa digeser di ponsel) |
| Katalog | `src/builder/objects.ts`: `listObjects` (pg_class r/p/v/m/S, pg_proc f/p; anggota extension dan partisi disembunyikan; sequence identity/serial dengan pemiliknya), `objectDetail` per oid yang harus ada di skema workspace (lainnya 404): kolom (`format_type`, default, identity, generated, PK/FK satu kolom), index, constraint, foreign key dari tabel lain, trigger, view def, partition key; sequence (`pg_sequence`, `pg_sequences.last_value`); fungsi (`pg_get_functiondef`) |
| DDL | `ddlOf`: `create table` dengan kolom, identity/generated/default, not null, constraint (`pg_get_constraintdef`), index yang bukan milik constraint, trigger, `comment`; view/materialized view; sequence (atau catatan untuk sequence identity); fungsi apa adanya. Nama dikutip bila perlu (`quoteIdent`). Tes: DDL tabel `karyawan` dijalankan ulang sebagai tabel salinan |
| Data | 25 baris, urut primary key, lewat `runSql` SQL Commands (login sebagai role workspace, cursor, rollback); hasil memakai `resultHtml` yang sama. **Query di SQL Commands** mengisi editor lewat `?sql=` tanpa menjalankannya |
| Wizard | region **Buat halaman dari tabel ini** memakai `listTables` (keputusan dan alasan yang sama dengan wizard): pilihan **Aplikasi** (berskema parsing sama) + **Tambah halaman** → `/builder/objects/:schema/:oid/page` → 303 ke `pages/new?kind=&table=` (wizard memilih tabel, dan jenis Report bila tabel hanya bisa report), **Buat aplikasi** → `apps/new?schema=&tables=` (tabel dicentang) |
| Lain-lain | tabel hasil SQL Commands tidak lagi melebar penuh bila kolomnya sedikit; ringkasan `bugs.md` memuat BUG-017. Ikon `database`, `eye`, `square-function`, `hash` dari lucide-static 1.72.0 |

Lebih sulit dari perkiraan: `array_agg` atas kolom bertipe `name` dikembalikan pg sebagai teks `{deptno}`, bukan array,
sehingga rujukan FK sempat tampil `departemen.{`; kini di-cast ke `text[]`. Semula satu tombol per aplikasi; di
database e2e CI ada belasan aplikasi berskema sama, sehingga di ponsel tombol-tombol itu menutupi tab **Data** (klik
tertahan sampai batas waktu). Kini satu pilihan aplikasi (nama dan alias) dengan satu tombol. Label pilihan tabel di wizard adalah
*Tabel di skema …*, bukan *Tabel*.

Verifikasi: `npm test` 540/540 (+`test/object-browser.test.ts` 8), e2e OB-H1 × 2 viewport, axe bersih, typecheck bersih.
Screenshot `OB-list-1440/390.png`, `OB-table-1440/390.png`. Parity 94.5 (dari 93.8).

## Alat developer PR 3: Bandingkan versi (2026-12-27), done

| bagian | isi |
| --- | --- |
| Halaman | `/builder/apps/:alias/versions/diff?from=&to=&mode=&ctx=` (judul **Bandingkan versi**). Dibuka dari **Riwayat impor**: tombol **Bandingkan** per baris (versi itu dengan versi sebelumnya) dan **Bandingkan versi** di kepala region (versi aktif dengan sebelumnya; hanya bila ada ≥ 2 versi). Tanpa `from`: versi sebelum `to` menurut `(imported_at, id)`. Pilihan 100 versi terakhir. Ikon `git-compare` dari lucide-static 1.72.0 |
| Perapian | `spec-diff.ts` `tidy`: YAML.parse lalu `specYamlBody` (badan `specToYaml` tanpa header, dipisah di `export.ts`), sehingga komentar, waktu ekspor, kutip, dan urutan kunci tidak muncul. Teks yang tidak bisa diparse dibandingkan apa adanya. Pilihan **Teks persis seperti diimpor** (`mode=raw`) |
| Diff | `diffLines`: buang awalan/akhiran sama, lalu Myers O(ND) dengan jejak per langkah (hanya jendela `[-d, d]`), batas 6.000 suntingan (lewat itu: semua dihapus lalu semua ditambah). `hunks` (3 baris konteks atau semua, nomor seperti `diff -u`), `unifiedText` untuk **Unduh .diff** (`text/x-diff`, nama `<alias>-<waktu>-<waktu>.diff`). Layar paling banyak 3.000 baris |
| Ringkasan | `summarize` membandingkan dokumen hasil parse: daftar objek dengan field id (`page`, `static_id`, `name`, `item`, `column`, `label`, unik) dan map berisi objek (`lovs`, `authorization`, `translations`) adalah koleksi: anggota ditambah/dihapus/diubah (rekursif), lainnya properti; urutan anggota yang berubah = `urutan <kunci>`. Perbandingan JSON dengan kunci terurut |
| Tampilan | tabel `.r-diff` (nomor lama, nomor baru, isi dengan tanda − / + dan teks *dihapus:* / *ditambah:* untuk pembaca layar), judul bagian `th scope=rowgroup`; peringatan bila versi sama atau versi baru lebih tua; **Tukar** |

Lebih sulit dari perkiraan: setiap simpan di builder menulis spec dengan header berisi waktu ekspor, dan spec yang
ditulis tangan berbeda format dengan hasil Ekspor, sehingga diff teks mentah penuh baris yang sebenarnya sama (tes: spec
emp yang ditulis ulang `YAML.stringify` lebih dari 5× lebih banyak baris berbeda bila tidak dirapikan). Karena itu
perbandingan bawaan memakai isi yang dirapikan. `imported_at` dari pg berupa teks, jadi perlu `pgTime`.
Yang belum: membandingkan dengan file yang diunggah atau dengan aplikasi/server lain; mengembalikan satu komponen dari
versi lama (sekarang: unduh versi lama lalu impor).

Verifikasi: `npm test` 549/549 (+`test/spec-diff.test.ts` 9), e2e 236/236 (2 dilewati) termasuk VD-H1 × 2 viewport, axe bersih, typecheck bersih. Screenshot
`VD-diff-1440/390.png`. Parity 95.2 (dari 94.5).

## Checkpoint 8 (2026-12-28), done

Dokumen `docs/checkpoint-fase8.md`: ringkasan PR #60–#64 (SQL Commands, BUG-017, Object Browser, Bandingkan versi),
langkah memperbarui dari checkpoint 7 (migrasi `0020`; `demo setup` tidak wajib), checklist A–C (pemeriksaan singkat SQL
Commands setelah perbaikan BUG-017, Object Browser, Bandingkan versi termasuk mengembalikan perubahan lewat Unduh +
Impor), daftar "Yang belum ada", dan urutan sesudahnya (pilot porting kedua lebih dulu, dengan daftar bahan yang
dibutuhkan dari Tim PANDAWA). Sensus komponen dihitung ulang: tetap 87.3% (alat developer bukan komponen aplikasi).
Langkah checklist C dicoba lebih dulu di database tes: mengubah label `P2_NAMA` yang punya terjemahan Inggris tetap
diterima impor. README dan Pertanyaan umum panduan menunjuk ke checkpoint 8. Angka: parity 95.2, must-have 30/30,
`npm test` 549, e2e 236 (+2 sengaja dilewati), migrasi terakhir `0020`.

## Checklist checkpoint 8, BUG-018 (2026-12-28), done

Bagian A–C dijalankan lewat browser bawaan Claude desktop di laptop (workspace `demo`). A (SQL Commands) dan B (Object
Browser) sesuai; dua temuan, keduanya diperbaiki di PR #65:

| temuan | perbaikan |
| --- | --- |
| BUG-018: label `P2_NAMA` diubah sekali, **Bandingkan versi** menampilkan 10 perubahan dan +273/−275 baris | `canonical()` di `versions.ts`: versi diimpor sebagai aplikasi sementara `rpxdiff-…` dalam transaksi, diekspor, rollback; tembolok 64 entri per hash teks. Gagal impor = cara lama + catatan *dirapikan seadanya* |
| Kolom **Perkiraan baris** kosong untuk semua tabel (belum pernah di-`analyze` di laptop) | tabel dan materialized view tanpa statistik menulis *belum dianalisis*; keterangan di atas daftar menyebut cara melihat jumlah persisnya |

Lebih sulit dari perkiraan: nilai bawaan ada di kode impor dan ekspor (`?? 'md'`, `unless(…, 12)`), bukan di skema
JSON, jadi tidak bisa diisi dari skema; meniru aturannya satu per satu di diff akan tertinggal setiap ada nilai bawaan
baru. Impor-lalu-ekspor dalam transaksi memakai aturan yang sama persis. `pg_notify` di dalam transaksi yang dibatalkan
tidak terkirim, dan alias sementara tidak mengunci baris aplikasi asli.

Verifikasi: `test/spec-diff.test.ts` 10/10 (+BUG-018: satu perubahan, +1/−1 baris, tidak ada aplikasi sementara yang
tertinggal, versi dengan skema hilang tetap dibandingkan dengan catatan), `test/object-browser.test.ts` 8/8 (*belum
dianalisis*), typecheck bersih.


## Dynamic action DA5: event lain dan JavaScript aplikasi (2026-12-28), done

Keputusan Iwan: *Execute JavaScript* lewat **satu file JavaScript per aplikasi** (CSP tetap ketat); event yang
dikerjakan: focus/blur, after refresh, dialog closed, custom.

| bagian | isi |
| --- | --- |
| Spec | `event` tambah `get_focus`, `lose_focus` (dengan `items`), `after_refresh` (`regions`), `dialog_closed`, `custom` (`custom_event`). Aksi `trigger_event` (`custom_event`) dan `execute_javascript` (`function`, `items`/`regions` opsional). Spec tingkat aplikasi `javascript:` (maks 256 KB) |
| Cek impor | item/region harus ada; `after_refresh` yang memuat ulang region yang diawasinya dan `custom` yang memicu dirinya ditolak; `function` harus didaftarkan `rpx.define('nama', …)` di `javascript`; file dikompilasi dengan `vm.Script` (tidak dijalankan) supaya salah tata bahasa ketahuan dengan nomor barisnya |
| Database | migrasi `0021`: constraint event dan jenis aksi, kolom `rpx.applications.javascript` |
| Runtime | `/r/<ws>/<alias>/app.js?v=<hash>` (immutable bila versi cocok, 404 bila tidak ada file), dimuat `defer` sesudah `rpx.js` di setiap halaman termasuk login. CSP tidak berubah |
| Browser | `rpx.js`: `window.rpx` (`define`, `trigger`, `get`, `set`, `refresh`, `announce`); event `focusin`/`focusout` (pindah dalam satu radio/checkbox group tidak dihitung); `rpx:after-refresh` dari aksi `refresh`, Interactive Report, facet, dan simpan grid; `rpx:dialog-closed` sesudah dialog yang disimpan menutup dan halaman selesai di-refresh. Fungsi dipanggil dengan `ctx` (`get`, `set`, `items`, `regions`, `element`, `data`, `refresh`, `trigger`, `announce`), `async` ditunggu, `false` menghentikan aksi berikutnya, error tampil sebagai pesan. Rantai event dibatasi kedalaman 8. Dynamic action halaman dijalankan pada `DOMContentLoaded` supaya file aplikasi sempat mendaftarkan fungsinya |
| Builder | beranda aplikasi → **JavaScript** (`src/builder/javascript.ts`): isi file, unggah `.js` (UTF-8, BOM dan CRLF dirapikan), daftar fungsi beserta halaman pemakainya, unduh, konflik versi 409. Editor dynamic action: event dan aksi baru, **Region yang diawasi**, **Event buatan sendiri** dan **Event yang dipicu**, pilihan **Fungsi** dari file. Ikon `file-code` dari lucide-static 1.72.0 |
| Contoh emp | `javascript:` dengan `rapikan_nama`; halaman 2 `lose_focus` pada `P2_NAMA`; halaman 6 `after_refresh` grid → muat ulang **Riwayat perubahan** (sebelumnya riwayat baru terlihat setelah halaman dimuat ulang) |

Lebih sulit dari perkiraan: tombol *close_dialog* di dialog adalah **Batal** (tidak memicu apa pun); yang memicu
`dialog_closed` adalah proses `close_dialog` sesudah simpan, sama seperti APEX. Aplikasi uji e2e semula memakai tombol
itu. Di 390 px lima tombol region keluar dari layar karena footer region tidak membungkus baris: **BUG-019** (S3, sudah
ada sejak M1), diperbaiki dengan `flex-wrap`. Tes yang menghitung dynamic action halaman 2 emp dan tes satu bahasa (yang
memotong spec emp dari `languages:` sampai `navigation:`, ikut membuang `javascript:`) disesuaikan.

Sensus komponen: dynamic action dari 46.1% ke 95.4%, total 87.3% → 91.5%. Parity 94.9 (baris baru *Static application
files* masih `partial`). Verifikasi: `test/da-events.test.ts` 21/21, `npm test` lulus semua, e2e `da-events.spec.ts`
DAJ-H1…S1 × 2 viewport, axe bersih, typecheck bersih. Screenshot `DAJ-events-1440/390.png`.
