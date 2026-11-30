# Ringkasan Eksekutif TEMAN SRIKANDI

## Latar belakang

Data disposisi dan koordinasi surat tersedia pada SRIKANDI, tetapi pemantauan pembagian tugas dan progres tindak lanjut staf membutuhkan tampilan yang lebih ringkas. TEMAN SRIKANDI dikembangkan sebagai dashboard pendamping untuk membantu LLDIKTI Wilayah I memantau proses tersebut.

## Tujuan

- Menyatukan ringkasan disposisi, koordinasi, dan tindak lanjut.
- Memudahkan administrator membagi serta memantau tugas.
- Memberikan ruang kerja personal kepada staf.
- Menyediakan riwayat status dan catatan tindak lanjut.
- Mengurangi pemeriksaan data secara manual pada banyak tampilan.

## Cara kerja

Frontend dapat dipublikasikan sebagai website statis melalui Netlify. Google Apps Script menjadi lapisan backend yang mengakses Spreadsheet private dan API SRIKANDI. Data asli SRIKANDI tetap dipisahkan dari workflow tambahan yang dibuat melalui dashboard.

## Manfaat yang diharapkan

- Status pekerjaan lebih mudah dipantau oleh pimpinan dan administrator.
- Pembagian tugas lebih jelas karena terhubung dengan nama staf.
- Catatan dan riwayat tindak lanjut tersimpan pada satu alur kerja.
- Data dapat dicari, difilter, dan direkap dengan lebih cepat.
- Spreadsheet tetap private dan token API tidak ditempatkan pada frontend.

## Status saat ini

Aplikasi sudah mempunyai halaman login, dashboard administrator dan staf, sinkronisasi data, assignment, perubahan status, catatan, monitoring staf, konfigurasi status, serta ekspor log. Aplikasi masih berstatus prototipe operasional dan memerlukan penguatan keamanan sebelum ditetapkan sebagai sistem produksi.

## Risiko dan perhatian

- Password belum menggunakan mekanisme autentikasi standar produksi.
- Request Apps Script masih menggunakan JSONP/GET.
- Belum tersedia pengujian otomatis dan prosedur pemulihan formal.
- Operasional bergantung pada akun pemilik Apps Script, Spreadsheet, dan token SRIKANDI.
- Data snapshot lokal harus diperlakukan sebagai data internal.

## Keputusan yang dibutuhkan dari pengelola

1. Menentukan pemilik resmi aplikasi dan akun deployment.
2. Menentukan apakah autentikasi akan memakai Google Workspace/SSO atau akun aplikasi.
3. Menetapkan siapa yang boleh menjadi administrator.
4. Menetapkan prosedur pembaruan token dan penanganan sync gagal.
5. Menentukan lingkungan uji dan produksi.
6. Menyetujui pengujian keamanan sebelum penggunaan resmi.

## Rekomendasi

Untuk aplikasi internal institusi, autentikasi menggunakan akun Google Workspace dan daftar email yang diizinkan lebih disarankan daripada mengelola password sendiri. Jika pengguna tidak seluruhnya mempunyai akun institusi, autentikasi sebaiknya dipindahkan ke backend yang mendukung password hashing modern, pembatasan percobaan login, reset password, dan audit log.
