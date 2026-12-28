# Bugs

Hanya yang sudah direproduksi. Run: 2026-11-13, Chrome (system) 1440px & 390px, PostgreSQL 16. Run kedua (sebelum pilot, M0–M4 + M3): build `59f38fe`. Run ketiga (uji menyeluruh Fase 2, builder B1–B5): build `e2cce86`, 2026-11-15. Run keempat (checklist checkpoint 3 di laptop Windows, browser bawaan Claude desktop): build `f068525`, 2026-11-30. Run kelima (A1 sesi 1, region list/content row/cards): branch `feat/regions-cards-list`, 2026-12-05. Run keenam (A1 sesi 2, region selector/dynamic content): branch `feat/regions-selector-dynamic`, 2026-12-10, tanpa bug baru. Run ketujuh (A2 sesi 1, interactive grid): branch `feat/interactive-grid`, 2026-12-11, tanpa bug baru. Run kedelapan (checklist checkpoint 4 di laptop Windows, browser bawaan Claude desktop): build `c642f1d`, 2026-12-13.

| ID | severity | judul | status |
| --- | --- | --- | --- |
| BUG-001 | S3 | `max_length` item hanya ditegakkan browser | fixed in `f9490fc` |
| BUG-002 | S3 | Link navigasi mobile yang tertutup masih bisa dicapai dengan Tab | fixed in `f9490fc` |
| BUG-003 | S4 | Link di ringkasan error < 24px (WCAG 2.5.8 target size) | fixed in `f9490fc` |
| BUG-004 | S3 | Form yang sama bisa diproses dua kali (double POST / kirim ulang) | fixed in `f9490fc` |
| BUG-006 | S1 | Nilai radio / checkbox group di luar daftar hilang diam-diam saat simpan | fixed in `f67722d` |
| BUG-007 | S3 | Popup LOV / cascade setelah session habis hanya bilang "coba lagi" | fixed in `f67722d` |
| BUG-005 | S3 | Kotak popup LOV tampak nonaktif (kontras border 1.3:1) | fixed in `f67722d` |
| BUG-008 | S4 | Sorotan hasil pencarian LOV bergeser untuk huruf seperti "İ" | fixed in `f67722d` |
| BUG-009 | S2 | Builder: dua penyimpanan dari versi yang sama sama-sama "berhasil", satu perubahan hilang diam-diam | fixed in `03e4211` |
| BUG-010 | S3 | Builder: form dikirim setelah sesi developer berakhir, setelah login dibawa ke beranda, bukan ke halaman tadi | fixed in `03e4211` |
| BUG-011 | S3 | Builder: teks dari kotak isian tersimpan dengan baris CRLF; ekspor YAML jadi string ber-`\r` | fixed in PR #27 |
| BUG-012 | S3 | Region atau item dengan lebar kolom 1, 2, 5, 7, 10, atau 11 menyusut jadi satu kolom grid | fixed in PR #29 |
| BUG-013 | S3 | Wizard Tambah halaman: jenis Kartu dengan Query SQL tidak memunculkan kotak query | fixed in PR #35 |
| BUG-014 | S3 | Pilihan baris grid master (dan pencarian/halaman grid) terbawa ke halaman lain yang memakai static ID sama | fixed in PR #36 |
| BUG-015 | S1 | Kode developer (PL/pgSQL, juga query SQL) bisa `reset role` dan berjalan sebagai user login server (superuser) | fixed in PR #48 |
| BUG-016 | S3 | `rpx_rt.set_item('P1_X', null)` mengosongkan semua item yang diubah di blok yang sama | fixed in PR #47 |
| BUG-017 | S3 | Riwayat SQL Commands tidak urut dari yang terbaru setelah 10 perintah | fixed in PR #61 |
| BUG-018 | S3 | Bandingkan versi: simpan builder pertama setelah impor spec tulisan tangan tampil sebagai 9 perubahan dan ±270 baris untuk satu label | fixed in PR #65 |
| BUG-019 | S3 | Di layar ponsel, tombol region yang tidak muat satu baris keluar dari layar dan tidak bisa diklik | fixed in PR #66 |

