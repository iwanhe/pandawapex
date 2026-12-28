# Parity: pandawapex vs Oracle APEX (2026-12-10)

> **Dynamic action DA5 (2026-12-28, event lain dan JavaScript aplikasi):** feature parity **94.9** (dari 95.2, karena
> baris baru *Static application files (JavaScript)* masuk sebagai `partial`: hanya JS, belum CSS/gambar), must-have
> **30/30**. Event `get_focus`, `lose_focus`, `after_refresh`, `dialog_closed`, `custom`; aksi `trigger_event` dan
> `execute_javascript` (fungsi dari file JavaScript aplikasi, CSP tetap `script-src 'self'`). Sensus komponen 35 aplikasi
> contoh naik dari 87.3% ke **91.5%**: dynamic action dari 46.1% ke **95.4%** (click, change, page load, key release,
> dialog closed sekarang `yes`; after refresh, custom, focus in/out baru `yes`; keypress dan dialog dibatalkan belum).

> **Alat developer PR 3 (2026-12-27, Bandingkan versi):** feature parity **95.2** (dari 94.5), must-have **30/30**.
> *Diff antar versi spec aplikasi* `no` → `yes`: dua versi dari riwayat impor, isi dirapikan atau teks persis, ringkasan
> per halaman dan komponen, diff baris, unduh .diff. Alat developer selesai; berikutnya Checkpoint 8.

> **Alat developer PR 2 (2026-12-27, Object Browser):** feature parity **94.5** (dari 93.8), must-have **30/30**.
> *SQL Workshop: Object Browser* `no` → `yes`: tabel, view, fungsi, prosedur, sequence per skema workspace; kolom, data
> sebagai role workspace, index, constraint, DDL; tombol ke wizard Tambah halaman dan Buat aplikasi. Sisa alat developer:
> diff antar versi spec.

> **Alat developer PR 1 (2026-12-27, SQL Commands):** feature parity **93.8** (dari 93.2), must-have **30/30**.
> *SQL Workshop: SQL Commands* `no` → `yes`: satu perintah sebagai role workspace, rollback kecuali dicentang commit,
> query lewat cursor dengan CSV, riwayat per developer. Sisa alat developer: Object Browser, diff antar versi spec.

> **Checkpoint 7 (2026-12-24, Paket C pelengkap runtime):** feature parity **93.2**, must-have **30/30**, semua *should*
> `yes`. Sensus komponen **87.3%** (dari 86.8%; region 82.3%): Interactive Grid dan content row kini dihitung penuh. Masih
> parsial: list, breadcrumb, grafik. Rencana sesudahnya di `docs/checkpoint-fase7.md`.

> **Paket C sesi 3 (2026-12-24, menu Actions Interactive Grid):** feature parity tetap **93.2** (fiturnya sudah `yes`).
> Toolbar grid kini punya Filter, Kolom (kolom kunci dan wajib selalu tampil), Total di baris bawah, laporan tersimpan
> (`saved_reports`), dan unduh CSV/Excel termasuk grid detail. Catatan *IR saved reports* dan *Interactive Grid editable*
> diperbarui. Belum: filter dan total pada kolom daftar pilihan; control break, sorot, ringkasan tetap khusus IR.

> **Paket C sesi 2 (2026-12-24, grafik garis, area, batang bertumpuk):** feature parity tetap **93.2**. *Charts region*
> masih `partial` (fitur *could*), dengan catatan diperbarui: garis, area, dan batang bertumpuk sampai 8 seri, legenda,
> hover per label, palet mode gelap. Belum: scatter/bubble, kombinasi, gauge, funnel, garis referensi.

> **Paket C sesi 1 (2026-12-24, pilihan baris content row):** feature parity **93.2** (dari 92.5), must-have **30/30**.
> *Content row region* `partial` → `yes`: `display.selection` memberi kotak centang (atau radio) per baris ke item hidden,
> **Pilih semua di halaman ini** dan jumlah terpilih, kunci diperiksa ke query saat submit. Semua fitur *must* dan
> *should* kini `yes`; sisanya *could* (grafik lain, ringkasan pivot, SQL Workshop, REST data source, SMTP, diff spec,
> plugin, importer/konverter, AI).

