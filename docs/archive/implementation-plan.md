# Arsip Rencana Awal — SIMAS LLDIKTI

> Dokumen ini dipertahankan sebagai catatan pengembangan awal. Nama aplikasi saat ini adalah **TEMAN SRIKANDI**. Dokumentasi aktif dan panduan serah-terima tersedia pada `README.md` dan folder `docs/`.

# SIMAS LLDIKTI - Desain dan Data Spreadsheet Private

Website SIMAS sekarang diarahkan menjadi dashboard kerja pendidikan tinggi dengan sumber data utama dari Google Spreadsheet private milik LLDIKTI melalui Google Apps Script.

## Ringkasan Perubahan

- Desain login dibuat bergaya institusi pendidikan dengan foto gedung LLDIKTI, panel glassmorphism, dan form masuk yang lebih rapi.
- Dashboard memakai tema kerja modern: sidebar gelap, aksen lime, kartu statistik, tabel surat, filter, modal detail, grafik, dan tombol aksi.
- Ikon emoji lama diganti menjadi ikon SVG lokal melalui `js/icons.js`.
- Assign surat hanya tersedia untuk surat yang belum memiliki staff.
- Data surat dibaca dari spreadsheet private lewat `apps-script/Code.gs`.
- Perubahan workflow dari website seperti assign, status, catatan, dan pengembalian surat disimpan ke tab `_simas_workflow` di spreadsheet.
- Import data SRIKANDI disiapkan melalui 1 token utama dan 3 endpoint API yang dijalankan dari Google Apps Script.
- Selama Apps Script belum diaktifkan, website tetap bisa berjalan memakai fallback `data/data.json`.

## File Penting

- `index.html`: halaman login.
- `dashboard.html`: shell dashboard, header, refresh data, dan area konten utama.
- `css/style.css`: desain login, dashboard, tabel, kartu, modal, grafik, dan responsive layout.
- `assets/lldikti-building.jpg`: foto gedung LLDIKTI untuk background login.
- `js/icons.js`: kumpulan ikon SVG modern lokal.
- `js/apps-script-config.js`: tempat mengaktifkan URL Web App Apps Script.
- `js/apps-script-client.js`: koneksi frontend ke Apps Script.
- `js/spreadsheet-config.js`: fallback spreadsheet publik untuk development, saat ini dimatikan.
- `js/data-loader.js`: loader data, parser sheet, workflow, assign, status, catatan, dan fallback `data/data.json`.
- `js/dashboard.js`: render dashboard, tabel, modal, workflow, refresh, dan navigasi.
- `js/charts.js`: grafik canvas.
- `apps-script/Code.gs`: backend Apps Script untuk membaca spreadsheet private dan menyimpan workflow.
- `apps-script/README.md`: panduan deploy Apps Script.
- `scripts/convert_data.py`: converter Excel atau spreadsheet publik ke `data/data.json` untuk fallback/offline.

## Alur Data Aktif

1. Website dibuka dari browser.
2. `DataLoader` mengecek `js/apps-script-config.js`.
3. Jika `enabled: true`, website meminta data ke Web App Apps Script.
4. Apps Script membaca spreadsheet private LLDIKTI.
5. Data sheet dikirim balik ke website.
6. Saat admin assign surat atau staff mengubah status/catatan, website mengirim aksi ke Apps Script.
7. Apps Script menyimpan workflow ke tab `_simas_workflow`.
8. Saat tombol `Refresh` ditekan, website mengambil data terbaru dari Apps Script.

## Alur Import SRIKANDI

1. Admin menyiapkan token utama SRIKANDI dan 3 endpoint API di sheet `_simas_srikandi_config`.
2. Tiga endpoint yang dipakai:
   - Disposisi Masuk
   - Koordinasi Masuk
   - Log Staff Out/Log Koordinasi
3. Admin menekan tombol `Sync SRIKANDI` dari dashboard.
4. Website hanya memanggil Apps Script, bukan API SRIKANDI langsung.
5. Apps Script mengecek cooldown minimal 60 menit.
6. Jika boleh sync, Apps Script memanggil 3 endpoint SRIKANDI menggunakan token utama.
7. Response JSON dari SRIKANDI diubah menjadi kolom spreadsheet lengkap.
8. Data ditulis ke tab `DISPOSISI MASUK`, `KOORDINASI MASUK`, dan `LOG STAFF (OUT)`.
9. Website membaca ulang spreadsheet tersebut dan menampilkan data di dashboard.

Token/API SRIKANDI tidak ditaruh di file frontend agar tidak terlihat dari browser.

## Cara Menghubungkan Spreadsheet Private

1. Buka spreadsheet LLDIKTI yang sudah mengundang akun Google kamu.
2. Pilih `Extensions > Apps Script`.
3. Paste isi file `apps-script/Code.gs`.
4. Klik `Save`.
5. Pilih `Deploy > New deployment`.
6. Pilih tipe `Web app`.
7. Isi:
   - `Execute as`: `Me`
   - `Who has access`: `Anyone with the link`
8. Klik `Deploy`, lalu salin URL Web App.
9. Buka `js/apps-script-config.js`.
10. Ubah menjadi:

```js
window.SIMAS_APPS_SCRIPT = {
  enabled: true,
  webAppUrl: "URL_WEB_APP_DARI_GOOGLE",
  fallbackToLocal: true
};
```

Catatan: spreadsheet tetap tidak perlu dibuat `Anyone with the link can view`. Yang dibuka aksesnya adalah Web App Apps Script, bukan file spreadsheet langsung.

## Tab Spreadsheet Yang Dibaca

- `Surat Masuk`
- `Log Koordinasi`
- `Koordinasi Masuk`
- `Staff` opsional

Jika tab `Staff` tidak tersedia, website memakai daftar staff default dari `js/data-loader.js`.

## Tab Workflow

Apps Script akan membuat tab:

- `_simas_workflow`

Tab ini dipakai untuk menyimpan:

- staff yang menerima assignment surat,
- status workflow,
- catatan staff,
- riwayat tindakan,
- alasan pengembalian surat.

## Cara Menjalankan Lokal

Jalankan dari folder project:

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Buka:

```text
http://127.0.0.1:8000/index.html
```

Login default:

- Admin: `admin` / `admin123`
- Staff: pilih nama staff / `staff123`

## Catatan Keamanan

- Token/API SRIKANDI tidak boleh disimpan langsung di JavaScript frontend.
- Spreadsheet boleh tetap private.
- Akses baca/tulis spreadsheet dilakukan oleh Apps Script yang berjalan sebagai akun pemilik deployment.
- Untuk penggunaan resmi, URL Web App sebaiknya tidak disebar bebas dan akun deploy harus memakai akun institusi.
- Integrasi SRIKANDI sebaiknya dibuat di Apps Script atau backend server yang aman, bukan langsung dari browser.
