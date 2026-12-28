# Test plan: pandawapex (Fase 1: M0–M4 + M3, backend)

Build: `f146862` (branch `build/e2e`)  Date: 2026-11-13  Env: lokal, PostgreSQL 16, seed `examples/emp`, Chrome 1440×900 dan 390×844

Yang dites adalah **clone kita sendiri** (`npm run e2e`, `npm test`), bukan Oracle APEX.

## Cakupan per flow (dari `recon.md`)

| flow | status build | dites |
| --- | --- | --- |
| **F01 buat app dari tabel (builder)** | B3 wizard Create App | ✅ e2e (8 aksi) + integrasi |
| **F02 tambah page Report+Form (builder)** | B4 wizard Create Page | ✅ e2e (3 aksi) + integrasi |
| **F03 Page Designer** | B5 Page Designer + properti aplikasi | ✅ e2e + integrasi |
| **F04 end user edit data (core loop)** | M1 + M3 (item & LOV) + M4 (dialog) | ✅ e2e + integrasi |
| F05 personalisasi IR | M4 (dasar) + saved report dan pilihan kolom (2026-12-18) | ✅ e2e + integrasi |
| F06 Interactive Grid | Fase 2 | — |
| **F07 mengamankan app** | autentikasi (akun + SSO) + authorization scheme (M2) | ✅ |
| **F08 promosi DEV→PROD** | sebagian: import spec | ✅ import ulang saat user aktif |
| **F09 navigasi + session state** | M1 | ✅ e2e + integrasi |
| F10 debugging | M5 | — |

## Kasus

`auto`: **e2e** = Playwright (`e2e/*.spec.ts`, dijalankan di desktop dan mobile), **int** = `node:test` terhadap PostgreSQL (`test/*.test.ts`), **manual**.
Setiap tes e2e otomatis gagal bila ada console error atau respons 5xx, dan layar utama dipindai axe (WCAG 2.2 A/AA).

| case | flow | type | langkah | yang diharapkan | auto | hasil |
| --- | --- | --- | --- | --- | --- | --- |
| F04-H1 | F04 | happy | login → cari → buka baris → ubah jabatan → Simpan | kembali ke daftar, pesan sukses, DB berubah; axe bersih di report & form | e2e | ✅ |
| F04-H2 | F04 | happy | Tambah karyawan → isi → Simpan | baris baru, tombol Hapus tidak tampil saat form baru | e2e, int | ✅ |
| F04-H3 | F04 | happy | Hapus → batal, lalu Hapus → setuju | batal = tetap ada; setuju = terhapus; teks konfirmasi benar | e2e, int | ✅ |
| F04-E1 | F04 | edge: input kosong | Simpan form kosong | 3 error inline, ringkasan error difokus, link ke field, axe bersih | e2e, int | ✅ (setelah BUG-003) |
| F04-E2 | F04 | edge: aksen, emoji, panjang | nama `Ñoño Dédé Śrī 😀` + padding sampai 120 unit | tersimpan utuh, pesan sukses benar, tanpa scroll horizontal | e2e | ✅ |
| F04-E3 | F04 | edge: input sangat panjang | lewati `maxlength` browser, kirim 500 karakter | ditolak server dengan pesan field | e2e, int | ✅ (setelah BUG-001) |
| F04-E4 | F04 | edge: double click | dobel klik Simpan pada form baru | tepat satu baris | e2e | ✅ |
| F04-E4b | F04 | edge: double POST tanpa JS / replay | kirim POST yang sama 2× bersamaan, lalu sekali lagi | satu diproses, sisanya 409, tetap 1 baris | int | ✅ (setelah BUG-004) |
| F04-E5 | F04 | edge: dua tab sekaligus | tab A & B buka baris yang sama, A simpan, B simpan | B dihentikan "Data diubah pengguna lain", data A utuh | e2e, int | ✅ |
| F04-E6 | F04 | edge: tombol back | simpan, lalu Back | form tampil dengan data baru, tidak ada kiriman ulang | e2e | ✅ |
| F04-E7 | F04 | edge: session kedaluwarsa | session dihapus saat form terbuka, lalu Simpan | ke login "Sesi Anda berakhir", setelah login kembali ke form | e2e | ✅ (isian yang belum tersimpan hilang, lihat "to check") |
| F04-E8 | F04 | edge: keyboard saja | login, Tab ke baris, Enter, Simpan | flow selesai tanpa mouse | e2e | ✅ |
| F04-E9 | F04 | negatif: record dihapus | baris dihapus orang lain saat form terbuka, lalu Simpan | "Data sudah tidak ada", tidak ada error 500 | e2e | ✅ |
| F04-E10 | F04 | edge: lebar mobile | semua kasus F04 di 390px | lulus, tanpa scroll horizontal halaman | e2e (mobile) | ✅ |
| F04-N1 | F04 | negatif: kata sandi salah | salah kata sandi; user tak dikenal | pesan generik yang sama; axe bersih di login | e2e, int | ✅ |
| F04-N2 | F04 | negatif: akun dikunci | 5× salah | akun terkunci, login benar pun ditolak | e2e, int | ✅ |
| F04-N3 | F04 | negatif: rate limit | > batas login per menit dari 1 IP | 429 dengan halaman ramah | int | ✅ |
| F04-N4 | F04 | negatif: XSS | data berisi `<script>` | tampil sebagai teks; CSP `script-src 'self'` | int | ✅ |
| F04-N5 | F04 | negatif: ubah PK tersembunyi | ganti `P2_EMPNO` di form | 403 checksum | int | ✅ |
| F04-N6 | F04 | negatif: CSRF / tombol palsu | POST tanpa token; `REQUEST=DROP` | 403; 400 | int | ✅ |
| F04-N7 | F04 | negatif: proses gagal | PL/pgSQL `raise exception` | seluruh perubahan di-rollback, pesan proses tampil | int | ✅ |
| F04-N8 | F04 | negatif: token versi palsu/hilang | kirim tanpa `__rv` / dengan token palsu | ditolak sebagai lost update | int | ✅ |
| F04-I1 | F04 | happy: item & LOV | mutasi: departemen asal → popup LOV (cari, panah, Enter) → radio departemen tujuan → jabatan ter-refresh → tanggal-jam → setujui → Proses | tersimpan, pesan sukses; axe bersih di page dan saat dialog LOV terbuka | e2e, int | ✅ |
| F04-I2 | F04 | edge: cascade & keyboard | pilih karyawan, ganti departemen asal; Esc di dialog LOV | anak dikosongkan; Esc menutup daftar saja, fokus kembali ke field | e2e | ✅ |
| F04-I3 | F04 | happy: switch & checkbox group di modal | matikan Aktif, centang 2 keahlian, pilih Magang | DB: `aktif=false`, `keahlian='SQL:APEX'` | e2e, int | ✅ |
| F04-I4 | F04 | negatif: nilai di luar daftar | POST departemen 999, status palsu, keahlian palsu, switch "mungkin" | 422 dengan pesan per field, tidak ada yang tersimpan | int | ✅ |
| F04-I5 | F04 | negatif: endpoint LOV | tanpa session; user tanpa grup SDM; item page lain; parent hidden ditimpa lewat URL | 401; 403; 404; parent diabaikan | int | ✅ |
| F04-I6 | F04 | negatif: XSS di nilai LOV | nama karyawan berisi `<img onerror>` muncul di popup LOV dan sorotan | tampil sebagai teks | int | ✅ |
| F04-I7 | F04 | edge: zona waktu & DST | `timestamptz` lewat item datetime di app `Europe/Amsterdam`; simpan tanpa ubah; jam di celah DST | tampil 08:00 (CEST); tersimpan tetap; 02:30 → 03:30 | int | ✅ |
| F04-I8 | F04 | edge: nilai lama di luar daftar | `keahlian = 'SQL:LAMA'`, buka lalu simpan | `LAMA` tampil tercentang, simpan ditolak dengan alasan, data utuh | int | ✅ (setelah BUG-006) |
| F04-I9 | F04 | edge: session habis saat memilih | hapus session, buka popup LOV | ke login, lalu kembali ke Mutasi | e2e | ✅ (setelah BUG-007) |
| F04-I10 | F04 | edge: kontras & huruf khusus | border popup LOV; cari "ayşe" di "İSTANBUL Ayşe" | border = input lain; sorotan tepat | e2e, int | ✅ (setelah BUG-005, BUG-008) |
| F07-H1 | F07 | happy: SSO | tombol "Masuk dengan akun KCSI" → IdP → callback | masuk, kembali ke page yang diminta, grup tersimpan; tanpa form kata sandi; axe bersih | e2e, int | ✅ (mock IdP) |
| F07-H2 | F07 | happy: login kedua | SSO lagi dengan sub sama | akun yang sama, grup diperbarui | int | ✅ |
| F07-N1 | F07 | negatif: domain lain | akun `@contoh.com` | ditolak "tidak diizinkan" | e2e, int | ✅ |
| F07-N2 | F07 | negatif: state palsu / replay | ubah `state`; ulang callback | ditolak; replay ke login | int | ✅ |
| F07-N3 | F07 | negatif: callback di browser lain | buka callback tanpa session pemulai | tidak ada yang login | int | ✅ |
| F07-N4 | F07 | negatif: nama bentrok | SSO dengan username = akun lokal | 409, tidak digabung | int | ✅ |
| F07-N5 | F07 | negatif: secret belum diisi | env var kosong | halaman "Konfigurasi SSO belum lengkap" | int | ✅ |
| F07-M1 | F07 | manual: IdP sungguhan | login dengan Entra ID / Google Workspace KCSI | sama dengan F07-H1 | manual | ⏳ butuh app registration KCSI |
| F08-H1 | F08 | happy | import ulang spec (judul page berubah) saat user login | judul baru tampil setelah reload, user tetap login | e2e | ✅ |
| F09-H1 | F09 | happy | link baris → form; breadcrumb kembali | argumen item hilang dari URL, pencarian tetap diingat | e2e | ✅ |
| F09-H2 | F09 | happy | paging maju/mundur | "Baris 6–…", lalu kembali "Baris 1–5" | e2e, int | ✅ |
| F09-H3 | F09 | happy | menu → Tentang aplikasi | `&APP_USER.` tersubstitusi; axe bersih | e2e | ✅ |
| F09-E1 | F09 | edge: hasil kosong | cari yang tidak ada | empty state "Tidak ada data yang cocok"; axe bersih | e2e, int | ✅ |
| F09-E2 | F09 | edge: mobile drawer | buka/tutup navigasi, Esc | `aria-expanded` benar, fokus kembali ke tombol | e2e (mobile) | ✅ |
| F09-E3 | F09 | edge: back setelah logout | logout → Back → reload | tetap di login, data tidak tampil | e2e, int | ✅ |
| F09-E4 | F09 | edge: keyboard mobile | Tab dari atas saat drawer tertutup | fokus tidak masuk ke link drawer | e2e (mobile) | ✅ (setelah BUG-002) |
| F09-N1 | F09 | negatif: link diubah | ganti nilai item di URL | 403 "Checksum tidak cocok"; axe bersih | e2e, int | ✅ |
| F09-N2 | F09 | negatif: link dari session lain | buka link milik user lain | 403 | int | ✅ |
| F09-N3 | F09 | negatif: page tidak ada | `/r/e2e/emp/4242` | 404 ramah | e2e, int | ✅ |

## Ringkasan run terakhir

- **e2e**: 52 kasus (26 × 2 viewport), 50 dijalankan, **50 lulus**, 2 di-skip (kasus khusus mobile di proyek desktop).
- **integrasi/unit**: **43 lulus** (`npm test`).
- **manual**: 1 tertunda (F07-M1, IdP sungguhan).

## Tidak dites (alasan)

- Jaringan lambat / offline: aplikasi server-rendered tanpa mode offline. Perilakunya mengikuti browser.
- Zona waktu / DST: dites di F04-I7 (integrasi). Belum dites: user yang zona waktu browsernya berbeda dari zona waktu app; semua jam tampil dalam zona waktu app.
- Screen reader sungguhan (NVDA/VoiceOver): baru dicek otomatis lewat axe dan label/role di selector. Pengecekan manual masih diperlukan.
- Data user lain: aplikasi contoh tidak punya kepemilikan baris, jadi semua user melihat semua karyawan (by design). Isolasi antar-session dites lewat checksum/CSRF/lost update.

## Tambahan setelah modal + Interactive Report (2026-11-13)

| case | flow | type | yang diharapkan | auto | hasil |
| --- | --- | --- | --- | --- | --- |
| F04-H1..E9 | F04 | semua kasus F04 di atas, kini lewat **dialog** | sama, plus dialog tertutup dan daftar ter-refresh di tempat | e2e | ✅ |
| F04-E6' | F04 | edge: Esc / Batal | dialog tertutup tanpa menyimpan, fokus kembali ke link baris | e2e | ✅ |
| F04-E7' | F04 | edge: session habis di dalam dialog | seluruh jendela ke login, setelah login kembali ke daftar | e2e, int | ✅ |
| F05-H1 | F05 | happy | sort kolom (aria-sort), filter via panel → chip, unduh CSV, hapus chip | e2e, int | ✅ |
| F05-H2 | F05 | happy | XLSX valid, angka tersimpan sebagai angka | int | ✅ |
| F05-E1 | F05 | edge: nilai filter salah | pesan "harus angka" tampil setelah redirect, sekali | e2e, int | ✅ |
| F05-E2 | F05 | edge: tanpa hasil | empty state + tautan hapus pencarian & filter | e2e | ✅ |
| F05-N1 | F05 | negatif: injeksi | `%`, `' or 1=1 --`, kolom sort/filter palsu tidak berpengaruh | int | ✅ |
| F05-N2 | F05 | negatif: formula di CSV | sel `=…`/`-…` diawali `'` | int | ✅ |
| F05-N3 | F05 | negatif: unduh tanpa session / region salah | 303 ke login / 404 | int | ✅ |
| F05-H3 | F05 | happy: saved report | pilih kolom, simpan laporan pribadi, buka laporan utama, buka lagi, hapus (konfirmasi); keyboard + axe | e2e, int | ✅ |
| F05-H4 | F05 | happy: laporan default dan utama | laporan pribadi "Buka saat saya masuk" dibuka di sesi baru; laporan utama oleh developer jadi titik awal pengguna lain | int | ✅ |
| F05-E3 | F05 | edge: nama dan kolom | nama ganda (tanpa beda huruf), nama kosong, tanpa kolom dipilih, kolom yang dihapus dari spec setelah laporan disimpan | int | ✅ |
| F05-N4 | F05 | negatif: hak laporan | laporan pribadi orang lain tidak bisa dibuka/dihapus lewat id; publik hanya untuk grup yang diizinkan; laporan utama hanya developer; token CSRF salah 403 | e2e, int | ✅ |

Run terakhir: e2e 58/58 lulus, 2 di-skip (60 kasus), integrasi 66/66.

## Run sebelum pilot (2026-11-13, build `59f38fe` → `f67722d`, M0–M4 + M3)

| | jumlah | lulus | gagal | catatan |
| --- | ---: | ---: | ---: | --- |
| e2e (Playwright, desktop + 390 px) | 70 | 68 | 0 | 2 di-skip (kasus khusus mobile di proyek desktop); setiap tes: tanpa console error / 5xx, axe WCAG 2.2 AA |
| integrasi / unit (`npm test`) | 83 | 83 | 0 | PostgreSQL 16, satu database per file tes |
| manual | 1 | — | — | F07-M1 (IdP KCSI sungguhan) masih menunggu app registration |