> **Checkpoint 6 (2026-12-24, Paket B selesai):** feature parity **92.5**, must-have **30/30**, sensus komponen **86.8%**
> (dari 85.2%; region 80.8%): Interactive Report dan kartu kini dihitung penuh, faceted search didukung. Masih parsial:
> Interactive Grid (menu Actions), content row (pilihan baris), list, breadcrumb, grafik. Rencana sesudahnya di
> `docs/checkpoint-fase6.md`.

> **Paket B builder (2026-12-23, tata letak dan kunci halaman):** feature parity **92.5** (dari 90.4), must-have **30/30**.
> *Page Designer: layout grid drag-drop* `no` → `yes` (tab Tata letak: seret, ubah lebar, tombol keyboard) dan *Page locking
> antar developer* `partial` → `yes` (kunci eksplisit, ditegakkan di semua simpan builder). Sisa *should*: content row
> (`partial`, belum pilihan baris); sisanya *could* (grafik lain, SQL Workshop, REST data source, SMTP, diff spec,
> plugin, importer/konverter, AI).

> **Paket B tampilan sesi 4 (2026-12-23, theme per aplikasi):** feature parity **90.4** (dari 89.7), must-have **30/30**.
> *Theme/template engine sendiri* `partial` → `yes`: warna utama, mode terang/gelap/ikuti perangkat, kepadatan, sudut,
> navigasi, logo, dengan pemeriksaan kontras. Sisa *should*: drag-drop Page Designer, kunci halaman.

> **Paket B tampilan sesi 3 (2026-12-23, teks bawaan dalam bahasa Inggris):** feature parity **89.7** (dari 89.0),
> must-have **30/30**. *Translations* `partial` → `yes`: tombol, toolbar laporan, pesan bawaan, login, halaman error, dan
> teks browser ikut bahasa halaman. Sisa *should*: theme per aplikasi, drag-drop Page Designer, kunci halaman.

> **Paket B tampilan sesi 2 (2026-12-23, terjemahan ID/EN):** feature parity **89.0** (dari 88.4), must-have **30/30**.
> *Translations* `no` → `partial`: teks developer, pesan teks, pilihan bahasa, halaman Terjemahan. Belum: teks bawaan
> engine dalam bahasa Inggris. Sisa *should*: theme per aplikasi, drag-drop Page Designer, kunci halaman.

> **Paket B tampilan sesi 1 (2026-12-23, kartu dan content row lengkap):** feature parity **88.4** (dari 87.7), must-have
> **30/30**. *Cards region* `partial` → `yes` (gambar dari bytea, tombol aksi per kartu, kotak cari). *Content row* tetap
> `partial` (gambar, aksi, dan cari ada; belum pilihan baris). Sisa *should*: terjemahan, theme per aplikasi, drag-drop
> Page Designer, kunci halaman.

> **Paket B runtime sesi 3 (2026-12-23, penanganan error):** feature parity **87.7** (dari 87.0), must-have **30/30**.
> *Error handling function + pesan ramah* `partial` → `yes`. Semua *should* runtime selesai; sisa *should*: terjemahan,
> theme per aplikasi, drag-drop Page Designer, kunci halaman, kartu dan content row lengkap.

