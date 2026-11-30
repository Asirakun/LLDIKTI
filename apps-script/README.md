# TEMAN SRIKANDI — Google Apps Script Backend

Backend ini dipakai agar spreadsheet tetap private, tetapi website tetap bisa membaca dan menyimpan workflow melalui Apps Script.

## Proteksi Akses

Versi ini memakai login server-side melalui Apps Script.

- Password tidak dikirim lagi lewat file website.
- Data surat, workflow, token SRIKANDI, debug, dan sync hanya bisa diakses jika request membawa `sessionToken` yang valid.
- Aksi SRIKANDI dan assign surat hanya bisa dijalankan oleh admin.
- Session login berlaku 8 jam, lalu user harus login ulang.

Setelah mengganti isi `Code.gs`, wajib deploy ulang Apps Script sebagai versi baru agar proteksi ini aktif.

## Cara Pasang

1. Buka spreadsheet LLDIKTI.
2. Pilih `Extensions > Apps Script`.
3. Hapus isi file default, lalu paste isi `Code.gs`.
4. Buka Project Settings, aktifkan `Show "appsscript.json" manifest file in editor`.
5. Buka `appsscript.json`, lalu samakan isinya dengan file `apps-script/appsscript.json`.
6. Klik `Save`.
7. Klik `Deploy > New deployment`.
8. Pilih tipe `Web app`.
9. Set:
   - `Execute as`: `Me`
   - `Who has access`: `Anyone with the link`
10. Klik `Deploy`.
11. Copy URL Web App.
12. Paste URL itu ke `js/apps-script-config.js`:

```js
window.SIMAS_APPS_SCRIPT = {
  enabled: true,
  webAppUrl: "URL_WEB_APP_DARI_GOOGLE",
  fallbackToLocal: false
};
```

## Tab Spreadsheet Yang Dibaca

- `Surat Masuk` atau `DISPOSISI MASUK`
- `Log Koordinasi` atau `LOG STAFF (OUT)`
- `Koordinasi Masuk` atau `KOORDINASI MASUK`
- `Staff` opsional

Jika tab `Staff` tidak ada, website memakai daftar staff default.

## Tab Yang Dibuat Otomatis

- `_simas_workflow`

Tab ini menyimpan assign, status, catatan, dan pengembalian surat dari website.

## Import Data Dari API SRIKANDI

Alur import SRIKANDI memakai 1 token utama dan 3 endpoint data. Token tidak disimpan di file website, tetapi di spreadsheet melalui sheet konfigurasi Apps Script.

Setelah deploy Apps Script, setup awal bisa dijalankan dari editor Apps Script:

1. Buka Apps Script.
2. Pilih fungsi `setupSrikandiManual`.
3. Klik `Run`.

Apps Script akan membuat sheet:

- `_simas_srikandi_config`
- `_simas_srikandi_sync_log`
- `DISPOSISI MASUK`
- `KOORDINASI MASUK`
- `LOG STAFF (OUT)`

Isi sheet `_simas_srikandi_config` hanya pada baris ini:

- `access_token`: token utama/API endpoint setup SRIKANDI.
- `disposisi_url`: endpoint API Disposisi Masuk.
- `koordinasi_url`: endpoint API Koordinasi Masuk.
- `log_koordinasi_url`: endpoint API Log Staff Out.
- `log_koordinasi_jenis`: nilai parameter `jenis` untuk Log Staff Out/Log Koordinasi. Dari payload SRIKANDI yang ditemukan, nilainya `KOORDINASI`.

Baris lain seperti `method`, `payload`, `content_type`, dan `cooldown_minutes` sudah diisi otomatis. Untuk `payload`, sistem akan membuat payload DataTables dinamis dari token jika isinya masih payload default lama. Jangan diubah dulu kecuali nanti endpoint SRIKANDI meminta format khusus.

Token juga bisa diperbarui dari dashboard admin:

