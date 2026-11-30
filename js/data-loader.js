/**
 * SIMAS - Data Loader Module
 * Loads data from a configured Google Spreadsheet, with data/data.json fallback.
 * Local workflow changes are preserved and merged into fresh spreadsheet rows.
 */
const DataLoader = {
  STORAGE_KEY: "simas_data",
  WORKFLOW_KEY: "simas_workflow_overrides",
  SOURCE_META_KEY: "simas_source_meta",
  PROCESS_STATUS_KEY: "teman_srikandi_process_statuses",

  data: null,
  sourceMeta: {
    source: "Memuat data",
    loadedAt: "",
    error: ""
  },

  async loadData(options = {}) {
    const forceRefresh = Boolean(options.forceRefresh);

    if (this.isAppsScriptEnabled()) {
      try {
        return await this.loadFromAppsScript(forceRefresh);
      } catch (error) {
        console.warn("Apps Script source failed:", error);
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
      }
    }

    const localFallback = this.readStoredData();
    let baseData = null;
    let remoteData = null;
    let sourceMeta = null;

    try {
      baseData = await this.fetchJsonData();
    } catch (error) {
      baseData = localFallback;
      sourceMeta = {
        source: "Cache browser",
        loadedAt: new Date().toISOString(),
        error: "data/data.json tidak bisa dimuat"
      };
    }

    const config = this.getSpreadsheetConfig();
    if (this.isSpreadsheetEnabled(config)) {
      try {
        remoteData = await this.fetchSpreadsheetData(config, baseData);
        sourceMeta = {
          source: "Google Spreadsheet",
          loadedAt: new Date().toISOString(),
          error: ""
        };
      } catch (error) {
        console.warn("Spreadsheet source failed, falling back to data.json:", error);
        sourceMeta = {
          source: "data.json",
          loadedAt: new Date().toISOString(),
          error: "Spreadsheet belum bisa dimuat, memakai data.json"
        };
      }
    } else if (!sourceMeta) {
      sourceMeta = {
        source: "data.json",
        loadedAt: new Date().toISOString(),
        error: ""
      };
    }

    const incoming = this.normalizeDataset(remoteData || baseData || localFallback || this.emptyDataset());
    const merged = this.mergeWorkflow(incoming, forceRefresh);

    this.data = merged;
    this.sourceMeta = sourceMeta;
    this.saveData(merged);
    this.writeJson(this.SOURCE_META_KEY, sourceMeta);
    return merged;
  },

  async refreshFromSource() {
    return this.loadData({ forceRefresh: true });
  },

  clearWorkflowCache() {
    localStorage.removeItem(this.WORKFLOW_KEY);
    localStorage.removeItem(this.STORAGE_KEY);
  },

  async resetWorkflowToSrikandi(actor = "Administrator") {
    let remoteResult = { reset: false, localOnly: true };

    if (this.isAppsScriptEnabled()) {
      remoteResult = await AppScriptClient.resetWorkflow(actor);
    }

    this.clearWorkflowCache();
    const dataset = await this.refreshFromSource();
    return { remote: remoteResult, dataset };
  },

  isAppsScriptEnabled() {
    return typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled();
  },

  canFallbackFromAppsScriptError(error = {}) {
    const status = Number(error.status || error.payload?.status || 0);
    if (status === 401 || status === 403) return false;
    return typeof AppScriptClient !== "undefined" && AppScriptClient.shouldFallback();
  },

  async loadFromAppsScript(forceRefresh = false) {
    const response = await AppScriptClient.getData({ refresh: forceRefresh });
    const incoming = this.normalizeDataset(response?.dataset || this.datasetFromAppsScript(response || {}));
    const merged = this.applyWorkflow(incoming, response?.workflow || {});
    const sourceMeta = response?.meta || {
      source: "Google Apps Script",
      loadedAt: new Date().toISOString(),
      error: ""
    };

    this.data = merged;
    this.sourceMeta = sourceMeta;
    this.syncStoredProcessStatuses(response?.config?.processStatuses || merged.config?.processStatuses || []);
    // The server owns workflow in this mode; avoid serializing it twice.
    this.cacheData(merged);
    this.writeJson(this.SOURCE_META_KEY, sourceMeta);
    return merged;
  },

  datasetFromAppsScript(response) {
    const sheets = response.sheets || {};
    const logKoordinasi = this.rowsToLogKoordinasi(sheets.logKoordinasi || []);
    const baseStaff = Array.isArray(response.staff) && response.staff.length
      ? response.staff
      : this.rowsToStaff(sheets.staff || []);
    const staff = this.mergeStaffFromLogs(baseStaff, logKoordinasi);
    const suratMasuk = this.applyLogAssignments(this.rowsToSuratMasuk(sheets.suratMasuk || []), logKoordinasi, staff);
    const koordinasiMasuk = this.rowsToKoordinasiMasuk(sheets.koordinasiMasuk || []);

    return {
      suratMasuk,
      logKoordinasi,
      koordinasiMasuk,
      staff,
      admin: response.admin || { id: "admin", nama: "Administrator", password: "" },
      config: response.config || {},
      meta: response.meta || {
        generatedAt: new Date().toISOString(),
        source: "google-apps-script",
        totalSuratMasuk: suratMasuk.length,
        totalLogKoordinasi: logKoordinasi.length,
        totalKoordinasiMasuk: koordinasiMasuk.length,
        totalStaff: staff.length
      }
    };
  },

  getSpreadsheetConfig() {
    const defaults = {
      enabled: false,
      googleSheetUrl: "",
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

    const config = window.SIMAS_SPREADSHEET || {};
    return {
      ...defaults,
      ...config,
      sheetNames: { ...defaults.sheetNames, ...(config.sheetNames || {}) },
      csvUrls: { ...defaults.csvUrls, ...(config.csvUrls || {}) }
    };
  },

  isSpreadsheetEnabled(config = this.getSpreadsheetConfig()) {
    return Boolean(
      config.enabled &&
      (config.googleSheetUrl ||
        config.csvUrls.suratMasuk ||
        config.csvUrls.logKoordinasi ||
        config.csvUrls.koordinasiMasuk)
    );
  },

  async fetchJsonData() {
    const candidates = ["data/data.json", "data/data.example.json"];
    let lastError = null;

    for (const path of candidates) {
      try {
        const res = await fetch(path, { cache: "no-store" });
        if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
        return await res.json();
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError || new Error("Data fallback lokal tidak tersedia.");
  },

  async fetchSpreadsheetData(config, fallbackData) {
    const spreadsheetId = this.extractGoogleSheetId(config.googleSheetUrl);
    const readRows = (key) => this.fetchSheetRows({
      key,
      spreadsheetId,
      sheetName: config.sheetNames[key],
      csvUrl: config.csvUrls[key]
    });

    const suratRows = await readRows("suratMasuk");
    if (!suratRows.length) throw new Error("Sheet Surat Masuk kosong atau tidak ditemukan");

    const [logRows, koordinasiRows] = await Promise.all([
      readRows("logKoordinasi").catch((error) => {
        console.warn("Log Koordinasi sheet failed:", error);
        return [];
      }),
      readRows("koordinasiMasuk").catch((error) => {
        console.warn("Koordinasi Masuk sheet failed:", error);
        return [];
      })
    ]);

    const logKoordinasi = this.rowsToLogKoordinasi(logRows);
    const staff = this.mergeStaffFromLogs(fallbackData?.staff || this.defaultStaff(), logKoordinasi);
    const suratMasuk = this.applyLogAssignments(this.rowsToSuratMasuk(suratRows), logKoordinasi, staff);
    const koordinasiMasuk = this.rowsToKoordinasiMasuk(koordinasiRows);

    return {
      suratMasuk,
      logKoordinasi,
      koordinasiMasuk,
      staff,
      admin: fallbackData?.admin || {
        id: "admin",
        nama: "Administrator",
        password: ""
      },
      meta: {
        generatedAt: new Date().toISOString(),
        source: "google-spreadsheet",
        spreadsheetId,
        totalSuratMasuk: suratMasuk.length,
        totalLogKoordinasi: logKoordinasi.length,
        totalKoordinasiMasuk: koordinasiMasuk.length,
        totalStaff: staff.length
      }
    };
  },

  async fetchSheetRows({ spreadsheetId, sheetName, csvUrl }) {
    const url = csvUrl || this.buildGoogleCsvUrl(spreadsheetId, sheetName);
    if (!url) return [];

    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`CSV HTTP ${res.status}`);
      const text = await res.text();
      return this.parseCsv(text);
    } catch (error) {
      if (csvUrl || !spreadsheetId || typeof document === "undefined") throw error;
      return this.fetchGoogleSheetRowsJsonp(spreadsheetId, sheetName);
    }
  },

  fetchGoogleSheetRowsJsonp(spreadsheetId, sheetName) {
    return new Promise((resolve, reject) => {
      const callbackName = `__simasSheet_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const script = document.createElement("script");
      const cleanup = () => {
        delete window[callbackName];
        script.remove();
      };

      window[callbackName] = (response) => {
        cleanup();
        if (response?.status === "error") {
          reject(new Error(response.errors?.[0]?.detailed_message || "Google Sheet JSONP error"));
          return;
        }
        resolve(this.gvizToRows(response.table));
      };

      script.onerror = () => {
        cleanup();
        reject(new Error("Google Sheet JSONP failed"));
      };

      const params = new URLSearchParams({
        tqx: `responseHandler:${callbackName}`,
        sheet: sheetName || ""
      });
      script.src = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?${params.toString()}`;
      document.head.appendChild(script);
    });
  },

  gvizToRows(table) {
    if (!table?.rows) return [];
    const header = (table.cols || []).map((col) => col.label || col.id || "");
    const rows = table.rows.map((row) => (row.c || []).map((cell) => {
      if (!cell) return "";
      if (cell.f !== undefined && cell.f !== null) return String(cell.f).trim();
      if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
      return "";
    }));
    return header.some(Boolean) ? [header, ...rows] : rows;
  },

  buildGoogleCsvUrl(spreadsheetId, sheetName) {
    if (!spreadsheetId || !sheetName) return "";
    const encodedSheet = encodeURIComponent(sheetName);
    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedSheet}`;
  },

  extractGoogleSheetId(url) {
    if (!url) return "";
    const match = String(url).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : "";
  },

  parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const next = text[i + 1];

      if (char === '"') {
        if (inQuotes && next === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        row.push(cell.trim());
        cell = "";
      } else if ((char === "\n" || char === "\r") && !inQuotes) {
        if (char === "\r" && next === "\n") i++;
        row.push(cell.trim());
        if (row.some((value) => value !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += char;
      }
    }

    row.push(cell.trim());
    if (row.some((value) => value !== "")) rows.push(row);
    return rows;
  },

  rowsToSuratMasuk(rows) {
    const prepared = this.prepareSheetRows(rows);

    return prepared.rows.map((row, index) => {
      const noRaw = this.headerCell(row, prepared.headers, 0, ["no", "nomor", "nomor urut", "no agenda"]);
      const idRaw = this.headerCell(row, prepared.headers, -1, ["id", "id surat", "id naskah", "id naskah dinas", "id disposisi"]);
      const naskahMasukId = this.headerCell(row, prepared.headers, -1, [
        "naskah masuk id",
        "naskah_masuk_id",
        "id naskah masuk",
        "tindak lanjut naskah masuk id",
        "tindak_lanjut.naskah_masuk_id",
        "tindak lanjut naskah masuk id",
        "tindak_lanjut.naskah_masuk.id",
        "naskah masuk id",
        "naskah_masuk.id"
      ]);
      const no = this.toNumber(noRaw) || index + 1;
      const tanggalDisposisiText = this.headerCell(row, prepared.headers, 1, [
        "tanggal disposisi",
        "tgl disposisi",
        "tanggal diterima",
        "tanggal_diterima",
        "tanggal masuk",
        "tanggal_masuk",
        "tindak lanjut created at",
        "tindak_lanjut.created_at",
        "created at",
        "created_at",
        "tanggal"
      ]);
      const tanggalDilihatText = this.headerCell(row, prepared.headers, -1, [
        "tanggal dilihat",
        "tgl dilihat",
        "dibaca pada",
        "waktu baca",
        "read at",
        "read_at",
        "seen at",
        "seen_at"
      ]);
      const tanggalNaskahText = this.headerCell(row, prepared.headers, 2, [
        "tanggal naskah",
        "tanggal_naskah",
        "tgl naskah",
        "tanggal surat",
        "tgl surat",
        "naskah masuk tanggal",
        "naskah_masuk.tanggal",
        "tindak lanjut naskah masuk tanggal",
        "tindak_lanjut.naskah_masuk.tanggal",
        "histori naskah naskah masuk tanggal",
        "histori_naskah.naskah_masuk.tanggal"
      ]);
      const nomorSurat = this.nomorSuratFromRow(row, prepared.headers);
      const uraianText = this.headerCell(row, prepared.headers, 3, [
        "uraian informasi",
        "uraian",
        "informasi",
        "ringkasan"
      ]);
      const [parsedTanggalNaskah] = this.parseTanggalNaskah(tanggalNaskahText);
      let [dariLengkap, perihal, namaPengirim, institusi, jabatanPengirim] = this.parseUraianInformasi(uraianText);
      const dariHeader = this.headerCell(row, prepared.headers, -1, [
        "dari",
        "pengirim",
        "asal surat",
        "nama pengirim",
        "nama_pengirim",
        "instansi pengirim",
        "instansi_pengirim",
        "naskah masuk nama pengirim",
        "naskah_masuk.nama_pengirim",
        "naskah masuk instansi pengirim",
        "naskah_masuk.instansi_pengirim",
        "tindak lanjut naskah masuk nama pengirim",
        "tindak_lanjut.naskah_masuk.nama_pengirim",
        "tindak lanjut naskah masuk instansi pengirim",
        "tindak_lanjut.naskah_masuk.instansi_pengirim",
        "organisasi"
      ]);
      const jabatanHeader = this.headerCell(row, prepared.headers, -1, [
        "jabatan pengirim",
        "jabatan_pengirim",
        "pengirim jabatan",
        "pengirim_jabatan",
        "asal jabatan",
        "naskah masuk jabatan pengirim",
        "naskah_masuk.jabatan_pengirim",
        "tindak lanjut naskah masuk jabatan pengirim",
        "tindak_lanjut.naskah_masuk.jabatan_pengirim"
      ]);
      const namaPengirimHeader = this.headerCellExact(row, prepared.headers, [
        "nama pengirim",
        "nama_pengirim",
        "naskah masuk nama pengirim",
        "naskah_masuk.nama_pengirim",
        "tindak lanjut naskah masuk nama pengirim",
        "tindak_lanjut.naskah_masuk.nama_pengirim",
        "histori naskah naskah masuk nama pengirim",
        "histori_naskah.naskah_masuk.nama_pengirim"
      ]);
      const instansiHeader = this.headerCellExact(row, prepared.headers, [
        "instansi pengirim",
        "instansi_pengirim",
        "asal kampus",
        "kampus",
        "nama instansi",
        "naskah masuk instansi pengirim",
        "naskah_masuk.instansi_pengirim",
        "tindak lanjut naskah masuk instansi pengirim",
        "tindak_lanjut.naskah_masuk.instansi_pengirim",
        "histori naskah naskah masuk instansi pengirim",
        "histori_naskah.naskah_masuk.instansi_pengirim"
      ]);
      const jabatanExactHeader = this.headerCellExact(row, prepared.headers, [
        "jabatan pengirim",
        "jabatan_pengirim",
        "pengirim jabatan",
        "pengirim_jabatan",
        "naskah masuk jabatan pengirim",
        "naskah_masuk.jabatan_pengirim",
        "tindak lanjut naskah masuk jabatan pengirim",
        "tindak_lanjut.naskah_masuk.jabatan_pengirim",
        "histori naskah naskah masuk jabatan pengirim",
        "histori_naskah.naskah_masuk.jabatan_pengirim"
      ]);
      const perihalHeader = this.headerCell(row, prepared.headers, -1, [
        "perihal",
        "hal",
        "subjek",
        "subject",
        "ringkasan",
        "naskah masuk hal",
        "naskah_masuk.hal",
        "naskah masuk ringkasan",
        "naskah_masuk.ringkasan",
        "tindak lanjut naskah masuk hal",
        "tindak_lanjut.naskah_masuk.hal",
        "tindak lanjut naskah masuk ringkasan",
        "tindak_lanjut.naskah_masuk.ringkasan",
        "tindak lanjut naskah masuk nomor hal",
        "tindak_lanjut.naskah_masuk.nomor_hal",
        "histori naskah naskah masuk hal",
        "histori_naskah.naskah_masuk.hal"
      ]);
      const statusTindakLanjut = this.headerCell(row, prepared.headers, 6, [
        "status tindak lanjut",
        "status berkas",
        "status",
        "tindak lanjut"
      ]) || "BELUM";

      if (!namaPengirim && namaPengirimHeader) namaPengirim = namaPengirimHeader;
      if (!institusi && instansiHeader) institusi = instansiHeader;
      if (!jabatanPengirim && jabatanExactHeader) jabatanPengirim = jabatanExactHeader;
      if (!dariLengkap && dariHeader) {
        dariLengkap = dariHeader;
        const parts = dariHeader.split(" - ");
        if (!namaPengirim) namaPengirim = (parts[0] || "").trim();
        if (!institusi && parts.length > 1) institusi = (parts[parts.length - 1] || "").trim();
        if (!jabatanPengirim && parts.length > 2) jabatanPengirim = parts.slice(1, -1).join(" - ").trim();
      }
      if (!jabatanPengirim && jabatanHeader) jabatanPengirim = jabatanHeader;
      if (!dariLengkap) dariLengkap = [namaPengirim, jabatanPengirim, institusi].filter(Boolean).join(" - ");

      const titleContext = { no, noRaw, idRaw, naskahMasukId, nomorSurat, nomorNaskah: nomorSurat };
      perihal = this.cleanNaskahText(perihal, titleContext);
      if (!perihal && perihalHeader) perihal = this.cleanNaskahText(perihalHeader, titleContext);
      if (!perihal && uraianText) perihal = this.cleanNaskahText(uraianText.slice(0, 140), titleContext);

      const tanggalNaskah = parsedTanggalNaskah ||
        this.parseTanggalDisposisi(tanggalNaskahText) ||
        this.normalizeDate(tanggalNaskahText);
      const nomorNaskah = nomorSurat;
      const tanggalDiterima = this.parseTanggalDisposisi(this.headerCell(row, prepared.headers, -1, [
        "tanggal diterima",
        "tanggal_diterima",
        "received at",
        "received_at",
        "naskah masuk received at",
        "naskah_masuk.received_at"
      ])) || this.normalizeDate(this.headerCell(row, prepared.headers, -1, [
        "tanggal diterima",
        "tanggal_diterima",
        "received at",
        "received_at",
        "naskah masuk received at",
        "naskah_masuk.received_at"
      ]));
      const createdAt = this.headerCell(row, prepared.headers, -1, [
        "created at",
        "created_at",
        "tindak lanjut created at",
        "tindak_lanjut.created_at",
        "tanggal dibuat",
        "dibuat pada"
      ]);
      const updatedAt = this.headerCell(row, prepared.headers, -1, [
        "updated at",
        "updated_at",
        "_updated_at",
        "tindak lanjut updated at",
        "tindak_lanjut.updated_at",
        "tanggal update",
        "diupdate pada"
      ]);
      const disposisiRaw = this.headerCellExact(row, prepared.headers, [
        "disposisi",
        "tindak lanjut disposisi",
        "tindak_lanjut.disposisi"
      ]);
      const recipientDetails = this.parseSrikandiDisposisi(disposisiRaw);
      const statusBaca = this.headerCellExact(row, prepared.headers, [
        "status baca",
        "status_baca",
        "baca",
        "is read",
        "is_read",
        "read status",
        "read_status",
        "kepada status baca",
        "kepada_status_baca",
        "tindak lanjut status baca",
        "tindak_lanjut.status_baca",
        "tindak lanjut is read",
        "tindak_lanjut.is_read"
      ]) || disposisiRaw;
      const statusProses = this.headerCellExact(row, prepared.headers, [
        "status proses",
        "status_proses",
        "proses whatsapp",
        "status whatsapp",
        "whatsapp status",
        "status wa",
        "wa status",
        "status tindak lanjut whatsapp",
        "tindak_lanjut.status_proses"
      ]);

      return {
        id: `SM-${this.safeId(idRaw || no)}`,
        naskahMasukId,
        no,
        tanggalDisposisi: this.parseTanggalDisposisi(tanggalDisposisiText),
        tanggalDilihat: this.parseTanggalDisposisi(tanggalDilihatText) || tanggalDilihatText,
        tanggalDiterima,
        batasWaktu: this.parseBatasWaktu(tanggalDisposisiText),
        tanggalNaskah,
        nomorNaskah,
        nomorSurat,
        dariLengkap,
        perihal,
        namaPengirim,
        institusi,
        jabatanPengirim,
        asalSurat: [namaPengirim, jabatanPengirim, institusi].filter(Boolean).join(" - "),
        createdAt,
        updatedAt,
        instruksi: this.headerCell(row, prepared.headers, 4, ["instruksi", "disposisi", "isi disposisi", "catatan disposisi"]),
        instruksiTambahan: this.headerCell(row, prepared.headers, 5, ["instruksi tambahan", "catatan tambahan", "keterangan"]),
        statusTindakLanjut,
        statusBaca,
        statusProses,
        recipientDetails,
        link: this.externalLinkCell(row, prepared.headers, 8, ["link", "url", "tautan", "link naskah", "url naskah", "file"]),
        statusWorkflow: statusTindakLanjut.toUpperCase() === "SUDAH" ? "Selesai" : "Baru",
        assignedTo: "",
        assignedDate: "",
        assignmentSource: "",
        catatan: [],
        riwayat: []
      };
    });
  },

  rowsToLogKoordinasi(rows) {
    const prepared = this.prepareSheetRows(rows);

    return prepared.rows.map((row, index) => {
      const noRaw = this.headerCell(row, prepared.headers, 0, ["no", "nomor", "nomor urut"]);
      const idRaw = this.headerCell(row, prepared.headers, -1, ["id", "id log", "id koordinasi"]);
      const naskahMasukId = this.headerCell(row, prepared.headers, -1, [
        "naskah masuk id",
        "naskah_masuk_id",
        "histori naskah naskah masuk id",
        "histori_naskah.naskah_masuk_id",
        "naskah masuk id",
        "naskah_masuk.id"
      ]);
      const no = this.toNumber(noRaw) || index + 1;
      const dari = this.headerCell(row, prepared.headers, -1, [
        "koordinator nama",
        "koordinator_nama",
        "user nama",
        "user_nama",
        "histori naskah pengirim",
        "histori_naskah.pengirim",
        "dari",
        "pengirim",
        "asal",
        "asal koordinasi",
        "pegawai",
        "pegawai nama",
        "pegawai_nama",
        "created by",
        "created_by",
        "user pengirim",
        "user_pengirim"
      ]);
      const disposisiRaw = this.headerCell(row, prepared.headers, -1, ["disposisi"]);
      const disposisiItems = this.parseSrikandiDisposisi(disposisiRaw);
      const dariKey = this.normalizeLookup(dari);
      const recipientItems = disposisiItems.filter((item) => {
        const nameKey = this.normalizeLookup(item.user_nama);
        return nameKey && (!dariKey || nameKey !== dariKey);
      });
      const disposisiNames = recipientItems.map((item) => item.user_nama).filter(Boolean).join(", ");
      const kepadaExact = this.headerCellExact(row, prepared.headers, [
        "kepada nama",
        "kepada_nama",
        "kepada",
        "tujuan",
        "penerima",
        "staff",
        "nama staff"
      ]);
      const kepada = disposisiNames || kepadaExact || this.headerCell(row, prepared.headers, -1, [
        "kepada nama",
        "kepada_nama",
        "kepada",
        "tujuan",
        "penerima",
        "staff",
        "nama staff"
      ]);
      const staffNames = (kepada || "")
        .split(/\n+|,\s*/)
        .map((part) => {
          const match = part.trim().match(/>\s*(.+?)\s*-\s*/);
          const text = match ? match[1].trim() : part.trim();
          return text.split(" - ")[0].trim();
        })
        .filter((name) => {
          const nameKey = this.normalizeLookup(name);
          return nameKey && (!dariKey || nameKey !== dariKey);
        });
      const tanggalKoordinasiText = this.headerCell(row, prepared.headers, -1, [
          "tanggal koordinasi",
          "tanggal_koordinasi",
          "tgl koordinasi",
          "tanggal",
          "created at",
          "created_at",
        "histori naskah tanggal",
        "histori_naskah.tanggal",
        "naskah masuk tanggal",
        "naskah_masuk.tanggal"
      ]);
      const tanggalDisposisiText = this.headerCell(row, prepared.headers, -1, [
        "tanggal disposisi",
        "tanggal_disposisi",
        "tgl disposisi",
        "histori naskah tanggal disposisi",
        "histori_naskah.tanggal_disposisi",
        "naskah masuk tanggal disposisi",
        "naskah_masuk.tanggal_disposisi",
        "tindak lanjut created at",
        "tindak_lanjut.created_at",
        "created at",
        "created_at"
      ]);
      let tanggalDisposisiValue = this.parseTanggalDisposisi(tanggalDisposisiText) || tanggalDisposisiText;
      let tanggalKoordinasiValue = this.parseTanggalDisposisi(tanggalKoordinasiText) || tanggalKoordinasiText;
      let tanggalDisposisiRaw = tanggalDisposisiText;
      let tanggalKoordinasiRaw = tanggalKoordinasiText;
      const tanggalDisposisiKey = this.parseTanggalDisposisi(tanggalDisposisiValue);
      const tanggalKoordinasiKey = this.parseTanggalDisposisi(tanggalKoordinasiValue);

  // rapikan urutannya di sini.
      if (tanggalDisposisiKey && tanggalKoordinasiKey && tanggalKoordinasiKey < tanggalDisposisiKey) {
        [tanggalDisposisiValue, tanggalKoordinasiValue] = [tanggalKoordinasiValue, tanggalDisposisiValue];
        [tanggalDisposisiRaw, tanggalKoordinasiRaw] = [tanggalKoordinasiRaw, tanggalDisposisiRaw];
      }
      const tanggalDilihatText = this.headerCell(row, prepared.headers, -1, [
        "tanggal dilihat",
        "tgl dilihat",
        "dibaca pada",
        "waktu baca",
        "read at",
        "read_at",
        "seen at",
        "seen_at",
        "viewed at",
        "viewed_at"
      ]);

      const disposisiStatuses = recipientItems.map((item) => item.status).filter(Boolean).join(", ");
      const asalKampus = this.headerCell(row, prepared.headers, -1, [
        "asal kampus",
        "kampus",
        "instansi pengirim",
        "instansi_pengirim",
        "nama instansi",
        "naskah masuk instansi pengirim",
        "naskah_masuk.instansi_pengirim",
        "histori naskah naskah masuk instansi pengirim",
        "histori_naskah.naskah_masuk.instansi_pengirim"
      ]);
      const namaPengirim = this.headerCell(row, prepared.headers, -1, [
        "nama pengirim",
        "nama_pengirim",
        "naskah masuk nama pengirim",
        "naskah_masuk.nama_pengirim",
        "histori naskah naskah masuk nama pengirim",
        "histori_naskah.naskah_masuk.nama_pengirim"
      ]);
      const jabatanPengirim = this.headerCell(row, prepared.headers, -1, [
        "jabatan pengirim",
        "jabatan_pengirim",
        "pengirim jabatan",
        "pengirim_jabatan"
      ]);
      const statusExact = this.headerCellExact(row, prepared.headers, [
        "kepada status",
        "kepada_status",
        "status staff",
        "status_staff"
      ]);
      const statusBacaExact = this.headerCellExact(row, prepared.headers, [
        "kepada status baca",
        "kepada_status_baca",
        "status baca",
        "status_baca",
        "is read",
        "is_read"
      ]);
      const statusProses = this.headerCellExact(row, prepared.headers, [
        "status proses",
        "status_proses",
        "proses whatsapp",
        "status whatsapp",
        "whatsapp status",
        "status wa",
        "wa status",
        "kepada status proses",
        "kepada_status_proses"
      ]);
      const nomorSurat = this.nomorSuratFromRow(row, prepared.headers);
      const perihalHeader = this.headerCell(row, prepared.headers, -1, [
        "perihal",
        "hal",
        "subjek",
        "subject",
        "naskah masuk hal",
        "naskah_masuk.hal",
        "naskah masuk ringkasan",
        "naskah_masuk.ringkasan",
        "histori naskah naskah masuk hal",
        "histori_naskah.naskah_masuk.hal"
      ]);
      const perihal = this.cleanNaskahText(perihalHeader, {
        no,
        noRaw,
        idRaw,
        naskahMasukId,
        nomorSurat,
        nomorNaskah: nomorSurat
      });

      return {
        id: `LK-${this.safeId(idRaw || no)}`,
        naskahMasukId,
        no,
        dari,
        nomorNaskah: nomorSurat,
        nomorSurat,
        perihal,
        asalKampus,
        namaPengirim,
        jabatanPengirim,
        kepada,
        staffNames,
        recipientDetails: recipientItems,
        jenis: this.headerCell(row, prepared.headers, -1, ["jenis log", "jenis_log", "jenis", "tipe", "jenis koordinasi"]),
        kepadaStatus: disposisiStatuses || statusExact,
        status: disposisiStatuses || statusExact || this.headerCell(row, prepared.headers, -1, ["kepada status", "kepada_status", "status staff", "status_staff", "status berkas"]) || "Koordinasi",
        statusProses,
        statusBaca: statusBacaExact ||
          recipientItems.map((item) => {
            const readState = this.getReadState(item.is_read);
            if (readState === true) return "Sudah dibaca";
            if (readState === false) return "Belum dibaca";
            return "";
          }).filter(Boolean).join(", "),
        pesan: this.headerCell(row, prepared.headers, -1, ["catatan koordinasi", "catatan_koordinasi", "pesan", "catatan", "keterangan", "histori naskah pesan", "histori_naskah.pesan"]),
        lampiran: this.headerCell(row, prepared.headers, -1, ["lampiran", "file", "naskah masuk file", "naskah_masuk.file", "naskah masuk file path", "naskah_masuk.file_path"]),
        tanggalDisposisi: tanggalDisposisiValue,
        tanggalDisposisiRaw,
        tanggalKoordinasi: tanggalKoordinasiValue,
        tanggalKoordinasiRaw,
        tanggalDilihat: this.parseTanggalDisposisi(tanggalDilihatText) || tanggalDilihatText,
        tanggalDilihatRaw: tanggalDilihatText,
        batasWaktu: this.headerCell(row, prepared.headers, -1, ["batas waktu", "deadline"]),
        link: this.externalLinkCell(row, prepared.headers, -1, ["link", "url", "tautan", "link naskah", "url naskah"])
      };
    });
  },

  parseSrikandiDisposisi(value) {
    const raw = String(value || "").trim();
    if (!raw) return [];

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item === "object")
        .map((item) => ({
          id: item.id || "",
          user_nama: item.user_nama || item.nama || "",
          jabatan_nama: item.jabatan_nama || item.jabatan || "",
          organisasi_nama: item.organisasi_nama || "",
          status: item.status || "",
          status_proses: item.status_proses || item.statusProses || item.process_status || item.processStatus || item.status_whatsapp || item.statusWhatsapp || "",
          is_read: item.is_read,
          read_at: item.read_at || item.readAt || item.seen_at || item.seenAt || item.tanggal_dilihat || item.tanggalDilihat || "",
          tanggal_selesai: item.tanggal_selesai || "",
          created_at: item.created_at || "",
          updated_at: item.updated_at || ""
        }));
    } catch (error) {
      return [];
    }
  },

  parseKepadaRecipients(value) {
    return String(value || "")
      .split(/\n+/)
      .map((line) => line.replace(/^>\s*/, "").trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean);
        const lastPart = parts[parts.length - 1] || "";
        const hasStatus = parts.length > 2 && this.looksLikeRecipientStatus(lastPart);
        return {
          nama: parts[0] || "",
          jabatan: parts[1] || "",
          status: hasStatus ? lastPart : "",
          organisasi_nama: parts.slice(2, hasStatus ? -1 : undefined).join(" - ")
        };
      })
      .filter((item) => item.nama);
  },

  splitCellList(value) {
    if (Array.isArray(value)) {
      return value.flatMap((item) => this.splitCellList(item));
    }
    return String(value || "")
      .split(/\n+|;\s*|\|\s*|,\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  },

  looksLikeRecipientStatus(value) {
    const normalized = this.normalizeLookup(value);
    if (!normalized) return false;
    return [
      "selesai",
      "belum",
      "proses",
      "pending",
      "dibaca",
      "baca",
      "koordinasi",
      "ditugaskan",
      "dikembalikan",
      "sudah",
      "tindak lanjut"
    ].some((keyword) => normalized.includes(keyword));
  },

  normalizeRecipientStatusLabel(value) {
    const raw = String(value || "").trim();
    const normalized = this.normalizeLookup(raw);
    if (!normalized) return "";
    if (normalized.includes("belum") && normalized.includes("selesai")) return "Belum Selesai";
    if (normalized.includes("sudah") && normalized.includes("selesai")) return "Selesai";
    if (normalized === "sudah") return "Selesai";
    if (normalized === "belum") return "Belum Selesai";
    if (normalized.includes("pending")) return "Pending";
    if (normalized.includes("proses")) return "Sedang Diproses";
    if (normalized.includes("ditugaskan")) return "Tugas Baru";
    return raw.replace(/\s+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
  },

  getLogRecipientStatuses(log = {}) {
    const recipients = [];
    const dariKey = this.normalizeLookup(log.dari);
    const pushRecipient = (name, status = "", jabatan = "", organisasi = "", detail = {}) => {
      const cleanName = String(name || "").trim();
      const nameKey = this.normalizeLookup(cleanName);
      if (!nameKey || (dariKey && nameKey === dariKey)) return;

      const cleanStatus = this.normalizeRecipientStatusLabel(status);
      const existing = recipients.find((item) => this.normalizeLookup(item.nama) === nameKey);
      if (existing) {
        if (!existing.status && cleanStatus) existing.status = cleanStatus;
        if (!existing.jabatan && jabatan) existing.jabatan = String(jabatan).trim();
        if (!existing.organisasi_nama && organisasi) existing.organisasi_nama = String(organisasi).trim();
        if (!existing.tanggalSelesai && detail.tanggalSelesai) existing.tanggalSelesai = String(detail.tanggalSelesai).trim();
        if (!existing.tanggalDibaca && detail.tanggalDibaca) existing.tanggalDibaca = String(detail.tanggalDibaca).trim();
        if (!existing.updatedAt && detail.updatedAt) existing.updatedAt = String(detail.updatedAt).trim();
        if (!existing.statusProses && detail.statusProses) existing.statusProses = String(detail.statusProses).trim();
        if (existing.isRead === undefined && detail.isRead !== undefined) existing.isRead = detail.isRead;
        return;
      }

      recipients.push({
        nama: cleanName,
        status: cleanStatus,
        jabatan: String(jabatan || "").trim(),
        organisasi_nama: String(organisasi || "").trim(),
        tanggalSelesai: String(detail.tanggalSelesai || "").trim(),
        tanggalDibaca: String(detail.tanggalDibaca || "").trim(),
        updatedAt: String(detail.updatedAt || "").trim(),
        statusProses: String(detail.statusProses || "").trim(),
        isRead: detail.isRead
      });
    };

    (log.recipientDetails || []).forEach((item) => {
      pushRecipient(
        item.user_nama || item.nama,
        item.status,
        item.jabatan_nama || item.jabatan,
        item.organisasi_nama,
        {
          tanggalSelesai: item.tanggal_selesai || item.tanggalSelesai || "",
          tanggalDibaca: item.read_at || item.readAt || item.seen_at || item.seenAt || item.tanggal_dilihat || item.tanggalDilihat || "",
          updatedAt: item.updated_at || item.updatedAt || "",
          statusProses: item.status_proses || item.statusProses || item.process_status || item.processStatus || item.status_whatsapp || item.statusWhatsapp || "",
          isRead: item.is_read ?? item.isRead
        }
      );
    });

    this.parseKepadaRecipients(log.kepada).forEach((item) => {
      pushRecipient(item.nama, item.status, item.jabatan, item.organisasi_nama);
    });

    const statusParts = this.splitCellList(log.kepadaStatus || log.kepada_status || log.status);
    (log.staffNames || []).forEach((name, index) => {
      pushRecipient(name, statusParts[index] || (statusParts.length === 1 ? statusParts[0] : ""));
    });

    if (!recipients.length && log.kepada) {
      this.splitCellList(log.kepada).forEach((name, index) => {
        pushRecipient(name, statusParts[index] || (statusParts.length === 1 ? statusParts[0] : ""));
      });
    }

    return recipients.map((item) => ({
      ...item,
      status: item.status || this.normalizeRecipientStatusLabel(log.status) || "Koordinasi"
    }));
  },

  getLogStatusLabels(log = {}) {
    const recipientStatuses = this.getLogRecipientStatuses(log).map((item) => item.status).filter(Boolean);
    const directStatuses = this.splitCellList(log.kepadaStatus || log.logStatus || log.status)
      .map((status) => this.normalizeRecipientStatusLabel(status))
      .filter(Boolean);
    return Array.from(new Set([...recipientStatuses, ...directStatuses]));
  },

  getLogCompletionState(log = {}) {
    const labels = this.getLogStatusLabels(log)
      .map((status) => String(status || "").trim())
      .filter(Boolean);
    const keys = labels.map((status) => this.normalizeLookup(status));
    const hasFinished = labels.some((status) => this.isFinishedStatus(status));
    const hasPending = keys.some((key) => key.includes("pending"));
    const hasProcess = keys.some((key) => (
      key.includes("proses") ||
      key.includes("diproses") ||
      key.includes("ditelaah") ||
      key.includes("menunggu") ||
      key.includes("penerbitan") ||
      key.includes("visitasi") ||
      key.includes("bap")
    ));
    const hasUnfinished = keys.some((key) => (
      key.includes("belum selesai") ||
      key.includes("belum dikerjakan") ||
      key.includes("belum diterima")
    ));

    if (hasFinished) return { key: "done", label: "Selesai" };
    if (hasPending) return { key: "pending", label: "Pending" };
    if (hasProcess) return { key: "process", label: "Sedang Diproses" };
    if (hasUnfinished) return { key: "todo", label: "Belum Selesai" };
    return { key: "unknown", label: "Belum Selesai" };
  },

  getLogWorkflowStatus(log = {}) {
    return this.getLogCompletionState(log).label;
  },

  getLogCompletionStats(logs = this.getLogKoordinasi()) {
    const stats = {
      total: logs.length,
      selesai: 0,
      belumSelesai: 0,
      pending: 0,
      proses: 0,
      unknown: 0,
      known: 0
    };

    logs.forEach((log) => {
      const state = this.getLogCompletionState(log);
      if (state.key === "done") stats.selesai += 1;
      else if (state.key === "pending") {
        stats.pending += 1;
        stats.belumSelesai += 1;
      } else if (state.key === "process") {
        stats.proses += 1;
        stats.belumSelesai += 1;
      } else {
        stats.belumSelesai += 1;
        if (state.key === "unknown") stats.unknown += 1;
      }
      if (state.key !== "unknown") stats.known += 1;
    });

    return stats;
  },

  rowsToKoordinasiMasuk(rows) {
    const prepared = this.prepareSheetRows(rows);
    const fallback = (index) => prepared.headers.length ? -1 : index;

    return prepared.rows.map((row, index) => {
      const noRaw = this.headerCell(row, prepared.headers, 0, ["no", "nomor", "nomor urut"]);
      const idRaw = this.headerCell(row, prepared.headers, -1, [
        "id",
        "id koordinasi",
        "id surat",
        "id naskah",
        "id_naskah",
        "id naskah dinas",
        "id_naskah_dinas",
        "tindak lanjut id",
        "tindak_lanjut.id",
        "_record_id"
      ]);
      const naskahMasukId = this.headerCell(row, prepared.headers, -1, [
        "naskah masuk id",
        "naskah_masuk_id",
        "id naskah masuk",
        "id_naskah",
        "id naskah",
        "id_naskah_dinas",
        "id naskah dinas",
        "tindak lanjut naskah masuk id",
        "tindak_lanjut.naskah_masuk_id",
        "tindak lanjut naskah masuk id",
        "tindak_lanjut.naskah_masuk.id",
        "naskah masuk id",
        "naskah_masuk.id",
        "histori naskah naskah masuk id",
        "histori_naskah.naskah_masuk_id",
        "histori_naskah.naskah_masuk.id"
      ]);
      const no = this.toNumber(noRaw) || index + 1;
      const uraianText = this.headerCell(row, prepared.headers, fallback(3), ["uraian informasi", "uraian", "informasi", "ringkasan"]);
      let [dariLengkap, perihal, namaPengirim, institusi, jabatanPengirim] = this.parseUraianInformasi(uraianText);
      const dariHeader = this.headerCell(row, prepared.headers, -1, [
        "dari",
        "pengirim",
        "asal surat",
        "nama pengirim",
        "nama_pengirim",
        "instansi pengirim",
        "instansi_pengirim",
        "naskah masuk nama pengirim",
        "naskah_masuk.nama_pengirim",
        "naskah masuk instansi pengirim",
        "naskah_masuk.instansi_pengirim",
        "tindak lanjut naskah masuk nama pengirim",
        "tindak_lanjut.naskah_masuk.nama_pengirim",
        "tindak lanjut naskah masuk instansi pengirim",
        "tindak_lanjut.naskah_masuk.instansi_pengirim",
        "histori naskah naskah masuk nama pengirim",
        "histori_naskah.naskah_masuk.nama_pengirim",
        "histori naskah naskah masuk instansi pengirim",
        "histori_naskah.naskah_masuk.instansi_pengirim",
        "organisasi"
      ]);
      const jabatanHeader = this.headerCell(row, prepared.headers, -1, [
        "jabatan pengirim",
        "jabatan_pengirim",
        "pengirim jabatan",
        "pengirim_jabatan",
        "asal jabatan",
        "naskah masuk jabatan pengirim",
        "naskah_masuk.jabatan_pengirim",
        "tindak lanjut naskah masuk jabatan pengirim",
        "tindak_lanjut.naskah_masuk.jabatan_pengirim",
        "histori naskah naskah masuk jabatan pengirim",
        "histori_naskah.naskah_masuk.jabatan_pengirim"
      ]);
      const namaPengirimHeader = this.headerCellExact(row, prepared.headers, [
        "nama pengirim",
        "nama_pengirim",
        "naskah masuk nama pengirim",
        "naskah_masuk.nama_pengirim",
        "tindak lanjut naskah masuk nama pengirim",
        "tindak_lanjut.naskah_masuk.nama_pengirim",
        "histori naskah naskah masuk nama pengirim",
        "histori_naskah.naskah_masuk.nama_pengirim"
      ]);
      const instansiHeader = this.headerCellExact(row, prepared.headers, [
        "instansi pengirim",
        "instansi_pengirim",
        "asal kampus",
        "kampus",
        "nama instansi",
        "naskah masuk instansi pengirim",
        "naskah_masuk.instansi_pengirim",
        "tindak lanjut naskah masuk instansi pengirim",
        "tindak_lanjut.naskah_masuk.instansi_pengirim",
        "histori naskah naskah masuk instansi pengirim",
        "histori_naskah.naskah_masuk.instansi_pengirim"
      ]);
      const jabatanExactHeader = this.headerCellExact(row, prepared.headers, [
        "jabatan pengirim",
        "jabatan_pengirim",
        "pengirim jabatan",
        "pengirim_jabatan",
        "naskah masuk jabatan pengirim",
        "naskah_masuk.jabatan_pengirim",
        "tindak lanjut naskah masuk jabatan pengirim",
        "tindak_lanjut.naskah_masuk.jabatan_pengirim",
        "histori naskah naskah masuk jabatan pengirim",
        "histori_naskah.naskah_masuk.jabatan_pengirim"
      ]);
      const kepada = this.headerCellExact(row, prepared.headers, ["kepada nama", "kepada_nama", "kepada"]) ||
        this.headerCell(row, prepared.headers, -1, [
          "kepada nama",
          "kepada_nama",
          "kepada",
          "tujuan",
          "penerima",
          "divisi tujuan",
          "unit tujuan",
          "user nama",
          "user_nama"
        ]);
      const perihalHeader = this.headerCell(row, prepared.headers, -1, [
        "perihal",
        "hal",
        "subjek",
        "subject",
        "ringkasan",
        "naskah masuk hal",
        "naskah_masuk.hal",
        "naskah masuk ringkasan",
        "naskah_masuk.ringkasan",
        "tindak lanjut naskah masuk hal",
        "tindak_lanjut.naskah_masuk.hal",
        "tindak lanjut naskah masuk ringkasan",
        "tindak_lanjut.naskah_masuk.ringkasan",
        "tindak lanjut naskah masuk nomor hal",
        "tindak_lanjut.naskah_masuk.nomor_hal",
        "histori naskah naskah masuk hal",
        "histori_naskah.naskah_masuk.hal"
      ]);
      const nomorSurat = this.nomorSuratFromRow(row, prepared.headers);
      const nomorNaskah = nomorSurat;
      const statusTindakLanjut = this.headerCell(row, prepared.headers, fallback(5), [
        "status tindak lanjut",
        "status_tindak_lanjut",
        "status berkas",
        "status",
        "tindak lanjut",
        "kepada status",
        "kepada_status"
      ]) || "BELUM";
      const tanggalKoordinasiText = this.headerCell(row, prepared.headers, -1, [
        "tanggal koordinasi",
        "tanggal_koordinasi",
        "tgl koordinasi",
        "tanggal disposisi",
        "tanggal_disposisi",
        "created at",
        "created_at",
        "tindak lanjut created at",
        "tindak_lanjut.created_at",
        "tanggal"
      ]);
      const tanggalNaskahText = this.headerCell(row, prepared.headers, -1, [
        "tanggal naskah",
        "tanggal_naskah",
        "tgl naskah",
        "tanggal surat",
        "tgl surat",
        "naskah masuk tanggal",
        "naskah_masuk.tanggal",
        "tindak lanjut naskah masuk tanggal",
        "tindak_lanjut.naskah_masuk.tanggal",
        "histori naskah naskah masuk tanggal",
          "histori_naskah.naskah_masuk.tanggal"
      ]);

      if (!namaPengirim && namaPengirimHeader) namaPengirim = namaPengirimHeader;
      if (!institusi && instansiHeader) institusi = instansiHeader;
      if (!jabatanPengirim && jabatanExactHeader) jabatanPengirim = jabatanExactHeader;
      if (!dariLengkap && dariHeader) {
        dariLengkap = dariHeader;
        const parts = dariHeader.split(" - ");
        if (!namaPengirim) namaPengirim = (parts[0] || "").trim();
        if (!institusi && parts.length > 1) institusi = (parts[parts.length - 1] || "").trim();
        if (!jabatanPengirim && parts.length > 2) jabatanPengirim = parts.slice(1, -1).join(" - ").trim();
      }
      if (!jabatanPengirim && jabatanHeader) jabatanPengirim = jabatanHeader;
      if (!dariLengkap) dariLengkap = [namaPengirim, jabatanPengirim, institusi].filter(Boolean).join(" - ");

      const titleContext = { no, noRaw, idRaw, naskahMasukId, nomorSurat, nomorNaskah };
      perihal = this.cleanNaskahText(perihal, titleContext);
      if (!perihal && perihalHeader) perihal = this.cleanNaskahText(perihalHeader, titleContext);
      if (!perihal && uraianText) perihal = this.cleanNaskahText(uraianText.slice(0, 140), titleContext);
      const disposisiRaw = this.headerCellExact(row, prepared.headers, [
        "disposisi",
        "tindak lanjut disposisi",
        "tindak_lanjut.disposisi"
      ]);
      const recipientDetails = this.parseSrikandiDisposisi(disposisiRaw);
      const statusBaca = this.headerCellExact(row, prepared.headers, [
        "status baca",
        "status_baca",
        "baca",
        "is read",
        "is_read",
        "read status",
        "read_status",
        "kepada status baca",
        "kepada_status_baca",
        "tindak lanjut status baca",
        "tindak_lanjut.status_baca",
        "tindak lanjut is read",
        "tindak_lanjut.is_read"
      ]) || disposisiRaw;
      const statusProses = this.headerCellExact(row, prepared.headers, [
        "status proses",
        "status_proses",
        "proses whatsapp",
        "status whatsapp",
        "whatsapp status",
        "status wa",
        "wa status",
        "status tindak lanjut whatsapp",
        "tindak_lanjut.status_proses"
      ]);

      return {
        id: `KM-${this.safeId(idRaw || no)}`,
        naskahMasukId,
        no,
        nomorNaskah,
        nomorSurat,
        tanggalKoordinasi: this.parseTanggalDisposisi(tanggalKoordinasiText) || this.normalizeDate(tanggalKoordinasiText),
        tanggalNaskah: this.parseTanggalDisposisi(tanggalNaskahText) || this.normalizeDate(tanggalNaskahText),
        dariLengkap,
        perihal,
        namaPengirim,
        institusi,
        jabatanPengirim,
        asalSurat: [namaPengirim, jabatanPengirim, institusi].filter(Boolean).join(" - "),
        instruksi: this.headerCell(row, prepared.headers, fallback(4), ["instruksi", "koordinasi", "pesan", "catatan", "catatan koordinasi", "catatan_koordinasi"]),
        statusTindakLanjut,
        statusBaca,
        statusProses,
        recipientDetails,
        link: this.externalLinkCell(row, prepared.headers, fallback(7), ["link", "url", "tautan", "link naskah", "url naskah", "file"]),
        statusWorkflow: statusTindakLanjut.toUpperCase() === "SUDAH" ? "Selesai" : "Baru",
        assignedTo: "",
        assignmentSource: "",
        catatan: [],
        riwayat: []
      };
    });
  },

  rowsToStaff(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return this.defaultStaff();

    const headers = rows[0].map((value) => this.normalizeLookup(value).replace(/\s+/g, ""));
    const indexOf = (...keys) => {
      const normalized = keys.map((key) => this.normalizeLookup(key).replace(/\s+/g, ""));
      return headers.findIndex((header) => header && normalized.includes(header));
    };
    const idIndex = indexOf("id", "staffid", "kode");
    const namaIndex = indexOf("nama", "namastaff", "name");
    const jabatanIndex = indexOf("jabatan", "posisi", "role");
    const passwordIndex = indexOf("password", "sandi");

    const staff = rows.slice(1).map((row, index) => {
      const nama = this.cell(row, namaIndex >= 0 ? namaIndex : 1);
      if (!nama) return null;
      const id = this.cell(row, idIndex >= 0 ? idIndex : 0) || this.normalizeLookup(nama).replace(/\s+/g, "-") || `staff-${index + 1}`;
      return {
        id,
        nama,
        jabatan: this.cell(row, jabatanIndex >= 0 ? jabatanIndex : 2) || "Staff",
        password: this.cell(row, passwordIndex >= 0 ? passwordIndex : 3)
      };
    }).filter(Boolean);

    return staff.length ? staff : this.defaultStaff();
  },

  staffMatchesName(staff, name) {
    const staffKey = this.normalizeLookup(staff?.nama);
    const nameKey = this.normalizeLookup(name);
    return Boolean(nameKey && staffKey && (nameKey === staffKey || nameKey.includes(staffKey) || staffKey.includes(nameKey)));
  },

  findStaffByName(staffList = [], name) {
    return (staffList || []).find((staff) => this.staffMatchesName(staff, name)) || null;
  },

  resolveStaffIdByNames(staffList = [], staffNames = []) {
    for (const name of staffNames || []) {
      const staff = this.findStaffByName(staffList, name);
      if (staff) return staff.id;
    }
    return "";
  },

  collectLogStaffRecipients(log = {}) {
    const recipients = [];
    const parsedRecipients = this.parseKepadaRecipients(log.kepada);
    const parsedByName = new Map(
      parsedRecipients.map((item) => [this.normalizeLookup(item.nama), item])
    );
    const pushRecipient = (nama, jabatan = "") => {
      const cleanName = String(nama || "").trim();
      if (!cleanName || this.normalizeLookup(cleanName) === this.normalizeLookup(log.dari)) return;
      const parsed = parsedByName.get(this.normalizeLookup(cleanName)) || {};
      const existing = recipients.find((item) => this.normalizeLookup(item.nama) === this.normalizeLookup(cleanName));
      if (existing) {
        if ((!existing.jabatan || existing.jabatan === "Staff") && (jabatan || parsed.jabatan)) {
          existing.jabatan = String(jabatan || parsed.jabatan || "").trim();
        }
        if (!existing.organisasi_nama && parsed.organisasi_nama) existing.organisasi_nama = parsed.organisasi_nama;
        return;
      }
      recipients.push({
        nama: cleanName,
        jabatan: String(jabatan || parsed.jabatan || "").trim() || "Staff",
        organisasi_nama: parsed.organisasi_nama || ""
      });
    };

    (log.recipientDetails || []).forEach((item) => {
      pushRecipient(item.user_nama || item.nama, item.jabatan_nama || item.jabatan);
    });

    if (parsedRecipients.length) {
      parsedRecipients.forEach((item) => pushRecipient(item.nama, item.jabatan));
    }

    if (!recipients.length) {
      (log.staffNames || []).forEach((name) => pushRecipient(name));
    }

    return recipients;
  },

  mergeStaffFromLogs(staffList = [], logKoordinasi = []) {
    const merged = [];
    const addStaff = (staff, source = "manual") => {
      const nama = String(staff?.nama || "").trim();
      if (!nama) return;

      const existing = this.findStaffByName(merged, nama);
      if (existing) {
        if ((!existing.jabatan || existing.jabatan === "Staff") && staff.jabatan) existing.jabatan = staff.jabatan;
        if (!existing.source && source) existing.source = source;
        return;
      }

      const id = String(staff.id || "").trim() ||
        this.normalizeLookup(nama).replace(/\s+/g, "-") ||
        `staff-${merged.length + 1}`;
      merged.push({
        id,
        nama,
        jabatan: staff.jabatan || "Staff",
        password: staff.password || "",
        source
      });
    };

    (Array.isArray(staffList) && staffList.length ? staffList : this.defaultStaff())
      .forEach((staff) => addStaff(staff, staff.source || "manual"));

    (logKoordinasi || []).forEach((log) => {
      this.collectLogStaffRecipients(log).forEach((recipient) => {
        addStaff({
          id: this.normalizeLookup(recipient.nama).replace(/\s+/g, "-"),
          nama: recipient.nama,
          jabatan: recipient.jabatan,
          password: ""
        }, "srikandi");
      });
    });

    return merged;
  },

  applyLogAssignments(suratMasuk, logKoordinasi, staffList = this.defaultStaff()) {
    if (!Array.isArray(suratMasuk) || !Array.isArray(logKoordinasi) || !logKoordinasi.length) {
      return suratMasuk || [];
    }

    const byNomor = new Map();
    const byPerihal = new Map();

    logKoordinasi.forEach((log) => {
      const staffId = this.resolveStaffIdByNames(staffList, log.staffNames || []);
      if (!staffId) return;

      const assignment = {
        staffId,
        assignedDate: log.tanggalKoordinasi || "",
        staffNames: log.staffNames || [],
        statusWorkflow: this.getLogWorkflowStatus(log)
      };
      const nomorKey = this.normalizeLookup(this.cleanNomorIdentity(log.nomorNaskah, log));
      const perihalKey = this.normalizeLookup(this.cleanNaskahText(log.perihal, log));

      if (nomorKey && !byNomor.has(nomorKey)) byNomor.set(nomorKey, assignment);
      if (perihalKey && !byPerihal.has(perihalKey)) byPerihal.set(perihalKey, assignment);
    });

    return suratMasuk.map((surat) => {
      const nomorKey = this.normalizeLookup(this.cleanNomorIdentity(surat.nomorNaskah, surat));
      const perihalKey = this.normalizeLookup(this.cleanNaskahText(surat.perihal, surat));
      const assignment = (nomorKey && byNomor.get(nomorKey)) || (perihalKey && byPerihal.get(perihalKey));
      if (!assignment) return surat;

      return {
        ...surat,
        assignedTo: assignment.staffId,
        assignedDate: assignment.assignedDate,
        assignmentSource: "spreadsheet",
        statusWorkflow: assignment.statusWorkflow || "Belum Selesai"
      };
    });
  },

  prepareSheetRows(rows) {
    const cleanRows = (Array.isArray(rows) ? rows : [])
      .filter((row) => Array.isArray(row) && row.some((value) => String(value ?? "").trim() !== ""));

    if (!cleanRows.length) return { headers: [], rows: [] };

    const headerIndex = cleanRows.findIndex((row) => this.isHeaderRow(row));
    const headers = headerIndex >= 0
      ? cleanRows[headerIndex].map((value) => this.normalizeHeader(value))
      : [];
    const body = headerIndex >= 0 ? cleanRows.slice(headerIndex + 1) : cleanRows;
    const headerSignature = headers.join("|");

    return {
      headers,
      rows: body.filter((row) => {
        if (!row.some((value) => String(value ?? "").trim() !== "")) return false;
        if (headerIndex < 0) return !this.isHeaderRow(row);

        const rowSignature = row.map((value) => this.normalizeHeader(value)).join("|");
        return rowSignature !== headerSignature;
      })
    };
  },

  isHeaderRow(row) {
    const keys = (row || []).map((value) => this.normalizeHeader(value)).filter(Boolean);
    if (!keys.length) return false;

    const candidates = [
      "no",
      "nomor",
      "tanggal",
      "tanggaldisposisi",
      "tanggalnaskah",
      "uraiainformasi",
      "uraianinformasi",
      "instruksi",
      "status",
      "perihal",
      "hal",
      "kepada",
      "link"
    ];
    const hits = keys.filter((key) => candidates.some((candidate) => key === candidate || key.includes(candidate))).length;
    return hits >= 2 || (keys.includes("no") && hits >= 1);
  },

  normalizeHeader(value) {
    return this.normalizeLookup(value).replace(/\s+/g, "");
  },

  findHeaderIndex(headers, candidates = []) {
    if (!Array.isArray(headers) || !headers.length) return -1;
    const normalizedCandidates = candidates.map((candidate) => this.normalizeHeader(candidate)).filter(Boolean);
    return headers.findIndex((header) => (
      header && normalizedCandidates.some((candidate) => header === candidate || header.includes(candidate))
    ));
  },

  headerCell(row, headers, fallbackIndex, candidates = []) {
    const index = this.findHeaderIndex(headers, candidates);
    if (index >= 0) return this.cell(row, index);
    return fallbackIndex >= 0 ? this.cell(row, fallbackIndex) : "";
  },

  findExactHeaderIndex(headers, candidates = []) {
    if (!Array.isArray(headers) || !headers.length) return -1;
    const normalizedCandidates = candidates.map((candidate) => this.normalizeHeader(candidate)).filter(Boolean);
    return headers.findIndex((header) => header && normalizedCandidates.includes(header));
  },

  headerCellExact(row, headers, candidates = []) {
    const index = this.findExactHeaderIndex(headers, candidates);
    return index >= 0 ? this.cell(row, index) : "";
  },

  cleanNomorSurat(value) {
    const text = String(value ?? "").trim();
    if (!text || text === "-") return "";
    if (/^(null|undefined)$/i.test(text)) return "";
    return text;
  },

  cleanNomorIdentity(value, item = {}) {
    const text = this.cleanNomorSurat(value);
    if (!text) return "";
    const rowNo = String(item.no ?? "").trim();
    if (/^\d+(?:\.0+)?$/.test(text) && rowNo && Number(text) === Number(rowNo)) return "";
    return text;
  },

  cleanNaskahText(value, context = {}) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    if (!text || text === "-") return "";
    if (/^(null|undefined)$/i.test(text)) return "";

    const normalized = this.normalizeLookup(text);
    const rowNo = String(context.no ?? "").trim();
    const blocked = [
      rowNo,
      context.noRaw,
      context.idRaw,
      context.naskahMasukId,
      context.nomorSurat,
      context.nomorNaskah
    ]
      .map((item) => this.normalizeLookup(item))
      .filter(Boolean);

    if (/^\d+(?:\.0+)?$/.test(text) && (!rowNo || Number(text) === Number(rowNo))) return "";
    if (blocked.includes(normalized)) return "";
    return text;
  },

  nomorSuratFromRow(row, headers) {
    const candidates = [
      "nomor surat",
      "nomor_surat",
      "no surat",
      "no_surat",
      "nomor naskah",
      "nomor_naskah",
      "no naskah",
      "no_naskah",
      "naskah masuk nomor",
      "naskah_masuk.nomor",
      "naskah masuk nomor surat",
      "naskah_masuk.nomor_surat",
      "naskah masuk nomor naskah",
      "naskah_masuk.nomor_naskah",
      "tindak lanjut naskah masuk nomor",
      "tindak_lanjut.naskah_masuk.nomor",
      "tindak lanjut naskah masuk nomor surat",
      "tindak_lanjut.naskah_masuk.nomor_surat",
      "tindak lanjut naskah masuk nomor naskah",
      "tindak_lanjut.naskah_masuk.nomor_naskah",
      "histori naskah naskah masuk nomor",
      "histori_naskah.naskah_masuk.nomor",
      "histori naskah naskah masuk nomor surat",
      "histori_naskah.naskah_masuk.nomor_surat",
      "histori naskah naskah masuk nomor naskah",
      "histori_naskah.naskah_masuk.nomor_naskah"
    ];

    for (const candidate of candidates) {
      const index = this.findExactHeaderIndex(headers, [candidate]);
      const value = this.cleanNomorSurat(index >= 0 ? this.cell(row, index) : "");
      if (value) return value;
    }

    return "";
  },

  externalLinkCell(row, headers, fallbackIndex, candidates = []) {
    return this.normalizeExternalUrl(this.headerCell(row, headers, fallbackIndex, candidates));
  },

  normalizeExternalUrl(value) {
    const url = String(value || "").trim();
    if (!url) return "";
    if (/^https?:\/\//i.test(url)) return url;
    if (/^www\./i.test(url)) return `https://${url}`;
    return "";
  },

  safeId(value) {
    const safe = String(value || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
    return safe || "0";
  },

  normalizeLookup(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  },

  dataRows(rows) {
    return rows.filter((row) => this.isDataRowNumber(row[0]));
  },

  isDataRowNumber(value) {
    const normalized = String(value ?? "").trim();
    return /^\d+(?:\.0+)?$/.test(normalized) && Number(normalized) > 0;
  },

  cell(row, index) {
    return row[index] === undefined || row[index] === null ? "" : String(row[index]).trim();
  },

  toNumber(value) {
    const num = Number(String(value ?? "").replace(/[^\d.-]/g, ""));
    return Number.isFinite(num) ? num : 0;
  },

  toCount(value) {
    if (value === undefined || value === null || value === "") return 0;
    const digits = String(value).trim().replace(/[^\d]/g, "");
    if (!digits) return 0;
    const count = Number(digits);
    return Number.isFinite(count) ? count : 0;
  },

  parseTanggalDisposisi(text) {
    const value = String(text || "").trim();
    if (!value) return "";

    const normalized = this.normalizeDate(value);
    if (normalized) return normalized;

    const months = {
      januari: "01",
      februari: "02",
      maret: "03",
      april: "04",
      mei: "05",
      juni: "06",
      juli: "07",
      agustus: "08",
      september: "09",
      oktober: "10",
      november: "11",
      desember: "12"
    };

    const match = value.match(/(\d{1,2})\s+(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)\s+(\d{4})/i);
    if (!match) return "";
    return `${match[3]}-${months[match[2].toLowerCase()] || "01"}-${match[1].padStart(2, "0")}`;
  },

  normalizeDate(text) {
    const value = String(text || "").trim();
    if (!value) return "";

    const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;

    const slash = value.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
    if (slash) {
      const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
      return `${year}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
    }

    return "";
  },

  parseTanggalNaskah(text) {
    const value = String(text || "");
    const tanggal = this.parseTanggalDisposisi(value);
    const nomorMatch = value.match(/Nomor naskah:\s*(.+)/i);
    return [tanggal, nomorMatch ? nomorMatch[1].trim() : ""];
  },

  parseUraianInformasi(text) {
    const value = String(text || "");
    const dariMatch = value.match(/Dari\s*:\s*(.+?)(?:\n|$)/i);
    const halMatch = value.match(/Hal\s*:\s*(.+?)(?:\n|$)/i);
    const dariLengkap = dariMatch ? dariMatch[1].trim() : "";
    const perihal = halMatch ? halMatch[1].trim() : "";

    let namaPengirim = "";
    let institusi = "";
    let jabatanPengirim = "";
    if (dariLengkap) {
      const parts = dariLengkap.split(" - ");
      namaPengirim = (parts[0] || "").trim();
      institusi = (parts[parts.length - 1] || "").trim();
      if (parts.length > 2) jabatanPengirim = parts.slice(1, -1).join(" - ").trim();
    }

    return [dariLengkap, perihal, namaPengirim, institusi, jabatanPengirim];
  },

  parseBatasWaktu(text) {
    const match = String(text || "").match(/Batas:\s*(.+?)(?:\n|$)/i);
    return match ? this.parseTanggalDisposisi(match[1]) : "";
  },

  normalizeDataset(data) {
    const dataset = data || this.emptyDataset();
    const logKoordinasi = Array.isArray(dataset.logKoordinasi) ? dataset.logKoordinasi : [];
    const staff = this.mergeStaffFromLogs(
      Array.isArray(dataset.staff) ? dataset.staff : this.defaultStaff(),
      logKoordinasi
    );
    const normalized = {
      suratMasuk: Array.isArray(dataset.suratMasuk) ? dataset.suratMasuk : [],
      logKoordinasi,
      koordinasiMasuk: Array.isArray(dataset.koordinasiMasuk) ? dataset.koordinasiMasuk : [],
      staff,
      admin: dataset.admin || {
        id: "admin",
        nama: "Administrator",
        password: ""
      },
      config: dataset.config || {},
      meta: dataset.meta || {}
    };
    normalized.config.processStatuses = this.getProcessStatuses(normalized.config.processStatuses || []);
    return {
      ...normalized,
      suratMasuk: this.applyLogAssignments(normalized.suratMasuk, normalized.logKoordinasi, normalized.staff)
    };
  },

  emptyDataset() {
    return {
      suratMasuk: [],
      logKoordinasi: [],
      koordinasiMasuk: [],
      staff: this.defaultStaff(),
      admin: { id: "admin", nama: "Administrator", password: "" },
      config: {
        processStatuses: this.getDefaultProcessStatuses()
      },
      meta: {}
    };
  },

  getDefaultProcessStatuses() {
    return [
      { value: "BELUM DITERIMA", label: "BELUM DITERIMA", icon: "hourglass", tone: "danger", category: "todo", locked: true },
      { value: "SUDAH DITERIMA", label: "SUDAH DITERIMA", icon: "checkCircle", tone: "info", category: "process", locked: true },
      { value: "Permohonan Sedang Ditelaah", label: "Permohonan Sedang Ditelaah", icon: "search", tone: "info", category: "process", locked: true },
      { value: "Pending - Berkas Persyaratan Belum Lengkap", label: "Pending - Berkas Persyaratan Belum Lengkap", icon: "hourglass", tone: "warning", category: "pending", locked: true },
      { value: "Ekstern - Sedang Proses Pembuatan Kertas Kerja", label: "Ekstern - Sedang Proses Pembuatan Kertas Kerja", icon: "settings", tone: "info", category: "process", locked: true },
      { value: "Butuh BAP - Sedang Mengatur Jadwal Visitasi Kampus", label: "Butuh BAP - Sedang Mengatur Jadwal Visitasi Kampus", icon: "calendar", tone: "info", category: "process", locked: true },
      { value: "Proses Visitasi Kampus sesuai Jadwal", label: "Proses Visitasi Kampus sesuai Jadwal", icon: "play", tone: "info", category: "process", locked: true },
      { value: "Penerbitan Draft Berita Acara", label: "Penerbitan Draft Berita Acara", icon: "fileText", tone: "info", category: "process", locked: true },
      { value: "Menunggu Berita Acara di TTD Kampus", label: "Menunggu Berita Acara di TTD Kampus", icon: "hourglass", tone: "info", category: "process", locked: true },
      { value: "Menunggu Berita Acara di TTE Kepala LLDikti", label: "Menunggu Berita Acara di TTE Kepala LLDikti", icon: "hourglass", tone: "info", category: "process", locked: true },
      { value: "Penerbitan Draft Rekomendasi", label: "Penerbitan Draft Rekomendasi", icon: "fileText", tone: "info", category: "process", locked: true },
      { value: "Menunggu Rekomendasi di TTE Kepala LLDikti", label: "Menunggu Rekomendasi di TTE Kepala LLDikti", icon: "hourglass", tone: "info", category: "process", locked: true },
      { value: "Berita Acara TTE telah diteruskan ke Kampus", label: "Berita Acara TTE telah diteruskan ke Kampus", icon: "send", tone: "info", category: "process", locked: true },
      { value: "Berita Acara & Rekomendasi TTE telah diteruskan ke Kampus", label: "Berita Acara & Rekomendasi TTE telah diteruskan ke Kampus", icon: "send", tone: "info", category: "process", locked: true },
      { value: "Rekomendasi TTE telah diteruskan ke Kampus", label: "Rekomendasi TTE telah diteruskan ke Kampus", icon: "send", tone: "info", category: "process", locked: true },
      { value: "Menunggu Ajuan Dokumen Final di PDDikti-Admin oleh Kampus", label: "Menunggu Ajuan Dokumen Final di PDDikti-Admin oleh Kampus", icon: "hourglass", tone: "info", category: "process", locked: true },
      { value: "Sedang Proses Verifikasi di PDDikti-Admin", label: "Sedang Proses Verifikasi di PDDikti-Admin", icon: "play", tone: "info", category: "process", locked: true },
      { value: "Pending - Ajuan di PDDikti-Admin Dikembalikan ke Draft", label: "Pending - Ajuan di PDDikti-Admin Dikembalikan ke Draft", icon: "hourglass", tone: "warning", category: "pending", locked: true },
      { value: "Selesai - Ajuan di PDDikti-Admin telah Disetujui", label: "Selesai - Ajuan di PDDikti-Admin telah Disetujui", icon: "checkCircle", tone: "primary", category: "done", locked: true },
      { value: "Selesai - Data di PDDikti-Admin telah Diperbarui", label: "Selesai - Data di PDDikti-Admin telah Diperbarui", icon: "checkCircle", tone: "primary", category: "done", locked: true }
    ];
  },

  normalizeProcessStatus(status = {}) {
    const value = String(status.value || status.status || status.label || "").trim();
    const label = String(status.label || value).trim();
    if (!value || !label) return null;
    return {
      value,
      label,
      icon: status.icon || "settings",
      tone: status.tone || "secondary",
      category: status.category || "",
      locked: Boolean(status.locked)
    };
  },

  readStoredProcessStatuses() {
    const saved = this.readJson(this.PROCESS_STATUS_KEY);
    return Array.isArray(saved) ? saved : [];
  },

  syncStoredProcessStatuses(statuses = []) {
    const custom = (statuses || [])
      .map((status) => this.normalizeProcessStatus(status))
      .filter(Boolean)
      .filter((status) => !status.locked);
    this.writeJson(this.PROCESS_STATUS_KEY, custom);
  },

  getProcessStatuses(extraStatuses = null) {
    const defaults = this.getDefaultProcessStatuses();
    const stored = Array.isArray(extraStatuses) ? extraStatuses : this.readStoredProcessStatuses();
    const map = new Map();
    [...defaults, ...(stored || [])]
      .map((status) => this.normalizeProcessStatus(status))
      .filter(Boolean)
      .forEach((status) => {
        const key = this.normalizeLookup(status.value);
        if (!key || map.has(key)) return;
        map.set(key, {
          ...status,
          locked: Boolean(defaults.some((item) => this.normalizeLookup(item.value) === key))
        });
      });
    return Array.from(map.values());
  },

  getCustomProcessStatuses() {
    return this.getProcessStatuses().filter((status) => !status.locked);
  },

  saveProcessStatusesLocal(statuses = []) {
    const custom = this.getProcessStatuses(statuses).filter((status) => !status.locked);
    this.writeJson(this.PROCESS_STATUS_KEY, custom);
    const data = this.getData();
    data.config = {
      ...(data.config || {}),
      processStatuses: this.getProcessStatuses(custom)
    };
    this.cacheData(data);
    return data.config.processStatuses;
  },

  async addProcessStatus(label, actor = "Administrator") {
    const cleanLabel = String(label || "").replace(/\s+/g, " ").trim();
    if (!cleanLabel) throw new Error("Nama status proses wajib diisi.");
    const existing = this.getProcessStatuses();
    if (existing.some((status) => this.normalizeLookup(status.value) === this.normalizeLookup(cleanLabel))) {
      throw new Error("Status proses tersebut sudah ada.");
    }

    const next = [...existing, {
      value: cleanLabel,
      label: cleanLabel,
      icon: "settings",
      tone: "secondary",
      locked: false,
      createdBy: actor,
      createdAt: new Date().toISOString()
    }];

    if (this.isAppsScriptEnabled()) {
      try {
        const result = await AppScriptClient.addProcessStatus(cleanLabel, actor);
        return this.saveProcessStatusesLocal(result?.processStatuses || next);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script config status failed, using local config:", error);
      }
    }

    return this.saveProcessStatusesLocal(next);
  },

  async removeProcessStatus(value) {
    const key = this.normalizeLookup(value);
    const current = this.getProcessStatuses();
    const target = current.find((status) => this.normalizeLookup(status.value) === key);
    if (!target || target.locked) return current;
    const next = current.filter((status) => this.normalizeLookup(status.value) !== key);

    if (this.isAppsScriptEnabled()) {
      try {
        const result = await AppScriptClient.removeProcessStatus(value);
        return this.saveProcessStatusesLocal(result?.processStatuses || next);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script remove status failed, using local config:", error);
      }
    }

    return this.saveProcessStatusesLocal(next);
  },

  defaultStaff() {
    return [
      { id: "ridawati", nama: "Ridawati Manik", jabatan: "Staf Bagian Umum", password: "" },
      { id: "vita", nama: "Vita Okta Wizayanti", jabatan: "Staf Bagian Umum", password: "" },
      { id: "sri", nama: "Sri Handayani", jabatan: "Staf Bagian Umum", password: "" },
      { id: "puji", nama: "Puji Rahayu", jabatan: "Staf Bagian Umum", password: "" },
      { id: "zuraidah", nama: "Zuraidah Lubis", jabatan: "Staf Bagian Umum", password: "" },
      { id: "saidinal", nama: "Saidinal Akbar Saragih", jabatan: "Staf Bagian Umum", password: "" },
      { id: "rizky", nama: "Muhammad Rizky Syawal", jabatan: "Staf Bagian Umum", password: "" },
      { id: "alifia", nama: "Alifia Putri Rizky Jauhari", jabatan: "Staf Bagian Umum", password: "" },
      { id: "endi", nama: "Endi Ikoni Ahfa", jabatan: "Staf Bagian Umum", password: "" },
      { id: "juanita", nama: "Juanita Sarastia Ningsih", jabatan: "Staf Bagian Umum", password: "" },
      { id: "irawan", nama: "Irawan Sukma", jabatan: "Ketua Tim Kerja Bidang Akademik", password: "" },
      { id: "rika", nama: "Rika Devi Yanti Nasution", jabatan: "Ketua Tim Kerja Bidang Kelembagaan", password: "" },
      { id: "vina", nama: "Vina Winda Sari", jabatan: "Ketua Tim Kerja Bidang SDM", password: "" }
    ];
  },

  applyWorkflow(incoming, workflow = {}) {
    const mergeList = (list, key) => {
      const overrides = workflow[key] || {};
      return list.map((item) => ({
        ...item,
        ...(this.isMeaningfulOverride(item, overrides[item.id]) ? overrides[item.id] : {})
      }));
    };

    return {
      ...incoming,
      suratMasuk: mergeList(incoming.suratMasuk, "suratMasuk"),
      koordinasiMasuk: mergeList(incoming.koordinasiMasuk, "koordinasiMasuk")
    };
  },

  mergeWorkflow(incoming) {
    return this.applyWorkflow(incoming, this.getStoredWorkflow());
  },

  getStoredWorkflow() {
    const direct = this.readJson(this.WORKFLOW_KEY);
    if (direct) return direct;

    const oldData = this.readStoredData();
    if (!oldData) return { suratMasuk: {}, koordinasiMasuk: {} };
    return this.extractWorkflow(oldData);
  },

  extractWorkflow(data) {
    const pick = (item) => ({
      statusWorkflow: item.statusWorkflow || "Baru",
      assignedTo: item.assignmentSource === "spreadsheet" ? "" : item.assignedTo || "",
      assignedDate: item.assignmentSource === "spreadsheet" ? "" : item.assignedDate || "",
      assignmentSource: item.assignmentSource === "spreadsheet" ? "" : item.assignmentSource || "",
      catatan: Array.isArray(item.catatan) ? item.catatan : [],
      riwayat: Array.isArray(item.riwayat) ? item.riwayat : []
    });

    const byId = (list) => Object.fromEntries((list || [])
      .filter((item) => item.id)
      .map((item) => [item.id, pick(item)])
      .filter(([id, override]) => {
        const item = (list || []).find((row) => row.id === id);
        return this.isMeaningfulOverride(item, override);
      }));

    return {
      suratMasuk: byId(data.suratMasuk),
      koordinasiMasuk: byId(data.koordinasiMasuk)
    };
  },

  defaultWorkflowStatus(item) {
    if (
      item?.assignmentSource === "spreadsheet" &&
      item?.assignedTo
    ) {
      return "Selesai";
    }
    return String(item?.statusTindakLanjut || "").toUpperCase() === "SUDAH" ? "Selesai" : "Baru";
  },

  isMeaningfulOverride(item, override) {
    if (!item || !override) return false;
    const catatan = Array.isArray(override.catatan) ? override.catatan : [];
    const riwayat = Array.isArray(override.riwayat) ? override.riwayat : [];
    return Boolean(
      override.assignedTo ||
      override.assignedDate ||
      catatan.length ||
      riwayat.length ||
      (override.statusWorkflow && override.statusWorkflow !== this.defaultWorkflowStatus(item))
    );
  },

  saveWorkflowOverrides(data) {
    this.writeJson(this.WORKFLOW_KEY, this.extractWorkflow(data));
  },

  readStoredData() {
    return this.readJson(this.STORAGE_KEY);
  },

  readJson(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.warn(`Invalid localStorage value for ${key}`, error);
      return null;
    }
  },

  writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.warn(`Browser storage unavailable for ${key}`, error);
      // Do not leave an older snapshot paired with newer source metadata.
      try { localStorage.removeItem(key); } catch (removeError) { /* Storage may be disabled. */ }
      return false;
    }
  },

  getData() {
    if (this.data) return this.data;
    this.data = this.readStoredData() || this.emptyDataset();
    return this.data;
  },

  saveData(data) {
    this.data = data;
    this.writeJson(this.STORAGE_KEY, data);
    this.saveWorkflowOverrides(data);
  },

  cacheData(data) {
    this.data = data;
    this.writeJson(this.STORAGE_KEY, data);
  },

  applyUpdatedSurat(surat) {
    if (!surat?.id) return null;

    const data = this.getData();
    const idx = data.suratMasuk.findIndex((item) => item.id === surat.id);
    if (idx !== -1) {
      data.suratMasuk[idx] = surat;
    } else {
      data.suratMasuk.push(surat);
    }
    this.cacheData(data);
    return surat;
  },

  getSourceMeta() {
    if (this.sourceMeta?.loadedAt) return this.sourceMeta;
    return this.readJson(this.SOURCE_META_KEY) || this.sourceMeta;
  },

  getSuratMasuk() {
    const d = this.getData();
    return d ? d.suratMasuk : [];
  },

  getKoordinasiMasuk() {
    const d = this.getData();
    return d ? d.koordinasiMasuk : [];
  },

  getLogKoordinasi() {
    const d = this.getData();
    return d ? d.logKoordinasi : [];
  },

  getSrikandiRemoteTotals() {
    const dataMeta = this.getData()?.meta || {};
    const sourceMeta = this.getSourceMeta() || {};
    const dataTotals = dataMeta.srikandiTotals || dataMeta.remoteTotals || {};
    const sourceTotals = sourceMeta.srikandiTotals || sourceMeta.remoteTotals || {};
    const pickCount = (...values) => Math.max(0, ...values.map((value) => this.toCount(value)));

    return {
      ...sourceTotals,
      ...dataTotals,
      disposisi: pickCount(dataTotals.disposisi, sourceTotals.disposisi),
      koordinasi: pickCount(dataTotals.koordinasi, dataTotals.koordinasiMasuk, sourceTotals.koordinasi, sourceTotals.koordinasiMasuk),
      koordinasiMasuk: pickCount(dataTotals.koordinasiMasuk, dataTotals.koordinasi, sourceTotals.koordinasiMasuk, sourceTotals.koordinasi)
    };
  },

  getStaffList() {
    const d = this.getData();
    return d ? d.staff : [];
  },

  getStaffById(id) {
    return this.getStaffList().find((s) => s.id === id);
  },

  updateSuratMasuk(suratId, updates) {
    const data = this.getData();
    const idx = data.suratMasuk.findIndex((s) => s.id === suratId);
    if (idx !== -1) {
      Object.assign(data.suratMasuk[idx], updates);
      this.saveData(data);
      return data.suratMasuk[idx];
    }
    return null;
  },

  async assignSurat(suratId, staffId, actor = "Admin") {
    if (this.isAppsScriptEnabled()) {
      try {
        await AppScriptClient.assignSurat(suratId, staffId, actor);
        return this.assignSuratLocal(suratId, staffId, actor);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script assign failed, using local workflow:", error);
      }
    }

    return this.assignSuratLocal(suratId, staffId, actor);
  },

  assignSuratLocal(suratId, staffId, actor = "Admin") {
    const staff = this.getStaffById(staffId);
    const surat = this.getSuratById(suratId);
    if (!surat.id || surat.assignedTo) return null;

    const now = new Date().toISOString();
    return this.updateSuratMasuk(suratId, {
      assignedTo: staffId,
      assignedDate: now,
      assignmentSource: "manual",
      statusWorkflow: "Ditugaskan",
      riwayat: [
        ...(surat.riwayat || []),
        { waktu: now, aksi: "Ditugaskan", detail: `Ditugaskan kepada ${staff ? staff.nama : staffId}`, oleh: actor }
      ]
    });
  },

  async updateStatus(suratId, newStatus, staffName) {
    if (this.isAppsScriptEnabled()) {
      try {
        await AppScriptClient.updateStatus(suratId, newStatus, staffName);
        return this.updateStatusLocal(suratId, newStatus, staffName);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script status update failed, using local workflow:", error);
      }
    }

    return this.updateStatusLocal(suratId, newStatus, staffName);
  },

  updateStatusLocal(suratId, newStatus, staffName) {
    const now = new Date().toISOString();
    const surat = this.getSuratById(suratId);
    return this.updateSuratMasuk(suratId, {
      statusWorkflow: newStatus,
      riwayat: [
        ...(surat.riwayat || []),
        { waktu: now, aksi: `Status: ${newStatus}`, detail: `Status diubah menjadi "${newStatus}"`, oleh: staffName }
      ]
    });
  },

  async addCatatan(suratId, text, author) {
    if (this.isAppsScriptEnabled()) {
      try {
        await AppScriptClient.addCatatan(suratId, text, author);
        return this.addCatatanLocal(suratId, text, author);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script note failed, using local workflow:", error);
      }
    }

    return this.addCatatanLocal(suratId, text, author);
  },

  addCatatanLocal(suratId, text, author) {
    const now = new Date().toISOString();
    const surat = this.getSuratById(suratId);
    const catatan = surat.catatan || [];
    catatan.push({ waktu: now, text, oleh: author });
    return this.updateSuratMasuk(suratId, { catatan });
  },

  async returnToAdmin(suratId, reason, staffName) {
    if (this.isAppsScriptEnabled()) {
      try {
        await AppScriptClient.returnSurat(suratId, reason, staffName);
        return this.returnToAdminLocal(suratId, reason, staffName);
      } catch (error) {
        if (!this.canFallbackFromAppsScriptError(error)) throw error;
        console.warn("Apps Script return failed, using local workflow:", error);
      }
    }

    return this.returnToAdminLocal(suratId, reason, staffName);
  },

  returnToAdminLocal(suratId, reason, staffName) {
    const now = new Date().toISOString();
    const surat = this.getSuratById(suratId);
    return this.updateSuratMasuk(suratId, {
      statusWorkflow: "Dikembalikan",
      assignedTo: "",
      assignedDate: "",
      assignmentSource: "manual",
      riwayat: [
        ...(surat.riwayat || []),
        { waktu: now, aksi: "Dikembalikan", detail: `Dikembalikan oleh ${staffName}. Alasan: ${reason}`, oleh: staffName }
      ],
      catatan: [
        ...(surat.catatan || []),
        { waktu: now, text: `[DIKEMBALIKAN] ${reason}`, oleh: staffName }
      ]
    });
  },

  getSuratById(suratId) {
    return this.getSuratMasuk().find((s) => s.id === suratId) ||
      this.getNaskahSuratList().find((s) => s.id === suratId) ||
      {};
  },

  getSourceDateKey(item = {}, sourceType = item.sourceType || "") {
    if (sourceType === "log") {
      return item.tanggalKoordinasiRaw ||
        item.tanggalKoordinasi ||
        item.tanggalNaskah ||
        item.tanggalDisposisi ||
        "";
    }

    if (sourceType === "koordinasi") {
      return item.tanggalKoordinasi ||
        item.tanggalNaskah ||
        item.tanggalDisposisi ||
        "";
    }

    return item.tanggalNaskah ||
      item.tanggalDisposisi ||
      item.tanggalDilihat ||
      item.tanggalKoordinasi ||
      "";
  },

  getSuratIdentity(item = {}, options = {}) {
    const allowWeak = options.allowWeak !== false;
    const candidates = [
      ["naskah", item.naskahMasukId],
      ["nomor", item.nomorNaskah]
    ];

    for (const [prefix, value] of candidates) {
      const identityValue = prefix === "nomor" ? this.cleanNomorIdentity(value, item) : value;
      const normalized = this.normalizeLookup(identityValue);
      if (normalized && normalized !== "null" && normalized !== "undefined" && normalized !== "-") {
        return `${prefix}:${normalized}`;
      }
    }

    if (!allowWeak) return "";

    const perihal = this.normalizeLookup(item.perihal);
    const date = this.parseStatDate(item.dateKey || this.getSourceDateKey(item, item.sourceType));
    if (perihal && date) return `perihal:${perihal}|${this.formatDateKey(date)}`;
    if (perihal) return `perihal:${perihal}`;

    const fallbackId = this.normalizeLookup(item.id);
    return fallbackId ? `id:${fallbackId}` : "";
  },

  getStrongSuratIdentity(item = {}) {
    return this.getSuratIdentity(item, { allowWeak: false });
  },

  getReadState(value) {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;

    if (Array.isArray(value)) {
      const states = value.map((item) => this.getReadState(item)).filter((item) => item !== null);
      if (states.some(Boolean)) return true;
      if (states.length) return false;
      return null;
    }

    if (value && typeof value === "object") {
      const seenAt = value.read_at || value.readAt || value.seen_at || value.seenAt || value.tanggal_dilihat || value.tanggalDilihat;
      if (String(seenAt || "").trim() && String(seenAt || "").trim() !== "-") return true;

      const candidates = [
        value.is_read,
        value.isRead,
        value.status_baca,
        value.statusBaca,
        value.kepada_status_baca,
        value.read,
        value.dibaca
      ];
      for (const candidate of candidates) {
        const state = this.getReadState(candidate);
        if (state !== null) return state;
      }
      return null;
    }

    const raw = String(value ?? "").trim();
    if (!raw) return null;

    if ((raw.startsWith("[") && raw.endsWith("]")) || (raw.startsWith("{") && raw.endsWith("}"))) {
      try {
        return this.getReadState(JSON.parse(raw));
      } catch (error) {
        // Continue with plain text checks below.
      }
    }

    const key = this.normalizeLookup(raw);
    if (!key) return null;
    if (key.includes("sudah") || key.includes("terbaca") || key === "dibaca" || key === "read" || key === "true" || key === "1" || key === "ya" || key === "yes") {
      return true;
    }
    if (key.includes("belum") || key.includes("tidak") || key === "unread" || key === "false" || key === "0" || key === "no") {
      return false;
    }
    return null;
  },

  getItemReadState(item = {}, options = {}) {
    const unknownAsUnread = options.unknownAsUnread !== false;
    const recipientStates = (item.recipientDetails || [])
      .map((recipient) => this.getReadState(recipient))
      .filter((state) => state !== null);

    if (recipientStates.some(Boolean)) return true;
    if (recipientStates.length) return false;

    const directState = this.getReadState(
      item.statusBaca ??
      item.status_baca ??
      item.kepada_status_baca ??
      item.is_read ??
      item.isRead ??
      item.read
    );
    if (directState !== null) return directState;

    const seenAt = String(item.tanggalDilihat || item.readAt || item.read_at || "").trim();
    if (seenAt && seenAt !== "-") return true;

    return unknownAsUnread ? false : null;
  },

  isReadStatus(value) {
    return this.getReadState(value) === true;
  },

  isUnreadStatus(value) {
    return this.getReadState(value) !== true;
  },

  isFinishedStatus(value) {
    const key = this.normalizeLookup(value);
    if (!key || key.includes("belum selesai")) return false;
    return key === "sudah" ||
      key === "done" ||
      key === "completed" ||
      key.startsWith("selesai") ||
      key.includes("sudah selesai") ||
      key.includes("telah disetujui") ||
      key.includes("telah diperbarui");
  },

  isProcessStatus(value) {
    const key = this.normalizeLookup(value);
    const configured = this.getProcessStatuses().some((status) => (
      this.normalizeLookup(status.value) === key && !this.isFinishedStatus(status.value)
    ));
    if (configured) return true;
    return key.includes("proses") || key.includes("pending") || key.includes("wa") || key.includes("whatsapp");
  },

  isAssignedSurat(item = {}) {
    return Boolean(item.assignedTo || (item.staffNames || []).length || item.hasLog);
  },

  normalizeJenisTindakLanjut(value) {
    const raw = String(value || "").trim();
    if (!raw) return "Tanpa Instruksi";
    const key = this.normalizeLookup(raw);
    if (key === "sudah") return "Selesai";
    if (key === "belum") return "Belum Selesai";
    if (key === "ditugaskan") return "Tugas Baru";
    if (key === "proses" || key === "diproses") return "Sedang Diproses";
    if (key === "proses pending") return "Sedang Diproses/Pending";
    const cleaned = raw
      .replace(/\s+/g, " ")
      .replace(/^mohon\s+/i, "Mohon ")
      .trim();
    return cleaned.length > 54 ? `${cleaned.slice(0, 51)}...` : cleaned;
  },

  isInvalidJenisTindakLanjut(value) {
    const raw = String(value || "").trim();
    if (!raw || raw === "-") return true;
    if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2})?/i.test(raw)) return true;
    if (/^\d{1,2}\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+\d{4}/i.test(raw)) return true;
    if (/^\d+(?:\.0+)?$/.test(raw)) return true;
    return false;
  },

  pickJenisTindakLanjut(item = {}) {
    const candidates = [
      item.instruksi,
      item.instruksiTambahan,
      item.statusTindakLanjut,
      item.statusWorkflow,
      item.status
    ];
    return candidates.find((value) => !this.isInvalidJenisTindakLanjut(value)) || "Tanpa Instruksi";
  },

  getJenisTindakLanjutStats() {
    const counts = {};
    const add = (item) => {
      const label = this.normalizeJenisTindakLanjut(this.pickJenisTindakLanjut(item));
      counts[label] = (counts[label] || 0) + 1;
    };

    this.getSuratMasuk().forEach(add);
    this.getKoordinasiMasuk().forEach(add);

    const items = Object.entries(counts)
      .map(([label, total]) => ({ label, total }))
      .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));

    if (items.length > 1) return items.slice(0, 8);

    const stats = this.getStats();
    return [
      { label: "Belum Dikoordinasikan", total: stats.naskahSuratAktif },
      { label: "Koordinasi Internal", total: stats.koordinasiInternal },
      { label: "Koordinasi Lintas Kerja", total: stats.koordinasiLintasKerja },
      { label: "Selesai", total: stats.sudahSelesai },
      { label: "Belum Selesai", total: stats.belumSelesai },
      { label: "Sedang Diproses/Pending", total: stats.pendingProses }
    ].filter((item) => item.total > 0);
  },

  getTindakLanjutStats() {
    const surat = [
      ...this.getSuratMasuk().map((item) => ({ ...item, sourceType: "disposisi" })),
      ...this.getKoordinasiMasuk().map((item) => ({ ...item, sourceType: "koordinasi" }))
    ];
    const stats = {
      totalNaskah: surat.length,
      totalTindakLanjut: surat.length,
      ditugaskan: 0,
      belumDibaca: 0,
      sudahDibaca: 0,
      proses: 0,
      pendingProses: 0,
      belumSelesai: 0,
      selesai: 0,
      dikembalikan: 0
    };

    surat.forEach((item) => {
      const status = item.statusWorkflow || item.status || item.statusTindakLanjut || "Baru";
      const statusKey = this.normalizeLookup(status);
      const read = this.getItemReadState(item, { unknownAsUnread: false });
      const selesai = statusKey.includes("selesai") || this.isFinishedStatus(item.statusTindakLanjut || item.status);
      const proses = this.isProcessStatus(status) || this.isProcessStatus(item.statusTindakLanjut);

      if (this.isAssignedSurat(item) || statusKey.includes("ditugaskan") || statusKey.includes("dikoordinasikan")) stats.ditugaskan += 1;
      if (read === true) stats.sudahDibaca += 1;
      else if (read === false) stats.belumDibaca += 1;
      if (proses) stats.proses += 1;
      if (statusKey.includes("pending")) stats.pendingProses += 1;
      if (statusKey.includes("dikembalikan")) stats.dikembalikan += 1;
      if (selesai) stats.selesai += 1;
      else stats.belumSelesai += 1;
    });

    return stats;
  },

  getSrikandiReadStats(items = [], total = 0, remoteTotals = {}, fallbackItems = []) {
    const targetTotal = Math.max(0, this.toCount(total) || items.length);
    const remoteSudahDibaca = this.toCount(
      remoteTotals.sudahDibaca ??
      remoteTotals.sudah_dibaca ??
      remoteTotals.read ??
      remoteTotals.readCount
    );
    const remoteBelumDibaca = this.toCount(
      remoteTotals.belumDibaca ??
      remoteTotals.belum_dibaca ??
      remoteTotals.unread ??
      remoteTotals.unreadCount
    );

    if (remoteSudahDibaca || remoteBelumDibaca) {
      const sudahDibaca = Math.min(targetTotal, remoteSudahDibaca);
      const belumDibaca = remoteBelumDibaca
        ? Math.min(targetTotal - sudahDibaca, remoteBelumDibaca)
        : Math.max(0, targetTotal - sudahDibaca);
      return {
        sudahDibaca,
        belumDibaca: Math.max(0, belumDibaca)
      };
    }

    const countKnownReadStates = (sourceItems = []) => {
      let sudahDibaca = 0;
      let belumDibaca = 0;
      sourceItems.forEach((item) => {
        const state = this.getItemReadState(item, { unknownAsUnread: false });
        if (state === true) sudahDibaca += 1;
        if (state === false) belumDibaca += 1;
      });
      return {
        sudahDibaca,
        belumDibaca,
        knownTotal: sudahDibaca + belumDibaca
      };
    };

    const primaryStats = countKnownReadStates(items);
    const readStats = primaryStats.knownTotal > 0
      ? primaryStats
      : countKnownReadStates(fallbackItems);
    const sudahDibaca = Math.min(targetTotal, readStats.sudahDibaca);

    return {
      sudahDibaca,
      belumDibaca: Math.min(Math.max(0, targetTotal - sudahDibaca), readStats.belumDibaca)
    };
  },

  getStaffWorkloadSummary() {
    return this.getStaffWorkload().reduce((summary, staff) => ({
      total: summary.total + (staff.total || 0),
      ditugaskan: summary.ditugaskan + (staff.ditugaskan || 0),
      diproses: summary.diproses + (staff.diproses || 0),
      pending: summary.pending + (staff.pending || 0),
      belumSelesai: summary.belumSelesai + (staff.belumSelesai || 0),
      selesai: summary.selesai + (staff.selesai || 0)
    }), {
      total: 0,
      ditugaskan: 0,
      diproses: 0,
      pending: 0,
      belumSelesai: 0,
      selesai: 0
    });
  },

  getLogKoordinasiBreakdown() {
    const breakdown = {
      internal: 0,
      lintas: 0,
      internalRecipients: 0,
      lintasRecipients: 0
    };

    this.getLogKoordinasi().forEach((log) => {
      const type = this.getKoordinasiLogType(log);
      if (type.hasInternal) breakdown.internal += 1;
      if (type.hasLintas) breakdown.lintas += 1;
      breakdown.internalRecipients += type.internalCount;
      breakdown.lintasRecipients += type.lintasCount;
    });

    return breakdown;
  },

  isLeadershipRole(value) {
    const key = this.normalizeLookup(value);
    return key.includes("ketua") ||
      key.includes("kepala") ||
      key.includes("koordinator") ||
      key.includes("subkoordinator") ||
      key.includes("direktur") ||
      key.includes("rektor");
  },

  isGenericStaffRole(value) {
    const key = this.normalizeLookup(value);
    return !key ||
      key === "staff" ||
      key === "staf" ||
      key === "staff bagian umum" ||
      key === "staf bagian umum";
  },

  bestRecipientRole(recipient = {}, staffList = this.getStaffList()) {
    const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
    const name = recipient.nama || recipient.user_nama || "";
    const staff = this.findStaffByName(staffList, name);
    const directRole = clean(recipient.jabatan || recipient.jabatan_nama);
    const staffRole = clean(staff && staff.jabatan);
    const unitRole = clean(recipient.organisasi_nama);

    if (!this.isGenericStaffRole(directRole)) return directRole;
    if (!this.isGenericStaffRole(staffRole)) return staffRole;
    if (unitRole && this.isLeadershipRole(unitRole)) return unitRole;
    return directRole || unitRole || "Staff";
  },

  enrichRecipientRole(recipient = {}, staffList = this.getStaffList()) {
    const staff = this.findStaffByName(staffList, recipient.nama || recipient.user_nama || "");
    return {
      ...recipient,
      jabatan: this.bestRecipientRole(recipient, staffList),
      staffId: staff?.id || recipient.staffId || ""
    };
  },

  isLeadershipRecipient(recipient = {}, staffList = this.getStaffList()) {
    const name = recipient.nama || recipient.user_nama || "";
    const staff = this.findStaffByName(staffList, name);
    const bestRole = this.bestRecipientRole(recipient, staffList);
    const roleText = [
      recipient.jabatan,
      recipient.jabatan_nama,
      recipient.organisasi_nama,
      bestRole,
      staff && staff.jabatan
    ].filter(Boolean).join(" ");

    return this.isLeadershipRole(roleText);
  },

  getKoordinasiLintasRecipients(log = {}) {
    const staffList = this.getStaffList();
    return this.collectLogStaffRecipients(log)
      .map((recipient) => this.enrichRecipientRole(recipient, staffList))
      .filter((recipient) => this.isLeadershipRecipient(recipient, staffList));
  },

  getKoordinasiInternalRecipients(log = {}) {
    const staffList = this.getStaffList();
    return this.collectLogStaffRecipients(log)
      .map((recipient) => this.enrichRecipientRole(recipient, staffList))
      .filter((recipient) => !this.isLeadershipRecipient(recipient, staffList));
  },

  getKoordinasiLogType(log = {}) {
    const staffList = this.getStaffList();
    const recipients = this.collectLogStaffRecipients(log)
      .map((recipient) => this.enrichRecipientRole(recipient, staffList));
    const lintasCount = recipients.filter((recipient) => this.isLeadershipRecipient(recipient, staffList)).length;
    const internalCount = Math.max(0, recipients.length - lintasCount);
    const hasInternal = internalCount > 0;
    const hasLintas = lintasCount > 0;
    const label = hasInternal && hasLintas
      ? "Internal + Lintas Kerja"
      : hasInternal
        ? "Internal Staff"
        : hasLintas
          ? "Lintas Kerja"
          : "Koordinasi";

    return {
      label,
      hasInternal,
      hasLintas,
      internalCount,
      lintasCount
    };
  },

  isInternalKoordinasiLog(log = {}) {
    return this.getKoordinasiLogType(log).hasInternal;
  },

  isLintasKoordinasiLog(log = {}) {
    return this.getKoordinasiLogType(log).hasLintas;
  },

  getKoordinasiLintasKerja() {
    return this.getLogKoordinasi().filter((log) => this.isLintasKoordinasiLog(log));
  },

  getNaskahSuratList() {
    const staffList = this.getStaffList();
    return this.getUniqueSuratItems().filter((item) => (
      item.hasDisposisi || item.hasKoordinasi
    )).map((item) => {
      const sourceLabel = item.hasDisposisi
        ? "Disposisi Masuk"
        : item.hasKoordinasi
          ? "Koordinasi Masuk"
          : "Log Koordinasi";
      const statusFromLog = item.hasLog
        ? this.getLogWorkflowStatus(item)
        : this.isFinishedStatus(item.statusTindakLanjut || item.status)
          ? "Selesai"
          : item.hasKoordinasi
            ? "Koordinasi Masuk"
            : "Baru";
      const assignedTo = item.assignedTo || this.resolveStaffIdByNames(staffList, item.staffNames || []);
      const pengirimParts = this.parseUraianInformasi(item.dariLengkap || "");
      const namaPengirim = item.namaPengirim || pengirimParts[2] || item.dari || "";
      const institusi = item.institusi || item.asalKampus || pengirimParts[3] || "";
      const jabatanPengirim = item.jabatanPengirim || pengirimParts[4] || "";
      const titleContext = {
        no: item.no,
        idRaw: item.id,
        naskahMasukId: item.naskahMasukId,
        nomorSurat: item.nomorSurat,
        nomorNaskah: item.nomorNaskah
      };
      const perihal = this.cleanNaskahText(item.perihal, titleContext) ||
        this.cleanNaskahText(item.hal, titleContext) ||
        this.cleanNaskahText(item.ringkasan, titleContext) ||
        this.cleanNaskahText(item.subject, titleContext) ||
        "";
      const hasDirectProcessStatus = Boolean(item.statusProses || item.status_process || item.processStatus);
      const statusWorkflow = item.hasLog && !hasDirectProcessStatus
        ? statusFromLog
        : item.statusWorkflow || statusFromLog;

      return {
        ...item,
        perihal,
        sourceLabel,
        isHistorical: !item.hasDisposisi,
        canAssign: Boolean(item.hasDisposisi),
        assignedTo,
        assignmentSource: item.assignmentSource || (assignedTo ? "spreadsheet" : ""),
        statusWorkflow,
        statusTindakLanjut: item.statusTindakLanjut || item.status || "",
        statusBaca: item.statusBaca || "",
        instruksi: item.instruksi || item.pesan || item.status || "",
        namaPengirim,
        institusi,
        jabatanPengirim,
        asalSurat: item.asalSurat || [namaPengirim, jabatanPengirim, institusi].filter(Boolean).join(" - "),
        tanggalNaskah: item.tanggalNaskah || item.dateKey || "",
        tanggalDisposisi: item.tanggalDisposisi || item.tanggalKoordinasi || item.dateKey || "",
        tanggalDiterima: item.tanggalDiterima || item.tanggalKoordinasi || "",
        tanggalDilihat: item.tanggalDilihat || "",
        catatan: Array.isArray(item.catatan) ? item.catatan : [],
        riwayat: Array.isArray(item.riwayat) ? item.riwayat : []
      };
    });
  },

  getUniqueSuratItems() {
    const priority = { disposisi: 3, koordinasi: 2, log: 1 };
    const byKey = new Map();

    this.getCombinedSuratItems().forEach((item, index) => {
      const sourceType = item.sourceType || "";
      const strongKey = this.getStrongSuratIdentity(item);
      if (sourceType === "log" && !strongKey) return;
      const key = strongKey || item.suratKey || this.getSuratIdentity(item) || `${sourceType || "data"}:${index}`;
      const incoming = {
        ...item,
        suratKey: key,
        hasDisposisi: sourceType === "disposisi",
        hasKoordinasi: sourceType === "koordinasi",
        hasLog: sourceType === "log",
        sources: [sourceType].filter(Boolean)
      };
      const existing = byKey.get(key);

      if (!existing) {
        byKey.set(key, incoming);
        return;
      }

      const sources = Array.from(new Set([...(existing.sources || []), ...(incoming.sources || [])]));
      const mergedFlags = {
        hasDisposisi: existing.hasDisposisi || incoming.hasDisposisi,
        hasKoordinasi: existing.hasKoordinasi || incoming.hasKoordinasi,
        hasLog: existing.hasLog || incoming.hasLog
      };
      const preferred = (priority[sourceType] || 0) > (priority[existing.sourceType] || 0)
        ? incoming
        : existing;
      const staffNames = Array.from(new Set([
        ...(existing.staffNames || []),
        ...(incoming.staffNames || [])
      ].filter(Boolean)));
      const recipientDetails = [
        ...(existing.recipientDetails || []),
        ...(incoming.recipientDetails || [])
      ];
      const logStatus = incoming.hasLog
        ? incoming.status || incoming.kepadaStatus || incoming.logStatus || ""
        : existing.hasLog
          ? existing.status || existing.kepadaStatus || existing.logStatus || ""
          : existing.logStatus || incoming.logStatus || "";
      const statusBaca = [preferred.statusBaca, existing.statusBaca, incoming.statusBaca]
        .find((value) => this.getReadState(value) === true) ||
        [preferred.statusBaca, existing.statusBaca, incoming.statusBaca]
          .find((value) => String(value || "").trim()) ||
        "";

      byKey.set(key, {
        ...preferred,
        ...mergedFlags,
        sources,
        staffNames: staffNames.length ? staffNames : preferred.staffNames,
        recipientDetails: recipientDetails.length ? recipientDetails : preferred.recipientDetails,
        statusBaca,
        logStatus,
        kepadaStatus: preferred.kepadaStatus || existing.kepadaStatus || incoming.kepadaStatus || "",
        statusProses: preferred.statusProses || existing.statusProses || incoming.statusProses || "",
        status_process: preferred.status_process || existing.status_process || incoming.status_process || "",
        updatedAt: preferred.updatedAt || existing.updatedAt || incoming.updatedAt || "",
        tanggalDilihat: preferred.tanggalDilihat || existing.tanggalDilihat || incoming.tanggalDilihat || ""
      });
    });

    return Array.from(byKey.values());
  },

  getStats() {
    const surat = this.getSuratMasuk();
    const logKoordinasi = this.getLogKoordinasi();
    const koordinasiMasuk = this.getKoordinasiMasuk();
    const uniqueSurat = this.getUniqueSuratItems();
    const tindakLanjut = this.getTindakLanjutStats();
    const logBreakdown = this.getLogKoordinasiBreakdown();
    const totalDisposisi = surat.length;
    const totalKoordinasiMasuk = koordinasiMasuk.length;
    const remoteTotals = this.getSrikandiRemoteTotals();
    const remoteDisposisi = this.toCount(remoteTotals.disposisi);
    const remoteKoordinasi = this.toCount(remoteTotals.koordinasi || remoteTotals.koordinasiMasuk);
    const srikandiDisposisi = remoteDisposisi || totalDisposisi;
    const srikandiKoordinasi = remoteKoordinasi || totalKoordinasiMasuk;
    const srikandiLogKoordinasi = logKoordinasi.length;
    const logCompletion = this.getLogCompletionStats(logKoordinasi);
    const koordinasiMasukOnly = uniqueSurat.filter((item) => (
      item.hasKoordinasi && !item.hasDisposisi && !item.hasLog
    )).length;
    const totalSurat = uniqueSurat.length;
    const totalDataSrikandi = srikandiDisposisi + srikandiKoordinasi;
    const naskahAktif = Math.max(0, totalDataSrikandi - srikandiLogKoordinasi);
    const totalNaskahSurat = Math.max(srikandiDisposisi, totalDataSrikandi - srikandiKoordinasi);
    const bacaStats = this.getSrikandiReadStats([...surat, ...koordinasiMasuk], totalDataSrikandi, remoteTotals, logKoordinasi);
    const logPending = logCompletion.pending + logCompletion.proses;
    const pendingProsesDashboard = Math.min(
      totalDataSrikandi,
      Math.max(tindakLanjut.pendingProses || 0, tindakLanjut.proses || 0, logPending)
    );
    const sudahDikoordinasikanDashboard = Math.min(totalDataSrikandi, srikandiLogKoordinasi);
    const selesaiDashboard = Math.max(0, Math.min(totalDataSrikandi, logCompletion.selesai));
    const belumSelesaiDashboard = Math.max(0, totalDataSrikandi - selesaiDashboard);
    const logSuratTeridentifikasi = new Set(
      logKoordinasi.map((item) => this.getStrongSuratIdentity({
        ...item,
        sourceType: "log",
        dateKey: this.getSourceDateKey(item, "log")
      })).filter(Boolean)
    ).size;
    const logTanpaIdentitas = Math.max(0, logKoordinasi.length - logSuratTeridentifikasi);
    const baru = surat.filter((s) => s.statusWorkflow === "Baru").length;
    const dikembalikan = tindakLanjut.dikembalikan;
    const disposisiMasukHistoris = Math.max(0, totalSurat - koordinasiMasukOnly);
    return {
      total: totalSurat,
      totalSurat: totalDataSrikandi || totalSurat,
      totalSuratUnik: totalSurat,
      totalSuratTersedia: totalSurat,
      totalDataSrikandi,
      naskahSurat: totalNaskahSurat,
      naskahSuratTersedia: totalSurat,
      naskahSuratAktif: naskahAktif,
      disposisiMasuk: srikandiDisposisi,
      disposisiMasukAktif: totalDisposisi,
      disposisiMasukHistoris,
      suratMasuk: totalDisposisi,
      logKoordinasi: srikandiLogKoordinasi,
      logKoordinasiAktif: logKoordinasi.length,
      logSelesai: logCompletion.selesai,
      logBelumSelesai: logCompletion.belumSelesai,
      logPending: logCompletion.pending,
      logDiproses: logCompletion.proses,
      koordinasiInternal: logBreakdown.internal,
      koordinasiInternalPenerima: logBreakdown.internalRecipients,
      koordinasiLintasBagian: logBreakdown.lintas,
      koordinasiLintasPenerima: logBreakdown.lintasRecipients,
      logSuratTeridentifikasi,
      logTanpaIdentitas,
      koordinasiMasuk: srikandiKoordinasi,
      koordinasiMasukAktif: totalKoordinasiMasuk,
      koordinasiMasukHistoris: koordinasiMasukOnly || totalKoordinasiMasuk,
      koordinasiLintasKerja: logBreakdown.lintas,
      koordinasiMasukOnly,
      semuaData: totalDataSrikandi,
      semuaAktivitas: totalDisposisi + totalKoordinasiMasuk + logKoordinasi.length,
      totalTindakLanjut: totalDataSrikandi || tindakLanjut.totalTindakLanjut || tindakLanjut.totalNaskah,
      sudahDikoordinasikan: sudahDikoordinasikanDashboard,
      belumDikoordinasikan: naskahAktif,
      belumDibaca: bacaStats.belumDibaca,
      sudahDibaca: bacaStats.sudahDibaca,
      belumSelesai: belumSelesaiDashboard,
      sudahSelesai: selesaiDashboard,
      pendingProses: pendingProsesDashboard,
      statusBelumDikoordinasikan: naskahAktif,
      statusSudahDikoordinasikan: sudahDikoordinasikanDashboard,
      statusKoordinasiMasuk: koordinasiMasukOnly,
      baru,
      ditugaskan: naskahAktif,
      diproses: pendingProsesDashboard,
      selesai: selesaiDashboard,
      dikembalikan
    };
  },

  getCombinedSuratItems() {
    const disposisi = this.getSuratMasuk().map((item) => ({
      ...item,
      sourceType: "disposisi",
      sourceLabel: "Naskah Surat",
      dateKey: this.getSourceDateKey(item, "disposisi")
    }));
    const koordinasi = this.getKoordinasiMasuk().map((item) => ({
      ...item,
      sourceType: "koordinasi",
      sourceLabel: "Koordinasi Masuk",
      dateKey: this.getSourceDateKey(item, "koordinasi")
    }));
    const logs = this.getLogKoordinasi().map((item) => ({
      ...item,
      sourceType: "log",
      sourceLabel: "Log Koordinasi",
      dateKey: this.getSourceDateKey(item, "log")
    }));

    return [...disposisi, ...koordinasi, ...logs].map((item) => ({
      ...item,
      suratKey: this.getSuratIdentity(item)
    }));
  },

  parseStatDate(value) {
    const raw = String(value || "").trim();
    if (!raw) return null;
    const parsed = new Date(raw.length <= 10 ? `${raw}T00:00:00` : raw);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    const normalized = this.normalizeDate(raw) || this.parseTanggalDisposisi(raw);
    if (!normalized) return null;
    const fallback = new Date(`${normalized}T00:00:00`);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  },

  formatDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  },

  formatMonthKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  },

  getWeekKey(date) {
    const utcDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = utcDate.getUTCDay() || 7;
    utcDate.setUTCDate(utcDate.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);
    return `${utcDate.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  },

  addDays(key, amount) {
    const date = this.parseStatDate(key);
    if (!date) return "";
    date.setDate(date.getDate() + amount);
    return this.formatDateKey(date);
  },

  dayRange(startDate, endDate) {
    if (!startDate || !endDate || startDate > endDate) return [];
    const keys = [];
    let current = startDate;
    while (current && current <= endDate && keys.length < 90) {
      keys.push(current);
      current = this.addDays(current, 1);
    }
    return keys;
  },

  weekStartDate(key) {
    const match = String(key || "").match(/^(\d{4})-W(\d{2})$/);
    if (!match) return null;
    const year = Number(match[1]);
    const week = Number(match[2]);
    if (!year || !week) return null;
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const day = jan4.getUTCDay() || 7;
    jan4.setUTCDate(jan4.getUTCDate() - day + 1 + ((week - 1) * 7));
    return new Date(jan4.getUTCFullYear(), jan4.getUTCMonth(), jan4.getUTCDate());
  },

  addWeeks(key, amount) {
    const date = this.weekStartDate(key);
    if (!date) return "";
    date.setDate(date.getDate() + (amount * 7));
    return this.getWeekKey(date);
  },

  weekRange(startWeek, endWeek) {
    if (!startWeek || !endWeek || startWeek > endWeek) return [];
    const keys = [];
    let current = startWeek;
    while (current && current <= endWeek && keys.length < 104) {
      keys.push(current);
      current = this.addWeeks(current, 1);
    }
    return keys;
  },

  addMonths(key, amount) {
    const [year, month] = String(key || "").split("-").map(Number);
    if (!year || !month) return "";
    const date = new Date(year, month - 1 + amount, 1);
    return this.formatMonthKey(date);
  },

  monthRange(startMonth, endMonth) {
    if (!startMonth || !endMonth || startMonth > endMonth) return [];
    const keys = [];
    let current = startMonth;
    while (current && current <= endMonth && keys.length < 36) {
      keys.push(current);
      current = this.addMonths(current, 1);
    }
    return keys;
  },

  getTimelineStats(mode = "monthly", options = {}) {
    const selectedMode = ["daily", "weekly", "monthly"].includes(mode) ? mode : "monthly";
    const items = this.getCombinedSuratItems()
      .map((item) => ({ item, date: this.parseStatDate(item.dateKey) }))
      .filter((entry) => entry.date);
    const buckets = new Map();
    const ensureBucket = (key) => {
      if (!buckets.has(key)) {
        buckets.set(key, { key, total: 0, disposisi: 0, koordinasi: 0, log: 0, selesai: 0 });
      }
      return buckets.get(key);
    };

    items.forEach(({ item, date }) => {
      const key = selectedMode === "daily"
        ? this.formatDateKey(date)
        : selectedMode === "weekly"
          ? this.getWeekKey(date)
          : this.formatMonthKey(date);
      if (selectedMode === "daily") {
        if (options.startDate && key < options.startDate) return;
        if (options.endDate && key > options.endDate) return;
      }
      if (selectedMode === "weekly") {
        if (options.startWeek && key < options.startWeek) return;
        if (options.endWeek && key > options.endWeek) return;
      }
      if (selectedMode === "monthly") {
        if (options.startMonth && key < options.startMonth) return;
        if (options.endMonth && key > options.endMonth) return;
      }
      const bucket = ensureBucket(key);
      bucket.total += 1;
      if (item.sourceType === "log") bucket.log += 1;
      else if (item.sourceType === "koordinasi") bucket.koordinasi += 1;
      else bucket.disposisi += 1;
      if (item.statusWorkflow === "Selesai" || String(item.statusTindakLanjut || "").toUpperCase() === "SUDAH") {
        bucket.selesai += 1;
      }
    });

    if (selectedMode === "daily" && options.startDate && options.endDate) {
      this.dayRange(options.startDate, options.endDate).forEach(ensureBucket);
    }
    if (selectedMode === "weekly" && options.startWeek && options.endWeek) {
      this.weekRange(options.startWeek, options.endWeek).forEach(ensureBucket);
    }
    if (selectedMode === "monthly" && options.startMonth && options.endMonth) {
      this.monthRange(options.startMonth, options.endMonth).forEach(ensureBucket);
    }

    const sorted = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
    const hasDailyRange = Boolean(options.startDate || options.endDate);
    const hasWeeklyRange = Boolean(options.startWeek || options.endWeek);
    const hasMonthlyRange = Boolean(options.startMonth || options.endMonth);
    if (selectedMode === "daily") return hasDailyRange ? sorted.slice(-90) : sorted.slice(-14);
    if (selectedMode === "weekly") return hasWeeklyRange ? sorted.slice(-104) : sorted.slice(-10);
    return hasMonthlyRange ? sorted.slice(-36) : sorted.slice(-12);
  },

  getStatusComposition() {
    return this.getTindakLanjutComposition();
  },

  getTindakLanjutComposition() {
    const stats = this.getStats();
    const items = [
      { label: "Selesai", value: stats.sudahSelesai },
      { label: "Sedang Diproses/Pending", value: stats.pendingProses },
      { label: "Belum Dikoordinasikan", value: stats.naskahSuratAktif }
    ];
    return items.filter((item) => item.value > 0);
  },

  getStaffWorkload() {
    const surat = this.getSuratMasuk();
    const logs = this.getLogKoordinasi();
    const staffList = this.getStaffList();
    return staffList
      .map((staff) => {
        const assigned = surat.filter((s) => s.assignedTo === staff.id && s.assignmentSource !== "spreadsheet");
        const coordinated = logs.filter((log) => this.resolveStaffIdByNames([staff], log.staffNames || []) === staff.id);
        const logStatusKey = (log) => this.normalizeLookup(log.status);
        const selesaiLogs = coordinated.filter((log) => {
          const status = logStatusKey(log);
          return status.includes("selesai") && !status.includes("belum");
        });
        const pendingLogs = coordinated.filter((log) => {
          const status = logStatusKey(log);
          return status.includes("pending");
        });
        const prosesLogs = coordinated.filter((log) => {
          const status = logStatusKey(log);
          if (status.includes("selesai") || status.includes("pending")) return false;
          return status.includes("proses") || status.includes("diproses") || status.includes("wa") || status.includes("whatsapp");
        });
        const ditugaskanLogs = coordinated.length - selesaiLogs.length - prosesLogs.length - pendingLogs.length;
        const manualSelesai = assigned.filter((s) => s.statusWorkflow === "Selesai").length;
        const manualPending = assigned.filter((s) => this.normalizeLookup(s.statusWorkflow).includes("pending")).length;
        const manualProses = assigned.filter((s) => {
          const status = this.normalizeLookup(s.statusWorkflow);
          if (status.includes("selesai") || status.includes("pending")) return false;
          return status.includes("proses") || status.includes("diproses") || status.includes("wa") || status.includes("whatsapp");
        }).length;
        const total = assigned.length + coordinated.length;
        const selesai = manualSelesai + selesaiLogs.length;
        const diproses = manualProses + prosesLogs.length;
        return {
          ...staff,
          total,
          diproses,
          pending: manualPending + pendingLogs.length,
          ditugaskan: assigned.filter((s) => s.statusWorkflow === "Ditugaskan").length + Math.max(0, ditugaskanLogs),
          selesai,
          belumSelesai: Math.max(0, total - selesai)
        };
      })
      .sort((a, b) => b.total - a.total);
  },

  getMonthlyStats() {
    return this.getTimelineStats("monthly").map((item) => [item.key, item]);
  }
};
