/*
 * SIMAS public spreadsheet fallback configuration.
 *
 * Untuk spreadsheet private LLDIKTI, gunakan js/apps-script-config.js.
 * Konfigurasi ini sengaja dimatikan agar website tidak memaksa akses publik.
 *
 * Jika suatu saat memakai spreadsheet publik untuk development, loader akan membaca:
 * - Surat Masuk
 * - Log Koordinasi
 * - Koordinasi Masuk
 *
 * Jika nama tab berbeda, ubah nilai di sheetNames.
 */
window.SIMAS_SPREADSHEET = {
  enabled: false,
  googleSheetUrl: "https://docs.google.com/spreadsheets/d/1xgQksysRivJGktnttXTyXoZ8IJiEwLmvWTkNRO1Zvx0/edit?gid=0#gid=0",
  sheetNames: {
    suratMasuk: "Surat Masuk",
    logKoordinasi: "Log Koordinasi",
    koordinasiMasuk: "Koordinasi Masuk"
  },
  csvUrls: {
    suratMasuk: "",
    logKoordinasi: "",
    koordinasiMasuk: ""
  }
};
