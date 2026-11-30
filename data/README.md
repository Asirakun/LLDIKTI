# Data Pengembangan Lokal

Folder ini berisi snapshot data untuk fallback saat aplikasi dijalankan melalui `localhost`.

- `data.json` bukan sumber data produksi.
- `data.example.json` adalah contoh kecil yang aman untuk struktur repository.
- File dapat berisi data operasional dan kredensial demo; perlakukan sebagai data internal.
- File tidak disalin ke hasil build Netlify.
- Data produksi tetap dibaca melalui Google Apps Script dan Spreadsheet private.

Untuk membuat ulang snapshot dari workbook lokal atau Google Spreadsheet:

```powershell
python scripts/convert_data.py --source data/source/Srikandii.xlsx --output data/data.json
```

Jangan mengunggah snapshot ini ke repository publik sebelum seluruh data sensitif disanitasi.