1. Login sebagai admin.
2. Klik `Token SRIKANDI` di sidebar bawah dekat kartu Administrator.
3. Tempel token SRIKANDI baru.
4. Klik `Simpan Token`.

Apps Script akan menyimpan token ke `_simas_srikandi_config`, mengisi metadata token, dan mengosongkan `last_attempt_at` agar sync bisa dijalankan langsung.

## Token Agent

SIMAS sudah menyiapkan Token Agent untuk membantu otomasi token secara aman.

- Jika `token_refresh_url` belum diisi, token tetap diperbarui manual dari halaman `Token SRIKANDI`.
- Jika LLDIKTI/SRIKANDI menyediakan endpoint refresh token resmi, isi baris:
  - `token_refresh_url`
  - `token_refresh_method`
  - `token_refresh_payload`
  - `token_refresh_content_type`
- Saat sync berjalan, Apps Script akan mengecek masa berlaku token. Jika token hampir/habis masa berlaku dan endpoint refresh resmi tersedia, Apps Script mencoba mengambil token baru dan menyimpannya otomatis.

Token Agent tidak mengambil token dari browser secara diam-diam. Otomasi token hanya aktif melalui endpoint resmi yang memang diberikan/diizinkan.

## Sync Incremental

Saat `Sync SRIKANDI` dijalankan, data dari endpoint tidak lagi sekadar menghapus dan menulis ulang seluruh sheet.

Apps Script sekarang menyimpan metadata:

- `_record_id`
- `_record_hash`
- `_synced_at`
- `_updated_at`

Dengan metadata ini, data yang sama dihitung sebagai `tetap`, data baru dihitung sebagai `baru`, dan data berubah dihitung sebagai `update`. Jika SRIKANDI nanti menyediakan filter `updated_at` atau `last_sync`, payload bisa disesuaikan agar request ke API hanya menarik perubahan terbaru dari sisi SRIKANDI.

## Mapping Log Koordinasi SRIKANDI

Untuk struktur Log Koordinasi dari LLDIKTI:

- `user_nama` / `koordinator_nama`: orang yang menerima surat lalu mengoordinasikan, misalnya Teuku Muhammad Putra Ramadhansyah.
- `disposisi[].user_nama`: staff yang menerima koordinasi/tugas.
- `disposisi[].status`: status pekerjaan staff, misalnya `BELUM SELESAI`.
- `disposisi[].is_read`: status baca staff.
- `naskah_masuk`: data surat asal, seperti nomor, hal/perihal, pengirim, instansi, file.
- `histori_naskah.tanggal`: waktu koordinasi.
- `histori_naskah.pesan` atau `catatan`: catatan koordinasi.

Apps Script akan mengubah struktur ini menjadi kolom siap baca seperti `koordinator_nama`, `kepada_nama`, `kepada_status`, `kepada_status_baca`, `nomor_naskah`, `perihal`, dan `tanggal_koordinasi`.

## Endpoint Koordinasi Masuk

Untuk data `KOORDINASI MASUK`, LLDIKTI memberi pola request:

- `tindak_lanjut_jenis=KOORDINASI`
- `disposisi_jenis=MASUK`
- filter: `tanggal_disposisi`, `tanggal_naskah`, `uraian`, `catatan`, `status_baca`, `status_tindak_lanjut`, `status_berkas`

Isi `koordinasi_url` dengan URL dasar endpoint jika memungkinkan:

```text
https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/disposisi/list
```

Apps Script akan membuat payload Koordinasi Masuk otomatis dari token login SRIKANDI, termasuk `role_id`, `group_role`, `user_id`, dan `organisasi_id`.

Untuk menjalankan sync manual, login sebagai admin lalu klik tombol `Sync SRIKANDI` dari dashboard.

Jika belum lewat `cooldown_minutes`, Apps Script tidak akan memanggil API SRIKANDI dan hanya memberi informasi jadwal sync berikutnya.

Jika hasil sync `0`:

- `HTTP 401/403`: token kemungkinan kadaluarsa, salah, atau tidak punya akses.
- `HTTP 500` dengan pesan `existsFilter`: token sudah sampai ke endpoint, tetapi struktur `filters`/payload belum cocok dengan format yang diminta SRIKANDI.
- `Jenis tidak valid`: endpoint Log Staff Out menerima request, tetapi nilai `log_koordinasi_jenis` belum sesuai. Script akan mencoba beberapa kandidat umum secara otomatis; jika tetap gagal, ambil nilai asli dari Network tab SRIKANDI.
- `HTTP 200` tetapi status `Kosong`: token diterima, tetapi endpoint, payload/filter, atau format response belum cocok.
- `Response SRIKANDI bukan JSON valid`: endpoint kemungkinan mengarah ke halaman HTML/login, bukan endpoint API JSON.
- `Endpoint belum diisi`: salah satu dari 3 URL API masih kosong.

## Cek Debug Jika Data Kosong

Debug sekarang dikunci untuk admin. Jika perlu cek teknis, panggil action `debug` dari browser yang sudah memiliki session admin, atau gunakan log eksekusi di Apps Script.

## Jika muncul "Alamat tidak tersedia"

Pesan ini berarti `UrlFetchApp.fetch()` gagal sebelum menerima respons HTTP. Kolom HTTP akan kosong. Periksa koneksi dari lingkungan Apps Script terlebih dahulu; log tersebut belum membuktikan bahwa token ditolak atau nilai `jenis` salah.

1. Buka editor Apps Script yang terhubung dengan aplikasi ini.
2. Salin versi terbaru `apps-script/Code.gs` ke file `Code.gs` pada proyek tersebut, lalu simpan.
3. Pilih fungsi `cekAksesSrikandi` pada daftar fungsi dan klik **Run**. Setujui izin request eksternal jika diminta.
4. Buka **Execution log**. Fungsi ini menguji Google dan dua alamat API SRIKANDI menggunakan GET tanpa token. Fungsi tidak membaca atau menulis Spreadsheet, tidak mencatat body respons, dan tidak memakai cooldown Sync.

| Hasil | Tindakan |
|---|---|
| Google HTTP 200 dan kedua API HTTP 401 | Koneksi tersedia. HTTP 401 wajar karena tes tanpa token. Lanjutkan pemeriksaan token dan payload melalui Sync. |
| Google HTTP 200 dan API gagal tanpa HTTP | Periksa DNS, TLS, ketersediaan API, atau pembatasan jaringan Google bersama pengelola SRIKANDI. Akses dari browser/komputer lokal tidak menjamin akses dari Apps Script. |
| API memberikan HTTP lain, misalnya 403, 404, atau 5xx | Respons HTTP sudah diterima. Periksa akses, URL, dan status layanan berdasarkan kode tersebut. |
| Error izin request eksternal | Jalankan `authorizeExternalRequest` dari editor dan setujui izinnya. Pastikan manifest memuat scope `script.external_request`. |

Setelah memperbarui kode, pilih **Deploy > Manage deployments > Edit > New version > Deploy** agar website menggunakan kode terbaru pada URL Web App yang sama. Tes dari editor dapat dijalankan sebelum langkah deployment ini.

Request list yang gagal karena koneksi dicoba ulang satu kali dengan method dan payload yang sama setelah jeda satu detik. HTTP 401/403 tidak memicu retry koneksi. Jika koneksi tetap gagal, retry tidak mengatasi pembatasan akses permanen; hasil tes perlu diperiksa oleh pengelola API/jaringan.

Ringkasan Sync sekarang menyertakan `errorType` dan method meskipun belum ada respons HTTP. Saran mengubah `log_koordinasi_jenis` hanya ditampilkan ketika pesan API memang menyatakan jenis tidak valid. Token mentah juga dihapus dari objek `tokenAgent` yang dikembalikan ke browser.

Uji regresi lokal untuk alur ini: `npm run test:srikandi`. Tes memakai respons palsu dan tidak menghubungi API atau mengubah Spreadsheet.
