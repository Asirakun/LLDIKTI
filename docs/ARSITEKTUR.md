# Arsitektur dan Alur Data

## Komponen

| Komponen | Berkas | Tanggung jawab |
|---|---|---|
| Halaman login | `index.html` | Struktur dan form login |
| Logika login | `js/login.js` | Memilih peran, mengirim kredensial, dan menyimpan sesi |
| Shell dashboard | `dashboard.html` | Sidebar, header, area konten, dan modal |
| Rendering UI | `js/dashboard.js` | Tampilan, filter, statistik, tabel, serta aksi pengguna |
| Pengolahan data | `js/data-loader.js` | Mengambil, menormalisasi, menggabungkan, dan menghitung data |
| Klien backend | `js/apps-script-client.js` | Mengirim action frontend ke Google Apps Script |
| Backend | `apps-script/Code.gs` | Autentikasi, otorisasi, Spreadsheet, workflow, dan API SRIKANDI |
| Grafik | `js/charts.js` | Grafik canvas tanpa library eksternal |
| Penyimpanan | Google Spreadsheet | Data surat, workflow, konfigurasi, dan log sinkronisasi |

## Alur login

1. Pengguna memilih peran administrator atau staf.
2. Frontend mengirim identitas dan password ke action `login` pada Apps Script.
3. Backend mencocokkan akun dan membuat token sesi acak.
4. Sesi disimpan di `PropertiesService` Apps Script selama delapan jam.
5. Browser menyimpan salinan sesi pada `localStorage`.
6. Request setelah login menyertakan `sessionToken`.
7. Backend menolak token yang hilang, tidak valid, atau kedaluwarsa.

## Alur pembacaan data

1. `Dashboard.init()` memeriksa sesi.
2. `DataLoader.loadData()` meminta data melalui `AppScriptClient`.
3. Apps Script membaca tab Spreadsheet yang tersedia.
4. `DataLoader` menormalisasi perbedaan nama dan susunan kolom.
5. Data surat digabungkan dengan catatan pada `_simas_workflow`.
6. Dashboard menampilkan data berdasarkan peran pengguna.

## Alur perubahan workflow

Perubahan tidak langsung mengubah data asli SRIKANDI. Backend menambahkan baris ke `_simas_workflow` dengan informasi waktu, jenis target, ID surat, action, status, staf, aktor, dan catatan.

Action yang tersedia:

- `assign`: administrator memberikan tugas kepada staf.
- `status`: staf memperbarui status tindak lanjut.
- `catatan`: pengguna menambahkan catatan.
- `return`: staf mengembalikan tugas kepada administrator.

Saat data dimuat kembali, riwayat workflow diterapkan di atas data surat asli.

## Alur sinkronisasi SRIKANDI

1. Administrator menjalankan `Sync SRIKANDI`.
2. Backend memeriksa peran, konfigurasi, token, dan cooldown.
3. Backend memanggil endpoint disposisi, koordinasi masuk, dan log staf.
4. Response bertingkat diratakan menjadi kolom Spreadsheet.
5. Record dibandingkan menggunakan `_record_id` dan `_record_hash`.
6. Data baru ditambahkan dan data berubah diperbarui.
7. Ringkasan sinkronisasi ditulis ke `_simas_srikandi_sync_log`.
8. Frontend memuat ulang data Spreadsheet.

## Batas sistem

- Frontend tidak menyimpan token API SRIKANDI.
- Spreadsheet dapat tetap private karena dibaca oleh akun pemilik deployment Apps Script.
- Netlify hanya menjalankan frontend statis; seluruh operasi data berada di Apps Script.
- `data/data.json` hanya ditujukan untuk pengembangan/fallback lokal dan bukan sumber produksi.