Bug baru: **4** (S1 ×1, S3 ×2, S4 ×1), semuanya **fixed** dengan tes yang gagal dulu (`f67722d`). Bug terbuka S1/S2: **0**.
Satu tes e2e baru (F04-I1) sempat gagal di run penuh karena bergantung pada jumlah karyawan yang diubah spec lain; diperbaiki dengan
membandingkan ke database.

## Pilot DEMO Permintaan Barang (2026-11-13)

| case | flow | type | yang diharapkan | auto | hasil |
| --- | --- | --- | --- | --- | --- |
| PILOT-H1 | F04 | happy: permintaan → baris → submit → approve | nomor REQ-YYYY-NNNN, status SUBMITTED lalu APPROVED; axe bersih di report, dialog baris, inbox | e2e, int | ✅ |
| PILOT-H2 | F04 | happy: approval 2 level | > 10 jt: MANAGER lalu DIRECTOR; manager tidak bisa mengambil langkah direktur (tombol tidak ada, POST 400) | int | ✅ |
| PILOT-H3 | F04 | happy: home | KPI, chart pie & bar dengan tabel alternatif; axe bersih | e2e, int | ✅ |
| PILOT-E1 | F04 | edge: submit tanpa baris | "Permintaan belum memiliki baris item.", status tetap DRAFT | int | ✅ |
| PILOT-E2 | F04 | edge: terkunci setelah submit | field tampil sebagai teks, nilai kiriman diabaikan, Apply/Submit tidak ada; baris tidak bisa diubah | int | ✅ |
| PILOT-E3 | F04 | edge: setelah approved | hanya status yang bisa diubah (APPROVED → FULFILLED), keperluan tetap | int | ✅ |
| PILOT-E4 | F04 | edge: reject | tanpa catatan ditolak; dengan catatan → REJECTED, bisa diubah dan diajukan lagi | int | ✅ |
| PILOT-N1 | F07 | negatif: maker-checker | manager tidak bisa menyetujui permintaannya sendiri | int | ✅ |
| PILOT-N2 | F07 | negatif: tanpa role | user tanpa role ditolak scheme aplikasi; role baru dari admin berlaku di page view berikutnya | int | ✅ |
| PILOT-N3 | F07 | negatif: menu & tombol per role | Administration hanya ADMIN, Create item hanya WAREHOUSE, form permintaan bukan untuk WAREHOUSE | int | ✅ |

Run: integrasi 93/93, e2e 72/72 (2 di-skip). Bug baru dari axe: tabel scroll tidak bisa difokus keyboard, diperbaiki (lihat build-log).


## Fase 2 B1: builder (2026-11-13)

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| B1-H1 | builder | happy | login developer → beranda → cari aplikasi → buat → ekspor → impor balik (ganti) → hapus; axe bersih di setiap layar | e2e (2 viewport), int | ✅ |
| B1-H2 | builder | happy | ekspor → impor → ekspor menghasilkan teks spec yang sama; metadata 16 tabel identik (emp, DEMO, kitchen sink) | int | ✅ |
| B1-E1 | builder | edge: tanpa sesi | GET ke halaman builder → login lalu kembali ke alamat semula; alamat kembali di luar `/builder` diabaikan | int | ✅ |
| B1-E2 | builder | edge: idle 1 jam / logout / cookie lama dipakai ulang | kembali ke login dengan pesan sesi berakhir | int | ✅ |
| B1-E3 | builder | edge: impor alias yang sudah ada | 409, spec tetap di kotak; dengan centang "Ganti" berhasil, riwayat bertambah | e2e, int | ✅ |
| B1-E4 | builder | edge: impor YAML rusak / spec tidak valid / skema bukan milik workspace | 422 dengan daftar masalah, tidak ada yang tersimpan | int | ✅ |
| B1-E5 | builder | edge: textarea mengirim CRLF | diimpor sama dengan LF | int | ✅ |
| B1-E6 | builder | edge: cari `%` | dicari harfiah, bukan wildcard | int | ✅ |
| B1-E7 | builder | edge: keyboard saja | login dan keluar tanpa mouse | e2e | ✅ |
| B1-N1 | builder | negatif: sandi salah / workspace salah / akun aplikasi | satu pesan yang sama, 401 | e2e, int | ✅ |
| B1-N2 | builder | negatif: 5 kali salah | akun dikunci; `rpx dev add` membuka; akun dikunci → sesi terbuka hilang | int | ✅ |
| B1-N3 | builder | negatif: data workspace lain | daftar kosong; buka, ekspor, hapus aplikasi workspace lain → 404 | int | ✅ |
| B1-N4 | builder | negatif: POST tanpa token CSRF | login 403, hapus 403 | int | ✅ |
| B1-N5 | builder | negatif: hapus dengan alias salah | 422, aplikasi tetap ada | e2e, int | ✅ |
| B1-N6 | builder | negatif: unduh versi milik aplikasi lain / id tidak valid | 404 | int | ✅ |

Run: `npm test` 108/108, e2e 76/76 (2 skip, sama seperti sebelumnya). Bug baru: tidak ada.

## Fase 2 B2: kelola akun (2026-11-14)

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| B2-H1 | akun | happy: pengguna aplikasi | tambah dengan grup → atur ulang sandi → kunci → buka → hapus; akun baru bisa login ke aplikasi workspace; axe bersih | e2e (2 viewport), int | ✅ |
| B2-H2 | akun | happy: developer | administrator menambah developer, menjadikannya administrator, menghapusnya; axe bersih | e2e, int | ✅ |
| B2-H3 | akun | happy: ganti sandi sendiri | sandi baru berlaku, sesi lain berakhir, sesi ini tetap | int | ✅ |
| B2-E1 | akun | edge: grup berubah saat pengguna sedang login | akses ke halaman ber-grup langsung berubah (diberi dan dicabut) tanpa login ulang | int | ✅ |
| B2-E2 | akun | edge: banyak pengguna, cari `%` | paging 50 per halaman; `%` dicari harfiah | int | ✅ |
| B2-E3 | akun | edge: developer dinaikkan / diturunkan saat sesinya terbuka | menu dan akses Developer berubah di request berikutnya | int | ✅ |
| B2-N1 | akun | negatif: isian salah | nama dipakai, email salah, sandi < 10, konfirmasi beda, nama grup berspasi, sandi baru sama dengan lama → 422 dengan pesan per field | e2e, int | ✅ |
| B2-N2 | akun | negatif: reset / kunci | sesi pengguna berakhir; sandi lama ditolak; akun terkunci ditolak login | int | ✅ |
| B2-N3 | akun | negatif: developer biasa | halaman dan POST Developer → 403, tidak ada perubahan | int | ✅ |
| B2-N4 | akun | negatif: administrator pada akun sendiri | kunci, turunkan, hapus diri sendiri → dialihkan ke Akun saya, tidak ada perubahan | int | ✅ |
| B2-N5 | akun | negatif: workspace lain / id tidak valid / tanpa token CSRF | 404 / 404 / 403 | int | ✅ |
| B2-N6 | akun | negatif: sandi sekarang salah | 422, ringkasan error difokuskan | e2e, int | ✅ |

Run: `npm test` 117/117, e2e 80/80 (2 skip). Bug baru: tidak ada.

## Fase 2 B3: wizard Create App (2026-11-15)

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| B3-H1 | F01 | happy | beranda builder → Buat aplikasi → nama → centang tabel → Buat → Jalankan → login → Interactive Report tampil, ≤ 8 aksi; Tambah lewat form dialog berhasil; axe bersih | e2e (2 viewport), int | ✅ (8 aksi) |
| B3-H2 | F01 | happy: tiga tabel | 5 halaman (2 report + form, 1 report saja), menu per tabel, FK tampil sebagai nama, enum/timestamp/boolean/textarea di form, baris tersimpan dengan default kolom | int | ✅ |
| B3-H3 | F01 | happy: batasi ke grup | anggota grup bisa membuka; bukan anggota 403 dengan pesan grup | int | ✅ |
| B3-E1 | F01 | edge: tabel tanpa PK, PK komposit tanpa default, view, kolom wajib bytea, tanpa hak tulis | report saja, dengan alasan tertulis | int, e2e | ✅ |
| B3-E2 | F01 | edge: tanpa hak SELECT, nama tabel campur huruf besar | checkbox nonaktif dengan alasan; dikirim paksa → ditolak | int | ✅ |
| B3-E3 | F01 | edge: tanpa tabel dipilih | satu halaman beranda kosong; beranda aplikasi memberi tahu bila belum ada pengguna aplikasi | int | ✅ |
| B3-E4 | F01 | edge: tanpa JavaScript, ganti skema | tombol "Tampilkan tabel" lewat GET; token CSRF dibuang dari alamat (303), isian tetap | int | ✅ |
| B3-N1 | F01 | negatif: alias bentrok, grup tidak valid, > 10 tabel, tabel yang tidak ada | 422 dengan pesan, pilihan tetap tercentang, ringkasan error difokuskan, tidak ada aplikasi dibuat | e2e, int | ✅ |
| B3-N2 | F01 | negatif: kolom wajib dikosongkan di form hasil wizard | 422 | int | ✅ |

Run: `npm test` 124/124 (3× berturut-turut setelah perbaikan listener pool), e2e 84/84 (2 skip). Bug baru: 1 (tes kadang gagal saat
teardown karena pool tanpa listener `error`; juga berisiko di produksi), diperbaiki.

## Fase 2 B4: wizard Create Page (2026-11-15)

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| B4-H1 | F02 | happy | beranda aplikasi → Tambah halaman → pilih tabel → Tambah: halaman N dan N+1, menu, riwayat versi `dev:admin`; pengguna aplikasi menambah baris lewat form; ≤ 6 aksi; axe bersih | e2e (2 viewport), int | ✅ (3 aksi) |
| B4-H2 | F02 | happy: report dari SQL | kolom dan tipe dari query, bind item boleh, titik koma di akhir dibuang; halaman tampil dengan data | e2e, int | ✅ |
| B4-H3 | F02 | happy: form saja | halaman biasa, kembali ke halaman pilihan setelah simpan; LOV lama dengan nama sama tidak ditimpa (`DEPARTEMEN_2`) | int | ✅ |
| B4-H4 | F02 | happy: halaman kosong | alias dari nama, menu dengan ikon dokumen | int | ✅ |
| B4-E1 | F02 | edge: query salah / tanpa alias / kolom ganda / tanpa hak | pesan dari PostgreSQL atau penjelasan; tidak ada halaman dibuat | e2e, int | ✅ |
| B4-E2 | F02 | edge: query yang mengubah data | `delete`, `select 1; delete`, CTE `delete … returning` ditolak, jumlah baris tidak berubah | int | ✅ |
| B4-E3 | F02 | edge: isian dan pilihan tetap setelah error | jenis, sumber SQL, nama tetap; ringkasan error difokuskan | e2e, int | ✅ |
| B4-N1 | F02 | negatif: nomor halaman dipakai / 0 / bukan angka / N+1 dipakai | 422, menyebut nomor bebas berikutnya | int | ✅ |
| B4-N2 | F02 | negatif: tabel tanpa form untuk jenis form, tabel tidak ada, halaman kembali tidak ada, jenis tidak dikenal | 422 dengan alasan | int | ✅ |
| B4-N3 | F02 | negatif: aplikasi workspace lain, tanpa token CSRF | 404, 403 | int | ✅ |

Run: `npm test` 132/132, e2e 86/86 (2 skip). Bug baru: tidak ada.

## Fase 2 B5: Page Designer + properti aplikasi (2026-11-15)

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| B5-H1 | F03 | happy | buka halaman dari beranda aplikasi → pilih item di pohon → ubah label dan bantuan → simpan → pesan sukses; tampil di aplikasi yang berjalan; axe bersih | e2e (2 viewport), int | ✅ |
| B5-H2 | F03 | happy: struktur | tambah region/item/tombol/validasi/proses/branch, naik/turun, hapus; urutan tersimpan | e2e, int | ✅ |
| B5-H3 | F03 | happy: YAML dan halaman | kondisi tombol lewat YAML; ukuran dialog dan judul halaman; region di halaman tidak hilang | int | ✅ |
| B5-H4 | S13 | happy: properti aplikasi | nama dan substitution strings tersimpan, halaman tidak tersentuh; axe bersih | e2e, int | ✅ |
| B5-H5 | F08 | happy: setelah banyak perubahan | ekspor → impor → ekspor tetap sama | int | ✅ |
| B5-E1 | F03 | edge: dua developer | simpan kedua ditolak 409, isian tetap, perubahan pertama utuh | int | ✅ |
| B5-E2 | F03 | edge: komponen yang tidak ada di URL | jatuh ke properti halaman; halaman tidak ada 404 | int | ✅ |
| B5-N1 | F03 | negatif: isian salah | YAML rusak, field wajib kosong, bukan angka, nama item tidak cocok nomor halaman, lebar kolom 20, nomor halaman diubah → 422, tidak ada yang tersimpan, ringkasan difokuskan | e2e, int | ✅ |
| B5-N2 | F03 | negatif: hapus yang masih dirujuk | item yang dipakai link report, halaman yang dirujuk, halaman beranda → ditolak dengan alasan | int | ✅ |
| B5-N3 | F03 | negatif: konfirmasi salah | nomor halaman salah → tidak dihapus | int | ✅ |
| B5-N4 | F03 | negatif: workspace lain, tanpa token CSRF | 404, 403 | int | ✅ |

Run: `npm test` 142/142, e2e 90/90 (2 skip). Bug baru: 1 (S3, aksi kepala halaman tidak turun baris di 390 px sehingga halaman bisa
digeser ke samping), diperbaiki.

## Uji menyeluruh Fase 2: builder B1–B5 (2026-11-15, build `e2cce86` → `03e4211`)

Kasus baru dari daftar edge case `replica-test` yang belum dicakup tes per milestone. Tes: `test/f2-edge.test.ts` (int) dan
`e2e/f2-edge.spec.ts` (desktop + mobile).

| ID | Flow | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| F01-E5 | F01/F02/F03 | edge: markup di nama aplikasi, nama halaman, label, bantuan | di-escape di semua layar builder dan runtime | int | ✅ |
| F01-E6 | F01 | edge: input sangat panjang, aksen, emoji | nama 500 karakter dan alias 200 → 422; "Pengajuan Cuti — Ñoño 🎉" tersimpan dan tampil; alias ber-aksen → 422 | int | ✅ |
| F02-E5 | F02 | edge: nama halaman 400 karakter / hanya emoji; label item 5000 karakter | 422 / diterima / diterima | int | ✅ |
| B2-E4 | akun | edge: nama pengguna 61 karakter, emoji, spasi | 422 | int | ✅ |
| F02-E6 | F02 | edge: kirim ganda wizard halaman | satu halaman, satu menu | int (+ guard kirim ganda di klien) | ✅ |
| F03-E3 | F03 | edge: dua developer menyimpan bersamaan | keduanya tersimpan atau satu 409; tidak ada yang hilang diam-diam | int | ✅ setelah fix (BUG-009) |
| F02-E4 | F02/F03 | edge: wizard halaman bersamaan dengan simpan designer | sama seperti di atas; 409 menyimpan isian | int | ✅ setelah fix (BUG-009) |
| F03-E2 | F03 | edge: dua tab | simpan kedua → peringatan difokuskan, isian tetap; simpan lagi = menimpa dengan sengaja | e2e | ✅ |
| S13-E1 | S13 | edge: properti dari tab lama setelah halaman ditambah di tab lain | 409, halaman baru tetap ada | int | ✅ |
| F03-E4 | F03 | edge: sesi berakhir saat mengedit | login lalu kembali ke komponen yang sama; Referer dari situs lain, runtime, atau login diabaikan | int | ✅ setelah fix (BUG-010) |
| F02-N4 | F02 | negatif: SQL report membaca `rpx.dev_users`, `rpx.sessions`, `rpx.app_users`, `rpx.app_versions` | 422 (role workspace tidak punya hak) | int | ✅ |
| F02-E7 | F02 | edge: query lambat (`pg_sleep(20)`) | wizard tidak menunggu (< 5 detik) | int | ✅ (lihat "To check") |
| F03-E5 | F03 | edge: ganti nama item yang masih dirujuk | 422 dengan alasan, nama lama tetap | int | ✅ |
| F03-N5 | F03 | negatif: aplikasi dihapus di tab lain lalu Simpan | 404 dengan tautan ke daftar aplikasi | int | ✅ |
| B1-E8 | builder | edge: Back setelah keluar | `Cache-Control: no-store` di halaman builder; Back menampilkan login, bukan data | int, e2e | ✅ |
| B1-E9 | builder | edge: spec > 1 MB | 413 berupa halaman HTML dengan tautan kembali | int | ✅ |
| F01-E1 | F01/F03 | edge: keyboard saja | login → wizard → buat aplikasi → designer → ubah label → simpan, tanpa mouse | e2e (2 viewport) | ✅ |