> **BUG-015 ditutup (2026-12-22, PR #48):** kode developer login sebagai role workspace. Parity tetap **87.0**,
> must-have **30/30**; tidak ada lagi S1/S2 terbuka.

> **Paket B runtime sesi 2 (2026-12-22, collections):** feature parity **87.0** (dari 85.6), must-have **30/30**.
> *Collections* `no` → `yes` (per sesi, `rpx_rt.collection_*`, view `rpx_rt.collections`). Sisa *should* runtime: error
> handling function per aplikasi. Temuan keamanan BUG-015 (S1, terbuka) belum memengaruhi angka parity, tetapi harus
> ditutup sebelum dipakai banyak tim.

> **Paket B runtime sesi 1 (2026-12-22, activity log):** feature parity **85.6** (dari 84.2), must-have **30/30**.
> *Activity log* `no` → `yes` (setiap permintaan semua pengguna, halaman Aktivitas di builder). Sisa *should* runtime:
> collections, error handling function per aplikasi.

> **Paket B sesi 3 (2026-12-22, faceted search):** feature parity **84.2** (dari 82.9), must-have **30/30**.
> *Faceted search* `no` → `yes` (checkbox, radio, range, search dengan jumlah baris per nilai; menyaring interactive report,
> classic report, kartu, content row, list, atau grafik). Belum: facet select list/switch/star rating, chip facet di laporan.

> **Paket B sesi 2 (2026-12-22, sorot dan ringkasan IR):** feature parity **82.9** (dari 81.8), must-have **30/30**.
> *IR control break + aggregate + highlight* `partial` → `yes`; *IR chart view / group by / pivot* `no` → `partial`
> (ringkasan satu ukuran sebagai tabel/batang/lingkaran; belum pivot dan beberapa ukuran sekaligus).

> **Paket B sesi 1 (2026-12-22, control break dan agregat IR):** feature parity **81.8** (dari 81.2), must-have
> **30/30**. *IR control break + aggregate + highlight* `no` → `partial` (highlight menyusul bersama tampilan chart/group by).

> **Checkpoint 5 (2026-12-20):** feature parity **81.2**, must-have **30/30**, sensus komponen **85.2%** (tetap: pekerjaan
> sejak checkpoint 4 menambah perilaku di dalam IR dan IG yang tetap dihitung parsial; *file browse* kini ditandai
> didukung tetapi tidak muncul di 35 aplikasi contoh). Sisa *should*: control break/agregat IR, faceted search, activity
> log, collections, terjemahan, theme per aplikasi, drag-drop Page Designer. Rencana di `docs/checkpoint-fase5.md`.

> **Update setelah PR #39 (sisa Interactive Grid):** feature parity **81.2** (dari 80.5), must-have **30/30**: fitur
> Interactive Grid editable *yes* (proses per baris, `ig_dml` bawaan atau kode, kolom link). Item file kini bisa dihapus
> tanpa diganti dan dibuat wizard untuk kolom bytea. Sisa *should* runtime: activity log semua pengguna, collections,
> translations.

> **Update setelah PR #38 (saved report):** feature parity **80.5** (dari 79.1), must-have **30/30**: fitur IR saved
> reports *yes* (laporan pribadi, publik, laporan utama oleh developer, default per pengguna, pilihan kolom). Sisa *should*
> runtime: activity log semua pengguna, collections, translations.

> **Update setelah PR #37 (toolbar developer, debug):** feature parity **79.1** (dari 76.4), must-have **30/30**: fitur
> Developer Toolbar + session state viewer *yes* dan Debug messages per page view *yes*. Sisa *should* runtime: activity
> log semua pengguna, collections, translations.

> **Update setelah PR #36 (format isian, upload berkas):** feature parity **76.4** (dari 75.0), must-have **30/30**: fitur
> File upload item *yes* (item `file` ke kolom `bytea` dengan nama/MIME, batas ukuran dan tipe, tautan unduh). Format angka
> dan tanggal saat mengetik menambah perilaku item yang sudah dihitung. Di sensus komponen, *file browse* kini didukung
> (dihitung ulang saat sensus berikutnya).

> **Update setelah A2 sesi 3 (master-detail, builder):** feature parity **75.0** (dari 73.3), must-have **30/30**: wizard
> Tambah halaman kini membuat halaman Interactive Grid (opsional dengan grid detail). Fitur Master-detail IG *yes*; fitur
> Interactive Grid tetap *partial* (belum: proses PL/pgSQL khusus per baris). Sensus komponen tetap **85.2%**.

> **Update setelah A2 sesi 1–2 (Interactive Grid):** feature parity **73.3** (dari 72.6), must-have **29/30**. Sensus
> komponen naik dari 84.8% ke **85.2%**: region IG (72) dihitung parsial, proses DML IG (42) kini penuh setelah sesi 2 menambah
> validasi per baris dan hak tambah/ubah/hapus. Fitur IG tetap *partial* sampai master-detail (sesi 3).

> **Update setelah A1 sesi 2 (region selector, dynamic content):** feature parity **72.6** (dari 71.8), must-have **29/30**.
> Sensus komponen 35 aplikasi contoh Oracle naik dari 83.2% ke **84.8%** (region 75.8%): region display selector (153) dan
> dynamic content (113) kini dihitung penuh. Celah region terbesar berikutnya: breadcrumb (parsial), chart lain, Interactive Grid (72).

> **Update setelah A1 sesi 1 (list, content row, cards):** feature parity **71.8** (dari 71.0), must-have **29/30**. Sensus
> komponen 35 aplikasi contoh Oracle naik dari 82.1% ke **83.2%** (region 71.6%): list (199), content row (108), dan cards (71)
> dihitung *parsial* sampai media, aksi per baris, dan pencarian kartu ada. Berikutnya: tabs (Region Display Selector, 153)
> dan dynamic content (165).

> **Update setelah Dynamic Actions tahap 2 (DA2):** feature parity **70.3** (dari 68.8), must-have **29/30**. *Execute server code*
> dengan items to submit/return dan refresh dengan items to submit selesai. Sensus komponen tetap 82.1% karena dihitung per event;
> sisa celah dynamic action: event after refresh, custom, keypress, dan editor formulir.
>
> **Update setelah Dynamic Actions tahap 1 (DA1):** feature parity **68.8** (dari 68.1), must-have **29/30**. Cakupan komponen
> APEX nyata (sensus 35 aplikasi contoh Oracle) naik dari 78.2% ke **82.1%**: dynamic action dari 0% ke **46.1%**. Event
> change/click/page load/key release dihitung *parsial* karena aksi di baliknya belum lengkap (execute server code menyusul di DA2,
> execute JavaScript sengaja tidak didukung).
>
> **Update setelah M3 (item & LOV):** feature parity **53.3**, must-have **22/30**, runtime saja **63.5**, **must-have runtime 93.8**.
> Sisa must-have hampir semuanya builder (Fase 2) dan akun developer. Cakupan komponen APEX nyata (sensus 35 aplikasi contoh Oracle,
> lihat bagian "Sensus komponen") naik dari 74.5% ke **77.6%**; celah terbesar kini **Dynamic Actions** (1.492 komponen, 0%).
>
> **Update setelah modal + Interactive Report:** feature parity **48.9**, must-have **19/30**, runtime saja **58.1**,
> **must-have runtime 85.4** (target 80 tercapai). Sisa must-have: builder (Fase 2), item & LOV lengkap (M3), akun developer.
>
> **Update setelah M2:** feature parity **42.4** (dari 35.9), must-have **16/30** (dari 12), runtime saja **50.0**, must-have runtime **72.9** (dari 62.5).
> Authorization schemes, computations, escape filter, dan menu berotorisasi selesai. Berikutnya: modal dialog dan Interactive Report.

Build: branch `build/local-install` (di atas M0, M1, backend, dan test pass). Parity di sini berarti **mengerjakan pekerjaan yang sama**,
bukan tampilan yang sama.

## Angka

| ukuran | skor | catatan |
| --- | --- | --- |
| **Feature parity (seluruh slice)** | **35.9 / 100** | 60 fitur dihitung (must ×3, should ×2, could ×1, partial = ½) |
| Must-have selesai | **12 / 30** (+7 parsial) | 18 belum selesai |
| Lingkup runtime saja (tanpa builder, SQL Workshop, AI, migrasi) | 43.2 / 100 | 47 fitur |
| Must-have runtime saja | 62.5 / 100 | 24 fitur |
| Layout score per screen | **belum diukur** | `replica/screens/` kosong; lihat di bawah |
| Bug terbuka S1/S2 | 0 | `replica/bugs.md` |

**Verdict: not shippable** sebagai pengganti APEX. 18 must-have belum selesai, terutama builder (Fase 2), Interactive Report,
modal dialog, dan authorization scheme. Ini sesuai rencana. Fase 1 menargetkan runtime, dan runtime sudah lebih dari separuh jalan
untuk must-have-nya. Tapi angka keseluruhannya memang 36%, bukan lebih.

Yang **sudah layak**: menjalankan aplikasi CRUD sederhana (report + form + validasi + proses PL/pgSQL) dari spec YAML,
dengan login akun lokal atau SSO, di instalasi lokal. Itu cukup untuk pilot internal, bukan untuk menggantikan aplikasi PANDAWA.

## Sensus komponen: aplikasi contoh Oracle APEX 26.2

Sumber: `github.com/oracle/apex` cabang 26.2, folder `sample-apps` dan `starter-apps` (lisensi UPL 1.0, format APEXlang `.apx`).
Hanya metadata yang dibaca: `tools/apex_census.py` menghitung setiap komponen per `type:` lalu memberi skor berbobot frekuensi
pemakaian. Tidak ada kode, CSS, ikon, atau nama yang disalin ke pandawapex.

```bash
git clone --depth 1 -b 26.2 https://github.com/oracle/apex ../oracle-apex
python3 tools/apex_census.py ../oracle-apex/sample-apps ../oracle-apex/starter-apps
```

35 aplikasi, 17.369 komponen. Cakupan berbobot: **74.5% → 77.6%** setelah M3.

| jenis | jumlah | sebelum M3 | setelah M3 | celah terbesar |
| --- | ---: | ---: | ---: | --- |
| page item | 3.894 | 83.4% | **96.0%** | select one (48, parsial lewat popup LOV), file browse, rich text |
| validasi | 346 | 85.8% | **99.1%** | column regexp (IG) |
| computation | 391 | 99.5% | 99.5% | — |
| proses | 1.689 | 89.8% | 89.8% | IG DML 42, invoke API 40, human task 37, workflow 21 |
| region | 6.249 | 67.1% | 67.1% | list 199, chart 189, region display selector 153, dynamic content 113, content row 108, IG 72, cards 71 |
| **dynamic action** | 1.492 | 0% | 0% | click 544, after close dialog 441, page load 95 |
| dynamic action, setelah DA1 | 1.492 | | **46.1%** | parsial: click 544, after close dialog 441, change 278, page load 95, key release 17; belum: after refresh 22, custom 21, keypress 20 |
| tombol, application item | 3.308 | 100% | 100% | — |

Arti untuk urutan kerja: setelah item, celah runtime terbesar adalah **Dynamic Actions**. Sepertiga di antaranya
(`apexafterclosedialog`, 441) sudah dicakup perilaku bawaan pandawapex: setelah dialog ditutup, isi page di-refresh.
Sisanya kebanyakan klik tombol → set value / show-hide / refresh / execute server code.

Repo yang sama berguna untuk dua hal lain: (1) instal aplikasinya di instance APEX milik KCSI untuk mengambil screenshot
pembanding layout diff (lihat bawah), (2) bahan uji konverter `.apx` → spec YAML di Fase 2.

## Layout diff: kenapa belum ada angkanya

Layout diff membandingkan screenshot asli dengan screenshot clone pada viewport dan state yang sama. Screenshot APEX harus
diambil dari **instance APEX milik KCSI sendiri** (bukan scraping), dan folder `replica/screens/` masih kosong. Begitu tersedia:

```bash
# simpan sebagai replica/screens/S21.png (IR), S23.png (form), S20.png (login), ukuran 1440x900
python3 tools/imgdiff.py replica/screens/S23.png replica/clone-screens/S23.png --out replica/diffs/S23.png
```

Ekspektasi realistis: struktur form dan login akan mendekati ("close", 75+), sedangkan report akan jauh berbeda sampai
Interactive Report (toolbar, menu Actions) dibangun di M4.

## Behaviour diff (flow yang sudah dibangun)

Sisi APEX ditulis dari dokumentasi publik dan pola standar Create App wizard (Report + Form dengan modal), bukan dari pengukuran.

| flow | APEX | clone | keputusan |
| --- | --- | --- | --- |
| F04 edit data | IR → ikon edit → **form modal** → Apply Changes → dialog tertutup, report di-refresh di tempat | report → link baris → **form halaman penuh** → Simpan → kembali ke report + pesan | **fix (M4)**: modal + refresh region. Jumlah klik sama (3 setelah login), tapi konteks report hilang |
| F04 cari data | IR: ketik lalu Enter, langsung ter-filter; filter jadi chip | field "Cari nama" + tombol Cari; filter diingat di session | **fix (M4)** lewat IR. Untuk report klasik, perilaku clone sudah setara |
| F04 lost update | menolak simpan bila baris berubah sejak dibuka (checksum baris) | sama, plus berlaku untuk delete; versi tidak "disegarkan" diam-diam saat validasi gagal | **keep** |
| F04 kirim ganda | ada proteksi submit ganda (page submission) | token sekali pakai, kiriman kedua dapat halaman 409 yang menjelaskan | **keep** |
| F04 error validasi | inline + notifikasi | inline + ringkasan berisi link ke field, fokus otomatis ke ringkasan | **keep** (lebih aksesibel) |
| F09 URL | session id terlihat di URL (`f?p=…:SESSION`) atau friendly URL dengan `session=` | session hanya di cookie; argumen item dibuang dari address bar setelah dicek | **keep** (URL aman dibagikan/di-bookmark) |
| F09 checksum | link dengan item diberi checksum (Session State Protection) | sama, terikat ke session | **keep** |
| F07 login | akun APEX / skema autentikasi lain, SSO lewat konfigurasi | akun lokal + OIDC (PKCE) di spec, provisioning & grup dari IdP | **keep**. Authorization scheme (pemakai grup) = **fix (M2)** |
| F08 deploy | export/import SQL atau APEXlang; aplikasi diganti, session pengguna tetap | import spec YAML; session tetap; versi tercatat di `app_versions` | **keep**. Export spec = fix |
| session habis | redirect ke login, lalu kembali | sama | keep |
| bind variable | `:P1_X` bertipe VARCHAR2, konversi implisit Oracle | `:P1_X` bertipe text, **cast eksplisit** wajib (`::int`) | **keep, dokumentasikan**. Ini perbedaan yang paling terasa bagi developer PANDAWA |

## Lima yang dibangun berikutnya (urutan)

1. **Authorization schemes + application computations (M2)**: memakai grup dari SSO/akun lokal untuk page/region/tombol/menu. Must-have keamanan; tanpa ini setiap user yang login bisa melihat semua page.
2. **Modal dialog page + close dialog + refresh region (M4, dimajukan)**: memulihkan pola F04 yang paling dikenal user APEX.
3. **Interactive Report dasar (M4)**: search, sort, filter kolom, paging, download CSV/XLSX. Dua must-have, dan layar yang paling sering dipakai.
4. **Item & LOV lengkap (M3)**: popup LOV, cascading LOV, switch/radio/checkbox, format mask & tanggal-jam.
5. **Export spec + daftar aplikasi read-only**: langkah pertama menuju builder. Setelah itu baru Create App wizard dan Page Designer (Fase 2).

Setelah 1–3 selesai, ukur ulang: must-have runtime diperkirakan di sekitar 80%.

---

## Lampiran: output `parity.py`

### Parity: 35.9 / 100

features 35.9  (60 counted, must-haves 12 of 30 done)

Not shippable yet: 18 must-have features are not done.

### By area, weakest first
- sql workshop                   0.0  (2 features)
- data sources                   0.0  (1 features)
- extensibility                  0.0  (1 features)
- migration                      0.0  (1 features)
- ai                             0.0  (1 features)
- builder                        6.8  (8 features)
- items                         18.8  (3 features)
- lifecycle                     25.0  (3 features)
- ui                            25.0  (2 features)
- regions                       32.1  (13 features)
- workspace                     50.0  (3 features)
- shared components             50.0  (2 features)
- runtime                       52.4  (17 features)
- security                      66.7  (3 features)

### Missing, in build order
- [must] builder: Application items & computations on login, no  (S14)
- [must] builder: Create App wizard dari tabel (Report+Form), no  (F01; target <= 8 klik)
- [must] builder: Create Page wizard (Blank/Form/Report/IR/IG/Modal), no  (S07)
- [must] builder: Daftar aplikasi + create/delete app, no  (S03)
- [must] builder: Page Designer: tree + property editor, no  (S06; versi awal boleh tanpa drag-drop grid)
- [must] items: Cascading LOV (parent items), no
- [must] regions: Interactive Report: download CSV/XLSX, no
- [must] regions: Interactive Report: search + sort + filter + pagination, no  (hard part #1)
- [must] runtime: Modal dialog page + close dialog + refresh parent, no  (F04 core loop)
- [must] security: Authorization schemes (exists SQL / function boolean / group), no  (S11; evaluation point)
- [must] workspace: Login developer per workspace, no  (S01)
- [must] builder: Application properties + substitution strings, partial  (M1: lewat spec YAML (substitutions, timezone); belum ada UI)
- [must] items: Item types inti: text/number/date/select/popup LOV/switch/textarea/hidden/display only, partial  (M1: text, number, textarea, date, select, hidden, display_only, password; popup LOV/switch/radio/checkbox belum)
- [must] runtime: Accept page: computations > validations > processes > branches, partial  (M1: validations, processes, branches; computations belum (M2))
- [must] runtime: Substitution &ITEM. dengan escape filters, partial  (M1: &ITEM. selalu di-escape HTML; filter !RAW/!JS/!ATTR belum)
- [must] shared components: List of Values static & SQL, partial  (M1: LOV inline per item (static/SQL) untuk select; shared LOV belum)
- [must] shared components: Navigation menu + breadcrumb, partial  (M1: menu dari spec + breadcrumb parent; kondisi/otorisasi per entri belum)
- [must] workspace: Kelola developer dan end user (accounts), partial  (M1: end user via CLI rpx user add; developer accounts & UI belum)
- [should] builder: Page Designer: layout grid drag-drop, no
- [should] builder: Page locking antar developer, no
- [should] items: File upload item, no  (simpan ke bytea atau object storage)
- [should] regions: Cards region, no
- [should] regions: Faceted search, no
- [should] regions: IR control break + aggregate + highlight, no
- [should] regions: IR saved reports (private/public/default), no  (F05)
- [should] regions: Interactive Grid editable (add/update/delete), no  (hard part #4)
- [should] runtime: Activity log (page views + timing), no
- [should] runtime: Collections (padanan APEX_COLLECTION) di jsonb, no
- [should] runtime: Debug messages per page view, no  (S28)
- [should] runtime: Developer Toolbar + session state viewer, no  (S26)
- [should] runtime: Dynamic Action: execute server code (PL/pgSQL) dengan items to submit/return, no
- [should] runtime: Dynamic Actions: show/hide/set value/refresh/submit, no  (hard part #5)
- [should] ui: Translations berbasis text message, no  (fitur 26.1; ID/EN untuk subsidiary)
- [should] lifecycle: Export / import aplikasi sebagai spec file (YAML), partial  (M0: import + validasi JSON Schema/semantik; export belum)
- [should] runtime: Error handling function + pesan ramah, partial  (M1: halaman error ramah + kode referensi; error handling function per app belum)
- [should] ui: Theme/template engine sendiri (page/region/report/button), partial  (M1: template page/region/login/error di kode (design system rpx); belum bisa dipilih/diubah per app)
- [could] ai: AI: buat page dari bahasa natural, no  (fase lanjut)
- [could] data sources: REST data source (region dari REST API), no
- [could] extensibility: Template components / custom plugin API, no
- [could] lifecycle: Diff antar versi spec aplikasi, no
- [could] lifecycle: Importer APEXlang .apx, no  (hanya jika lisensi APEXlang mengizinkan pihak ketiga)
- [could] migration: Converter aplikasi APEX lama ke spec replika, no  (termasuk translasi PL/SQL→PL/pgSQL; proyek terpisah)
- [could] regions: Charts region, no  (pakai library open source (mis. ECharts) bukan Oracle JET)
- [could] regions: IR chart view / group by / pivot, no
- [could] regions: Master-detail IG, no
- [could] runtime: Email via SMTP (padanan APEX_MAIL), no
- [could] sql workshop: SQL Workshop: Object Browser, no  (S18)
- [could] sql workshop: SQL Workshop: SQL Commands, no  (S17)

### Left out on purpose (not scored)
- Kompatibilitas penuh PL/SQL dan Oracle SQL: database target PostgreSQL; kode user ditulis PL/pgSQL
- Parity seluruh package APEX_* PL/SQL API: hanya padanan inti
- Universal Theme / Iris style / Font APEX: aset milik Oracle; buat design system sendiri
- Format export SQL APEX (f100.sql): format internal Oracle
- VPD / Real Application Security: fitur Oracle DB; di PG pakai Row Level Security bila perlu
- ORDS REST enabling / RESTful Services module: di luar slice; PostgREST bila perlu
- Oracle Spatial / vector tile Map region: fitur Oracle DB
- AI Agents / NL Interactive Report: di luar slice; bergantung provider AI
- Workflow & Approvals (Human Tasks): di luar slice
- Automations (scheduler): di luar slice; pg_cron bila perlu
- Progressive Web App: di luar slice
- Data Reporter / Search Configurations: di luar slice
- Nama dan branding Oracle APEX: butuh nama sendiri (/replica-brand)
- Instance cloud oracleapex.com / OCI APEX Service: layanan Oracle

