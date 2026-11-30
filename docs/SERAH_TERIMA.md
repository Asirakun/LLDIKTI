# Panduan Serah-Terima TEMAN SRIKANDI

Dokumen ini menjadi checklist ketika proyek diserahkan kepada Ketua Bidang Sistem Informasi atau pengelola teknis berikutnya.

## Informasi proyek

| Item | Keterangan |
|---|---|
| Nama aplikasi | TEMAN SRIKANDI |
| Unit pengguna | LLDIKTI Wilayah I |
| Jenis aplikasi | Dashboard web statis dengan backend Google Apps Script |
| Hosting frontend | Netlify |
| Backend | Google Apps Script Web App |
| Penyimpanan | Google Spreadsheet private |
| Sumber data | API SRIKANDI dan Spreadsheet |
| Status | Prototipe operasional/evaluasi internal |

## Akses yang harus dialihkan

Jangan menuliskan password atau token pada dokumen ini. Alihkan akses melalui mekanisme resmi masing-masing layanan.

- Repository atau folder sumber proyek.
- Site dan team Netlify.
- Google Spreadsheet produksi.
- Project Google Apps Script dan deployment Web App.
- Akun institusi pemilik deployment.
- Informasi endpoint API SRIKANDI.
- Prosedur memperoleh atau memperbarui token SRIKANDI.
- Daftar administrator aplikasi.

## Pemeriksaan sebelum demo/serah-terima

- [ ] `npm run check` selesai tanpa error.
- [ ] `npm run build` berhasil membuat folder `dist`.
- [ ] Halaman login terbuka melalui server lokal atau URL Netlify.
- [ ] Login administrator berhasil.
- [ ] Login minimal satu akun staf berhasil.
- [ ] Dashboard menampilkan data terbaru.
- [ ] Pencarian dan filter surat berfungsi.
- [ ] Administrator dapat melakukan assignment.
- [ ] Staf dapat mengubah status dan menulis catatan.
- [ ] Perubahan tetap tersedia setelah refresh.
- [ ] Status koneksi Apps Script tidak menampilkan error.
- [ ] Token SRIKANDI masih berlaku sebelum menjalankan sync.
- [ ] Data produksi dan kredensial tidak dikirim ke pihak tidak berwenang.

## Deployment frontend

1. Pastikan `js/apps-script-config.js` menunjuk deployment Apps Script yang benar.
2. Jalankan `npm run check`.
3. Jalankan `npm run build`.
4. Deploy melalui Netlify menggunakan `netlify.toml`.
5. Uji login, pembacaan data, serta satu aksi tulis setelah deployment.

## Deployment backend

1. Buka project Apps Script yang terhubung dengan Spreadsheet produksi.
2. Samakan `Code.gs` dan `appsscript.json` dengan folder `apps-script`.
3. Buat deployment Web App versi baru.
4. Jalankan sebagai akun institusi yang memiliki akses Spreadsheet.
5. Perbarui URL frontend bila deployment menghasilkan URL baru.
6. Uji session, role administrator, pembacaan data, dan workflow.

Detail instalasi tersedia pada `apps-script/README.md`.

## Data yang perlu dicadangkan

Sebelum perubahan besar, buat salinan Spreadsheet atau ekspor tab berikut:

- Sheet sumber data surat.
- `_simas_workflow`.
- `_teman_srikandi_config`.
- `_simas_srikandi_config`.
- `_simas_srikandi_sync_log`.

Jangan menyimpan token aktif dalam arsip yang dibagikan tanpa enkripsi.

## Keterbatasan yang harus disampaikan

- Password saat ini belum memakai password hashing yang sesuai produksi.
- Transport aplikasi menggunakan pola JSONP/GET karena frontend bersifat statis.
- Belum ada automated test untuk alur antarmuka dan backend Apps Script.
- Ketersediaan aplikasi bergantung pada Google Apps Script, Spreadsheet, dan API SRIKANDI.
- `data/data.json` adalah snapshot pengembangan dan dapat tertinggal dari data produksi.

## Rekomendasi tahap berikutnya

1. Migrasikan autentikasi ke akun Google Workspace/SSO atau password hash yang aman.
2. Gunakan endpoint POST dan hindari kredensial atau token sesi pada URL.
3. Tambahkan audit log khusus untuk login dan aktivitas administrator.
4. Tambahkan pengujian otomatis untuk parser, workflow, dan otorisasi.
5. Pisahkan konfigurasi produksi, staging, dan lokal.
6. Tetapkan penanggung jawab pembaruan token serta pemulihan ketika sync gagal.