Tidak dites: jaringan lambat dan offline (semua layar builder dirender server, tanpa state di klien selain guard kirim ganda);
zona waktu (waktu di builder selalu ditampilkan dalam Asia/Jakarta, disengaja untuk KCSI).

Run: `npm test` 156/156, e2e 96/96 (2 skip). Bug baru: 2 (S2 BUG-009, S3 BUG-010), keduanya diperbaiki dengan tes yang gagal
lebih dulu. Tidak ada S1/S2 yang terbuka.

## Pengerasan operasional (2026-11-15)

Tes: `test/ops.test.ts` (int) dan `e2e/ops-keepalive.spec.ts` (desktop + mobile).

| ID | Bagian | Jenis | Hasil yang diharapkan | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| OPS-H1 | session | happy | session kedaluwarsa dan idle (aplikasi dan developer) terhapus bersama state-nya; session hidup tetap bekerja dengan state-nya | int | ✅ |
| OPS-E1 | session | edge: dua instance | purge kedua tidak jalan selama yang pertama memegang kunci; purge yang gagal (database mati) hanya tercatat, server tidak jatuh; `0` menit = mati | int | ✅ |
| OPS-H2 | log | happy | `?P1_CARI=…`, checksum, `code` OIDC, pencarian builder: nilainya tidak ada di log; jalur, nama argumen, dan status ada | int | ✅ |
| OPS-H3 | keep-alive | happy | aplikasi dan builder: 204, `last_seen_at` diperbarui, `expires_at` tidak; tanpa session 401 dan tidak membuat session; sudah idle 401 | int | ✅ |
| OPS-H4 | keep-alive | happy: browser | mengetik lalu 5 menit → satu kiriman 204; tab diam 11 menit → tidak ada kiriman; tanpa aktivitas baru → tidak ada kiriman kedua | e2e | ✅ |
| OPS-E2 | keep-alive | edge | session dihapus → 401 → halaman berhenti mengirim; halaman login tidak mengirim | e2e | ✅ |
| OPS-H5 | backup | happy: bencana | backup → database dan role workspace dihapus → restore: role dibuat ulang, jumlah baris sama, session kosong, cookie lama ditolak, login dengan sandi lama, **simpan form sebagai role workspace berhasil**, builder dan riwayat versi ada | int | ✅ |
| OPS-H6 | backup | happy: pilot | aplikasi DEMO (5 skema, fungsi, trigger, view) sama sebelum dan sesudah; login dan beranda 200; di server yang sama role tidak disentuh | int | ✅ |
| OPS-E3 | backup | edge | `--keep 1` menghapus pasangan file lama; `--keep 0` ditolak; database tanpa pandawapex ditolak; file `.partial` tidak tersisa | int | ✅ |
| OPS-N1 | restore | negatif | tujuan sudah berisi tabel, nama tidak valid, file tidak ada, file role tidak ada → ditolak, tidak ada database dibuat | int | ✅ |
| OPS-E5 | restore | edge: `pg_restore` lebih baru dari server | parameter tak dikenal (`transaction_timeout`) ditoleransi dan data lengkap; error lain ditolak, database yang baru dibuat dihapus lagi; database kosong yang sudah ada dibiarkan dengan pesan | int (pg_restore tiruan), CI (versi asli) | ✅ |
| OPS-E4 | backup | edge: bentuk koneksi | URL dengan sandi ter-encode, port, `sslmode`, dan bentuk socket `postgres://user@/db?host=/dir` | int | ✅ |
| OPS-H7 | backup | happy: Docker | `docker compose run --rm rpx backup` → rusak data → restore ke `rpx_restore` → tukar nama → data kembali; server baru (volume kosong): role dibuat, `up` berhasil | manual (dijalankan), CI (backup + restore) | ✅ |
| OPS-M1 | backup | manual: Windows | `backup-lokal.cmd` di laptop Windows (Cmder, PostgreSQL portable) | manual | ✅ 2026-11-15: dua file terbentuk. Temuan: `start-pg.bat` berhenti di `pause`; diperbaiki dengan `< nul` |
| OPS-M2 | backup | manual: Windows | jadwal Task Scheduler (`schtasks`) | manual | ⏳ belum dijalankan |

## Dynamic Actions tahap 1 (2026-11-17)

Aplikasi contoh emp (halaman 2 dan 4) dan aplikasi uji `e2e/da-app.yaml` (semua jenis aksi di satu halaman).

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| DA-S1 | spec | negatif | 17 kesalahan ditolak dengan pesan yang menyebut halaman, dynamic action, dan aksinya: nama ganda, event tanpa item/tombol, item/region/tombol tak dikenal, klik pada tombol submit, aksi tanpa target, `set_value` ke display only, `else` tanpa `when`, `submit_page` tanpa request atau memakai nama tombol lain, submit/confirm saat page load, `on_load` pada refresh, atribut yang tidak berlaku | int | ✅ |
| DA-S2 | spec | negatif | `execute_js` dan aksi tak dikenal ditolak skema; tombol `defined_by_da` dengan `target`/`confirm` ditolak | int | ✅ |
| DA-S3 | spec | happy | ekspor → impor menulis baris `dynamic_actions`/`da_actions` yang sama; nilai bawaan (`on_load`, request = nama tombol) tidak ditulis di hasil ekspor | int | ✅ |
| DA-R1 | render | happy | JSON dynamic action ada di halaman; `</script>` di pesan di-escape; tombol `defined_by_da` = `type="button"`; semua tombol punya `data-button` | int | ✅ |
| DA-R2 | render | keamanan | tombol yang tidak tampil (kondisi/otorisasi): dynamic action kliknya tidak dikirim dan REQUEST-nya ditolak 400 | int | ✅ |
| DA-R3 | submit | happy | `submit_page` dengan nama tombol (proses `when_button`) dan dengan request sendiri (`request_equals`) | int | ✅ |
| DA-B1 | builder | happy/negatif | Page Designer: dynamic action tampil sebagai kotak YAML di node Halaman; isian salah ditolak 422 dengan alasannya; isian benar tersimpan | int | ✅ |
| DA-H1 | browser | happy | change radio → hide/show (`else`), keyboard (panah), setelah gagal validasi keadaan diterapkan lagi saat halaman dimuat; axe bersih | e2e | ✅ |
| DA-H2 | browser | happy | tombol `defined_by_da`: confirm Batal tidak mengubah apa pun dan tidak submit; OK (lewat Enter) mengosongkan isian, radio kembali ke Tetap | e2e | ✅ |
| DA-H3 | browser | happy | data yang sudah Magang dibuka di dialog: grup Keahlian langsung tersembunyi (`on_load`) | e2e | ✅ |
| DA-H4 | browser | happy | enable/disable saat load dan saat switch berubah; key release menyalin nilai; confirm + submit_page; field yang di-disable tetap terkirim | e2e | ✅ |
| DA-H5 | browser | happy | refresh region memuat ulang satu region dari server tanpa menghapus isian lain | e2e | ✅ |

Run: `npm test` 195/195, e2e 112/112 (2 skip). Bug baru: tidak ada.

## Dynamic Actions tahap 2 (2026-11-18)

Tes: `test/da-server.test.ts` (int), tambahan di `test/export.test.ts`, `e2e/da.spec.ts` (DA-H6..H8). Aplikasi uji
`e2e/da-app.yaml` ditambah filter departemen dan tombol *Hitung total*; aplikasi emp halaman 4 menampilkan posisi karyawan.

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| DA2-S1 | spec | negatif | `execute_server_code` tanpa `code`; `code` di aksi lain; `items_to_submit` di selain execute/refresh; `items_to_return` di refresh; kirim display only; kembalikan hidden terlindungi; item tak dikenal; `on_load` | int | ✅ |
| DA2-S2 | spec | happy | ekspor → impor dengan `code`, `items_to_submit`, `items_to_return` identik | int | ✅ |
| DA2-R1 | keamanan | negatif | isi kode tidak pernah ada di JSON halaman | int | ✅ |
| DA2-C1 | panggil | happy | item dikirim lalu di-bind, item dikembalikan (nilai + teks tampil terformat), insert di kode di-commit, nilai tersimpan di session state | int | ✅ |
| DA2-C2 | panggil | negatif | `raise exception`: 422 dengan pesannya, insert dibatalkan, session state tidak berubah | int | ✅ |
| DA2-C3 | panggil | negatif | nilai tidak valid (bukan angka, di luar daftar): 422 dengan pesan field, kode tidak jalan | int | ✅ |
| DA2-C4 | panggil | happy | refresh dengan `items_to_submit`: nilai tersimpan, region menampilkan nilai baru | int | ✅ |
| DA2-C5 | panggil | keamanan | dynamic action yang tombolnya tidak tampil, nama tak dikenal, aksi bukan server, indeks salah: 400 | int | ✅ |
| DA2-C6 | panggil | keamanan | tanpa token CSRF 403; form state dipalsukan untuk menambah dynamic action 403; tanpa sesi 401; tidak ada data berubah | int | ✅ |
| DA-H6 | browser | happy | Mutasi: pilih karyawan lewat popup LOV (keyboard), posisi saat ini tampil; axe bersih | e2e | ✅ |
| DA-H7 | browser | happy/negatif | Hitung total tanpa submit, aksi berikutnya jalan; kode gagal → pesan di formulir, aksi berikutnya tidak jalan (keyboard); panggilan berikutnya yang berhasil menghapus pesan; axe bersih | e2e | ✅ |
| DA-H8 | browser | happy | filter departemen memuat ulang report di tempat, isian lain tetap; setelah reload filter yang sama tetap berlaku | e2e | ✅ |

Run: `npm test` 211/211, e2e 118/118 (2 skip). Bug baru: tidak ada.

## Dynamic Actions tahap 3: editor formulir (2026-11-18)

Tes: `test/b5.test.ts` (4 kasus DA3), `e2e/b5-designer.spec.ts` (DA3-H1, desktop + mobile).

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| DA3-B1 | builder | happy | dynamic action di pohon (nama + event); formulir terisi dari spec (event, item pemicu, kondisi, cabang else, YAML); node Halaman tidak lagi punya kotak YAML dynamic action | int | ✅ |
| DA3-B2 | builder | happy | tambah / naik / hapus aksi tanpa menyimpan, fokus ke baris yang baru atau dipindah; Simpan menyimpan; isian yang tidak berlaku untuk jenis aksi dibuang | int | ✅ |
| DA3-B3 | builder | negatif | nama kosong, klik tanpa tombol, tanpa aksi (dicek formulir); tombol bukan `defined_by_da` (dicek impor): 422, isian tetap, tidak ada yang tersimpan | int | ✅ |
| DA3-B4 | builder | happy/negatif | YAML rusak 422; YAML benar tersimpan; tambah dynamic action dari pohon; hapus | int | ✅ |
| DA3-H1 | builder + runtime | happy | aplikasi baru dari wizard → tambah dynamic action → isian mengikuti pilihan (event, kondisi, jenis aksi) → tambah aksi (fokus) → simpan → halaman yang dijalankan menyembunyikan dan menampilkan field; axe bersih | e2e | ✅ |

Run: `npm test` 214/214, e2e 120/120 (2 skip). Bug baru: tidak ada.

## Dynamic Actions tahap 4: alert dan focus (2026-11-19)

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| DA4-S1 | spec | negatif | focus tanpa item, dua item, ke display only; alert tanpa pesan | int | ✅ |
| DA4-S2 | spec | happy | ekspor → impor dengan alert (pesan berisi `<b>`) dan focus identik | int | ✅ |
| DA-H2' | browser | happy | Kosongkan isian: setelah dikosongkan kursor pindah ke radio pertama Departemen tujuan | e2e | ✅ |
| DA-H9 | browser | happy | gaji dikosongkan → pesan tampil → setelah OK kursor kembali ke Gaji pokok | e2e | ✅ |

Migrasi `0007_da_focus_alert.sql` dipasang oleh `db migrate` di tes dan e2e.

## Uji menyeluruh Dynamic Actions (2026-11-21, build `49fa95a`)

Kasus tepi di atas DA1–DA4. Aplikasi uji `e2e/da-app.yaml` ditambah item cascade, dua item cermin, tombol di header,
dan halaman 2 berupa dialog modal.

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| DA-E1 | browser | tepi | dialog modal: kode server mengisi hasil di dalam dialog; error berisi `<img onerror>` tampil sebagai teks, tidak dieksekusi | e2e | ✅ |
| DA-E2 | browser | tepi | tombol `defined_by_da` di posisi header berjalan seperti di region | e2e | ✅ |
| DA-E3 | browser | tepi | select cascade yang dimuat ulang tetap disabled sesuai dynamic action | e2e | ✅ |
| DA-E4 | browser | tepi | dua dynamic action saling `set_value`: rantai berhenti sendiri, halaman tidak macet | e2e | ✅ |
| DA-E5 | browser | tepi | sesi berakhir sebelum panggilan server: diarahkan ke login lalu kembali ke halaman | e2e | ✅ |
| DA-E6 | server | tepi | aplikasi diimpor ulang saat halaman terbuka: kode yang diubah langsung berlaku; dynamic action yang diganti nama ditolak 400 "Muat ulang halaman" | int | ✅ |
| DA-E7 | builder | tepi | dua developer mengubah dynamic action yang sama: yang kedua 409, draft tetap; simpan ulang menimpa dengan sengaja | int | ✅ |
| DA-E8 | browser | tepi | keyboard (panah di radio, Enter di tombol, Tab memicu change) di DA-H1/H2/H8/H9, dan semua kasus DA-* juga dijalankan di proyek mobile 390 px | e2e | ✅ |

Run: `npm test` 220/220, e2e 132/132 (2 skip). Bug baru: tidak ada. Kegagalan selama pengerjaan semuanya kesalahan tes
(selector Playwright, aplikasi uji yang belum men-disable item cascade, harapan status pada tab basi), bukan bug
produk, jadi `bugs.md` tidak berubah.

## Checklist checkpoint 3 di laptop (2026-11-30, build `f068525`)

