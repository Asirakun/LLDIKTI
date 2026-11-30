"""
Convert data/source/Srikandii.xlsx to data/data.json for the LLDIKTI Monitoring Website.
Reads all relevant sheets and produces a structured JSON file.
"""

import argparse
import openpyxl
import json
import re
import tempfile
import urllib.request
import warnings
from datetime import datetime
from pathlib import Path

warnings.filterwarnings("ignore", category=UserWarning)

def parse_tanggal_disposisi(text):
    """Extract date from 'Tanggal disposisi: Kamis, 9 Juli 2026 pukul 11.35 WIB' format."""
    if not text:
        return ""
    months = {
        'Januari': '01', 'Februari': '02', 'Maret': '03', 'April': '04',
        'Mei': '05', 'Juni': '06', 'Juli': '07', 'Agustus': '08',
        'September': '09', 'Oktober': '10', 'November': '11', 'Desember': '12'
    }
    match = re.search(r'(\d{1,2})\s+(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)\s+(\d{4})', str(text))
    if match:
        day = match.group(1).zfill(2)
        month = months.get(match.group(2), '01')
        year = match.group(3)
        return f"{year}-{month}-{day}"
    return ""

def parse_tanggal_naskah(text):
    """Extract date and nomor naskah from tanggal naskah field."""
    if not text:
        return "", ""
    text = str(text)
    tanggal = parse_tanggal_disposisi(text)
    nomor_match = re.search(r'Nomor naskah:\s*(.+)', text)
    nomor = nomor_match.group(1).strip() if nomor_match else ""
    return tanggal, nomor

def parse_uraian_informasi(text):
    """Extract sender and subject from uraian informasi."""
    if not text:
        return "", "", "", ""
    text = str(text)
    dari_match = re.search(r'Dari\s*:\s*(.+?)(?:\n|$)', text)
    hal_match = re.search(r'Hal\s*:\s*(.+?)(?:\n|$)', text)
    
    dari_full = dari_match.group(1).strip() if dari_match else ""
    hal = hal_match.group(1).strip() if hal_match else ""
    
    # Try to extract name and institution
    nama_pengirim = ""
    institusi = ""
    if dari_full:
        parts = dari_full.split(' - ')
        if len(parts) >= 3:
            nama_pengirim = parts[0].strip()
            institusi = parts[-1].strip()
        elif len(parts) >= 1:
            nama_pengirim = parts[0].strip()
    
    return dari_full, hal, nama_pengirim, institusi

def parse_batas_waktu(text):
    """Extract deadline from tanggal disposisi field."""
    if not text:
        return ""
    text = str(text)
    batas_match = re.search(r'Batas:\s*(.+?)(?:\n|$)', text)
    if batas_match:
        return parse_tanggal_disposisi(batas_match.group(1))
    return ""

def extract_google_sheet_id(url):
    """Return the spreadsheet id from a Google Sheets URL, if present."""
    match = re.search(r'/spreadsheets/d/([a-zA-Z0-9-_]+)', str(url))
    return match.group(1) if match else ""

def google_export_url(url):
    """Convert a Google Sheets URL to an XLSX export URL."""
    sheet_id = extract_google_sheet_id(url)
    if not sheet_id:
        return url
    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=xlsx"

def resolve_workbook_source(source):
    """Use a local XLSX path or download a spreadsheet URL to a temporary XLSX file."""
    if not re.match(r'^https?://', str(source), re.I):
        return Path(source), None

    download_url = google_export_url(source)
    temp_file = tempfile.NamedTemporaryFile(delete=False, suffix=".xlsx")
    temp_path = Path(temp_file.name)
    temp_file.close()

    with urllib.request.urlopen(download_url) as response:
        temp_path.write_bytes(response.read())

    return temp_path, temp_path

