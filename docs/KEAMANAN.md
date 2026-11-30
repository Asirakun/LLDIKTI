# Catatan Keamanan dan Rencana Password Hash

## Kondisi saat ini

Mekanisme sesi dan pemeriksaan role sudah dilakukan di backend Apps Script. Namun, password administrator masih terdapat pada konfigurasi kode dan akun staf dapat berasal dari Spreadsheet atau data fallback. Mekanisme ini cukup untuk prototipe terbatas, tetapi belum sesuai untuk penggunaan produksi.

Perubahan autentikasi belum diterapkan agar akun yang sedang digunakan tidak terputus tanpa prosedur migrasi.

## Apa itu password hash?

Hash adalah hasil transformasi satu arah dari password menjadi nilai acak dengan panjang tetap. Sistem tidak menyimpan password asli.

Contoh konseptual:

```text
Password pengguna + salt acak
            |
            v
Password hashing algorithm
            |
            v
Nilai hash yang disimpan
```

Saat login, password yang diketik diproses dengan parameter yang sama. Sistem membandingkan hasilnya dengan hash yang tersimpan. Hash tidak perlu dan tidak seharusnya dikembalikan menjadi password asli.

## Fungsi salt

`Salt` adalah nilai acak yang berbeda untuk setiap akun. Salt tidak perlu dirahasiakan dan disimpan bersama hash. Salt mencegah dua pengguna dengan password sama memiliki hash yang sama dan menyulitkan penggunaan tabel hash yang sudah dibuat sebelumnya.

## Mengapa SHA-256 satu kali tidak cukup?

SHA-256 dirancang sangat cepat. Kecepatan ini memungkinkan penyerang mencoba banyak tebakan password dalam waktu singkat. Password seharusnya diproses menggunakan algoritma khusus yang sengaja dibuat lambat, seperti Argon2id, bcrypt, scrypt, atau PBKDF2 dengan parameter yang memadai.

## Pilihan yang disarankan

### Pilihan A — Google Workspace/SSO (rekomendasi institusi)

- Pengguna masuk menggunakan akun Google institusi.
- Aplikasi hanya menyimpan daftar email dan role yang diizinkan.
- Tidak ada password aplikasi yang perlu disimpan atau direset.
- Kebijakan MFA dan penonaktifan akun mengikuti pengelolaan institusi.

Pilihan ini paling mudah dipelihara untuk sistem internal jika seluruh pengguna memiliki akun Workspace dan skema deployment mendukung identitas organisasi.

### Pilihan B — Backend yang mendukung Argon2id/bcrypt/PBKDF2

- Autentikasi dipindahkan ke backend khusus atau layanan autentikasi.
- Password disimpan sebagai hash dengan salt unik.
- Mendukung reset password, rate limiting, dan audit log.

Pilihan ini paling tepat jika aplikasi akan digunakan lebih luas dan tidak seluruh pengguna memiliki akun Workspace.

### Pilihan C — Hash iteratif di Apps Script

- Tetap menggunakan Apps Script dan Spreadsheet.
- Setiap akun mempunyai salt acak dan hash iteratif.
- Pepper server dapat disimpan pada Script Properties.
- Password plaintext dihapus setelah migrasi berhasil.

Pilihan ini lebih baik daripada password plaintext, tetapi masih merupakan kompromi. Apps Script tidak menyediakan pustaka password hashing modern secara bawaan dan mempunyai batas waktu eksekusi.

## Rencana migrasi bila memilih password hash

1. Buat penyimpanan akun terpisah, misalnya `_teman_srikandi_users`.
2. Simpan `user_id`, `role`, `salt`, `password_hash`, `status`, dan waktu pembaruan.
3. Siapkan fungsi administrator untuk membuat atau mereset kredensial.
4. Migrasikan akun satu per satu dengan password sementara.
5. Uji login administrator dan staf.
6. Hapus seluruh password plaintext dari source code, Spreadsheet lama, dan `data/data.json`.
7. Paksa penggantian password sementara pada login pertama jika fitur tersebut dibuat.
8. Tambahkan pembatasan percobaan login dan audit log.

## Masalah transport yang juga perlu diperbaiki

Frontend saat ini menggunakan JSONP/GET untuk berkomunikasi dengan Apps Script. Payload login dan token sesi dapat muncul pada URL, riwayat, atau log perantara. Password hashing di penyimpanan tidak menghilangkan risiko transport tersebut.

Untuk produksi, migrasi autentikasi sebaiknya dilakukan bersamaan dengan komunikasi HTTPS berbasis POST atau layanan identitas resmi.

## Keputusan yang diperlukan

Sebelum implementasi, pengelola sistem perlu menentukan:

- Apakah seluruh pengguna mempunyai akun Google Workspace LLDIKTI?
- Apakah aplikasi tetap wajib menggunakan Apps Script?
- Siapa yang berwenang membuat dan mereset akun?
- Apakah aplikasi hanya untuk jaringan/internal atau dapat diakses publik?
- Apakah dibutuhkan MFA dan kebijakan masa berlaku password?