Dijalankan lewat browser bawaan Claude desktop di laptop Windows Tim PANDAWA (server `start-lokal.cmd`, aplikasi emp).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| CP3-1 | runtime | halaman 2: Magang menyembunyikan Keahlian, Tetap menampilkannya | manual | ✅ |
| CP3-2 | runtime | halaman 2 dimuat ulang (error validasi) dengan status Magang: Keahlian langsung tersembunyi | manual | ✅ |
| CP3-3 | runtime | halaman 4: pilih karyawan, Posisi terisi tanpa memuat ulang halaman | manual | ✅ |
| CP3-4 | runtime | Kosongkan isian: Batal tidak mengubah apa pun; OK mengosongkan, Status Tetap, kursor ke Departemen tujuan (dialog konfirmasi disimulasikan) | manual | ✅ |
| CP3-5 | runtime | keyboard: Tab ke tombol, Enter menjalankan | manual | ✅ |
| CP3-6 | runtime | 375 px: tanpa scroll ke samping, tombol dapat diklik | manual | ✅ |
| CP3-7 | builder | dynamic action baru lewat formulir (alert + focus), simpan, jalankan | manual | ✅ |
| CP3-8 | builder | YAML dengan item yang tidak ada ditolak 422, YAML tetap ada | manual | ✅ |
| CP3-9 | builder | dua tab: yang kedua 409, isian tetap | manual | ✅ |
| CP3-10 | server | kode server gagal: "Aksi tidak berhasil." + alasan sebagai teks | manual | ✅ |
| CP3-11 | builder | ekspor setelah mengubah kode di Page Designer tanpa `\r` | manual + int (BUG-011) | ❌ → ✅ |

Tidak dijalankan: sesi habis saat memanggil server (butuh 1 jam idle; tercakup DA-E5). Bug baru: BUG-011 (S3), diperbaiki di PR #27.

## Tindak lanjut checklist checkpoint 3 (2026-11-30)

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| DA-H7' | browser | `execute_server_code` gagal: item `items_to_return` dikosongkan (sebelumnya nilai lama tetap tampil) | e2e | ✅ |
| CP3-12 | builder | daftar masalah spec diberi keterangan bahasa Indonesia dan arti istilah | int (b5 DA3) | ✅ |

## A1 sesi 1: region list, content row, cards (2026-12-05)

Tes: `test/regions.test.ts` (int), tambahan di `test/export.test.ts`, `test/b4.test.ts`, `test/b5.test.ts`, dan
`e2e/regions.spec.ts` (desktop + mobile). Contoh: emp halaman 5 **Ringkasan**.

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| R-S1 | spec | negatif | 16 kesalahan ditolak: tanpa source/display, list dengan keduanya atau tanpa keduanya, `per_row` di selain kartu, display di report, item di kartu, source tabel, link/entri ke halaman yang tidak ada, item tujuan di halaman lain, otorisasi tak dikenal, `per_row` 5, judul kosong | int | ✅ |
| R-S2 | spec | happy | ekspor → impor → ekspor identik; urutan kunci `display` dan entri seperti ditulis orang | int | ✅ |
| R-R1 | render | happy | kartu per departemen (ikon, subjudul, badge, isi), 5 karyawan terbaru (inisial, link dialog, meta, badge, paging), list pintasan (seluruh baris link); menu memuat Ringkasan | int | ✅ |
| R-R2 | render | keamanan | pengguna tanpa SDM: content row tanpa link; entri ke halaman tertutup (otorisasi entri dan otorisasi halaman) hilang | int, e2e | ✅ |
| R-R3 | render | keamanan | nilai berisi `<img onerror>` dan `&APP_USER.` tampil sebagai teks apa adanya | int | ✅ |
| R-R4 | render | tepi | kosong (empty_text), query gagal (pesan), ikon tak dikenal → inisial, `&ITEM.` di template diisi | int | ✅ |
| R-B1 | builder | happy | wizard Tambah halaman **Kartu** dari tabel dan dari SQL; judul = kolom teks pertama | int | ✅ |
| R-B2 | builder | happy/negatif | Page Designer: `display` sebagai isian terpisah, kartu per baris (angka) tersimpan sebagai angka, pilihan tak dikenal 422; entri sebagai YAML | int | ✅ |
| R-H1 | browser | happy | Ringkasan: axe bersih, tanpa scroll ke samping, grid 3 kolom (desktop) / 1 kolom (390 px), dua region 7:5 berdampingan | e2e | ✅ setelah fix (BUG-012) |
| R-H2 | browser | happy | Tab ke judul content row, Enter membuka form karyawan di dialog, Esc menutup | e2e | ✅ |
| R-H3 | browser | happy | klik di sisi kanan baris (bukan di judul) tetap membuka dialog; baris list berpindah halaman | e2e | ✅ |

Run: `npm test` 246/246, e2e 140/140 (2 skip). Bug baru: BUG-012 (S3, bug lama dari M1: `col_span` 1, 2, 5, 7, 10, 11 tanpa
lebar), diperbaiki dengan tes yang gagal lebih dulu. Dua kegagalan tes e2e lain adalah kesalahan tes (jumlah departemen yang
ditambah spec lain; baris di luar layar ponsel).

## A1 sesi 2: region selector dan dynamic content (2026-12-10)

Tes: `test/selector.test.ts` (int), tambahan di `test/export.test.ts` dan `test/b5.test.ts`, dan `e2e/regions.spec.ts`
(R-H4..R-H7, desktop + mobile). Contoh: emp halaman 5 (tab **Rincian**: Per jabatan dan Masa kerja terlama) dan halaman 3
(tautan **Isi halaman**).

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| RS-S1 | spec | negatif | 14 kesalahan ditolak: selector tanpa regions atau dengan daftar kosong, region yang tidak ada, selector di dalam selector, satu region di dua selector, `col_span` pada region tab, tab/tautan tanpa judul, `remember` di mode scroll, `regions` pada jenis lain, source pada selector, dynamic content tanpa kode atau dari SQL, `source.plpgsql` pada region static | int | ✅ |
| RS-S2 | spec | happy | ekspor → impor → ekspor identik dengan selector tabs (`remember: false`), selector scroll, dan dynamic content | int | ✅ |
| RS-R1 | render | happy | halaman 5: tab dalam urutan `regions`, region tab dirender sekali (di dalam panel) tanpa judul kedua; dynamic content menampilkan HTML dari kode | int | ✅ |
| RS-R2 | render | happy | halaman 3: tautan ke tiga region yang tetap di tempatnya | int | ✅ |
| RS-R3 | render | keamanan | region dengan kondisi/otorisasi yang gagal tidak mendapat tab atau tautan; tanpa region tersisa selector tidak tampil | int | ✅ |
| RS-R4 | render | keamanan | dynamic content: bind `:ITEM` dan `rpx_rt.v()`, `rpx_rt.esc` meng-escape `<b>`, `&`, kutip; `return null` → teks kosong; `raise exception` → pesan di region itu saja; membaca `rpx.sessions` ditolak (role workspace) | int | ✅ |
| RS-B1 | builder | happy/negatif | Page Designer: `regions` sebagai YAML, mode sebagai pilihan, `source.plpgsql` sebagai kotak kode; urutan tab diubah tersimpan; region yang tidak ada ditolak 422 | int | ✅ |
| R-H4 | browser | happy | satu panel sekaligus; panah kanan/kiri, Home/End, berputar di ujung; tab terpilih diingat setelah reload; alamat tidak berubah; axe bersih; tanpa scroll ke samping | e2e | ✅ |
| R-H5 | browser | happy | alamat `#sorotan` membuka tab-nya; setelah dialog disimpan dan isi halaman dimuat ulang, tab yang dipilih tetap | e2e | ✅ |
| R-H6 | browser | happy | tautan scroll melompat ke region, semua region tetap tampil; axe bersih | e2e | ✅ |
| R-H7 | browser | tepi: tanpa JavaScript | semua panel tampil, tab menjadi tautan biasa yang melompat ke region | e2e | ✅ |

Run: `npm test` 266/266, e2e 148/148 (2 skip). Bug baru: tidak ada. Dua kegagalan selama pengerjaan adalah kesalahan tes
(halaman 3 kini punya 4 region; alamat `#…` hilang setelah login), bukan bug produk.

## A2 sesi 1: interactive grid yang bisa diedit (2026-12-11)

Tes: `test/grid.test.ts` (int), tambahan di `test/b5.test.ts`, dan `e2e/grid.spec.ts` (G-H1, G-H2, G-E1..G-E3, desktop +
mobile). Contoh: emp halaman 6 **Edit cepat**.

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| IG-S1 | spec | negatif | 15 kesalahan ditolak: tanpa `source.table`, sumber SQL, item di grid, tanpa kolom, tanpa kolom PK, kolom ganda, nama kolom bukan nama kolom tabel, PK diedit, select tanpa LOV, LOV pada non-select, LOV bersama yang tidak ada, `max_length` pada non-teks, `required` pada display_only, link di grid, atribut grid di kolom region lain | int | ✅ |
| IG-S2 | spec | happy | ekspor → impor → ekspor identik (LOV bersama dan LOV langsung) | int | ✅ |
| IG-R1 | render | happy | tabel dengan header urut, nilai terformat, token per baris, metadata kolom; cari dan urut; tanpa hak lihat halaman → 403 | int | ✅ |
| IG-W1 | simpan | happy | tambah, ubah, dan hapus dalam satu kiriman; nilai tanggal, angka (koma desimal), switch, pilihan tersimpan benar | int | ✅ |
| IG-W2 | simpan | negatif | nilai salah per sel (wajib kosong, terlalu panjang, bukan angka, tanggal salah, pilihan di luar LOV) → 422, daftar per baris/kolom, tidak ada yang tersimpan | int | ✅ |
| IG-W3 | simpan | negatif | error database di satu baris → 422 pada baris itu, semua perubahan dibatalkan | int | ✅ |
| IG-W4 | simpan | tepi: dua pengguna | baris diubah atau dihapus orang lain setelah dibuka → 409, tidak ada yang tersimpan | int | ✅ |
| IG-W5 | simpan | keamanan | token versi dipalsukan → 400; tanpa CSRF → 403; tanpa sesi → 401; region tak dikenal → 404; tanpa otorisasi halaman → 403 | int | ✅ |
| IG-B1 | builder | happy/negatif | Page Designer: `edit` sebagai pilihan, `lov` tampil; select tanpa LOV ditolak 422; `max_length` tersimpan | int | ✅ |
| G-H1 | browser | happy | panah memindah sel, mengetik membuka edit, Enter menyimpan sel, Simpan menyimpan ke database, pesan sukses; axe bersih | e2e | ✅ |
| G-H2 | browser | happy | tambah baris dan isi semua jenis sel hanya dengan keyboard (Tab ke sel berikutnya), simpan, lalu hapus baris itu | e2e | ✅ |
| G-E1 | browser | negatif | sel salah: tidak ada yang tersimpan, masalah didaftar dan ditandai, tautan masalah memindah fokus ke selnya | e2e | ✅ |
| G-E2 | browser | tepi: navigasi | perubahan belum disimpan → konfirmasi sebelum klik urut memuat ulang halaman | e2e | ✅ |
| G-E3 | browser | tepi: tanpa JavaScript | grid tampil sebagai tabel baca saja, tombol edit tersembunyi | e2e | ✅ |

Run: `npm test` 288/288, e2e 158/158 (2 skip). Bug baru: tidak ada. Kegagalan selama pengerjaan adalah kesalahan tes
(baris baru tanpa tanggal wajib, jumlah halaman contoh kini 6, nama header berspasi sebelum koma) dan satu keputusan
perilaku: Tab kini langsung membuka sel berikutnya untuk diedit.

## A2 sesi 2: grid yang aman disimpan (2026-12-11)

Tes: `test/grid-rows.test.ts` (int, baru), tambahan di `test/ops.test.ts` dan `test/b2.test.ts` (jumlah akun contoh kini 3),
dan `e2e/grid.spec.ts` (G-V1, G-V2, desktop + mobile). Contoh: emp halaman 6 **Edit cepat**, akun `staf` (grup SDM saja).

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| IG2-S1 | spec | happy | `operations` dengan boolean dan authorization scheme; validasi grid dengan kolom, tanpa kolom, nama kolom huruf kecil | int | ✅ |
| IG2-S2 | spec | negatif | 10 kesalahan ditolak: `operations` di region lain, scheme tak dikenal, operasi tak dikenal, `region` bukan grid, `item` di validasi grid, `when_button` di validasi grid, `not_null`/`regex` tanpa kolom, kolom yang tidak ada di grid, `column` tanpa `region` | int | ✅ |
| IG2-S3 | spec | happy | ekspor → impor menyimpan `operations`, `region`, `column` | int | ✅ |
| IG2-S4 | bind | happy | `:APEX$ROW_STATUS` satu nama bind di SQL dan PL/pgSQL | int | ✅ |
| IG2-O1 | hak | happy | iwan (SDM_ADMIN) ditawari semua operasi; staf tanpa hapus; metadata grid memuat hak | int | ✅ |
| IG2-O2 | hak | keamanan | staf mengirim ubah + hapus → 403, tidak ada yang tersimpan; tambah + ubah berhasil; iwan boleh menghapus | int | ✅ |
| IG2-O3 | hak | keamanan | grid hanya tambah: ubah dan hapus → 403; grid tanpa operasi untuk user: tabel baca saja, tanpa metadata edit dan tanda wajib, kiriman apa pun 403 | int | ✅ |
| IG2-V1 | validasi | negatif | nama ganda (beda huruf besar/kecil) pada baris baru dan ubah, manajer tanpa departemen → 422 dengan pesan per sel; tidak ada yang tersimpan; baris lain yang benar tetap tidak tersimpan | int | ✅ |
| IG2-V2 | validasi | tepi | baris dibind utuh: kolom yang tidak dikirim berisi nilai tersimpan (nama sendiri tidak dianggap ganda; mengosongkan departemen manajer tertangkap) | int | ✅ |
| IG2-V3 | validasi | tepi | baris dengan sel salah tidak divalidasi lebih lanjut; baris lain tetap divalidasi dalam jawaban yang sama | int | ✅ |
| IG2-V4 | validasi | happy | `:APEX$ROW_STATUS`, `condition` pada kolom baris, pesan `fn_returns_error` berisi nilai baris | int | ✅ |
| IG2-V5 | validasi | keamanan | insert di dalam validasi (gagal maupun lolos) dibatalkan; data tidak berubah | int | ✅ |
| G-V1 | browser | negatif | dua pesan validasi baris tampil di daftar dan di sel, tautan memindah fokus, tidak ada yang tersimpan; axe bersih | e2e | CI |
| G-V2 | browser | happy | staf: tidak ada tombol Hapus pada baris tersimpan, Tambah baris ada, baris baru bisa dibuang; axe bersih | e2e | CI |

Run: `npm test` lokal lulus semua (lihat build-log). E2e tidak bisa dijalankan di lingkungan cloud ini (unduhan browser
diblokir), jadi G-V1 dan G-V2 dijalankan oleh CI. Bug baru: tidak ada. Satu keputusan perilaku: validasi SQL grid
dilewati bila nilai di `column` kosong, sama seperti validasi item, jadi aturan contoh "manajer harus punya departemen"
dipasang pada kolom JABATAN.


## A2 sesi 3: master-detail dan builder (2026-12-11)

