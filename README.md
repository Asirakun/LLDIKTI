# TEMAN SRIKANDI

**TEMAN SRIKANDI** adalah dashboard monitoring administrasi persuratan untuk LLDIKTI Wilayah I. Aplikasi membantu administrator membagi dan memantau tugas surat, sementara staf dapat melihat tugas, memperbarui status, menulis catatan, dan mengembalikan surat bila diperlukan.

> Status: prototipe operasional untuk kebutuhan PKL dan evaluasi internal. Baca [catatan keamanan](docs/KEAMANAN.md) sebelum dipakai sebagai sistem produksi.

## Fitur utama

- Login berbasis peran administrator dan staf.
- Dashboard statistik disposisi, koordinasi, dan tindak lanjut.
- Pencarian, filter, detail surat, dan pagination.
- Penugasan surat oleh administrator.
- Perubahan status, catatan, riwayat, dan pengembalian surat.
- Monitoring beban dan progres staf.
- Sinkronisasi tiga kelompok data dari API SRIKANDI.
- Konfigurasi status tindak lanjut oleh administrator.
- Ekspor log koordinasi ke Excel.
- Cache browser dan data fallback untuk pengembangan lokal.

## Arsitektur singkat

```text
Browser / Netlify
        |
        v
Google Apps Script Web App
   |                 |
   v                 v
Spreadsheet      API SRIKANDI
private          (sinkronisasi)
```

Frontend dibangun dengan HTML, CSS, dan JavaScript tanpa framework. Google Apps Script menjadi backend untuk autentikasi, pembacaan/penulisan Spreadsheet, penyimpanan workflow, dan komunikasi dengan API SRIKANDI.

Dokumentasi lebih lengkap tersedia di:

- [Ringkasan eksekutif](docs/RINGKASAN_EKSEKUTIF.md)
- [Arsitektur dan alur data](docs/ARSITEKTUR.md)
- [Panduan serah-terima](docs/SERAH_TERIMA.md)
- [Catatan keamanan dan rencana hash password](docs/KEAMANAN.md)
- [Panduan Google Apps Script](apps-script/README.md)

## Persyaratan

- Node.js 18 atau lebih baru.
- Browser modern.
- Akses internet untuk mengambil data melalui Google Apps Script.
- Hak akses ke Spreadsheet dan deployment Apps Script untuk pengelola sistem.

Tidak ada dependency npm eksternal yang perlu dipasang.

## Menjalankan secara lokal

```powershell
cd D:\Project_Ai\LLDIKTI
npm start
```

Buka `http://127.0.0.1:8000/`.

Jangan membuka `index.html` langsung dengan skema `file://`, karena pemuatan data dan request browser dapat gagal.

## Pemeriksaan kode

```powershell
npm run check
```

Perintah ini memeriksa sintaks seluruh JavaScript yang digunakan aplikasi.

Jalankan `npm test` untuk uji regresi alur login, cache, request JSONP, sinkronisasi, dan akses Spreadsheet. Tes memakai data palsu dan tidak memanggil backend produksi.

`npm run qa:browser` menguji halaman dengan Chrome lokal pada desktop dan ponsel, memakai server serta akun uji sementara. Perintah QA memerlukan Node.js 22+ dan Chrome; gunakan variabel `SRIKANDI_QA_CHROME` jika lokasi Chrome berbeda. Screenshot dan laporan disimpan di `artifacts/qa/`. Untuk menguji hasil build, jalankan `node scripts/qa-browser.cjs --built` setelah `npm run build`.

Optimasi pemuatan meliputi gambar WebP, font lokal berlisensi SIL OFL, pemuatan daftar staf hanya saat diperlukan, pembacaan konfigurasi Spreadsheet tanpa penulisan, dan versi aset berdasarkan isi file saat build. Kecepatan backend tetap dipengaruhi cold start Apps Script, ukuran Spreadsheet, dan jaringan. Perubahan `apps-script/Code.gs` perlu dipasang serta dideploy sebagai versi baru secara terpisah dari frontend.

## Build Netlify

```powershell
npm run build
```

Hasil build dibuat ulang di folder `dist`. Netlify menggunakan konfigurasi pada `netlify.toml`.

`data/data.json`, kode backend Apps Script, dan dokumen internal tidak disalin ke `dist` karena tidak diperlukan oleh frontend produksi.

## Struktur proyek

```text
assets/                 Logo dan gambar antarmuka
css/style.css           Seluruh styling aplikasi
data/                   Snapshot/fallback khusus pengembangan lokal
docs/                   Dokumentasi teknis dan serah-terima
apps-script/            Backend Apps Script dan manifest
js/                     Modul frontend
scripts/                 Server lokal, converter data, dan build deployment
index.html               Halaman login
dashboard.html           Kerangka dashboard
netlify.toml             Konfigurasi deployment Netlify
```

## Konfigurasi data

Konfigurasi backend aktif berada pada `js/apps-script-config.js`. Spreadsheet publik pada `js/spreadsheet-config.js` sengaja dinonaktifkan.

Tab utama yang digunakan:

- `DISPOSISI MASUK` atau `Surat Masuk`
- `KOORDINASI MASUK` atau `Koordinasi Masuk`
- `LOG STAFF (OUT)` atau `Log Koordinasi`
- `Staff` (opsional)
- `_simas_workflow`
- `_teman_srikandi_config`
- `_simas_srikandi_config`
- `_simas_srikandi_sync_log`

## Konvensi penamaan

Nama produk yang digunakan pada antarmuka dan dokumentasi adalah **TEMAN SRIKANDI**. Beberapa identifier lama seperti `simas_session`, `_simas_workflow`, dan `SIMAS_CONFIG` sengaja dipertahankan untuk kompatibilitas dengan sesi browser, Spreadsheet, dan deployment yang sudah berjalan. Identifier tersebut tidak boleh diganti tanpa proses migrasi data.

`data/data.json` berisi snapshot lokal aktual dan diabaikan oleh Git. Repository menyediakan `data/data.example.json` sebagai struktur contoh yang aman. Jika snapshot aktual diperlukan oleh pengelola baru, kirimkan secara terpisah melalui media internal yang disetujui.

## Catatan kerahasiaan

Repository berisi konfigurasi institusi dan snapshot data pengembangan. Jangan mengunggah repository ke layanan publik atau membagikannya di luar pihak yang berwenang sebelum data, URL deployment, Spreadsheet ID, dan kredensial ditinjau serta disanitasi.