def main(source='data/source/Srikandii.xlsx', output='data/data.json'):
    source_path, temp_path = resolve_workbook_source(source)
    wb = openpyxl.load_workbook(source_path)
    
    # ============ SURAT MASUK ============
    ws = wb['Surat Masuk']
    surat_masuk = []
    
    for row in ws.iter_rows(min_row=4, max_row=ws.max_row):
        vals = [c.value for c in row]
        if vals[0] is None:
            continue
        
        no = int(vals[0]) if vals[0] else 0
        tanggal_disposisi = parse_tanggal_disposisi(vals[1])
        batas_waktu = parse_batas_waktu(vals[1])
        tanggal_naskah, nomor_naskah = parse_tanggal_naskah(vals[2])
        dari_full, hal, nama_pengirim, institusi = parse_uraian_informasi(vals[3])
        instruksi = str(vals[4]).strip() if vals[4] else ""
        instruksi_tambahan = str(vals[5]).strip() if vals[5] else ""
        status_tindak_lanjut = str(vals[6]).strip() if vals[6] else "BELUM"
        status_baca = str(vals[7]).strip() if vals[7] else "BELUM"
        link = str(vals[8]).strip() if vals[8] else ""
        
        surat = {
            "id": f"SM-{no:04d}",
            "no": no,
            "tanggalDisposisi": tanggal_disposisi,
            "batasWaktu": batas_waktu,
            "tanggalNaskah": tanggal_naskah,
            "nomorNaskah": nomor_naskah,
            "dariLengkap": dari_full,
            "perihal": hal,
            "namaPengirim": nama_pengirim,
            "institusi": institusi,
            "instruksi": instruksi,
            "instruksiTambahan": instruksi_tambahan,
            "statusTindakLanjut": status_tindak_lanjut,
            "statusBaca": status_baca,
            "link": link,
            # New fields for workflow
            "statusWorkflow": "Selesai" if status_tindak_lanjut == "SUDAH" else "Baru",
            "assignedTo": "",
            "assignedDate": "",
            "catatan": [],
            "riwayat": []
        }
        surat_masuk.append(surat)
    
    # ============ LOG KOORDINASI ============
    ws2 = wb['Log Koordinasi']
    log_koordinasi = []
    
    for row in ws2.iter_rows(min_row=3, max_row=ws2.max_row):
        vals = [c.value for c in row[:11]]  # Only first 11 cols matter
        if vals[0] is None:
            continue
        
        no = int(vals[0]) if vals[0] else 0
        nomor_naskah = str(vals[1]).strip() if vals[1] else ""
        hal = str(vals[2]).strip() if vals[2] else ""
        kepada = str(vals[3]).strip() if vals[3] else ""
        pesan = str(vals[4]).strip() if vals[4] else ""
        lampiran = str(vals[5]).strip() if vals[5] else ""
        tanggal_koordinasi = str(vals[6]).strip() if vals[6] else ""
        batas_waktu = str(vals[7]).strip() if vals[7] else ""
        link = str(vals[10]).strip() if vals[10] else ""
        
        # Extract staff name from kepada
        staff_names = []
        for part in kepada.split('\n'):
            name_match = re.search(r'>\s*(.+?)\s*-\s*', part.strip())
            if name_match:
                staff_names.append(name_match.group(1).strip())
        
        tanggal_parsed = parse_tanggal_disposisi(tanggal_koordinasi)
        
        log = {
            "id": f"LK-{no:04d}",
            "no": no,
            "nomorNaskah": nomor_naskah,
            "perihal": hal,
            "kepada": kepada,
            "staffNames": staff_names,
            "pesan": pesan,
            "lampiran": lampiran,
            "tanggalKoordinasi": tanggal_parsed if tanggal_parsed else tanggal_koordinasi,
            "batasWaktu": batas_waktu,
            "link": link
        }
        log_koordinasi.append(log)
    
    # ============ KOORDINASI MASUK ============
    ws3 = wb['Koordinasi Masuk']
    koordinasi_masuk = []
    
    for row in ws3.iter_rows(min_row=3, max_row=ws3.max_row):
        vals = [c.value for c in row]
        if vals[0] is None:
            continue
        
        no = int(vals[0]) if vals[0] else 0
        
        # Handle datetime objects
        tgl_koordinasi = ""
        if isinstance(vals[1], datetime):
            tgl_koordinasi = vals[1].strftime("%Y-%m-%d")
        elif vals[1]:
            tgl_koordinasi = parse_tanggal_disposisi(str(vals[1]))
        
        tgl_naskah = ""
        if isinstance(vals[2], datetime):
            tgl_naskah = vals[2].strftime("%Y-%m-%d")
        elif vals[2]:
            tgl_naskah = parse_tanggal_disposisi(str(vals[2]))
        
        dari_full, hal, nama_pengirim, institusi = parse_uraian_informasi(vals[3])
        instruksi = str(vals[4]).strip() if vals[4] else ""
        status_tindak_lanjut = str(vals[5]).strip() if vals[5] else "BELUM"
        status_baca = str(vals[6]).strip() if vals[6] else "BELUM"
        link = str(vals[7]).strip() if vals[7] else ""
        
        koord = {
            "id": f"KM-{no:04d}",
            "no": no,
            "tanggalKoordinasi": tgl_koordinasi,
            "tanggalNaskah": tgl_naskah,
            "dariLengkap": dari_full,
            "perihal": hal,
            "namaPengirim": nama_pengirim,
            "institusi": institusi,
            "instruksi": instruksi,
            "statusTindakLanjut": status_tindak_lanjut,
            "statusBaca": status_baca,
            "link": link,
            "statusWorkflow": "Selesai" if status_tindak_lanjut == "SUDAH" else "Baru",
            "assignedTo": "",
            "catatan": [],
            "riwayat": []
        }
        koordinasi_masuk.append(koord)
    
    # ============ STAFF LIST ============
    staff_list = [
        {"id": "ridawati", "nama": "Ridawati Manik", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "vita", "nama": "Vita Okta Wizayanti", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "sri", "nama": "Sri Handayani", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "puji", "nama": "Puji Rahayu", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "zuraidah", "nama": "Zuraidah Lubis", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "saidinal", "nama": "Saidinal Akbar Saragih", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "rizky", "nama": "Muhammad Rizky Syawal", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "alifia", "nama": "Alifia Putri Rizky Jauhari", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "endi", "nama": "Endi Ikoni Ahfa", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "juanita", "nama": "Juanita Sarastia Ningsih", "jabatan": "Staf Bagian Umum", "password": "staff123"},
        {"id": "irawan", "nama": "Irawan Sukma", "jabatan": "Ketua Tim Kerja Bidang Akademik", "password": "staff123"},
        {"id": "rika", "nama": "Rika Devi Yanti Nasution", "jabatan": "Ketua Tim Kerja Bidang Kelembagaan", "password": "staff123"},
        {"id": "vina", "nama": "Vina Winda Sari", "jabatan": "Ketua Tim Kerja Bidang SDM", "password": "staff123"},
    ]
    
    # ============ OUTPUT ============
    data = {
        "suratMasuk": surat_masuk,
        "logKoordinasi": log_koordinasi,
        "koordinasiMasuk": koordinasi_masuk,
        "staff": staff_list,
        "admin": {
            "id": "admin",
            "nama": "Administrator",
            "password": "admin123"
        },
        "meta": {
            "generatedAt": datetime.now().isoformat(),
            "totalSuratMasuk": len(surat_masuk),
            "totalLogKoordinasi": len(log_koordinasi),
            "totalKoordinasiMasuk": len(koordinasi_masuk),
            "totalStaff": len(staff_list)
        }
    }
    
    output_path = Path(output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open('w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    if temp_path and temp_path.exists():
        temp_path.unlink()
    
    print(f"[OK] Data converted successfully!")
    print(f"   Surat Masuk: {len(surat_masuk)}")
    print(f"   Log Koordinasi: {len(log_koordinasi)}")
    print(f"   Koordinasi Masuk: {len(koordinasi_masuk)}")
    print(f"   Staff: {len(staff_list)}")
    print(f"   Output: {output}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Convert Srikandi XLSX or Google Spreadsheet export to data/data.json.")
    parser.add_argument("--source", default="data/source/Srikandii.xlsx", help="Local .xlsx path or Google Spreadsheet URL")
    parser.add_argument("--output", default="data/data.json", help="Output JSON path")
    args = parser.parse_args()
    main(source=args.source, output=args.output)