Tes: `test/grid-master.test.ts` (int, baru, 20), `test/grid-wizard.test.ts` (int, baru, 5), jumlah halaman contoh di
`test/spec.test.ts`, `test/b4.test.ts`, `test/b5.test.ts` (emp kini 7 halaman), `e2e/grid.spec.ts` (G-M1, G-M2) dan
`e2e/b4-pages.spec.ts` (B4-H2), desktop + mobile. Contoh: emp halaman 7 **Departemen dan tim**.

| ID | Area | Jenis | Kasus | Cara | Status |
| --- | --- | --- | --- | --- | --- |
| MD-S1 | spec | happy | grid detail dengan `master: { region, column }` (nama kolom huruf kecil diterima) | int | ✅ |
| MD-S2 | spec | negatif | 9 kesalahan ditolak: `master` di region lain, grid jadi master dirinya, region tak ada, master bukan grid, kolom tak ada di detail, kolom = primary key detail, tanpa `column`, master dengan dua kolom key, master saling menunjuk (loop) | int | ✅ |
| MD-S3 | spec | happy | ekspor → impor menyimpan `master` | int | ✅ |
| MD-R1 | tampil | happy | tampilan pertama: baris master pertama terpilih (`aria-current`), detail hanya baris departemen itu, judul "Departemen: …", kolom penghubung tidak ditawarkan untuk diedit | int | ✅ |
| MD-R2 | tampil | tepi | pilih baris lewat tautan, diingat di sesi; key yang tidak tampil di master (tak dikenal atau tersaring pencarian) diabaikan, kembali ke baris pertama; sesi lain punya pilihan sendiri | int | ✅ |
| MD-R3 | tampil | tepi | detail kembali ke halaman 1 saat baris master berganti | int | ✅ |
| MD-R4 | tampil | tepi | master kosong: detail meminta memilih baris master, tanpa metadata edit; baris master baru tanpa anggota: "Belum ada data." dan bisa ditambah | int | ✅ |
| MD-W1 | simpan | happy | baris baru detail otomatis milik baris master terpilih | int | ✅ |
| MD-W2 | simpan | keamanan | kolom penghubung dikirim → 400; tanpa `master` → 400; master yang sudah tidak ada → 409 | int | ✅ |
| MD-W3 | simpan | keamanan | ubah/hapus baris milik master lain (token versi sah) lewat master yang berbeda → 409, tidak ada yang tersimpan | int | ✅ |
| MD-W4 | hak | keamanan | pengguna yang tidak boleh melihat grid master: detail kosong, master tidak disebut, simpan detail → 403 | int | ✅ |
| MD-W5 | simpan | happy | grid master: validasi nama unik per baris, staf tidak boleh menghapus (403) | int | ✅ |
| MD-X1 | XSS | keamanan | nama departemen berisi markup tampil ter-escape di judul detail dan tautan | int | ✅ |
| WZ-G1 | wizard | happy | jenis "Interactive Grid" ditawarkan; tabel detail hanya tabel yang bisa form dan punya foreign key | int | ✅ |
| WZ-G2 | wizard | happy | departemen + karyawan: kolom diedit sesuai tipe (angka, tanggal, switch, teks, wajib bila NOT NULL tanpa default), kolom penghubung tersembunyi, menu ikon tabel; halaman hasil dipakai pengguna dan baris baru masuk ke departemen pertama | int | ✅ |
| WZ-G3 | wizard | happy | grid saja: foreign key jadi pilihan LOV, LOV yang sama dipakai ulang | int | ✅ |
| WZ-G4 | wizard | negatif | detail tanpa foreign key ke tabel utama, tabel report saja, tabel tak dikenal → 422 dengan alasan, tidak ada halaman ditambah | int | ✅ |
| PD-G1 | designer | happy | grid punya tombol "Kolom" (bukan Item/Tombol); menambah kolom tabel berikutnya dengan cara edit sesuai tipe; properti master tampil di region detail; semua kolom sudah ada → ditolak dengan alasan | int | ✅ |
| G-M1 | browser | happy | pilih departemen lewat keyboard (End, panah kiri, Enter), tim berganti, baris baru masuk ke departemen itu; axe bersih | e2e | CI |
| G-M2 | browser | tepi | perubahan detail belum disimpan dikonfirmasi sebelum memilih departemen lain; batal tetap, lanjut membuang | e2e | CI |
| B4-H2 | browser | happy | wizard Interactive Grid dengan detail, penolakan tabel report saja, halaman hasil jalan; axe bersih | e2e | CI |

Run: `npm test` lokal lulus semua (lihat build-log). E2e berjalan di CI (unduhan browser diblokir di lingkungan cloud ini).
Bug baru: tidak ada.

## Checklist checkpoint 4 dan tindak lanjutnya (2026-12-13)

Bagian A–C dijalankan Iwan di laptop; bagian D lewat browser bawaan Claude desktop (aplikasi uji **Uji Grid**).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| CP4-A | runtime | region baru: kartu, tab, dynamic content, tautan scroll, 390 px | manual | ✅ |
| CP4-B | runtime | Interactive Grid: edit, keyboard, validasi, dua tab, konfirmasi, staf, tamu | manual | ✅ |
| CP4-C | runtime | master-detail: pilih departemen, tambah anggota, konfirmasi, 390 px | manual | ✅ |
| CP4-D1..D3 | builder | wizard Interactive Grid dari satu tabel (kolom wajib, LOV dari foreign key) dan dengan tabel detail | manual | ✅ (judul grid master diperbaiki) |
| CP4-D4 | builder | tabel detail tanpa foreign key ke tabel utama ditolak 422 dengan alasan | manual | ✅ (pilihan yang tidak berlaku kini tidak ditawarkan) |
| CP4-D5 | builder | tombol **Kolom** menambah kolom yang hilang; semua kolom ada → pesan | manual + int | ✅ (pesan di Page Designer, bukan halaman error) |
| CP4-D6 | builder | Kartu dari query SQL | manual | ❌ → ✅ (BUG-013) |
| B4-H3 | builder | Kartu + Query SQL memunculkan kotak query; daftar tabel detail mengikuti tabel utama; axe bersih | e2e | ✅ |
| WZ-G1' | wizard | pilihan detail membawa `data-refs`; pilihan sumber bertanda `data-source-choice` | int | ✅ |
| WZ-G2' | wizard | grid master berjudul nama tabel; detail berbunyi "Departemen: Gudang Bahan Baku" | int | ✅ |
| WZ-G3' | runtime | sel LOV rata kiri, angka tetap rata kanan | int | ✅ |

Run: `npm test` 333/333, e2e 170/170 (2 skip). Bug baru: BUG-013 (S3), diperbaiki dengan tes.

## Format isian, upload berkas, state grid per halaman (2026-12-14, PR #36)

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| FMT-S1 | spec | `format` sah di number (number/integer), date (date), datetime (datetime), display_only (apa saja); lainnya ditolak | int | ✅ |
| FMT-U1 | engine | baca angka id-ID: titik hanya pemisah ribuan per tiga angka (`7.250` = 7250, `12.5` = 12,5), koma desimal | int | ✅ |
| FMT-U2 | engine | tampil angka id-ID digit demi digit, tanpa pembulatan pecahan panjang | int | ✅ |
| FMT-H1 | runtime | emp hal. 2: gaji tampil `8.900.000`, tanggal `08-01-2018`, kotak teks bertanda `data-format` | int | ✅ |
| FMT-H2 | runtime | simpan tanpa perubahan = data sama; `7.250.000` / `3/2/2025` tersimpan 7250000 / 2025-02-03; bentuk polos tetap diterima | int | ✅ |
| FMT-E1 | runtime | `1.234,5` di integer, `7,250,000`, `31-02-2025`, `besok`: pesan sesuai bentuknya, isian salah tetap di kotak | int | ✅ |
| FMT-G1 | grid | kolom `format: number` menerima `7.250.000,5` dan `12.5` | int | ✅ |
| F04-I4 | runtime | ketik `7250000` + Tab → `7.250.000`; ketik `03` → `03-`, lalu `03-02-2025`; tersimpan benar | e2e | ✅ |
| FILE-S1 | spec | item file hanya di region form dengan `source.column`; bukan PK; tanpa default; `file:` hanya untuk item file; maks 20 MB | int | ✅ |
| FILE-H1 | runtime | form ber-`enctype` multipart; kotak berkas dengan `accept` dan batas; belum ada berkas tersimpan | int | ✅ |
| FILE-H2 | runtime | upload tersimpan (isi, nama tanpa path, MIME); form menautkan berkas; unduh = attachment, isi sama | int | ✅ |
| FILE-H3 | runtime | simpan tanpa memilih berkas (multipart dan urlencoded) mempertahankan berkas | int | ✅ |
| FILE-E1 | runtime | terlalu besar, tipe salah, berkas kosong: 422 dengan pesan, tidak ada yang berubah | int | ✅ |
| FILE-E2 | runtime | field lain salah: berkas pilihan tidak disimpan dan tidak dianggap tersimpan | int | ✅ |
| FILE-E3 | runtime | berkas diganti pengguna lain sejak form dibuka: simpan kedua ditolak (lost update) | int | ✅ |
| FILE-N1 | security | unduh tanpa sesi 401, tanpa baris terbuka 404, item bukan file 404, pengguna tanpa hak halaman 403 | int | ✅ |
| F04-I5 | runtime | upload 600 KB ditolak dengan pesan; PNG tersimpan; tautan mengunduh `dewi.png`; axe bersih | e2e | ✅ |
| GM-P1 | grid | static ID sama di halaman lain: pilihan master, pencarian, dan halaman grid terpisah per halaman (BUG-014) | int | ✅ |

Run: `npm test` 363/363, e2e 174/174 (2 skip), typecheck bersih. Bug baru: BUG-014 (S3), diperbaiki dengan tes.

## Toolbar developer dan debug (2026-12-15, PR #37)