Tidak ada S1/S2 yang terbuka (BUG-015 ditutup di PR #48).

---

### BUG-001: `max_length` item hanya ditegakkan browser

- Severity: S3
- Flow / case: F04 / F04-E3
- Screen: S23
- Build: `452e54d`  Browser / device: Chrome, 1440px & 390px

Steps
1. Login, klik "Tambah karyawan".
2. Hapus atribut `maxlength` dari "Nama lengkap" (atau kirim POST langsung) dan isi 500 karakter.
3. Isi field wajib lain, klik Simpan.

Expected: ditolak dengan pesan "Nama lengkap maksimal 120 karakter."
Actual: tersimpan 500 karakter (kolom `text` tidak membatasi).
Evidence: `e2e/f04-core.spec.ts` F04-E3 (gagal sebelum fix), `test/flow.test.ts` "BUG-001".
Suspected cause: `max_length` hanya dirender sebagai atribut HTML; `validate()` tidak memeriksanya.
Status: fixed in `f9490fc`. Server kini menghitung **karakter** (code point). Atribut `maxlength` browser menghitung unit UTF-16, sehingga emoji dihitung 2 di browser dan 1 di server; server lebih longgar, tidak pernah lebih ketat.

### BUG-002: Link navigasi mobile yang tertutup masih bisa dicapai dengan Tab

- Severity: S3
- Flow / case: F09 / F09-E4 (ditemukan oleh F09-H3 di 390px)
- Screen: semua page runtime (app shell)
- Build: `452e54d`  Browser / device: Chrome, 390px

Steps
1. Buka aplikasi di lebar 390px, login.
2. Tekan Tab berulang dari awal halaman tanpa membuka menu.

Expected: fokus melewati drawer navigasi yang tertutup.
Actual: fokus masuk ke link "Karyawan" / "Tentang aplikasi" yang berada di luar layar (fokus tidak terlihat; screen reader juga membacanya).
Evidence: Playwright "element is outside of the viewport" di F09-H3 [mobile]; tes F09-E4.
Suspected cause: drawer hanya digeser `translateX(-100%)`.
Status: fixed in `f9490fc`. Saat tertutup drawer diberi `visibility: hidden` (dengan transisi tertunda supaya animasi tetap jalan), sehingga keluar dari tab order dan accessibility tree.

### BUG-003: Link di ringkasan error < 24px

- Severity: S4
- Flow / case: F04 / F04-E1
- Screen: S23 (state error)
- Build: `452e54d`  Browser / device: Chrome, 1440px & 390px

Steps
1. Tambah karyawan, klik Simpan dengan form kosong.
2. Jalankan axe (WCAG 2.2 AA).

Expected: tidak ada pelanggaran.
Actual: `target-size` pada tiga link `a[href$="#P2_..."]` di ringkasan error.
Evidence: F04-E1 axe report.
Status: fixed in `f9490fc` (`.r-alert li > a` min-height 24px), di `replica/design/components.css` dan `src/client/components.css`.

### BUG-004: Form yang sama bisa diproses dua kali

- Severity: S3 (proteksi JS mencegahnya pada pemakaian normal; tanpa JS, saat browser mengirim ulang, atau saat replay terjadi duplikasi data)
- Flow / case: F04 / F04-E4b
- Screen: S23
- Build: `452e54d`

Steps
1. Buka form karyawan baru.
2. Kirim POST yang sama dua kali bersamaan (atau ulangi POST setelah berhasil).

Expected: hanya satu yang diproses.
Actual: dua lalu tiga baris "Dobel" tersimpan (`statuses 303 303 rows 2`, `after replay rows 3`).
Evidence: `test/flow.test.ts` "BUG-004".
Suspected cause: belum ada page submission id (direncanakan M2).
Status: fixed in `f9490fc`. Setiap render form membawa token sekali pakai (`__sid`, disimpan di session state, maks. 50 form terbuka per session). Kiriman kedua mendapat 409 "Formulir sudah dikirim".

---

### BUG-006: Nilai radio / checkbox group di luar daftar hilang diam-diam saat simpan

- Severity: S1 (kehilangan data tanpa peringatan)
- Flow / case: F04 / F04-I3
- Screen: S23 (form karyawan, dialog)
- Build: `59f38fe`  Browser / device: integrasi (`node:test`), sama di Chrome

Steps
1. Di database, isi `keahlian = 'SQL:LAMA'` untuk satu karyawan (nilai lama yang tidak ada di daftar KEAHLIAN).
2. Buka form karyawan itu, ubah apa saja (atau tidak sama sekali), klik Simpan.

Expected: nilai `LAMA` tetap terlihat, dan simpan ditolak dengan alasan yang jelas sampai user memutuskan.
Actual: `LAMA` tidak dirender, jadi tidak ikut terkirim; simpan sukses dan `keahlian` menjadi `SQL`.
Evidence: `test/m3.test.ts` "BUG-006" (gagal sebelum fix).
Suspected cause: select sudah menampilkan nilai di luar daftar, tapi radio / checkbox group hanya merender opsi dari LOV.
Status: fixed in `f67722d`. Nilai di luar daftar dirender sebagai opsi tercentang; cek daftar menolak simpan
("pilihan "LAMA" tidak ada di daftar") sampai user menghapus centangnya. Data lama tidak pernah hilang diam-diam.

### BUG-007: Popup LOV / cascade setelah session habis hanya bilang "coba lagi"

- Severity: S3
- Flow / case: F04 / F04-I1
- Screen: page 4 (Mutasi)
- Build: `59f38fe`  Browser / device: Chrome, 1440px & 390px

Steps
1. Login, buka Mutasi.
2. Session berakhir (dihapus / timeout).
3. Klik "Pilih Karyawan dari daftar".

Expected: dibawa ke login, lalu kembali ke Mutasi.
Actual: dialog berisi "Daftar pilihan gagal dimuat. Coba lagi." Mencoba lagi tidak pernah berhasil.
Evidence: `e2e/m3-items.spec.ts` "BUG-007" (gagal sebelum fix).
Status: fixed in `f67722d`. Respons 401 dari endpoint LOV/field memuat ulang halaman; server mengarahkan ke login dengan
alamat kembali. Isian yang belum disimpan hilang, sama seperti F04-E7.

### BUG-005: Kotak popup LOV tampak nonaktif

- Severity: S3 (WCAG 1.4.11 kontras non-teks)
- Flow / case: F04 / F04-I1
- Screen: page 4, field Karyawan
- Build: `59f38fe`  Browser / device: Chrome, 1440px & 390px

Steps: buka Mutasi, bandingkan field Karyawan dengan Departemen asal.
Expected: border sama dengan input lain (`border-input`, 3.89:1).
Actual: border `#DFE3E8` (± 1.3:1) karena gaya umum `.r-input[readonly]`; field terlihat nonaktif.
Evidence: `e2e/m3-items.spec.ts` "BUG-005", screenshot `m3-page4-*.png` sebelum fix.
Status: fixed in `f67722d`.

### BUG-008: Sorotan hasil pencarian LOV bergeser

- Severity: S4
- Flow / case: F04 / F04-I1
- Build: `59f38fe`

Steps: popup LOV berisi "İSTANBUL Ayşe", cari "ayşe".
Expected: `<mark>Ayşe</mark>`. Actual: sorotan bergeser satu huruf, karena `toLocaleLowerCase` mengubah "İ" menjadi dua karakter.
Evidence: `test/m3.test.ts` "BUG-008".
Status: fixed in `f67722d` (regex case-insensitive pada teks asli).

### BUG-009: Builder: dua penyimpanan dari versi yang sama sama-sama "berhasil", satu perubahan hilang diam-diam

- Severity: S2 (perubahan developer hilang tanpa pemberitahuan; jendelanya sempit, tetapi tidak ada cara mengetahuinya)
- Flow / case: F03 / F03-E3, F02 / F02-E4
- Screen: S06 Page Designer, S07 wizard Create Page, S13 properti aplikasi
- Build: `e2cce86`

Steps
1. Developer `admin` dan developer `budi` membuka dua item berbeda di halaman 2 aplikasi contoh (versi sama).
2. Keduanya menekan Simpan pada saat yang hampir bersamaan (tes: dua POST serentak).

Expected: keduanya tersimpan berurutan, atau satu tersimpan dan yang lain mendapat 409 "Aplikasi sudah diubah" dengan isiannya tetap.
Actual: keduanya 303 + pesan "disimpan", tetapi hanya satu label yang ada di aplikasi. Hal yang sama terjadi bila wizard Create Page dan Page Designer menyimpan bersamaan (wizard tidak memeriksa versi sama sekali).
Evidence: `test/f2-edge.test.ts` "two developers saving at the same moment" dan "the page wizard racing a designer save" (gagal sebelum fix: `codes 303,303 saved 1`).
Suspected cause: token versi dicek **sebelum** impor, di luar transaksi impor. Dua request lolos pengecekan, lalu impor kedua menimpa seluruh definisi aplikasi dengan spec yang belum memuat perubahan pertama.
Status: fixed in `03e4211`. `importText` menerima versi yang diharapkan dan mengeceknya di dalam transaksi impor, di bawah advisory lock per aplikasi. Penyimpanan yang basi mendapat 409 dengan isian tetap (designer, properti, wizard halaman) atau pesan "alias sudah dipakai" (wizard aplikasi, impor tanpa "Ganti"). Pesan konflik di designer kini juga menyebut tab lain dan menjelaskan bahwa Simpan lagi berarti menimpa versi terbaru.

### BUG-010: Builder: form dikirim setelah sesi developer berakhir, setelah login dibawa ke beranda

- Severity: S3 (ada jalan lain: buka lagi halamannya dari menu)
- Flow / case: F03 / F03-E4
- Screen: S01 login, S06
- Build: `e2cce86`

Steps
1. Buka Page Designer, biarkan lebih dari 1 jam (batas idle).
2. Ubah label lalu Simpan → halaman login "sesi berakhir".
3. Login.

Expected: kembali ke Page Designer pada komponen yang sama.
Actual: masuk ke beranda builder; developer harus mencari lagi aplikasi, halaman, dan komponennya.
Evidence: `test/f2-edge.test.ts` "session expired while editing" (gagal sebelum fix: `return` = null).
Suspected cause: alamat kembali hanya diisi untuk GET.
Status: fixed in `03e4211`. Untuk POST dipakai Referer, tetapi hanya bila dari host yang sama dan di dalam `/builder` (bukan halaman login). Referer dari situs lain atau dari runtime `/r/...` diabaikan. Isian yang diketik tetap hilang (sama seperti runtime, lihat "To check").

### BUG-011: Builder: teks dari kotak isian tersimpan dengan baris CRLF; ekspor YAML jadi string ber-`\r`

- Severity: S3 (kode tetap berjalan; ekspor sulit dibaca dan diff Git berantakan)
- Flow / case: F03 / checklist checkpoint 3 (ubah kode `posisi_karyawan`)
- Screen: S06 Page Designer (juga properti aplikasi, wizard query SQL, impor tempel)
- Build: `f068525`

Steps
1. Page Designer → halaman 4 → dynamic action `posisi_karyawan`.
2. Ubah atau tempel ulang **Kode PL/pgSQL**, Simpan.
3. **Ekspor YAML**.

Expected: kode diekspor sebagai blok teks (`code: |`) seperti sebelum diubah.
Actual: kode diekspor sebagai string bertanda kutip dengan `\r` di setiap baris (`code: "declare\r\n ..."`).
Evidence: `test/b5.test.ts` "BUG-011" (gagal sebelum fix: kode proses tersimpan dengan `\r\n`).
Suspected cause: browser mengirim isi `<textarea>` dengan baris CRLF (aturan HTML), dan builder menyimpannya apa adanya.
Status: fixed in PR #27. Semua POST ke `/builder` menormalkan `\r\n` dan `\r` menjadi `\n` sebelum diproses, sehingga kode, SQL, HTML, YAML, dan spec yang ditempel di Impor tersimpan dengan LF. Data aplikasi (`/r/...`) tidak diubah.

### BUG-012: Region atau item dengan lebar kolom 1, 2, 5, 7, 10, atau 11 menyusut jadi satu kolom grid

- Severity: S3 (isi tetap ada dan bisa dipakai, tetapi tata letaknya rusak; ada jalan lain: pakai 3/4/6/8/9/12)
- Flow / case: A1 / R-H1 (ditemukan dari tangkapan layar halaman Ringkasan di 1440 px)
- Screen: semua halaman runtime (grid 12 kolom region dan form)
- Build: `c118101` (bug lama, sejak M1)

Steps
1. Dua region di satu baris dengan `col_span: 7` dan `col_span: 5` (`new_row: false` pada yang kedua).
2. Buka di layar lebar.

Expected: kedua region berbagi lebar 7:5.
Actual: keduanya selebar satu kolom grid (±70 px), teksnya turun huruf per huruf.
Evidence: `e2e/regions.spec.ts` R-H1 (gagal sebelum fix: rasio lebar 1, bukan 7:5); `replica/clone-screens/A1-ringkasan-1440.png`.
Suspected cause: CSS hanya punya kelas `r-col-12/9/8/6/4/3`, padahal spec mengizinkan `col_span` 1–12.
Status: fixed in PR #29. Semua kelas `r-col-1` sampai `r-col-12` ada. Item form dengan lebar yang sama ikut benar.

### BUG-013: Wizard Tambah halaman: jenis Kartu dengan Query SQL tidak memunculkan kotak query

- Severity: S3 (kartu dari SQL tidak bisa dibuat lewat layar; ada jalan lain: tulis spec YAML lalu impor)
- Flow / case: F02 / checklist checkpoint 4 bagian D langkah 6
- Screen: S07 wizard Tambah halaman
- Build: `c642f1d` (sejak A1 sesi 1, PR #29)

Steps
1. Beranda aplikasi → **Tambah halaman**.
2. Pilih jenis **Kartu**, lalu **Ambil dari: Query SQL**.

Expected: kotak **Query SQL** tampil, pilihan tabel tersembunyi (sama seperti jenis Report).
Actual: pilihan tabel tetap tampil, kotak Query SQL tidak muncul.
Evidence: tangkapan layar di browser bawaan Claude desktop; `e2e/b4-pages.spec.ts` B4-H3.
Suspected cause: markup sudah menandai pilihan sumber untuk `report cards`, tetapi `rpx.js` hanya memakai pilihan
sumber bila jenisnya `report`.
Status: fixed in PR #35. `rpx.js` kini membaca jenis yang memakai pilihan sumber dari markup (`data-source-choice`).

### BUG-014: Pilihan baris grid master terbawa ke halaman lain dengan static ID sama

- Severity: S3 (grid detail di halaman lain menampilkan anggota baris yang dipilih di halaman pertama; jalan lain: pilih ulang)
- Flow / case: F-IG master-detail / cek browser setelah PR #35
- Screen: Interactive Grid master-detail (aplikasi uji **Uji Grid**, halaman dari wizard)
- Build: `14e0d32`

Steps
1. Di halaman A (grid master `master`, grid detail `detail`), pilih departemen **Keuangan**.
2. Buka halaman B buatan wizard yang juga memakai static ID `master`/`detail`.

Expected: halaman B mulai dari baris master pertamanya sendiri.
Actual: halaman B langsung memilih Keuangan; pencarian, urutan, dan halaman grid juga ikut.
Evidence: browser bawaan Claude desktop; `test/grid-master.test.ts` "the same static ids on another page keep their own selection".
Suspected cause: kunci state sesi hanya memakai static ID (`__gsel_<sid>`, `__ir_<sid>`), padahal static ID unik per halaman, bukan per aplikasi.
Status: fixed in PR #36. Kunci kini `__gsel_<halaman>_<sid>`, `__gmaster_<halaman>_<sid>`, `__ir_<halaman>_<sid>`.

### BUG-015: Kode PL/pgSQL developer bisa keluar dari role workspace

- Severity: S1 (lubang keamanan: developer satu workspace bisa membaca dan mengubah data workspace lain, hash kata sandi
  semua akun, dan, karena server login sebagai `postgres`, menjalankan perintah OS lewat `COPY ... TO PROGRAM`). Bukan
  hanya PL/pgSQL: query report biasa pun bisa, lewat `select set_config('role', 'none', true)`
- Flow / case: keamanan kode developer / ditemukan saat merancang collections (Paket B runtime sesi 2)
- Screen: semua kode PL/pgSQL halaman (proses, validasi fungsi, dynamic action *execute server code*, dynamic content)
- Build: `89d7f43`

Steps
1. Di database uji, sebagai user login server: `create role tmp_a nologin; begin; set local role tmp_a;`
2. `do $$ begin reset role; raise notice '%', current_user; end $$;`

Expected: kode tetap berjalan sebagai `tmp_a` (role workspace), atau `reset role` ditolak.
Actual: `NOTICE: after reset: postgres`. Kode selanjutnya berjalan sebagai user login server.
Evidence: psql di lingkungan sesi Claude, 2026-12-22.
Suspected cause: engine memakai satu pool koneksi yang login sebagai user server (di laptop dan Docker: `postgres`), lalu
`set local role ws_<workspace>` sebelum kode developer. `SET ROLE` di PostgreSQL selalu bisa dibatalkan dengan
`RESET ROLE` atau `SET ROLE NONE` oleh kode yang berjalan di koneksi itu.
Status: fixed in PR #48. Kode developer kini berjalan di koneksi yang **login sebagai role workspace** (pool kecil per
workspace), sehingga `reset role` dan `set_config('role', …)` kembali ke role workspace itu sendiri, `set role postgres`
dan `set session authorization` ditolak. Role `ws_*` mendapat `LOGIN` dan kata sandi acak (migrasi `0015`, `ws create`,
`ws login`) yang disimpan di `rpx.workspaces.db_password`; PostgreSQL hanya menyimpan sidik SCRAM-nya.
`RPX_WS_LOGIN=off` mengembalikan cara lama untuk darurat (dengan peringatan). Tes: `test/workspace-login.test.ts`
(dengan `RPX_WS_LOGIN=off` tes pertama gagal: `postgres/postgres baca:ya setrole:ya sessauth:ya`).

### BUG-016: `set_item` dengan nilai null mengosongkan semua item blok itu

- Severity: S3 (perubahan item lain di blok yang sama hilang diam-diam; jalan lain: isi `''` bukan `null`)
- Flow / case: proses PL/pgSQL / ditemukan saat membangun contoh emp halaman 9
- Screen: semua kode PL/pgSQL yang memanggil `rpx_rt.set_item`
- Build: `89d7f43`

Steps
1. Proses PL/pgSQL: `perform rpx_rt.set_item('P9_EMPNO', null); perform rpx_rt.set_item('P9_PERSEN', null);`
2. Kirim halaman.

Expected: kedua item kosong.
Actual: kedua item tetap berisi nilai lama; item lain yang diisi `set_item` di blok yang sama juga tidak tersimpan.
Evidence: `test/collections.test.ts` "BUG-016: set_item with null empties that item only".
Suspected cause: `jsonb_set` bersifat *strict*: dengan nilai `null` hasilnya `null`, sehingga seluruh peta item menjadi kosong.
Status: fixed in PR #47 (migrasi `0014`): nilai `null` menjadi JSON `null`, hanya item itu yang dikosongkan.

### BUG-017: Riwayat SQL Commands tidak urut dari yang terbaru setelah 10 perintah

- Severity: S3 (urutan riwayat salah; isinya lengkap dan **Pakai lagi** tetap benar)
- Flow / case: checklist manual SQL Commands bagian E, dicoba lewat browser bawaan Claude desktop (workspace `demo`)
- Screen: `/builder/sql`, region **Riwayat**
- Build: `cfd0eca`

Steps
1. Jalankan lebih dari 9 perintah di SQL Commands.
2. Lihat region **Riwayat**.

Expected: perintah terbaru paling atas.
Actual: perintah ke-9 sampai ke-2 tampil di atas, lalu ke-16 sampai ke-10, lalu ke-1 (urut seperti teks: `9` > `16`).
Evidence: `test/sql-commands.test.ts` "history: …" (205 riwayat + 1: yang tampil pertama `select 2`, lalu `select 205`).
Suspected cause: query riwayat `select id::text, … order by id desc`: `order by id` memakai kolom hasil yang sudah bertipe teks.
Status: fixed in PR #61: urut `h.id` (bigint) dari tabel. Ikut diperbaiki: query yang dijalankan dengan kotak commit
tercentang tidak lagi ditandai *commit* di riwayat, dan pesan penolakan `SET ROLE`/`VACUUM` menyebut alasannya sendiri
(sebelumnya menyuruh mencentang commit).

### BUG-018: Bandingkan versi menampilkan nilai bawaan yang ditulis lengkap sebagai perubahan

- Severity: S3 (ringkasan dan diff tetap memuat perubahan yang benar, tetapi tertimbun perubahan yang tidak ada)
- Flow / case: checklist checkpoint 8 bagian C, dicoba lewat browser bawaan Claude desktop (workspace `demo`, aplikasi emp)
- Screen: `/builder/apps/emp/versions/diff`
- Build: `6699f8d`

Steps
1. Impor spec tulisan tangan (mis. `examples/emp/app.yaml` lewat `demo setup` atau `rpx app import`).
2. Page Designer halaman 2, ubah **Label** item `P2_NAMA`, **Simpan**.
3. Beranda aplikasi → **Bandingkan versi**.

Expected: satu perubahan (*Item P2_NAMA (label)*), satu baris dihapus dan satu ditambah.
Actual: 10 perubahan (juga `dialog_size`, `col_span` P2_KEAHLIAN dan P2_FOTO, `error_msg` validasi halaman 4, `sort` empat
region grid/IR, *urutan authorization*) dan *+273 baris ditambah, −275 baris dihapus*.
Evidence: `test/spec-diff.test.ts` "BUG-018: …"; impor lalu ekspor spec emp tanpa perubahan apa pun sudah memberi 9
perubahan yang sama.
Suspected cause: spec tulisan tangan menulis nilai bawaan (`dialog_size: md`, `col_span: 12`, `dir: asc`) dan tidak menulis
`error_msg`, sedangkan Ekspor membuang atau mengisinya dan mengurutkan otorisasi; perapian hanya mem-parse lalu menulis
ulang teks, jadi nilai bawaan dan urutan kunci tetap berbeda.
Status: fixed in PR #65: setiap versi diimpor sebagai aplikasi sementara di dalam transaksi, diekspor, lalu dibatalkan
(tidak ada yang tersimpan, aplikasi asli tidak dikunci), sehingga kedua sisi persis berbentuk Ekspor. Versi yang tidak
bisa diimpor lagi (mis. skema tidak ada) dibandingkan dengan cara lama dan halaman memberi catatan.

### BUG-019: Tombol region keluar dari layar di ponsel

- Severity: S3 (tombol tidak bisa diklik di layar sempit; jalan lain: putar layar atau kurangi jumlah tombol di region)
- Flow / case: dynamic action DA5, aplikasi uji `e2e/da2-app.yaml` (lima tombol di satu region), e2e DAJ-H2 di 390 px
- Screen: semua halaman runtime dan builder (`.r-region__footer`)
- Build: `7d87dc5` (sejak M1)

Steps
1. Region dengan lima tombol berlabel sedang (mis. *Muat ulang jumlah*, *Picu event*, *Fungsi gagal*, *Fungsi async*,
   *Buka dialog*).
2. Buka di lebar 390 px.

Expected: tombol yang tidak muat turun ke baris berikutnya.
Actual: semua tombol tetap satu baris; yang paling kiri keluar dari layar (Playwright: *element is outside of the
viewport*), halaman tidak bisa digeser ke sana.
Evidence: `e2e/da-events.spec.ts` DAJ-H2 [mobile] (gagal sebelum perbaikan).
Suspected cause: `.r-region__footer` adalah flex tanpa `flex-wrap`.
Status: fixed in PR #66: `flex-wrap: wrap` di `src/client/components.css` dan `replica/design/components.css`.

### BUG-020: Menyimpan Properti aplikasi merusak file JavaScript aplikasi

- Severity: S2 (fungsi aplikasi berhenti bekerja tanpa pesan error saat menyimpan; versi lama masih ada di Riwayat impor)
- Flow / case: S13 Properti aplikasi, aplikasi emp
- Screen: `/builder/apps/<alias>/properties`
- Build: `271b711` (sejak DA5, PR #66)

Steps
1. Buka **Properti aplikasi** pada aplikasi yang punya file JavaScript lebih dari satu baris.
2. Klik **Simpan** tanpa mengubah apa pun, lalu buka halaman **JavaScript** atau Ekspor YAML.

Expected: file JavaScript tidak berubah.
Actual: semua baris tergabung menjadi satu. File emp diawali komentar `//`, jadi seluruh isinya menjadi komentar.
Evidence: `test/b5.test.ts` "BUG-020: …" (gagal sebelum perbaikan).
Suspected cause: kunci `javascript` ikut dibuatkan isian satu baris dari skema, dan browser membuang pergantian baris di
`<input>`.
Status: fixed in PR #68: `javascript` hanya diubah di halamannya sendiri, dan isian teks yang nilainya lebih dari satu baris memakai
`<textarea>`. File yang sudah rusak dipulihkan dengan menyalin isinya dari versi lama di Riwayat impor ke halaman
**JavaScript**.

## To check (belum direproduksi sebagai bug)

- ~~**Pesan pemeriksaan spec masih berbahasa Inggris**~~: **ditangani sebagian 2026-11-30.** Pesannya tetap sama dengan `rpx app check` (satu bahasa untuk CLI dan builder, nama kunci YAML tetap terbaca). Di bawah setiap daftar masalah spec di builder (Page Designer, Tambah halaman, Impor) kini ada keterangan berbahasa Indonesia dan daftar arti istilah yang paling sering muncul. Terjemahan penuh ke-82 pesan menunggu keputusan.
- ~~**Posisi saat ini tidak dikosongkan saat kode server gagal**~~: **ditangani 2026-11-30.** Saat `execute_server_code` gagal, item di `items_to_return` dikosongkan di browser supaya tidak menampilkan nilai milik panggilan sebelumnya (e2e DA-H7).
- ~~**Isian builder hilang saat sesi developer berakhir**~~ (lanjutan BUG-010): **ditangani 2026-11-15.** Aktivitas di halaman (mengetik, mengeklik) kini memperpanjang sesi, sehingga sesi tidak habis di tengah mengisi form. Tab yang hanya terbuka tetap berakhir setelah 1 jam, dan batas 8 jam sejak login tetap.
- **Query SQL report di wizard Create Page hanya dideskripsikan** (`limit 0`), tidak dijalankan. Query yang lambat (`pg_sleep`) tetap diterima dan baru dihentikan saat runtime oleh `statement_timeout` 30 detik. Disengaja, tapi developer tidak mendapat peringatan saat membuat halaman.
- ~~**Isian hilang saat session kedaluwarsa**~~ (F04-E7): **ditangani 2026-11-15** dengan cara yang sama (keep-alive berbasis aktivitas, juga di dalam form dialog). Yang tersisa: form yang ditinggal lebih dari batas idle tetap kehilangan isiannya.
- ~~**Access log memuat argumen URL**~~: **ditangani 2026-11-15.** Log akses hanya mencatat nama argumen, nilainya diganti `*`.
- ~~**Format angka** di report memakai `to_char` + `replace` di SQL contoh.~~ **ditangani**: kolom report punya `format` (M3); isian item berformat menyusul di PR #36.
- **Switch pada kolom boolean yang boleh null**: nilai `null` tampil sebagai "off" dan tersimpan sebagai `N` (false) saat form disimpan. Untuk kolom `not null` (contoh: `aktif`) tidak masalah. Untuk kolom nullable, pakai radio Ya/Tidak/(kosong).
- **Refresh setelah error validasi** mengirim ulang POST lama → halaman 409 "Formulir sudah dikirim". Ketikan tidak hilang di browser (Back), tapi pesannya bisa membingungkan. Perilaku token sekali pakai ini disengaja (BUG-004).
- **Nilai checkbox group yang mengandung `:`** tidak bisa dibedakan dari pemisah. Belum ada di data contoh; spec check bisa menolak `return` ber-`:` pada LOV yang dipakai checkbox group.
- ~~**Angka dengan pemisah ribuan** (`7.250.000`) ditolak dengan "pakai titik untuk desimal".~~ **ditangani di PR #36**: item `number` dengan `format: number|integer` menerima `7.250.000` dan `1.234,5`; item tanpa format tetap memakai titik desimal.