Tes: `test/dev-toolbar.test.ts` (int, 8) dan `e2e/dev-toolbar.spec.ts` (DT-H1, DT-N1; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| DT-N1 | keamanan | pengguna aplikasi saja: tanpa toolbar; alamat Session dan Debug menjawab 404 | int, e2e | ✅ |
| DT-C1 | sesi | halaman builder menitipkan sesi developer ke `/r/<workspace>` (HttpOnly, SameSite=Lax) | int | ✅ |
| DT-H1 | runtime | developer yang masuk builder melihat toolbar: Aplikasi, Ubah halaman N, Session, Debug, Lihat debug; tidak di dalam dialog | int, e2e | ✅ |
| DT-N2 | keamanan | developer workspace lain: tanpa toolbar, alamat developer 404 | int | ✅ |
| DT-S1 | session | Session state per halaman, tanpa nilai internal, kembali ke halaman; keyboard dan axe | int, e2e | ✅ |
| DT-D1 | debug | debug nyala: tampil halaman tercatat (langkah, region dengan durasi, SQL); kirim yang gagal validasi tercatat 422 dengan pesan validasi; simpan grid tercatat dengan SQL insert; nilai yang diketik tidak pernah ada di log; debug mati: tidak ada catatan baru | int | ✅ |
| DT-B1 | builder | Log debug: daftar, saring per halaman, rincian, 404 untuk log tak dikenal, hapus semua; tombol di beranda aplikasi | int, e2e | ✅ |
| DT-O1 | sesi | keluar dari builder menghapus cookie toolbar; toolbar hilang | int | ✅ |
| DT-L1 | tata letak | toolbar tidak menutupi isi terakhir halaman; axe bersih di 1440 dan 390 px | e2e | ✅ |

Run: `npm test` 371/371, e2e 178/178 (2 skip), typecheck bersih. Bug baru: tidak ada. Satu temuan saat membangun: desain
sistem sudah punya primitif `.r-devbar`; aturan baru sempat menimpanya sehingga tombol keluar layar, lalu diganti memakai
primitif itu.

## Paket B sesi 1: control break dan agregat di Interactive Report (2026-12-22)

Tes: `test/ir-break.test.ts` (int, 4) dan `e2e/ir-break.spec.ts` (IR-B1, IR-B2; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| IR-B1 | runtime | kelompokkan per Departemen: judul per kelompok (`tbody` + `th scope=rowgroup`), kolomnya keluar dari tabel, subtotal hanya untuk kelompok yang berakhir di halaman ini, kelompok berlanjut dinamai lagi di halaman berikutnya, total di halaman terakhir; panel dengan keyboard; axe | int, e2e | ✅ |
| IR-B3 | data | agregat dihitung dari semua baris yang lolos pencarian/filter, bukan hanya halaman; banyaknya, rata-rata, maksimum; minimum tanggal tampil sebagai tanggal | int | ✅ |
| IR-B2 | validasi | agregat yang tidak cocok dengan kolomnya ditolak dengan alasan; tingkat ketiga ditolak; kelompok ganda ditolak | int, e2e | ✅ |
| IR-B4 | laporan | kelompok dan agregat ikut disimpan di laporan pribadi; Atur ulang kembali ke laporan; hapus semua kelompok mengembalikan kolom | int | ✅ |
| IR-B5 | data | nilai kosong menjadi kelompok **(kosong)** di urutan terakhir; CSV diurutkan per kelompok dan tetap berisi kolom kelompok | int | ✅ |
| IR-B6 | aksesibilitas | label pilihan di panel unik (**Kelompokkan per**, **Hitung dari**) supaya tidak tertukar dengan **Kolom** di Filter | e2e | ✅ |

Run: `npm test` 400/400, e2e lengkap (lihat build-log), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
judul kelompok semula `th scope="colgroup"` sehingga terbaca sebagai judul kolom; diganti satu `tbody` per kelompok
dengan `th scope="rowgroup"`. Tiga pilihan berlabel "Kolom" di satu halaman membuat label tidak unik; label di panel baru
dibedakan.

## Paket B sesi 2: sorot dan ringkasan di Interactive Report (2026-12-22)

Tes: `test/ir-highlight.test.ts` (int, 4), `test/m4.test.ts` (filter angka seperti dibaca), dan `e2e/ir-highlight.spec.ts`
(IR-H1, IR-H2; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| IR-H1 | runtime | sorot baris Gaji ≥ `10.000.000` (diketik seperti dibaca) dengan keyboard: baris berwarna, teks *Disorot: …* untuk pembaca layar, chip berwarna; axe | int, e2e | ✅ |
| IR-H3 | runtime | sorot sel kolom Jabatan (teks *berisi*); sorotan pertama yang menang; hapus lewat chip | int | ✅ |
| IR-H4 | validasi | nilai sorotan bukan angka, warna tak dikenal: ditolak dengan alasan | int | ✅ |
| IR-H5 | unduhan | CSV tidak memuat kolom bantu sorotan | int | ✅ |
| IR-S1 | runtime | ringkasan tabel Jumlah Gaji per Departemen: urut menurut kelompok, angka berformat, mengikuti filter, menggantikan baris; Kembali ke baris laporan | int, e2e | ✅ |
| IR-S2 | runtime | grafik batang Banyaknya baris (terbesar dulu, tabel alternatif), grafik lingkaran Rata-rata per Status (label untuk pembaca layar); axe | int, e2e | ✅ |
| IR-H2 | validasi | grafik dari minimum tanggal, jumlah dari kolom teks, jumlah tanpa kolom: ditolak dengan alasan | int, e2e | ✅ |
| IR-S3 | laporan | sorotan dan ringkasan ikut laporan pribadi; Atur ulang membuka lagi grafiknya | int | ✅ |
| F05-F1 | runtime | filter angka menerima `10.000.000`; chip menampilkan `Gaji (Rp) ≥ 10.000.000` | int, e2e | ✅ |

Run: `npm test` 404/404, e2e 194/194 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
id form panel ringkasan (`ir-<region>-s`) bentrok dengan form simpan laporan, sehingga **Tampilkan** sempat mengirim
form simpan laporan; semua form panel IR kini punya id unik. Filter tidak menerima angka berformat id-ID; kini memakai
pengurai yang sama dengan form.

## Paket B sesi 3: faceted search (2026-12-22)

Tes: `test/facet.test.ts` (int, 9), tambahan di `test/b5.test.ts` (Page Designer), dan `e2e/facet.spec.ts` (FS-H1,
FS-N1; desktop + mobile). Contoh: emp halaman 8 **Cari karyawan**.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| FS-S1 | spec | faceted search dengan keempat jenis facet diterima | int | ✅ |
| FS-S2 | spec | 16 kesalahan ditolak dengan letaknya: facets di region lain, facet tanpa column/columns, nama bukan P<halaman>_, nama ganda (juga dengan item), rentang terbalik/bukan angka/tanpa ujung, range tanpa pilihan dan isian, LOV tak dikenal, region yang disaring tak ada, bukan region SQL, disaring dua kali | int | ✅ |
| FS-S3 | sql | kondisi facet memakai bind bernama facet dan benar bila facet kosong; hitungan facet mengabaikan nilainya sendiri | int | ✅ |
| FS-H2 | runtime | awal: semua baris, jumlah per nilai checkbox/radio/rentang angka/rentang tanggal | int | ✅ |
| FS-H3 | runtime | checkbox: nilai digabung atau, facet digabung dan; hitungan facet lain mengikuti; nilai tanpa baris tidak ditawarkan; perintah diterapkan sekali lalu redirect (303) | int | ✅ |
| FS-H4 | sesi | nilai diingat di session state; hapus satu, hapus semua, `clear=8` mengosongkan facet | int | ✅ |
| FS-E1 | validasi | isian dari-sampai: angka dan tanggal seperti dibaca, kedua ujung termasuk; tanggal salah dan dari > sampai ditolak dengan alasan, nilai lama tetap; rentang yang bukan pilihan diabaikan | int, e2e | ✅ |
| FS-X1 | keamanan | teks berisi kutip dan SQL hanya teks (bind); urut, cari, dan unduhan IR berjalan di atas baris tersaring | int | ✅ |
| FS-O1 | runtime | LOV untuk nama nilai, `order: count`, `max_values` dengan "Tampilkan N lainnya", classic report yang disaring, query berakhiran titik koma | int | ✅ |
| FS-H1 | browser | centang dengan keyboard: facet dan laporan dimuat ulang tanpa memuat ulang halaman, fokus tetap di kotak centang, jumlah diumumkan; rentang diketik + Enter; pilihan tetap mengosongkan isian; Hapus semua; axe | e2e | ✅ |
| FS-N1 | browser | tanpa JavaScript: Terapkan, pesan tanggal salah | e2e | ✅ |
| PD-F1 | designer | Region yang disaring dipilih dari daftar (bukan dirinya); facet sebagai YAML; facet salah ditolak 422 | int | ✅ |

Run: `npm test` 414/414, e2e 198/198 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
tautan **Hapus** per facet semula menempel di kanan atas fieldset dan menutupi angka baris pertama; dipindah ke bawah
daftar nilai. Menu baru **Cari karyawan** membuat tes navigasi yang mencari tautan "Karyawan" menemukan dua tautan; tes
memakai nama persis.

## Paket B runtime sesi 1: activity log (2026-12-22)

Tes: `test/activity.test.ts` (int, 5), `test/ops.test.ts` (hasil pembersihan), dan `e2e/activity.spec.ts` (ACT-H1;
desktop + mobile). Contoh: aplikasi emp, builder **Aktivitas**.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| ACT-R1 | runtime | tampil, perintah laporan, kirim yang ditolak validasi (422), unduhan CSV, halaman terlarang (403) tercatat dengan halaman, jenis, request, pengguna, status, durasi, keterangan | int | ✅ |
| ACT-P1 | privasi | nilai isian yang diketik tidak ada di log; sesi berupa sidik 16 karakter, bukan nomor sesi | int | ✅ |
| ACT-E1 | kesalahan | kesalahan tak terduga mendapat satu kode referensi yang sama di log dan di halaman error | int | ✅ |
| ACT-B1 | builder | ringkasan (permintaan, pengguna, gagal), per halaman, per pengguna, terbaru; saring halaman, pengguna, gagal, periode | int, e2e | ✅ |
| ACT-B2 | keamanan | tanpa login builder → login; developer workspace lain → 404; saringan tidak sah kembali ke bawaan; isian pengguna ter-escape | int | ✅ |
| ACT-M1 | pembersihan | catatan lebih tua dari 30 hari terhapus oleh pembersihan; `RPX_ACTIVITY_DAYS=0` tidak mencatat | int | ✅ |
| ACT-H1 | browser | pengguna membuka halaman, developer melihatnya di Aktivitas, saring halaman lalu Atur ulang; axe | e2e | ✅ |

Run: `npm test` 419/419, e2e 200/200 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun: skema awal `0001` sudah punya `rpx.activity_log`
dengan bentuk lain yang tidak pernah diisi; migrasi `0013` menggantinya bila kosong (bila berisi, disimpan sebagai
`activity_log_0001`).


## Paket B runtime sesi 2: collections (2026-12-22)

Tes: `test/collections.test.ts` (int, 8), jumlah halaman contoh di `test/spec.test.ts`, `test/b4.test.ts`,
`test/b5.test.ts` (emp kini 9 halaman), dan `e2e/collections.spec.ts` (COL-H1; desktop + mobile). Contoh: emp halaman 9
**Usulan gaji**.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| COL-A1 | API | buat, tambah (jsonb dan `c001`..), baca lewat view, ubah seluruhnya, ubah satu atribut, hapus anggota, kosongkan, hapus; nama tanpa beda huruf; `seq_id` lanjut dari nomor tertinggi | int | ✅ |
| COL-A2 | API | pesan jelas: sudah ada, belum ada, nama tidak sah, bukan objek, lebih dari 64 KB, lebih dari 50 nilai, anggota tidak ada, atribut kosong | int | ✅ |
| COL-A3 | keamanan | `collection_create_from_query` berjalan sebagai role workspace: tabel aplikasi bisa, `rpx.app_users` ditolak | int | ✅ |
| COL-S1 | keamanan | sesi lain tidak melihat collection (view dan fungsi); tanpa sesi atau sesi palsu ditolak; tabel `rpx.collection*` tidak bisa dibaca/ditulis role workspace; sesi dihapus → collection hilang | int | ✅ |
| COL-B1 | regresi | BUG-016: `set_item` dengan `null` hanya mengosongkan item itu | int | ✅ |
| COL-H2 | runtime | emp hal. 9: tambah dua usulan (`7,5` diterima), tambah karyawan yang sama mengganti usulannya, jumlah dan total benar, hapus satu, ajukan → tabel `usulan_gaji`, daftar kosong; ajukan kosong ditolak; validasi persen; daftar pengguna lain terpisah | int | ✅ |
| COL-H3 | sesi | keluar menghapus collection; `tamu` tidak boleh membuka halaman 9 (403) | int | ✅ |
| COL-D1 | toolbar | **Session** menampilkan collection, jumlah, dan isi anggota | int | ✅ |
| COL-H1 | browser | pilih karyawan lewat popup LOV dengan keyboard, tambah, ganti, ajukan semua, ajukan kosong ditolak; axe | e2e | ✅ |

Run: `npm test` 427/427, e2e 202/202 (2 sengaja dilewati), typecheck bersih. Bug baru: BUG-015 (S1, terbuka, sudah ada sebelum PR ini) dan BUG-016 (S3,
diperbaiki dengan tes).

## BUG-015: kode developer login sebagai role workspace (2026-12-22)

Tes: `test/workspace-login.test.ts` (int, 5); seluruh suite integrasi dan e2e berjalan lewat koneksi baru.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| WSL-1 | keamanan | dynamic content PL/pgSQL: `reset role`, `set_config('role','none')`, `set role postgres`, `set session authorization postgres` → tetap `ws_<workspace>/ws_<workspace>`, baca `rpx.app_users` ditolak; query report SQL dengan `set_config('role','none')` tetap role workspace | int | ✅ |
| WSL-2 | login | `ws create` memberi `LOGIN` + kata sandi acak di `rpx.workspaces`; PostgreSQL menyimpan sidik SCRAM, bukan teks kata sandi; kata sandi itu benar-benar bisa login sebagai role | int | ✅ |
| WSL-3 | pemulihan | kata sandi tersimpan salah → engine superuser memberi yang baru; instalasi sebelum `0015` (role `nologin`, kata sandi kosong) → migrasi `0015` memperbaikinya; server yang sedang berjalan tetap bisa membuka halaman | int | ✅ |
| WSL-4 | batas | `connectUserCode` menolak role yang bukan `ws_*`; `RPX_WS_LOGIN=off` memakai koneksi engine (cara lama) | int | ✅ |
| WSL-5 | regresi | dengan `RPX_WS_LOGIN=off`, WSL-1 gagal (`postgres/postgres baca:ya setrole:ya sessauth:ya`): tes memang menangkap lubangnya | int (manual) | ✅ |
| DEP-1 | deploy | engine sebagai `rpx_engine` (bukan superuser) tetap menjalankan builder dan runtime: role workspace login dengan kata sandi dari `ws create` | int | ✅ |

Run: `npm test` 432/432, e2e 202/202 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada.

## Paket B runtime sesi 3: penanganan error, versi alamat aset (2026-12-23)

Tes: `test/error-handling.test.ts` (int, 6), `test/assets.test.ts` (int, 1). Contoh: `error_handling` aplikasi emp dan
halaman uji 20 yang memicu setiap jenis kesalahan.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| EH-C1 | constraint | pelanggaran unik `departemen_nama_key` di proses → judul *Data belum tersimpan.*, isi pesan dari spec, pesan database tidak tampil | int | ✅ |
| EH-F1 | fungsi | foreign key (23503) → pesan dari fungsi; data tidak berubah | int | ✅ |
| EH-D1 | bawaan | `raise exception` dan `division by zero` tanpa penanganan → judul proses dan pesan asli | int | ✅ |
| EH-A1 | jalur lain | dynamic action *execute server code* dan hapus departemen lewat grid halaman 7 → pesan yang sama | int | ✅ |
| EH-S1 | spec | ekspor memuat `error_handling` apa adanya; nama constraint tidak sah ditolak | int | ✅ |
| EH-H1 | sembunyikan | `hide_database_messages`: kode referensi 8 karakter, pesan asli tidak tampil; `raise exception` tetap tampil; fungsi yang gagal → pesan bawaan, perubahannya tidak tersimpan | int | ✅ |
| AS-1 | aset | halaman runtime dan builder merujuk `rpx.js`/CSS dengan `?v=<hash isi>`; versi = immutable, tanpa versi = 1 jam | int | ✅ |

Run: `npm test` 439/439, e2e 202/202 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada.

## Paket B tampilan sesi 1: kartu dan content row lengkap (2026-12-23)

Tes: `test/cards.test.ts` (int, 7), jumlah halaman contoh di `test/spec.test.ts`, `test/b4.test.ts`, `test/b5.test.ts`
(emp kini 10 halaman), dan `e2e/cards.spec.ts` (CARD-H1; desktop + mobile). Contoh: emp halaman 10 **Direktori**,
halaman 5 *Karyawan terbaru*.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| CARD-S1 | spec | contoh emp diterima; ekspor memuat `image`, `actions`, `search` apa adanya | int | ✅ |
| CARD-S2 | spec | 7 kesalahan ditolak: gambar di list, `position` di content row, kolom cari ganda, tujuan aksi tak ada, otorisasi aksi tak ada, gambar tanpa `key`, lebih dari 3 aksi | int | ✅ |
| CARD-R1 | tampil | foto untuk tiga karyawan berfoto (alt dari spec), bingkai kosong untuk lainnya; tombol aksi untuk grup SDM, tidak untuk `tamu` | int | ✅ |
| CARD-I1 | keamanan | gambar 200 `image/png` dengan isi sama; kunci lain dengan tanda tangan ini, tanpa tanda tangan, sesi lain → 404; tanpa sesi → 401; baris tidak lagi dikembalikan query → 404; tipe tersimpan tidak cocok → 404 | int | ✅ |
| CARD-Q1 | cari | perintah diterapkan sekali lalu alamat bersih (303); tanpa beda huruf; status hasil; sesi lain terpisah; `%`, `a_u`, dan teks SQL dicari sebagai teks; Atur ulang | int | ✅ |
| CARD-C1 | content row | foto kecil bila ada, inisial bila tidak; tombol Mutasi hanya grup SDM | int | ✅ |
| CARD-T1 | tipe | PNG/JPEG/GIF/WebP dikenali dari isi; tipe tersimpan harus cocok; SVG dan PDF ditolak | int | ✅ |
| CARD-H1 | browser | foto benar-benar termuat (160 px), cari dengan keyboard, status diumumkan, tombol Ubah membuka form karyawan itu sebagai dialog, Atur ulang, "Tidak ada yang cocok"; axe | e2e | ✅ |

Run: `npm test` 446/446, e2e 204/204 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
ikon bingkai kosong tidak di tengah karena aturan `display: block` gambar kartu lebih kuat; diperbaiki sebelum
screenshot. Di run lengkap, tes lain menambah karyawan sehingga Sri Wahyuni pindah ke halaman 2; tes e2e kini mencari
dulu sebelum memeriksa fotonya.

## Paket B tampilan sesi 2: terjemahan ID/EN (2026-12-23)

Tes: `test/i18n.test.ts` (int, 14) dan `e2e/i18n.spec.ts` (I18N-H1, I18N-H2, I18N-B1; desktop + mobile). Contoh: emp
dengan bahasa Inggris, halaman uji 20 untuk `:APP_LANG` dan `rpx_rt.msg`.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| I18N-S1 | spec | ekspor memuat `languages`, `translations`, `text_messages` apa adanya | int | ✅ |
| I18N-S2 | spec | 6 kesalahan ditolak: bahasa utama tidak di `available`, terjemahan bahasa utama, bahasa tidak ditawarkan, pesan tanpa bahasa utama, pesan bahasa tak ditawarkan, nama pesan huruf kecil | int | ✅ |
| I18N-L1 | pilih bahasa | cookie lalu Accept-Language (q, bahasa dasar) lalu utama; cookie bahasa tak ditawarkan diabaikan | int | ✅ |
| I18N-L2 | terjemahan | hanya teks utuh; terjemahan kosong = asli; `&APP_TEXT$NAMA.` (tanpa beda huruf, nama tak dikenal tampil apa adanya) | int | ✅ |
| I18N-R1 | tampil | browser `en`: judul, `<title>`, menu, tombol, kolom, `html lang`, pilihan EN aktif; browser `de`: Indonesia | int | ✅ |
| I18N-R2 | pilihan | `…/language` menyimpan cookie (path aplikasi, setahun, HttpOnly) dan menang atas browser; kembali ke halaman; alamat luar → beranda; bahasa tak ditawarkan 400 | int | ✅ |
| I18N-R3 | login | halaman login diterjemahkan sebelum masuk; pilihannya kembali ke login | int, e2e | ✅ |
| I18N-F1 | form | label, bantuan, radio statis, pesan validasi, pesan sukses dengan `&P2_NAMA.`; nilai tersimpan tetap `TETAP` | int | ✅ |
| I18N-M1 | pesan | `rpx_rt.msg` dengan nilai, `:APP_LANG`, `rpx_rt.lang()`, nama tak dikenal; `&APP_TEXT$` di HTML statis; dynamic content; fungsi penanganan error di simpan grid | int | ✅ |
| I18N-C1 | daftar | semua teks yang dibaca pengguna terdaftar (tanpa SQL, tanpa teks hanya `#KOLOM#`), contoh emp lengkap dalam bahasa Inggris | int | ✅ |
| I18N-B2 | builder | daftar + progres + 50 per halaman, hanya yang belum, simpan satu dan kosongkan satu, terjemahan lain tetap, versi lama 409 dengan isian tetap, isian rusak 400, aplikasi satu bahasa: petunjuk | int | ✅ |
| I18N-O1 | satu bahasa | tanpa pilihan bahasa, `html lang="id"`, browser Inggris tetap Indonesia | int | ✅ |
| I18N-H1 | browser | ganti ke EN dengan keyboard, judul dan kotak cari berbahasa Inggris, pilihan tetap di halaman lain, kembali ke ID; axe | e2e | ✅ |
| I18N-H2 | browser | konteks `en-US` mendapat halaman login berbahasa Inggris | e2e | ✅ |
| I18N-B1 | browser | builder Terjemahan: progres, isian terjemahan berlabel teks aslinya; axe | e2e | ✅ |

Run: `npm test` 460/460, e2e 210/210 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
locale bawaan Playwright `en-US` akan membuat semua tes e2e berbahasa Inggris setelah contoh emp menawarkan EN; locale
tes kini `id-ID`. Gaya sebaris untuk bilah progres ditolak CSP; diganti `<progress>`.

## Paket B tampilan sesi 3: teks bawaan dalam bahasa Inggris (2026-12-23)

Tes: `test/ui-text.test.ts` (unit + int, 10) dan `e2e/i18n.spec.ts` (I18N-H3 baru, I18N-H1 diperbarui; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| UI-C1 | katalog | setiap `T('...')` di `src/engine` dan `rpx.js` punya teks Inggris; teks lewat variabel (jenis laporan, hak grid, Sorotan) juga | unit | ✅ |
| UI-C2 | katalog | teks Inggris memakai `%n` yang sama dengan teks Indonesianya | unit | ✅ |
| UI-T1 | T | Indonesia di luar permintaan; Inggris di dalam; `%n` diisi; konteks `\|\|` tidak tampil; `en-GB` memakai katalog `en`; teks tak dikenal tampil apa adanya | unit | ✅ |
| UI-T2 | T | kata dari `translations` aplikasi menang | unit | ✅ |
| UI-R1 | tampil | EN: Sign out, navigasi, Search, Filter, Apply, Groups & totals, Rows 1–n; tidak ada teks Indonesia bawaan; blok `rpx-ui` hanya teks `rpx.js` | int | ✅ |
| UI-R2 | tampil | ID: teks sama seperti sebelumnya, tanpa blok `rpx-ui` | int | ✅ |
| UI-V1 | validasi | pesan bawaan (*is required*) dan ringkasan kesalahan dalam bahasa Inggris | int | ✅ |
| UI-L1 | login | Sign in, Username, Password, kata sandi salah; halaman 404 `lang="en"`, Page not found, Code: 404 | int | ✅ |
| UI-O1 | ganti kata | `translations.en.Cari: Find` mengganti tombol Cari | int | ✅ |
| I18N-H3 | browser | grid EN: Add row, Save, Delete/Undo delete, label editor `Position, row n`, pertanyaan perubahan belum disimpan, status `1 row saved (1 changed).`; axe | e2e | ✅ |

Run: `npm test` 470/470, e2e 212/212 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada.

## Paket B tampilan sesi 4: theme per aplikasi (2026-12-23)

Tes: `test/theme.test.ts` (unit + int, 15) dan `e2e/theme.spec.ts` (THEME-H1, THEME-H2; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| TH-C1 | warna | kontras WCAG dan campuran warna benar | unit | ✅ |
| TH-C2 | palet gelap | teks, teks redup, warna status di atas latar, permukaan, dan tint-nya ≥ 4,5:1; garis isian ≥ 3:1 | unit | ✅ |
| TH-C3 | pemeriksaan | warna utama kurang kontras ditolak dengan saran warna terdekat yang lolos (dan saran itu lolos); mode gelap tidak memeriksa warna terang; `accent_dark` diperiksa di latar gelap | unit | ✅ |
| TH-C4 | logo | PNG/JPEG/WebP dari isinya; tipe tidak cocok, SVG, lebih dari 64 KB ditolak | unit | ✅ |
| TH-S1 | stylesheet | terang: warna utama dan turunannya, rapat, tanpa sudut, navigasi terang, selektor pratinjau; gelap dan auto (media query); tanpa theme tidak ada tautan; versi berubah | unit | ✅ |
| TH-P1 | spec | contoh emp diterima; warna pucat dan mode tak dikenal ditolak | unit | ✅ |
| TH-R1 | runtime | login, halaman, dialog menautkan stylesheet berversi; isinya token warna; immutable bila versi cocok; logo di header dan login | int | ✅ |
| TH-R2 | runtime | aplikasi tanpa theme: tidak ada tautan, login memakai ikon | int | ✅ |
| TH-B1 | builder | halaman Tampilan: isian dari spec, laporan kontras, stylesheet pratinjau terlingkup, isian tak sah diabaikan, laporan kurang untuk warna pucat; tanpa login dialihkan | int | ✅ |
| TH-B2 | builder | simpan semua pilihan; nilai bawaan tidak ditulis ke spec | int | ✅ |
| TH-B3 | builder | bukan warna, kontras kurang, versi lama 409, tanpa CSRF 403; isian tetap | int | ✅ |
| TH-B4 | builder | unggah logo PNG (multipart), SVG dan berkas besar ditolak, hapus logo, kembalikan bawaan | int | ✅ |
| THEME-H1 | browser | pratinjau berubah saat mengetik warna dan memilih mode dengan keyboard; simpan; aplikasi gelap dengan logo; axe halaman builder dan aplikasi gelap | e2e | ✅ |
| THEME-H2 | browser | mode ikuti perangkat: terang lalu gelap (emulasi), axe di mode gelap | e2e | ✅ |

Run: `npm test` 485/485, e2e 216/216 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun: contoh tombol
di pratinjau ikut terbaca sebagai tombol sungguhan (dua tombol **Simpan**); pratinjau kini `inert`.

## Paket B builder: tata letak dan kunci halaman (2026-12-23)

Tes: `test/layout.test.ts` (int, 5) dan `e2e/layout.spec.ts` (LAYOUT-H1, LOCK-H1; desktop + mobile). Contoh: emp halaman
2, 5, 9, 10; aplikasi e2e `tata`.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| LO-V1 | tampil | baris seperti runtime, lebar `n/12`, region tab di selector-nya, item di region, tombol yang tidak berlaku nonaktif, *Baris baru* tertekan untuk region pertama baris, form tersembunyi tanpa JS; tab di Page Designer | int | ✅ |
| LO-O1 | tombol | sebelum/sesudah antarbaris, baris baru memecah/menggabung, lebar ±1 (12 tidak ditulis), langkah mustahil tidak menyimpan versi; item: urutan dan lebar, runtime mengikuti; fokus kembali ke tombol | int, e2e | ✅ |
| LO-O2 | seret | seluruh tata letak sebagai JSON; region tab tetap ada; urutan dan `r-col-N` runtime mengikuti; fokus ke kotak yang dipindah | int, e2e | ✅ |
| LO-N1 | negatif | region hilang, region tab di grid, ganda, lebar 13, kunci tak dikenal, item asing, baris kosong → 400; versi lama → pesan, tidak tersimpan; tanpa CSRF 403 | int | ✅ |
| LOCK-1 | kunci | pemilik melihat *Dikunci Anda*; developer lain: peringatan, isian nonaktif, tanpa tambah/hapus, tata letak baca saja, lencana di beranda; simpan designer, tata letak, hapus halaman, impor spec → 422 dengan pesan kunci; halaman lain tetap bisa; pemilik tetap bisa; kunci milik orang lain tidak bisa diambil/dibuka developer biasa, bisa oleh administrator; kunci halaman yang tidak ada dibersihkan | int, e2e | ✅ |
| LAYOUT-H1 | browser | tombol dengan Enter (fokus kembali), seret ke samping region lain, catatan baris > 12 kolom, ubah lebar dengan menarik tepi, Esc membatalkan; ponsel tanpa pegangan lebar; runtime mengikuti; axe | e2e | ✅ |
| LOCK-H1 | browser | dua developer: kunci dengan catatan, yang lain baca saja (Simpan nonaktif, tanpa tombol tata letak), buka kunci, bisa mengubah lagi; axe | e2e | ✅ |

Run: `npm test` 490/490, e2e 220/220 (2 sengaja dilewati), typecheck bersih. Bug baru: tidak ada. Temuan saat membangun:
judul region tata letak sama dengan judul halaman (dua heading bernama sama); region kini berjudul *Region dan item*.


## Paket C sesi 1: pilihan baris di content row (2026-12-24)

Tes: `test/selection.test.ts` (int, 10) dan `e2e/selection.spec.ts` (SEL-H1, SEL-N1; desktop + mobile). Contoh: emp
halaman 11.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| SEL-S1 | spec | contoh diterima, ekspor sama; ditolak: selection di kartu, item tidak ada, item bukan hidden, item dengan protection checksum, tanpa `key` | int | ✅ |
| SEL-V1 | tampil | kotak per baris bernama item, nilai = kunci, label tersembunyi, tanpa input hidden ganda; *Pilih semua* menunggu skrip; status *Belum ada yang dipilih*; bahasa Inggris | int | ✅ |
| SEL-H1 | alur | pilih semua → 5, lepas satu → 4 (*indeterminate*), Spasi mencentang lagi, klik kotak tidak membuka link judul, baris tercentang berlatar; daftarkan dua → pesan sukses, centang kosong, daftar terdaftar bertambah; tanpa geser horizontal; axe | e2e | ✅ |
| SEL-H2 | alur | dua karyawan didaftarkan sekali; mendaftar ulang tidak menambah baris | int | ✅ |
| SEL-E1 | tepi | submit gagal (pelatihan kosong) menyimpan centang dan jumlahnya | int | ✅ |
| SEL-E2 | tepi | satu baris (`multiple: false`): radio, tanpa pilih semua; dua kunci ditolak, satu kunci diterima | int | ✅ |
| SEL-N1 | negatif | tanpa centang: pesan validasi, pelatihan tetap terpilih | int, e2e | ✅ |
| SEL-N2 | negatif | kunci karyawan nonaktif, angka karangan, `1 or 1=1` → ditolak, tidak tersimpan | int | ✅ |
| SEL-N3 | negatif | pengguna tanpa grup SDM tidak bisa membuka halaman | int | ✅ |

Bug baru: tidak ada.

## Paket C sesi 2: grafik garis, area, batang bertumpuk (2026-12-24)

Tes: `test/chart-xy.test.ts` (unit + int, 11) dan `e2e/chart-xy.spec.ts` (CHART-H1; desktop + mobile). Contoh: emp
halaman 12.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| CH-U1 | sumbu | tick bersih ±4 langkah, lewat nol, negatif, data datar, bilangan bulat tanpa 0,5 | unit | ✅ |
| CH-U2 | garis | nilai kosong memutus garis (tanda `-` di tabel), sumbu di bawah nol, teks label di-escape, satu seri tanpa legenda | unit | ✅ |
| CH-U3 | batang | satu bagian per nilai positif, negatif = nol di gambar tapi angka asli di tooltip, kolom Total, kunci persegi | unit | ✅ |
| CH-U4 | padat | 30 label: titik hanya di akhir, 8 label bawah, batang tipis | unit | ✅ |
| CH-S1 | spec | `series` di bar/pie ditolak, kolom ganda ditolak, lebih dari 8 ditolak; ekspor sama | int | ✅ |
| CH-V1 | tampil | emp halaman 12: dua seri berurutan warna, legenda, 24 titik, ringkasan pembaca layar, tooltip per tahun, baris tabel; area tanpa legenda dengan sumbu `jt`; batang 7 bagian dan Total; bahasa Inggris | int | ✅ |
| CH-N1 | negatif | kolom seri tidak ada, 9 kolom nilai → pesan di region, halaman tetap 200 | int | ✅ |
| CHART-H1 | browser | tiga grafik bernama `img`, tinggi 200px, garis tetap 2px, tooltip 2019, hover memberi latar, tabel dibuka dengan Enter, tanpa geser horizontal; axe | e2e | ✅ |

Bug baru: tidak ada. Temuan saat membangun: sumbu bulat `1, 1, 2, 2`; hover tertutup garis grid; label tahun terpotong
di ponsel. Ketiganya diperbaiki sebelum PR.

## Paket C sesi 3: menu Actions di Interactive Grid (2026-12-24)

Alat toolbar grid di emp halaman 6 (`grid_karyawan`, 7 baris seed) dan halaman 7 (grid detail `grid_tim`).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| GA-S1 | spec | `saved_reports` boleh di `interactive_grid`, tetap ditolak di classic report | int | ✅ |
| GA-V1 | toolbar | Filter, Kolom, Total, Laporan, CSV, Excel tampil; kolom daftar pilihan tidak ada di Filter; semua form toolbar bertanda `data-grid-form` | int | ✅ |
| GA-F1 | filter | dua filter berlaku bersama, chip melepas satu, hasil kosong = "Tidak ada data yang cocok", Atur ulang membersihkan | int | ✅ |
| GA-F2 | filter | filter pada kolom daftar pilihan lewat URL dibuang | int | ✅ |
| GA-K1 | kolom | kolom kunci/wajib tercentang dan nonaktif; kolom tersembunyi hilang dari tabel dan meta editor; URL tanpa kolom wajib tetap menampilkannya | int | ✅ |
| GA-K2 | kolom | baris baru dengan kolom tersembunyi mendapat nilai bawaan tabel | int | ✅ |
| GA-T1 | total | Jumlah dan Banyaknya di `<tfoot>`, ikut filter, chip melepas; kolom daftar pilihan ditolak | int | ✅ |
| GA-D1 | unduh | CSV berisi baris dan kolom yang tampil, Departemen sebagai nama; Excel berupa ZIP | int | ✅ |
| GA-D2 | unduh | tanpa login → login; pengguna di luar SDM → 403 | int | ✅ |
| GA-D3 | unduh | grid detail mengunduh baris milik master yang dipilih, tanpa kolom link tersembunyi | int | ✅ |
| GA-R1 | laporan | simpan laporan pribadi (filter + total), pesan sekali, buka lagi lewat `rpt`, laporan utama; staf tidak bisa menyimpan publik dan tidak melihat laporan iwan | int | ✅ |
| GRID-A1 | browser | Filter, Kolom, Total lewat panel; chip dan Atur ulang; axe | e2e | ✅ |
| GRID-A2 | browser | perubahan belum disimpan: Cari bertanya sekali, batal menyimpan isian, lanjut memuat ulang tanpa peringatan kedua; unduh CSV | e2e | ✅ |

Bug baru: tidak ada yang lolos ke PR. Temuan saat membangun: konfirmasi ganda pada Cari (pendengar lama + baru) yang
membatalkan muat ulang; diperbaiki dengan satu pendengar.

## Checkpoint 7 (2026-12-24)

Checklist manual di `docs/checkpoint-fase7.md` (bagian A–C) untuk dicoba di laptop. Belum dijalankan; hasilnya dicatat
di sini setelah Iwan mencobanya.

## Alat developer PR 1: SQL Commands (2026-12-27)

Tes: `test/sql-commands.test.ts` (unit + int, 9) dan `e2e/sql.spec.ts` (SQL-H1; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| SQL-R1 | tolak | kosong, BEGIN/COMMIT/ROLLBACK (juga setelah komentar), SAVEPOINT, SET ROLE, RESET ROLE, SESSION AUTHORIZATION, VACUUM ditolak; query, DML, DDL, `do`, kolom bernama `commit_log` diterima | unit | ✅ |
| SQL-V1 | halaman | tanpa login → login; menu aktif, skema workspace terpilih, editor `data-ctrl-enter`, tombol Jalankan/CSV, kotak commit, role disebut, riwayat kosong | int | ✅ |
| SQL-Q1 | query | kolom, nilai teks PostgreSQL (`t`, tanggal ISO), `(null)`, angka rata kanan, bytea = ukuran; tanpa catatan rollback; perintah tetap di editor | int | ✅ |
| SQL-Q2 | batas | 600 baris: 500 tampil dengan catatan; CSV 600 baris + judul, nama berkas bertanggal | int | ✅ |
| SQL-D1 | DML | insert rollback (RETURNING tampil, data tetap), commit tersimpan dan kotak tetap tercentang, update rollback, `with … delete` lewat jalur biasa dengan commit | int | ✅ |
| SQL-D2 | DDL | create table rollback (tidak ada), commit (ada), `do` dua insert commit, drop | int | ✅ |
| SQL-E1 | gagal | kolom salah: pesan, Baris 2 kolom 8, kode 42703; dua perintah ditolak dan tidak ada yang berubah; COMMIT ditolak 422; skema `rpx` ditolak; tanpa CSRF 403; CSV untuk insert ditolak tanpa dijalankan | int | ✅ |
| SQL-S1 | keamanan | `current_user` = `session_user` = role workspace; `rpx.app_users` ditolak; `set_config('role','none')` tidak keluar dari role; `RPX_SQL_TIMEOUT=1` menghentikan `pg_sleep(3)` dengan pesan | int | ✅ |
| SQL-H2 | riwayat | urut terbaru, gagal dan rollback ditandai, Pakai lagi mengisi editor, developer lain tidak melihat dan tidak bisa memuat, 200 terakhir disimpan, Hapus riwayat | int | ✅ |
| SQL-H1 | browser | query dengan Ctrl+Enter, update di-rollback, pesan baris/kolom, Pakai lagi dari riwayat; axe | e2e | ✅ |

Bug baru: tidak ada.

## Checklist manual SQL Commands (2026-12-27)

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| SQLM-A | query | urut gaji, `t`/tanggal/(null), 600 baris → 500 + catatan, CSV 600 baris | manual (laptop) | ✅ |
| SQLM-B | rollback | update tanpa commit: 8 baris `returning`, *dibatalkan*; query ulang gaji tetap | manual (browser Claude) | ✅ |
| SQLM-C | commit | create, insert, `do` dua insert, select 3 baris, drop, semua *disimpan (commit)* | manual (browser Claude) | ✅ |
| SQLM-D | tolak | kolom salah: baris 2 kolom 23, kode 42703; dua perintah 42601; COMMIT dan SET ROLE tidak dijalankan; `rpx.app_users` 42501; `current_user` = `session_user` = `ws_demo`; `pg_sleep(40)` berhenti di 30 detik (57014) | manual (browser Claude) | ✅ (pesan SET ROLE diperbaiki) |
| SQLM-E | riwayat | semua tercatat, gagal ditandai, Pakai lagi mengisi editor; urutan | manual (browser Claude) | ❌ → ✅ (BUG-017) |
| SQLM-F | ponsel | 375 px: editor, tombol, riwayat tanpa geser horizontal | manual (browser Claude) | ✅ |

## Alat developer PR 2: Object Browser (2026-12-27)

Tes: `test/object-browser.test.ts` (int, 8) dan `e2e/objects.spec.ts` (OB-H1; desktop + mobile). Objek uji dibuat di
skema tes: view, materialized view, sequence, dua fungsi bernama sama, prosedur, tabel bernama `"Aneh Nama"` dengan check
dan unique, tabel tanpa hak baca role workspace.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| OB-C1 | katalog | semua jenis; perkiraan baris setelah analyze; keterangan; dua fungsi bernama sama terpisah menurut argumen; sequence identity milik kolomnya | int | ✅ |
| OB-D1 | DDL | tabel: identity, default, PK, FK, index tambahan (index constraint tidak diulang), comment tabel dan kolom; DDL dijalankan ulang menjadi tabel salinan; view, materialized view (`with data`), sequence, fungsi, nama berkutip | int | ✅ |
| OB-L1 | daftar | tanpa login → login; menu aktif; jumlah per jenis; saring jenis dan nama (tanpa beda huruf); tidak ada yang cocok; skema bukan milik workspace diabaikan | int | ✅ |
| OB-T1 | tabel | kolom dengan PK, FK + tabel rujukan, identity, keterangan; constraint; dirujuk oleh; index biasa/primary key; DDL; tab tak dikenal → tab pertama | int | ✅ |
| OB-R1 | data | 25 dari 30 baris urut key, catatan *masih ada lagi*; tautan SQL Commands; tabel tanpa hak → pesan *permission denied*; `?sql=` mengisi editor tanpa menjalankan | int | ✅ |
| OB-K1 | jenis lain | view tanpa tab index; sequence (mulai, langkah, belum dipakai); DDL sequence identity berupa catatan; fungsi (argumen, hasil, bahasa, volatilitas); prosedur tanpa hasil | int | ✅ |
| OB-W1 | wizard | Report + form untuk departemen (pilihan aplikasi dengan alias, Buat aplikasi); pengalihan ke wizard aplikasi terpilih; aplikasi tak dikenal, sequence, skema lain kembali; wizard halaman memilih tabel; wizard aplikasi mencentang tabel (nama tak dikenal diabaikan); jabatan: Report saja dengan alasan; view → jenis Report; sequence tanpa tombol | int | ✅ |
| OB-S1 | keamanan | `rpx`, `pg_catalog`, oid tabel `rpx` di bawah skema workspace, oid tak dikenal, bukan angka, skema workspace lain → 404; daftar skema lain tidak tampil | int | ✅ |
| OB-H1 | browser | saring jenis (langsung) dan nama (Enter), buka tabel, kolom, data, DDL, Query di SQL Commands (editor terisi, belum jalan), wizard dengan tabel terpilih; ponsel tanpa geser horizontal; axe | e2e | ✅ |

Bug baru: tidak ada yang lolos ke PR.

## Alat developer PR 3: Bandingkan versi (2026-12-27)

Tes: `test/spec-diff.test.ts` (unit + int, 9) dan `e2e/versions.spec.ts` (VD-H1; desktop + mobile).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| VD-L1 | diff | 400 pasang teks acak: kedua sisi tersusun ulang dari skrip, nomor baris urut | unit | ✅ |
| VD-L2 | diff | skrip terpendek; lewat batas suntingan semua dihapus lalu ditambah; dua teks kosong | unit | ✅ |
| VD-U1 | unified | 3 baris konteks, bagian yang berdekatan digabung, `@@ -2,10 +2,10 @@`, sisi kosong mulai 0, semua baris satu bagian | unit | ✅ |
| VD-T1 | rapikan | komentar, urutan kunci, kutip tidak dihitung; YAML rusak dibandingkan apa adanya; CRLF | unit | ✅ |
| VD-S1 | ringkasan | halaman/LOV/item ditambah, dihapus, diubah dengan nama properti, urutan items; daftar tanpa id unik = properti | unit | ✅ |
| VD-B1 | builder | satu versi: pesan *Belum ada versi lain*, tanpa tombol di beranda aplikasi | int | ✅ |
| VD-B2 | builder | dua versi: tombol di beranda; ringkasan (nama aplikasi, halaman 99, item P2_NAMA help); hanya baris yang benar-benar berubah; pilihan *(aktif)*; baris −/+ dengan teks pembaca layar; .diff sebagai attachment; semua baris | int | ✅ |
| VD-B3 | builder | komentar saja: dirapikan *Tidak ada perbedaan*, teks persis +1 baris; teks persis jauh lebih banyak dari dirapikan; versi sama; versi baru lebih tua + Tukar; hanya `to` | int | ✅ |
| VD-S2 | keamanan | id bukan uuid, uuid tak dikenal, `from` ganda, versi aplikasi lain → 404; aplikasi tak dikenal 404; tanpa login → login | int | ✅ |
| VD-H1 | browser | impor dua kali, **Bandingkan** di baris terbaru, ringkasan dan baris −/+, teks persis + semua baris, unduh .diff, Tukar; ponsel tanpa geser horizontal; axe | e2e | ✅ |

Bug baru: tidak ada yang lolos ke PR.

## Checkpoint 8 (2026-12-28)

Checklist manual di `docs/checkpoint-fase8.md`, dijalankan 2026-12-28 lewat browser bawaan Claude desktop di laptop
(workspace `demo`).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| CP8-A1 | SQL Commands | `select 1`, `select 2`: `select 2` paling atas di riwayat | manual | ✅ |
| CP8-A2 | SQL Commands | commit tercentang + `select 3`: hasil 3, riwayat tanpa tanda commit | manual | ✅ |
| CP8-A3 | SQL Commands | `set role postgres`: *perintah selalu berjalan sebagai role workspace* (422) | manual | ✅ |
| CP8-B1 | Object Browser | daftar 6 tabel + 4 sequence; Jenis Sequence langsung tersaring, pemilik disebut | manual | ✅ (perkiraan baris kosong → *belum dianalisis*) |
| CP8-B2 | Object Browser | `kar` + Enter: karyawan, riwayat_karyawan dan sequence-nya | manual | ✅ |
| CP8-B3..B5 | Object Browser | karyawan: PK identity, FK ke departemen; 8 baris urut empno; `karyawan_pkey`, `karyawan_deptno_ix`; check `gaji > 0`; DDL lengkap | manual | ✅ |
| CP8-B6 | Object Browser | Query di SQL Commands: editor `select *\n  from karyawan`, belum dijalankan | manual | ✅ |
| CP8-B7 | Object Browser | Tambah halaman untuk Data Karyawan: wizard dengan karyawan terpilih (tidak disimpan) | manual | ✅ |
| CP8-B8..B9 | Object Browser | jabatan *Report saja* dengan alasan; departemen *Dirujuk oleh* jabatan dan karyawan | manual | ✅ |
| CP8-B10 | Object Browser | 400 px: tab digeser, halaman tanpa geser horizontal | manual | ✅ |
| CP8-C1 | Bandingkan versi | tombol di kepala region dan di 19 dari 20 baris | manual | ✅ |
| CP8-C2..C3 | Bandingkan versi | label P2_NAMA diubah, ringkasan satu perubahan | manual | ❌ → ✅ (BUG-018) |
| CP8-C4..C6 | Bandingkan versi | teks persis (komentar pertama berbeda), unduh .diff, Tukar memberi peringatan | manual | ✅ |
| CP8-C7 | Bandingkan versi | impor versi 27 Des (ganti): label kembali `Nama lengkap` | manual | ✅ |
| VD-B4 | builder | BUG-018: impor tulisan tangan lalu simpan ala builder: satu perubahan, +1/−1; tanpa aplikasi sementara tertinggal; skema hilang → catatan | int | ✅ |


## Dynamic action DA5: event lain dan JavaScript aplikasi (2026-12-28)

Tes: `test/da-events.test.ts` (unit + int, 21) dan `e2e/da-events.spec.ts` (DAJ-H1…H4, E1, S1; desktop + mobile).
Aplikasi uji `e2e/da2-app.yaml`; contoh emp halaman 2 dan 6.

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| DAJ-S1 | spec | 14 kesalahan ditolak: event fokus tanpa item, item/regions/custom_event di event yang salah, after_refresh tanpa region atau region tak dikenal atau memuat ulang dirinya, custom tanpa nama atau memicu dirinya, trigger_event tanpa nama, execute_javascript tanpa fungsi atau fungsi yang tidak didaftarkan, `function` di aksi lain | unit | ✅ |
| DAJ-S2 | spec | salah tata bahasa JavaScript disebut dengan barisnya; file dikompilasi, tidak dijalankan; nama event/fungsi tidak sah dan file > 256 KB ditolak skema | unit | ✅ |
| DAJ-S3 | editor | formulir dynamic action menyimpan event/aksi baru apa adanya dan membuang isian yang tidak berlaku | unit | ✅ |
| DAJ-R1 | runtime | emp: `app.js` sesudah `rpx.js` (juga di login), berversi, immutable, isi benar, CSP tetap; JSON dynamic action halaman 2 dan 6 | int | ✅ |
| DAJ-R2 | runtime | aplikasi tanpa file: tidak ada tag skrip, `app.js` 404 | int | ✅ |
| DAJ-B1 | builder | halaman JavaScript: simpan, daftar fungsi dan pemakainya, unduh; salah tata bahasa 422 dengan isian tetap; menghapus fungsi yang dipakai 422; versi lama 409; unggah .js (BOM, CRLF); Page Designer menawarkan fungsi | int | ✅ |
| DAJ-H1 | browser | fokus masuk/keluar, fungsi merapikan kode, event buatan sendiri dari trigger_event, change menghitung total; axe | e2e | ✅ |
| DAJ-H2 | browser | event buatan sendiri dari tombol dan dari `rpx.trigger` dengan data | e2e | ✅ |
| DAJ-H3 | browser | after_refresh berjalan setiap kali region dimuat ulang, dengan `ctx.data.region` | e2e | ✅ |
| DAJ-H4 | browser | dialog_closed hanya sesudah dialog disimpan, tidak sesudah Esc | e2e | ✅ |
| DAJ-E1 | browser | fungsi yang melempar error: pesan, aksi berikutnya tidak jalan; fungsi async yang mengembalikan false: ditunggu, berhenti, pesan lama hilang | e2e | ✅ |
| DAJ-S4 | browser | file dari server sendiri, `text/javascript`, immutable, CSP `script-src 'self'` | e2e | ✅ |

Bug baru: BUG-019 (S3, tombol region keluar layar di ponsel), diperbaiki dengan tes (DAJ-H2 mobile).

## Checklist manual dynamic action DA5 (2026-12-28)

Baris 13–15 daftar uji dynamic action di `docs/panduan-pengguna.md`, dijalankan 2026-12-28 lewat browser bawaan Claude
desktop di laptop (workspace `demo`, setelah `db migrate` 0021 dan `demo setup`).

| ID | Area | Kasus | Cara | Status |
| --- | --- | --- | --- | --- |
| DAM-13 | runtime | emp halaman 2: ketik `  budi   santoso ` di Nama lengkap lalu Tab → `Budi Santoso` (form tidak disimpan) | manual | ✅ |
| DAM-14 | runtime | emp halaman 6: ubah nama di grid lalu Simpan → *1 baris disimpan (1 diubah).*, Riwayat perubahan langsung bertambah, halaman tidak dimuat ulang; nama dikembalikan sesudahnya | manual | ✅ |
| DAM-15 | builder | JavaScript emp: Fungsi terdaftar `rapikan_nama` → halaman 2; kosongkan lalu Simpan → 422 *JavaScript tidak disimpan.* (fungsi masih dipakai); file tetap utuh | manual | ✅ |

Bug baru: tidak ada.
