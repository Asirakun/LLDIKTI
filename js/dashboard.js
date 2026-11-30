/**
 * SIMAS - Dashboard Module
 */
const Dashboard = {
  currentPage: 1,
  perPage: 15,
  logPerPage: 50,
  currentFilter: "all",
  currentStaffFilter: "all",
  searchQuery: "",
  logSearchQuery: "",
  logStaffFilter: "all",
  logStatusFilter: "all",
  logTypeFilter: "all",
  statsMode: "monthly",
  statsStartDate: "",
  statsEndDate: "",
  statsStartWeek: "",
  statsEndWeek: "",
  statsStartMonth: "",
  statsEndMonth: "",
  koordinasiSearchQuery: "",
  cariSuratQuery: "",
  staffTaskFilter: "todo",
  syncProgressTimers: [],
  currentView: "dashboard",
  session: null,
  syncInProgress: false,
  savingSrikandiToken: false,

  async init() {
    const session = await this.readSession();
    if (!session) {
      window.location.href = "index.html";
      return;
    }

    this.session = session;
    this.setupHeaderScroll();
    this.setupAdminActions();
    this.setLoading("Memuat data surat...");
    const renderedCache = this.renderCachedDashboard();
    if (renderedCache && typeof DataLoader !== "undefined" && DataLoader.isAppsScriptEnabled()) {
      DataLoader.sourceMeta = {
        ...DataLoader.getSourceMeta(),
        error: "Memuat pembaruan dari Apps Script"
      };
      this.updateSourceStatus();
    }

    if (this.session?.localFallback) {
      if (!renderedCache) {
        this.setErrorState(
          "Data lokal belum tersedia",
          "Apps Script belum bisa dihubungi dan cache browser belum tersedia. Buka ulang dari server lokal atau pastikan data/data.json ada."
        );
        return;
      }
      DataLoader.sourceMeta = {
        ...DataLoader.getSourceMeta(),
        source: "Data lokal/cache",
        loadedAt: DataLoader.getSourceMeta().loadedAt || new Date().toISOString(),
        error: "Mode lokal: Apps Script belum tersambung"
      };
      this.updateSourceStatus();
      return;
    }

    try {
      await DataLoader.loadData();
      this.renderLoadedDashboard();
    } catch (error) {
      console.error(error);
      if (this.isAuthError(error)) {
        this.clearSession();
        window.location.href = "index.html";
        return;
      }
      const fallbackRendered = renderedCache || this.renderCachedDashboard();
      if (fallbackRendered) {
        DataLoader.sourceMeta = {
          ...DataLoader.getSourceMeta(),
          error: "Data terbaru belum bisa dimuat"
        };
        this.updateSourceStatus();
        return;
      }
      this.setErrorState(
        "Data belum bisa dimuat",
        error.message || "Pastikan Apps Script sudah dideploy ulang dan sesi login masih valid."
      );
    }
  },

  renderCachedDashboard() {
    try {
      const cached = DataLoader.readStoredData();
      if (!cached) return false;
      DataLoader.data = DataLoader.normalizeDataset(cached);
      DataLoader.sourceMeta = DataLoader.readJson(DataLoader.SOURCE_META_KEY) || {
        source: "Cache browser", loadedAt: "", error: "Memuat pembaruan"
      };
      this.renderLoadedDashboard();
      return true;
    } catch (error) {
      console.warn("Cached dashboard could not be displayed:", error);
      return false;
    }
  },

  renderLoadedDashboard() {
    this.renderSidebar();
    this.updateSourceStatus();
    this.navigate(this.currentView || "dashboard", { preserveFilters: true });
  },

  async readSession() {
    try {
      const session = JSON.parse(localStorage.getItem("simas_session") || "null");
      if (!session) return null;
      if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) return null;
      if (this.canUseSrikandiSync() && !session.localFallback) {
        if (!session.sessionToken) return null;
        if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) return null;
      }
      return session;
    } catch (error) {
      return null;
    }
  },

  isAuthError(error = {}) {
    const status = Number(error.status || error.payload?.status || 0);
    return status === 401 || status === 403;
  },

  clearSession() {
    localStorage.removeItem("simas_session");
    localStorage.removeItem("simas_data");
    localStorage.removeItem("simas_workflow_overrides");
    localStorage.removeItem("simas_source_meta");
  },

  setupHeaderScroll() {
    const header = document.querySelector(".content-header");
    if (!header) return;

    const sync = () => {
      header.classList.toggle("is-scrolled", window.scrollY > 8);
    };

    sync();
    window.addEventListener("scroll", sync, { passive: true });
  },

  setupAdminActions() {
    const syncButton = document.getElementById("syncSrikandiBtn");
    const canUseSrikandi = this.session?.role === "admin" && this.canUseSrikandiSync();
    if (syncButton) {
      syncButton.style.display = canUseSrikandi ? "" : "none";
    }
  },

  canUseSrikandiSync() {
    return typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled() && !this.session?.localFallback;
  },

  icon(name, className = "icon") {
    return Icons.get(name, className);
  },

  escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  },

  escapeAttr(value) {
    return this.escapeHtml(value).replace(/`/g, "&#096;");
  },

  formatMultiline(value) {
    const text = this.escapeHtml(value || "-");
    return text.replace(/\n/g, "<br>");
  },

  formatDate(value) {
    if (!value) return "-";
    const raw = String(value).trim();
    const normalized = typeof DataLoader !== "undefined"
      ? DataLoader.normalizeDate(raw) || DataLoader.parseTanggalDisposisi(raw)
      : "";
    const parsed = normalized
      ? new Date(`${normalized}T00:00:00`)
      : new Date(raw.length <= 10 ? `${raw}T00:00:00` : raw);
    if (Number.isNaN(parsed.getTime())) return this.escapeHtml(raw);
    return parsed.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
  },

  formatDateTime(value) {
    if (!value) return "-";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return this.escapeHtml(value);
    return parsed.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  },

  formatActivityDate(value) {
    const raw = String(value || "");
    return raw.includes("T") || raw.includes(":") ? this.formatDateTime(raw) : this.formatDate(raw);
  },

  initials(name) {
    return String(name || "U")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();
  },

  firstName(name) {
    return String(name || "-").split(/\s+/)[0];
  },

  statusClass(status) {
    return String(status || "Baru").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  },

  displayStatusLabel(status) {
    const raw = String(status || "Baru").trim();
    const key = DataLoader.normalizeLookup(raw);
    const configured = DataLoader.getProcessStatuses().find((item) => (
      DataLoader.normalizeLookup(item.value) === key ||
      DataLoader.normalizeLookup(item.label) === key
    ));
    if (configured) return configured.label;
    if (key === "belum dikoordinasikan" || key === "belum ada staff") return "Belum Dikoordinasikan";
    if (key === "dikoordinasikan" || key === "koordinasi" || key === "belum dikerjakan") return "Belum Dikerjakan";
    if (key === "ditugaskan") return "Tugas Baru";
    if (key === "proses" || key === "diproses") return "Sedang Diproses";
    if (key === "proses pending") return "Sedang Diproses/Pending";
    return raw;
  },

  badge(status) {
    const label = this.displayStatusLabel(status || "Baru");
    return `<span class="badge badge-${this.statusClass(label)}">${this.escapeHtml(label)}</span>`;
  },

  workflowBadge(surat = {}) {
    const label = surat.assignmentSource === "spreadsheet" && surat.statusWorkflow === "Ditugaskan"
      ? "Belum Dikerjakan"
      : surat.statusWorkflow || "Baru";
    return this.badge(label);
  },

  readStatusInfo(surat = {}) {
    if (typeof DataLoader !== "undefined" && typeof DataLoader.getItemReadState === "function") {
      const readState = DataLoader.getItemReadState(surat, { unknownAsUnread: false });
      if (readState === true) return { label: "Sudah Dibaca", className: "sudah-dibaca" };
      if (readState === false) return { label: "Belum Dibaca", className: "belum-dibaca" };
      return { label: "Tidak Ada Data", className: "empty" };
    }

    const raw = String(surat.statusBaca || "").trim();
    const seenAt = String(surat.tanggalDilihat || "").trim();
    const normalized = raw.toLowerCase();
    const compact = normalized.replace(/[_-]+/g, " ");
    const hasSeenTime = Boolean(seenAt && seenAt !== "-");

    if (["0", "false"].includes(normalized) || compact.includes("belum") || compact.includes("unread") || compact.includes("tidak")) {
      return { label: "Belum Dibaca", className: "belum-dibaca" };
    }
    if (["1", "true"].includes(normalized) || compact.includes("sudah") || compact.includes("dibaca") || compact.includes("terbaca") || compact.includes("read") || hasSeenTime) {
      return { label: "Sudah Dibaca", className: "sudah-dibaca" };
    }
    return { label: "Tidak Ada Data", className: "empty" };
  },

  readBadge(surat = {}) {
    const info = this.readStatusInfo(surat);
    return `<span class="badge badge-${info.className}">${this.escapeHtml(info.label)}</span>`;
  },

  readStatusCell(surat = {}) {
    return `
      <div class="read-state">
        ${this.readBadge(surat)}
        ${surat.tanggalDilihat ? `<span class="read-time">Dilihat ${this.formatDateTime(surat.tanggalDilihat)}</span>` : ""}
      </div>`;
  },

  suratTypeLabel(surat = {}) {
    if (surat.sourceLabel) return surat.sourceLabel;
    if (surat.hasDisposisi) return "Disposisi Masuk";
    if (surat.hasKoordinasi) return "Koordinasi Masuk";
    if (surat.hasLog) return "Log Koordinasi";
    return "Naskah Surat";
  },

  suratOriginLine(surat = {}) {
    const origin = this.suratOriginParts(surat);
    return [
      origin.nama,
      origin.jabatan,
      origin.instansi
    ].filter(Boolean).join(" - ") ||
      this.cleanDisplayValue(surat.asalSurat) ||
      this.cleanDisplayValue(surat.asalKampus) ||
      this.cleanDisplayValue(surat.institusi) ||
      "-";
  },

  suratProcessStatus(surat = {}) {
    const directProcess = this.cleanDisplayValue(
      surat.statusProses ||
      surat.status_process ||
      surat.processStatus ||
      ""
    );
    const hasStaff = this.suratHasStaff(surat);
    if (!directProcess && !hasStaff) {
      const workflowStatus = surat.statusWorkflow || surat.statusTindakLanjut || surat.status || "";
      return DataLoader.isFinishedStatus(workflowStatus) ? "Selesai" : "Belum Dikoordinasikan";
    }

    return this.staffProcessStatus(
      directProcess ||
      surat.statusWorkflow ||
      surat.statusTindakLanjut ||
      surat.status ||
      "Belum Dikerjakan",
      surat
    );
  },

  suratProcessSource(surat = {}) {
    const directProcess = this.cleanDisplayValue(
      surat.statusProses ||
      surat.status_process ||
      surat.processStatus ||
      ""
    );
    if (directProcess) return "WhatsApp";

    return this.staffProcessSource(
      surat.statusWorkflow ||
      surat.statusTindakLanjut ||
      surat.status ||
      "",
      surat
    );
  },

  renderSuratNaskahCell(surat = {}) {
    return `
      <div class="log-naskah-cell surat-naskah-cell">
        <strong>${this.escapeHtml(this.suratTitle(surat))}</strong>
        <span>Asal: ${this.escapeHtml(this.suratOriginLine(surat))}</span>
        <span>Nomor Naskah: ${this.escapeHtml(this.suratNumber(surat))}</span>
      </div>`;
  },

  renderProcessStatusCell(surat = {}) {
    const source = this.suratProcessSource(surat);
    return `
      <div class="process-status-cell">
        ${this.badge(this.suratProcessStatus(surat))}
        <span>${this.escapeHtml(source === "WhatsApp" ? "Sumber: WhatsApp" : "Sumber: sistem")}</span>
      </div>`;
  },

  getBelumDikerjakanProcessCount(items = []) {
    const data = Array.isArray(items) && items.length ? items : DataLoader.getNaskahSuratList();
    return data.filter((item) => (
      this.suratHasStaff(item) &&
      DataLoader.normalizeLookup(this.displayStatusLabel(this.suratProcessStatus(item))) === "belum dikerjakan"
    )).length;
  },

  suratHasStaff(surat = {}) {
    return Boolean(
      surat.assignedTo ||
      (Array.isArray(surat.staffNames) && surat.staffNames.filter(Boolean).length) ||
      (Array.isArray(surat.recipientDetails) && surat.recipientDetails.filter((item) => item?.nama || item?.name).length)
    );
  },

  formatStatusMoment(value, includeTime = false) {
    const raw = String(value || "").trim();
    if (!raw || raw === "-") return "";

    const direct = new Date(raw);
    const parsed = Number.isNaN(direct.getTime()) ? this.parseTimeValue(raw) : direct;
    if (parsed && !Number.isNaN(parsed.getTime())) {
      const options = includeTime
        ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
        : { day: "2-digit", month: "short", year: "numeric" };
      return parsed.toLocaleString("id-ID", options);
    }

    return raw;
  },

  getKoordinasiLintasStatusRecipients(item = {}) {
    const lintasRecipients = DataLoader.getKoordinasiLintasRecipients(item);
    const lintasKeys = new Set(lintasRecipients.map((recipient) => DataLoader.normalizeLookup(recipient.nama)).filter(Boolean));
    const statusRecipients = DataLoader.getLogRecipientStatuses(item);
    const filtered = lintasKeys.size
      ? statusRecipients.filter((recipient) => lintasKeys.has(DataLoader.normalizeLookup(recipient.nama)))
      : statusRecipients;
    return filtered.length ? filtered : statusRecipients;
  },

  latestStatusMoment(values = []) {
    const valid = values.map((value) => String(value || "").trim()).filter(Boolean);
    if (!valid.length) return "";
    return valid
      .slice()
      .sort((a, b) => {
        const aTime = this.parseTimeValue(a)?.getTime() || 0;
        const bTime = this.parseTimeValue(b)?.getTime() || 0;
        return bTime - aTime;
      })[0];
  },

  getKoordinasiLintasStatusInfo(item = {}) {
    const recipients = this.getKoordinasiLintasStatusRecipients(item);
    const recipientReadStates = recipients
      .map((recipient) => (
        recipient.tanggalDibaca
          ? true
          : DataLoader.getReadState(recipient.isRead)
      ))
      .filter((state) => state !== null);
    const readState = recipientReadStates.some(Boolean)
      ? true
      : recipientReadStates.length
        ? false
        : DataLoader.getItemReadState(item);
    const readAt = item.tanggalDilihatRaw || item.tanggalDilihat || this.latestStatusMoment(recipients.map((recipient) => recipient.tanggalDibaca));
    const isRecipientFinished = (recipient = {}) => (
      DataLoader.isFinishedStatus(recipient.status) ||
      Boolean(String(recipient.tanggalSelesai || "").trim())
    );
    const finished = recipients.length
      ? recipients.every(isRecipientFinished)
      : DataLoader.isFinishedStatus(item.status || item.statusTindakLanjut);
    const finishAt = this.latestStatusMoment(recipients.map((recipient) => (
      recipient.tanggalSelesai || (isRecipientFinished(recipient) ? recipient.updatedAt : "")
    ))) || item.tanggalSelesai || item.tanggal_selesai || "";
    const readAtText = this.formatStatusMoment(readAt, false);
    const finishAtText = this.formatStatusMoment(finishAt, true);

    return {
      read: {
        tone: readState ? "success" : "danger",
        label: readState
          ? `Sudah Dibaca${readAtText ? ` pada ${readAtText}` : ""}`
          : "Belum Dibaca"
      },
      finish: {
        tone: finished ? "success" : "danger",
        label: finished
          ? `Sudah Selesai${finishAtText ? ` pada ${finishAtText}` : ""}`
          : "Belum Selesai"
      }
    };
  },

  renderKoordinasiLintasStatus(item = {}) {
    const status = this.getKoordinasiLintasStatusInfo(item);
    return `
      <div class="koordinasi-status-stack">
        <span class="koordinasi-status-pill is-${status.read.tone}">${this.escapeHtml(status.read.label)}</span>
        <span class="koordinasi-status-pill is-${status.finish.tone}">${this.escapeHtml(status.finish.label)}</span>
      </div>`;
  },

  getLogRecipientStatusItems(log = {}) {
    if (typeof DataLoader !== "undefined" && typeof DataLoader.getLogRecipientStatuses === "function") {
      return DataLoader.getLogRecipientStatuses(log);
    }
    return (log.staffNames || []).map((nama) => ({ nama, status: log.status || "Koordinasi" }));
  },

  getLogStatusLabels(log = {}) {
    if (typeof DataLoader !== "undefined" && typeof DataLoader.getLogStatusLabels === "function") {
      return DataLoader.getLogStatusLabels(log);
    }
    return [log.status || "Koordinasi"].filter(Boolean);
  },

  logRecipientStatusText(log = {}) {
    const recipients = this.getLogRecipientStatusItems(log);
    if (!recipients.length) return log.status || "Koordinasi";
    return recipients
      .map((item) => `${item.nama || "-"} ${this.displayStatusLabel(item.status || "Koordinasi").toLowerCase()}`)
      .join(", ");
  },

  logRecipientStatusHtml(log = {}) {
    const recipients = this.getLogRecipientStatusItems(log);
    if (!recipients.length) return this.badge(log.status || "Koordinasi");

    return `
      <div class="recipient-status-summary" title="${this.escapeAttr(this.logRecipientStatusText(log))}">
        ${recipients.map((item) => `
          <span class="recipient-status-chip">
            <strong>${this.escapeHtml(this.firstName(item.nama || "-"))}</strong>
            <span>${this.escapeHtml(this.displayStatusLabel(item.status || "Koordinasi").toLowerCase())}</span>
          </span>
        `).join("")}
      </div>`;
  },

  suratMatchesFilter(surat = {}, filter = "all") {
    if (!filter || filter === "all") return true;
    if (filter === "Belum Dibaca") return this.readStatusInfo(surat).label === "Belum Dibaca";
    if (filter === "Sudah Dibaca") return this.readStatusInfo(surat).label === "Sudah Dibaca";
    const filterKey = DataLoader.normalizeLookup(filter);
    const workflowKey = DataLoader.normalizeLookup(this.displayStatusLabel(surat.statusWorkflow || ""));
    const processKey = DataLoader.normalizeLookup(this.suratProcessStatus(surat));
    if (filterKey === "belum selesai") return processKey.includes("belum selesai") || workflowKey !== "selesai";
    if (filterKey === "proses") return processKey.includes("proses") || processKey.includes("pending") || processKey.includes("wa");
    return workflowKey === filterKey || processKey === filterKey;
  },

  setLoading(message) {
    const body = document.getElementById("contentBody");
    if (!body) return;
    body.innerHTML = `
      <div class="loading-state">
        ${this.icon("refresh", "icon spin")}
        <p>${this.escapeHtml(message)}</p>
      </div>`;
  },

  setErrorState(title, message) {
    const body = document.getElementById("contentBody");
    if (!body) return;
    body.innerHTML = `
      <div class="loading-state error-state">
        ${this.icon("x")}
        <h3>${this.escapeHtml(title)}</h3>
        <p>${this.escapeHtml(message)}</p>
        <div class="row-actions">
          <button class="btn btn-sm btn-outline" onclick="Dashboard.logout()">
            ${this.icon("logOut")}
            <span>Masuk ulang</span>
          </button>
          <button class="btn btn-sm btn-primary" onclick="location.reload()">
            ${this.icon("refresh")}
            <span>Coba lagi</span>
          </button>
        </div>
      </div>`;
  },

  ensureToastContainer() {
    let container = document.getElementById("toastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "toastContainer";
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      container.setAttribute("aria-atomic", "true");
      document.body.appendChild(container);
    }
    return container;
  },

  notify(type, title, message, options = {}) {
    const container = this.ensureToastContainer();
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const iconMap = {
      success: "checkCircle",
      warning: "hourglass",
      error: "x",
      info: "database"
    };
    const toast = document.createElement("div");
    const tone = ["success", "warning", "error", "info"].includes(type) ? type : "info";
    toast.id = id;
    toast.className = `toast toast-${tone}`;
    toast.innerHTML = `
      <div class="toast-icon">${this.icon(iconMap[tone] || "database")}</div>
      <div>
        <div class="toast-title">${this.escapeHtml(title)}</div>
        <div class="toast-message">${this.escapeHtml(message)}</div>
      </div>
      <button class="toast-close" onclick="Dashboard.closeToast('${id}')" aria-label="Tutup notifikasi">
        ${this.icon("x")}
      </button>`;
    container.appendChild(toast);

    const duration = options.duration ?? 5200;
    if (duration > 0) {
      window.setTimeout(() => this.closeToast(id), duration);
    }
    return id;
  },

  closeToast(id) {
    const toast = document.getElementById(id);
    if (!toast) return;
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-6px)";
    window.setTimeout(() => toast.remove(), 160);
  },

  getSidebarSuratBadgeCount() {
    const session = this.session || {};
    if (session.role === "admin") {
      return DataLoader.getStats().naskahSuratAktif || 0;
    }

    return this.getStaffTaskSummary(this.getSessionStaffTasks()).belumSelesai || 0;
  },

  renderSidebar() {
    const session = this.session;
    const isAdmin = session.role === "admin";
    const badge = this.getSidebarSuratBadgeCount();
    const staffSummary = isAdmin ? null : this.getStaffTaskSummary(this.getSessionStaffTasks());

    document.getElementById("sidebarUser").innerHTML = `
      <div class="user-avatar">${this.escapeHtml(this.initials(session.nama))}</div>
      <div class="user-details">
        <div class="name">${this.escapeHtml(session.nama)}</div>
        <div class="role">${this.escapeHtml(isAdmin ? "Administrator" : session.jabatan || "Staff")}</div>
      </div>`;

    let nav = `
      <div class="nav-section">
        <div class="nav-section-title">Ruang Kerja</div>
        <button class="nav-item active" data-view="dashboard" onclick="Dashboard.navigate('dashboard')">
          <span class="nav-icon">${this.icon("layoutDashboard")}</span>
          <span>Dashboard</span>
        </button>
        <button class="nav-item" data-view="surat" onclick="Dashboard.navigate('surat')">
          <span class="nav-icon">${this.icon("inbox")}</span>
          <span>Daftar Tugas</span>
          ${badge > 0 ? `<span class="nav-badge">${badge}</span>` : ""}
        </button>`;

    if (isAdmin) {
      nav += `
        <button class="nav-item" data-view="koordinasiMasuk" onclick="Dashboard.navigate('koordinasiMasuk')">
          <span class="nav-icon">${this.icon("send")}</span>
          <span>Koordinasi Lintas Kerja</span>
        </button>
        <button class="nav-item" data-view="koordinasi" onclick="Dashboard.navigate('koordinasi')">
          <span class="nav-icon">${this.icon("clipboardList")}</span>
          <span>Log Koordinasi</span>
        </button>
        <button class="nav-item" data-view="staff" onclick="Dashboard.navigate('staff')">
          <span class="nav-icon">${this.icon("users")}</span>
          <span>Monitoring Tindak Lanjut</span>
        </button>
        <button class="nav-item" data-view="config" onclick="Dashboard.navigate('config')">
          <span class="nav-icon">${this.icon("settings")}</span>
          <span>Konfigurasi</span>
        </button>`;
    } else {
      nav += `
        <button class="nav-item" data-view="taskTodo" onclick="Dashboard.navigate('taskTodo')">
          <span class="nav-icon">${this.icon("hourglass")}</span>
          <span>Belum Dikerjakan</span>
          ${(staffSummary?.tugasBaru || 0) > 0 ? `<span class="nav-badge">${staffSummary.tugasBaru}</span>` : ""}
        </button>
        <button class="nav-item" data-view="taskProcess" onclick="Dashboard.navigate('taskProcess')">
          <span class="nav-icon">${this.icon("play")}</span>
          <span>Diproses</span>
          ${(staffSummary?.sedangDiproses || 0) > 0 ? `<span class="nav-badge">${staffSummary.sedangDiproses}</span>` : ""}
        </button>
        <button class="nav-item" data-view="taskPending" onclick="Dashboard.navigate('taskPending')">
          <span class="nav-icon">${this.icon("settings")}</span>
          <span>Pending</span>
          ${(staffSummary?.pending || 0) > 0 ? `<span class="nav-badge">${staffSummary.pending}</span>` : ""}
        </button>
        <button class="nav-item" data-view="taskDone" onclick="Dashboard.navigate('taskDone')">
          <span class="nav-icon">${this.icon("checkCircle")}</span>
          <span>Sudah Selesai</span>
          ${(staffSummary?.selesai || 0) > 0 ? `<span class="nav-badge">${staffSummary.selesai}</span>` : ""}
        </button>
        <button class="nav-item" data-view="cariSurat" onclick="Dashboard.navigate('cariSurat')">
          <span class="nav-icon">${this.icon("search")}</span>
          <span>Cari Surat</span>
        </button>
        <button class="nav-item" data-view="history" onclick="Dashboard.navigate('history')">
          <span class="nav-icon">${this.icon("clipboardList")}</span>
          <span>History</span>
        </button>`;
    }

    nav += "</div>";
    document.getElementById("sidebarNav").innerHTML = nav;

    const footerNav = document.getElementById("sidebarFooterNav");
    if (footerNav) {
      footerNav.innerHTML = isAdmin && this.canUseSrikandiSync()
        ? `<button class="btn-sidebar-tool nav-item" data-view="token" onclick="Dashboard.navigate('token')">
            <span>${this.icon("keyRound")}</span>
            <span>Token SRIKANDI</span>
          </button>`
        : "";
    }
  },

  updateSourceStatus() {
    const pill = document.getElementById("dataSourceStatus");
    if (!pill) return;

    const meta = DataLoader.getSourceMeta();
    const isSpreadsheet = String(meta.source || "").includes("Spreadsheet");
    const loadedAt = meta.loadedAt
      ? new Date(meta.loadedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
      : "";

    pill.classList.toggle("is-warning", Boolean(meta.error));
    pill.innerHTML = `
      ${this.icon(isSpreadsheet ? "spreadsheet" : "database")}
      <span>${this.escapeHtml(meta.error || meta.source || "Data lokal")}${loadedAt ? `, ${loadedAt}` : ""}</span>`;
  },

  navigate(view, options = {}) {
    this.currentView = view;
    this.currentPage = 1;
    if (!options.preserveFilters) {
      this.currentFilter = "all";
      this.currentStaffFilter = "all";
      this.searchQuery = "";
      this.koordinasiSearchQuery = "";
      if (view !== "cariSurat") {
        this.cariSuratQuery = "";
      }
      if (view === "dashboard" && this.session?.role === "staff") {
        this.staffTaskFilter = "todo";
      }
      if (view !== "koordinasi") {
        this.logSearchQuery = "";
        this.logStaffFilter = "all";
        this.logStatusFilter = "all";
        this.logTypeFilter = "all";
      }
      const globalSearch = document.getElementById("globalSearch");
      if (globalSearch) globalSearch.value = "";
    }

    document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
    const active = document.querySelector(`[data-view="${view}"]`);
    if (active) active.classList.add("active");

    const titles = {
      dashboard: "Dashboard",
      surat: "Daftar Tugas",
      koordinasiMasuk: "Koordinasi Lintas Kerja",
      koordinasi: "Log Koordinasi",
      staff: "Monitoring Tindak Lanjut",
      history: "History",
      taskTodo: "Belum Dikerjakan",
      taskProcess: "Diproses",
      taskPending: "Pending",
      taskDone: "Sudah Selesai",
      cariSurat: "Cari Surat",
      config: "Konfigurasi",
      token: "Token SRIKANDI"
    };
    document.getElementById("pageTitle").textContent = titles[view] || "Dashboard";
    document.getElementById("sidebar").classList.remove("open");

    if (view === "dashboard") this.renderDashboard();
    else if (view === "surat") this.renderSuratMasuk();
    else if (view === "koordinasiMasuk") this.renderKoordinasiMasuk();
    else if (view === "koordinasi") this.renderKoordinasi();
    else if (view === "staff") this.renderStaffView();
    else if (view === "history") this.renderStaffHistoryPage();
    else if (view === "taskTodo") this.renderStaffStatusPage("todo");
    else if (view === "taskProcess") this.renderStaffStatusPage("process");
    else if (view === "taskPending") this.renderStaffStatusPage("pending");
    else if (view === "taskDone") this.renderStaffStatusPage("done");
    else if (view === "cariSurat") this.renderCariSuratPage();
    else if (view === "config") this.renderConfigPage();
    else if (view === "token") this.renderTokenPage();
  },

  renderDashboard() {
    const stats = DataLoader.getStats();
    const isAdmin = this.session.role === "admin";
    const body = document.getElementById("contentBody");
    const recipientOverview = this.getCoordinationRecipients();
    const lintasTimOverview = this.getLintasTimRecipients();
    const recentActivity = this.getRecentDataActivity();
    const staffHistory = this.getStaffHistory();

    if (!isAdmin) {
      const detail = this.getStaffWorkloadDetail(this.session.id) || { staff: this.session, items: [] };
      const staffTasks = detail.items || [];
      const myStats = this.getStaffTaskSummary(staffTasks);
      const filteredStaffTasks = this.getFilteredStaffTasks(staffTasks);
      const visibleStaffTasks = filteredStaffTasks.slice(0, 10);
      const recentHistory = staffTasks.slice(0, 6);

      body.innerHTML = `
        <section class="workspace-intro fade-in">
          <div>
            <p class="eyebrow">Meja kerja staff</p>
            <h2>Halo, ${this.escapeHtml(this.firstName(this.session.nama))}</h2>
          </div>
          <div class="intro-badge">${this.icon("bookOpen")} <span>${this.escapeHtml(this.session.jabatan || "Staff")}</span></div>
        </section>
        <div class="stats-grid fade-in">
          ${this.renderStatCard("blue", "Total Tugas Saya", myStats.total, "clipboardList")}
          ${this.renderStatCard("red", "Belum Dikerjakan", myStats.tugasBaru, "hourglass")}
          ${this.renderStatCard("purple", "Sedang Diproses", myStats.sedangDiproses, "settings")}
          ${this.renderStatCard("yellow", "Pending", myStats.pending, "hourglass")}
          ${this.renderStatCard("green", "Selesai", myStats.selesai, "checkCircle")}
        </div>
        <div class="charts-grid two-column staff-dashboard-panels slide-up">
          <div class="chart-card">
            <div class="chart-header">
              <div><p class="eyebrow">Grafik staff</p><h3>Status Tugas Saya</h3></div>
            </div>
            <div class="chart-container donut"><canvas id="staffStatusChart"></canvas></div>
            <div class="status-legend" id="staffStatusLegend"></div>
          </div>
          <div class="chart-card">
            <div class="chart-header">
              <div><p class="eyebrow">History</p><h3>Aktivitas Terbaru</h3></div>
              <button class="btn btn-sm btn-outline" onclick="Dashboard.navigate('history')">
                ${this.icon("clipboardList")}
                <span>Lihat Semua</span>
              </button>
            </div>
            ${this.renderStaffHistoryList(recentHistory)}
          </div>
        </div>
        <div class="table-card slide-up">
          <div class="table-header">
            <div>
              <p class="eyebrow">Prioritas</p>
              <h3>Tugas Terbaru Saya (${filteredStaffTasks.length} dari ${staffTasks.length})</h3>
            </div>
            ${this.renderStaffTaskFilterControls(myStats)}
          </div>
          <div class="table-scroll">
            <table class="data-table surat-table surat-table-staff">
              <thead>
                <tr>
                  <th>No</th><th>Jenis</th><th>Naskah Surat</th><th>Tanggal</th><th>Durasi</th><th>Status Baca</th><th>Status Proses</th><th>Status Terakhir</th><th>Aksi</th>
                </tr>
              </thead>
              <tbody>${this.renderStaffTaskRows(visibleStaffTasks)}</tbody>
            </table>
          </div>
        </div>`;
      setTimeout(() => {
        const composition = this.getStaffStatusComposition(myStats);
        Charts.drawDonutChart("staffStatusChart", composition, {
          size: 220,
          centerValue: myStats.total,
          centerLabel: "Tugas Saya"
        });
        this.renderStatusLegend(composition, "staffStatusLegend");
      }, 80);
      return;
    }

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Monitoring</p>
          <h2>Ringkasan Surat LLDIKTI Wilayah I</h2>
        </div>
        <div class="intro-badge">${this.icon("calendar")} <span>${this.escapeHtml(new Date().toLocaleDateString("id-ID", { month: "long", year: "numeric" }))}</span></div>
      </section>
      <div class="stats-grid dashboard-summary-grid fade-in">
        ${this.renderStatCard("blue", "Total Data SRIKANDI", stats.totalDataSrikandi, "database")}
        ${this.renderStatCard("red", "Belum Dikoordinasikan", stats.naskahSuratAktif, "fileText")}
        ${this.renderStatCard("purple", "Log Koordinasi", stats.logKoordinasi, "clipboardList")}
        ${this.renderStatCard("green", "Naskah Surat", stats.naskahSurat, "inbox")}
        ${this.renderStatCard("red", "Belum Dibaca", stats.belumDibaca, "hourglass")}
        ${this.renderStatCard("green", "Sudah Dibaca", stats.sudahDibaca, "checkCircle")}
        ${this.renderStatCard("red", "Belum Selesai", stats.belumSelesai, "rotateCcw")}
        ${this.renderStatCard("green", "Sudah Selesai", stats.sudahSelesai, "checkCircle")}
        ${this.renderStatCard("yellow", "Koordinasi Lintas Kerja", stats.koordinasiMasuk, "send")}
        ${this.renderStatCard("purple", "Koordinasi Internal", stats.koordinasiInternal, "users")}
        ${this.renderStatCard("purple", "Log Lintas Kerja", stats.koordinasiLintasBagian, "send")}
        ${this.renderStatCard("yellow", "Sedang Diproses/Pending", stats.pendingProses, "settings")}
      </div>
      <div class="charts-grid slide-up">
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Tren surat</p><h3>Statistik Surat</h3></div>
            ${this.renderStatsFilterControls()}
          </div>
          <div class="chart-container"><canvas id="monthlyChart"></canvas></div>
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Komposisi</p><h3>Komposisi Tindak Lanjut</h3></div>
          </div>
          <div class="chart-container donut"><canvas id="statusChart"></canvas></div>
          <div id="statusLegend" class="status-legend"></div>
        </div>
      </div>
      <div class="charts-grid two-column slide-up">
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Distribusi</p><h3>Monitoring Tindak Lanjut</h3></div>
          </div>
          <div id="workloadChart" class="workload-list"></div>
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Grafik</p><h3>Jenis Tindak Lanjut</h3></div>
          </div>
          <div id="jenisTindakList" class="workload-list"></div>
        </div>
      </div>
      <div class="dashboard-data-grid slide-up">
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Tujuan koordinasi</p><h3>Dikoordinasikan Kepada (${recipientOverview.length})</h3></div>
          </div>
          ${this.renderCoordinationRecipients(recipientOverview)}
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Lintas kerja</p><h3>Koordinasi Lintas Tim (${stats.koordinasiLintasKerja})</h3></div>
          </div>
          ${this.renderCoordinationRecipients(lintasTimOverview, "Belum ada koordinasi lintas tim")}
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Semua sumber</p><h3>Aktivitas Data Terbaru</h3></div>
          </div>
          ${this.renderRecentDataActivity(recentActivity)}
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div><p class="eyebrow">Riwayat kerja</p><h3>Histori Staff</h3></div>
          </div>
          ${this.renderRecentDataActivity(staffHistory, "Belum ada histori staff")}
        </div>
      </div>`;

    setTimeout(() => {
      const timeline = DataLoader.getTimelineStats(this.statsMode, {
        startDate: this.statsStartDate,
        endDate: this.statsEndDate,
        startWeek: this.statsStartWeek,
        endWeek: this.statsEndWeek,
        startMonth: this.statsStartMonth,
        endMonth: this.statsEndMonth
      });
      const labels = timeline.map((m) => this.formatTrendLabel(m.key));
      const palette = this.chartPalette();

      Charts.drawBarChart("monthlyChart", labels, [
        { label: "Naskah Surat", data: timeline.map((m) => m.disposisi), color: palette.blue },
        { label: "Koordinasi Masuk", data: timeline.map((m) => m.koordinasi), color: palette.yellow },
        { label: "Log Koordinasi", data: timeline.map((m) => m.log), color: palette.purple }
      ], {
        height: 280,
        showValues: true,
        showZeroValues: true
      });

      const compositionColorMap = {
        "Belum Dikerjakan": palette.red,
        "Tugas Baru": palette.yellow,
        "Ditugaskan": palette.yellow,
        "Belum Dibaca": palette.orange,
        "Sudah Dibaca": palette.blue,
        "Sedang Diproses": palette.purple,
        "Sedang Diproses/Pending": palette.purple,
        "Proses/Pending": palette.purple,
        "Belum Selesai": palette.red,
        "Belum Dikoordinasikan": palette.red,
        "Selesai": palette.green,
        "Dikembalikan": palette.red
      };
      const statusComposition = DataLoader.getTindakLanjutComposition().map((item) => ({
        ...item,
        color: compositionColorMap[item.label] || palette.blue
      }));
      Charts.drawDonutChart("statusChart", statusComposition, {
        size: 220,
        centerValue: stats.totalTindakLanjut || stats.naskahSurat,
        centerLabel: "Tindak Lanjut"
      });
      this.renderStatusLegend(statusComposition);

      Charts.drawWorkloadChart("workloadChart", DataLoader.getStaffWorkload());
      this.renderJenisTindakLanjutStats();
    }, 80);
  },

  renderStatCard(tone, label, value, iconName) {
    return `
      <div class="stat-card ${tone}">
        <div class="stat-header">
          <span class="stat-icon">${this.icon(iconName)}</span>
        </div>
        <div class="stat-label">${this.escapeHtml(label)}</div>
        <div class="stat-value">${this.escapeHtml(value)}</div>
      </div>`;
  },

  renderMetricChip(tone, label, value, iconName) {
    return `
      <div class="metric-chip ${tone}">
        <div class="metric-chip-left">
          <span class="stat-icon">${this.icon(iconName)}</span>
          <span class="metric-chip-label">${this.escapeHtml(label)}</span>
        </div>
        <strong class="metric-chip-value">${this.escapeHtml(value)}</strong>
      </div>`;
  },

  suratTitle(s = {}) {
    const context = {
      no: s.no,
      idRaw: s.id,
      naskahMasukId: s.naskahMasukId,
      nomorSurat: s.nomorSurat,
      nomorNaskah: s.nomorNaskah
    };
    const candidates = [
      s.perihal,
      s.hal,
      s.ringkasan,
      s.subject,
      s.nomorNaskah,
      s.nomorSurat,
      s.naskahMasukId,
      s.id
    ];
    for (const candidate of candidates) {
      const clean = DataLoader.cleanNaskahText
        ? DataLoader.cleanNaskahText(candidate, context)
        : this.cleanDisplayValue(candidate);
      if (clean) return clean;
    }
    return "-";
  },

  suratNumber(s = {}) {
    return s.nomorSurat || s.nomorNaskah || "-";
  },

  suratSubtitle(s = {}) {
    return s.institusi || s.namaPengirim || s.dariLengkap || s.nomorNaskah || "";
  },

  cleanDisplayValue(value) {
    const text = String(value || "").trim();
    return !text || text === "-" ? "" : text;
  },

  suratOriginParts(s = {}) {
    const parsed = DataLoader.parseUraianInformasi(s.dariLengkap || "");
    const nama = this.cleanDisplayValue(s.namaPengirim) ||
      this.cleanDisplayValue(parsed[2]) ||
      this.cleanDisplayValue(s.dari);
    const jabatan = this.cleanDisplayValue(s.jabatanPengirim) ||
      this.cleanDisplayValue(parsed[4]);
    const instansi = this.cleanDisplayValue(s.institusi) ||
      this.cleanDisplayValue(s.asalKampus) ||
      this.cleanDisplayValue(parsed[3]);

    return { nama, jabatan, instansi };
  },

  suratOriginName(s = {}) {
    const origin = this.suratOriginParts(s);
    return origin.nama ||
      this.cleanDisplayValue(s.dariLengkap) ||
      origin.jabatan ||
      origin.instansi ||
      this.cleanDisplayValue(s.asalSurat) ||
      "-";
  },

  suratOriginMeta(s = {}) {
    const primary = this.suratOriginName(s);
    const origin = this.suratOriginParts(s);
    return [
      origin.jabatan,
      origin.instansi
    ]
      .filter((part) => part && part !== primary)
      .join(" - ");
  },

  suratDate(s = {}) {
    return s.tanggalNaskah || s.tanggalDisposisi || s.tanggalKoordinasi || s.tanggalDiterima || s.assignedDate || "";
  },

  parseTimeValue(value) {
    if (!value) return null;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    const normalized = DataLoader.normalizeDate(value) || DataLoader.parseTanggalDisposisi(value);
    if (!normalized) return null;
    const fallback = new Date(`${normalized}T00:00:00`);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  },

  completionDurationLabel(item = {}) {
    const start = this.parseTimeValue(item.createdAt || item.tanggalDisposisi || item.tanggalDiterima || item.tanggalNaskah);
    const lastHistory = (item.riwayat || []).slice(-1)[0]?.waktu || "";
    const end = this.parseTimeValue(item.updatedAt || lastHistory || item.tanggalDilihat || item.assignedDate || item.tanggalKoordinasi);
    if (!start || !end || end < start) return "-";
    const days = Math.max(0, Math.ceil((end.getTime() - start.getTime()) / 86400000));
    return days === 0 ? "Hari ini" : `${days} hari`;
  },

  chartPalette() {
    const styles = getComputedStyle(document.documentElement);
    return {
      blue: styles.getPropertyValue("--chart-blue").trim() || "#2563eb",
      green: styles.getPropertyValue("--chart-green").trim() || "#16a34a",
      yellow: styles.getPropertyValue("--chart-yellow").trim() || "#d97706",
      orange: styles.getPropertyValue("--chart-orange").trim() || "#ea580c",
      red: styles.getPropertyValue("--chart-red").trim() || "#dc2626",
      purple: styles.getPropertyValue("--chart-purple").trim() || "#7c3aed"
    };
  },

  formatTrendLabel(key) {
    if (this.statsMode === "daily") {
      const date = DataLoader.parseStatDate(key);
      if (!date) return key;
      return date.toLocaleDateString("id-ID", { weekday: "long" });
    }

    if (this.statsMode === "weekly") {
      const weekStart = DataLoader.weekStartDate(key);
      if (!weekStart) return key;
      const weekMatch = String(key || "").match(/^(\d{4})-W(\d{2})$/);
      const weekNumber = Number(weekMatch?.[2] || 0);
      const monthYear = weekStart.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
      return `Minggu ${weekNumber}\n${monthYear}`;
    }

    const monthDate = DataLoader.parseStatDate(`${key}-01`);
    if (!monthDate) return key;
    return monthDate.toLocaleDateString("id-ID", { month: "long" }) + "\n" +
      monthDate.toLocaleDateString("id-ID", { year: "numeric" });
  },

  renderStatsFilterControls() {
    const modes = [
      { id: "daily", label: "Harian" },
      { id: "weekly", label: "Mingguan" },
      { id: "monthly", label: "Bulanan" }
    ];
    return `
      <div class="chart-controls">
        <div class="segmented-control" role="group" aria-label="Filter statistik surat">
          ${modes.map((mode) => `
            <button class="segment-btn ${this.statsMode === mode.id ? "active" : ""}" onclick="Dashboard.setStatsMode('${mode.id}')">
              ${this.escapeHtml(mode.label)}
            </button>`).join("")}
        </div>
        ${this.renderStatsRangeControls()}
      </div>`;
  },

  renderStatsRangeControls() {
    const rangeByMode = {
      daily: {
        type: "date",
        start: this.statsStartDate,
        end: this.statsEndDate,
        handler: "onStatsDateRange",
        startLabel: "Tanggal awal",
        endLabel: "Tanggal akhir"
      },
      weekly: {
        type: "week",
        start: this.statsStartWeek,
        end: this.statsEndWeek,
        handler: "onStatsWeekRange",
        startLabel: "Minggu awal",
        endLabel: "Minggu akhir"
      },
      monthly: {
        type: "month",
        start: this.statsStartMonth,
        end: this.statsEndMonth,
        handler: "onStatsMonthRange",
        startLabel: "Bulan awal",
        endLabel: "Bulan akhir"
      }
    };
    const range = rangeByMode[this.statsMode] || rangeByMode.monthly;
    return `
      <div class="month-range">
        <input type="${range.type}" value="${this.escapeAttr(range.start)}" onchange="Dashboard.${range.handler}('start', this.value)" aria-label="${range.startLabel}">
        <span>-</span>
        <input type="${range.type}" value="${this.escapeAttr(range.end)}" onchange="Dashboard.${range.handler}('end', this.value)" aria-label="${range.endLabel}">
      </div>`;
  },

  setStatsMode(mode) {
    this.statsMode = ["daily", "weekly", "monthly"].includes(mode) ? mode : "monthly";
    this.renderDashboard();
  },

  onStatsDateRange(type, value) {
    if (type === "start") this.statsStartDate = value || "";
    if (type === "end") this.statsEndDate = value || "";
    if (this.statsStartDate && this.statsEndDate && this.statsStartDate > this.statsEndDate) {
      const temp = this.statsStartDate;
      this.statsStartDate = this.statsEndDate;
      this.statsEndDate = temp;
    }
    this.renderDashboard();
  },

  onStatsWeekRange(type, value) {
    if (type === "start") this.statsStartWeek = value || "";
    if (type === "end") this.statsEndWeek = value || "";
    if (this.statsStartWeek && this.statsEndWeek && this.statsStartWeek > this.statsEndWeek) {
      const temp = this.statsStartWeek;
      this.statsStartWeek = this.statsEndWeek;
      this.statsEndWeek = temp;
    }
    this.renderDashboard();
  },

  onStatsMonthRange(type, value) {
    if (type === "start") this.statsStartMonth = value || "";
    if (type === "end") this.statsEndMonth = value || "";
    if (this.statsStartMonth && this.statsEndMonth && this.statsStartMonth > this.statsEndMonth) {
      const temp = this.statsStartMonth;
      this.statsStartMonth = this.statsEndMonth;
      this.statsEndMonth = temp;
    }
    this.renderDashboard();
  },

  renderJenisTindakLanjutStats() {
    const target = document.getElementById("jenisTindakList");
    if (!target) return;
    const items = DataLoader.getJenisTindakLanjutStats();
    if (!items.length) {
      target.innerHTML = this.renderEmptyState("clipboardList", "Belum ada jenis tindak lanjut", "Data instruksi belum tersedia.");
      return;
    }

    const max = Math.max(...items.map((item) => item.total), 1);
    target.innerHTML = items.map((item, index) => `
      <div class="workload-item">
        <span class="workload-name wide" title="${this.escapeAttr(item.label)}">${this.escapeHtml(item.label)}</span>
        <div class="workload-bar">
          <div class="workload-fill ${index % 3 === 0 ? "teal" : index % 3 === 1 ? "purple" : "red"}" style="width:${Math.max(7, (item.total / max) * 100)}%"></div>
        </div>
        <span class="workload-count">${this.escapeHtml(item.total)}</span>
      </div>`).join("");
  },

  lintasRecipientRole(recipient = {}) {
    const role = typeof DataLoader.bestRecipientRole === "function"
      ? DataLoader.bestRecipientRole(recipient, DataLoader.getStaffList())
      : recipient.jabatan || recipient.jabatan_nama || recipient.organisasi_nama || "";
    const key = DataLoader.normalizeLookup(role);
    if (!role || key === "staff" || key === "staf") return "Ketua/Bagian Tujuan";
    return role;
  },

  renderLintasTargetCell(recipients = []) {
    if (!recipients.length) {
      return `
        <div class="lintas-target-cell">
          <strong>-</strong>
          <span>Ketua/Bagian Tujuan</span>
        </div>`;
    }

    return `
      <div class="lintas-target-list">
        ${recipients.map((recipient) => {
          const role = this.lintasRecipientRole(recipient);
          const unit = String(recipient.organisasi_nama || "").trim();
          const meta = [role, unit && !DataLoader.normalizeLookup(role).includes(DataLoader.normalizeLookup(unit)) ? unit : ""]
            .filter(Boolean)
            .join(" - ");
          return `
            <div class="lintas-target-cell">
              <strong>${this.escapeHtml(recipient.nama || recipient.user_nama || "-")}</strong>
              <span>${this.escapeHtml(meta || "Ketua/Bagian Tujuan")}</span>
            </div>`;
        }).join("")}
      </div>`;
  },

  getCoordinationRecipients() {
    const counts = {};
    DataLoader.getLogKoordinasi().forEach((log) => {
      const names = (log.staffNames || []).length ? log.staffNames : [log.kepada || "-"];
      names.forEach((name) => {
        const key = String(name || "-").trim() || "-";
        if (!counts[key]) counts[key] = { name: key, total: 0, latest: "", from: new Set(), statuses: new Set() };
        counts[key].total += 1;
        if (log.dari) counts[key].from.add(log.dari);
        if (log.status) counts[key].statuses.add(log.status);
        if (!counts[key].latest || String(log.tanggalKoordinasi || "").localeCompare(counts[key].latest) > 0) {
          counts[key].latest = log.tanggalKoordinasi || "";
        }
      });
    });

    return Object.values(counts)
      .sort((a, b) => b.total - a.total)
      .map((item) => ({
        ...item,
        from: Array.from(item.from).slice(0, 3),
        statuses: Array.from(item.statuses).slice(0, 3)
      }));
  },

  getLintasTimRecipients() {
    const counts = {};
    const clean = (value) => {
      const text = String(value || "").replace(/\s+/g, " ").trim();
      if (!text || text === "-" || /^(null|undefined)$/i.test(text)) return "";
      return text;
    };
    const meaningful = (value) => {
      const text = clean(value);
      if (!text || /^\d+(?:\.0+)?$/.test(text)) return "";
      return text;
    };
    const push = (name, from, latest, status, options = {}) => {
      const key = clean(options.key || name) || "Koordinasi Lintas";
      if (!counts[key]) {
        counts[key] = {
          name: clean(name) || "Koordinasi Lintas",
          total: 0,
          latest: "",
          from: new Set(),
          statuses: new Set(),
          meta: clean(options.meta || "")
        };
      }
      counts[key].total += 1;
      if (from) counts[key].from.add(from);
      if (status) counts[key].statuses.add(status);
      if (!counts[key].meta && options.meta) counts[key].meta = clean(options.meta);
      if (latest && (!counts[key].latest || String(latest).localeCompare(counts[key].latest) > 0)) {
        counts[key].latest = latest;
      }
    };

    DataLoader.getKoordinasiLintasKerja().forEach((log) => {
      const recipients = DataLoader.getKoordinasiLintasRecipients(log);
      recipients.forEach((recipient) => {
        const target = meaningful(recipient.nama) || "Ketua Tim";
        const source = meaningful(log.dari) || "Koordinator SRIKANDI";
        const role = meaningful(this.lintasRecipientRole(recipient));
        push(
          target,
          "",
          log.tanggalKoordinasiRaw || log.tanggalKoordinasi || "",
          log.status,
          {
            key: target,
            meta: `${role || "Ketua/Bagian Tujuan"} - Dari: ${source}`
          }
        );
      });
    });

    return Object.values(counts)
      .sort((a, b) => b.total - a.total)
      .map((item) => ({
        ...item,
        from: Array.from(item.from).slice(0, 3),
        statuses: Array.from(item.statuses).slice(0, 3)
      }));
  },

  renderCoordinationRecipients(items, emptyTitle = "Belum ada koordinasi") {
    if (!items.length) {
      return this.renderEmptyState("users", emptyTitle, "Data koordinasi belum tersedia.");
    }

    const max = items[0]?.total || 1;
    return `
      <div class="coordination-list">
        ${items.map((item) => {
          const meta = item.meta ||
            `${item.from.length ? `Dari: ${item.from.join(", ")}` : "Dari: -"}${item.latest ? ` - Terakhir ${this.formatDate(item.latest)}` : ""}`;
          return `
          <div class="coordination-item">
            <div>
              <div class="coordination-name">${this.escapeHtml(item.name)}</div>
              <div class="coordination-meta">${this.escapeHtml(meta)}</div>
            </div>
            <div class="coordination-measure">
              <div class="workload-bar"><div class="workload-fill teal" style="width:${Math.max(8, (item.total / max) * 100)}%"></div></div>
              <span>${item.total}</span>
            </div>
          </div>`;
        }).join("")}
      </div>`;
  },

  renderStatusLegend(items = [], targetId = "statusLegend") {
    const target = document.getElementById(targetId);
    if (!target) return;
    target.innerHTML = items.map((item) => `
      <div class="status-legend-item">
        <span class="status-dot" style="background:${this.escapeAttr(item.color)}"></span>
        <span>${this.escapeHtml(item.label)}</span>
        <strong>${this.escapeHtml(item.value)}</strong>
      </div>`).join("");
  },

  getSessionStaffTasks() {
    if (!this.session || this.session.role === "admin") return [];
    const detail = this.getStaffWorkloadDetail(this.session.id);
    return detail?.items || [];
  },

  getStaffTaskStatusKey(item = {}) {
    const label = item.processStatus || this.suratProcessStatus(item);
    const key = DataLoader.normalizeLookup(label);
    const configured = DataLoader.getProcessStatuses().find((status) => (
      DataLoader.normalizeLookup(status.value) === key ||
      DataLoader.normalizeLookup(status.label) === key
    ));
    if (["todo", "process", "pending", "done"].includes(configured?.category)) {
      return configured.category;
    }
    if (key.includes("pending")) return "pending";
    if (
      key.startsWith("selesai") ||
      key.includes("sudah selesai") ||
      key.includes("telah disetujui") ||
      key.includes("telah diperbarui")
    ) return "done";
    if (key.includes("belum dikerjakan") || key.includes("belum diterima") || key.includes("belum selesai")) return "todo";
    if (
      key.includes("sudah diterima") ||
      key.includes("sedang") ||
      key.includes("proses") ||
      key.includes("diproses") ||
      key.includes("menunggu") ||
      key.includes("penerbitan") ||
      key.includes("ditelaah") ||
      key.includes("visitasi") ||
      key.includes("bap") ||
      key.includes("wa") ||
      key.includes("whatsapp")
    ) return "process";
    return "todo";
  },

  getStaffTaskSummary(items = []) {
    const summary = {
      total: items.length,
      tugasBaru: 0,
      sedangDiproses: 0,
      pending: 0,
      selesai: 0,
      belumSelesai: 0
    };

    items.forEach((item) => {
      const key = this.getStaffTaskStatusKey(item);
      if (key === "pending") summary.pending += 1;
      else if (key === "process") summary.sedangDiproses += 1;
      else if (key === "done") summary.selesai += 1;
      else summary.tugasBaru += 1;
    });

    summary.belumSelesai = Math.max(0, summary.total - summary.selesai);
    return summary;
  },

  getFilteredStaffTasks(items = [], filter = this.staffTaskFilter || "todo") {
    return items.filter((item) => this.getStaffTaskStatusKey(item) === filter);
  },

  staffStatusPageConfig(statusKey = "todo") {
    const configs = {
      todo: {
        key: "todo",
        title: "Belum Dikerjakan",
        eyebrow: "Tugas perlu ditindaklanjuti",
        icon: "hourglass",
        tone: "red",
        emptyTitle: "Tidak ada tugas belum dikerjakan",
        emptyMessage: "Semua tugas pada akun ini sudah masuk proses atau selesai."
      },
      process: {
        key: "process",
        title: "Diproses",
        eyebrow: "Tugas sedang dikerjakan",
        icon: "play",
        tone: "purple",
        emptyTitle: "Tidak ada tugas diproses",
        emptyMessage: "Tugas yang sedang berjalan akan tampil di sini."
      },
      pending: {
        key: "pending",
        title: "Pending",
        eyebrow: "Tugas dihentikan sementara",
        icon: "settings",
        tone: "yellow",
        emptyTitle: "Tidak ada tugas pending",
        emptyMessage: "Tugas yang ditahan sementara akan tampil di sini."
      },
      done: {
        key: "done",
        title: "Sudah Selesai",
        eyebrow: "Tugas telah diselesaikan",
        icon: "checkCircle",
        tone: "green",
        emptyTitle: "Belum ada tugas selesai",
        emptyMessage: "Tugas yang selesai akan masuk ke arsip ini."
      }
    };
    return configs[statusKey] || configs.todo;
  },

  statusUpdatedAt(item = {}) {
    const historyDates = (item.riwayat || [])
      .map((entry) => entry.waktu || entry.updatedAt || "")
      .filter(Boolean);
    return this.latestStatusMoment([
      item.statusUpdatedAt,
      item.updatedAt,
      item.tanggalSelesai,
      item.tanggal_selesai,
      item.tanggalDilihatRaw,
      item.tanggalDilihat,
      item.tanggalKoordinasiRaw,
      item.tanggalKoordinasi,
      item.assignedDate,
      item.createdAt,
      ...historyDates
    ]);
  },

  statusLastText(item = {}) {
    const status = item.processStatus || this.suratProcessStatus(item);
    const updatedAt = this.statusUpdatedAt(item);
    return updatedAt
      ? `${status} - diperbarui ${this.formatDateTime(updatedAt)}`
      : `${status} - belum ada waktu update`;
  },

  renderLastStatusCell(item = {}) {
    const updatedAt = this.statusUpdatedAt(item);
    return `
      <div class="last-status-cell" title="${this.escapeAttr(this.statusLastText(item))}">
        ${this.badge(item.processStatus || this.suratProcessStatus(item))}
        <span>${updatedAt ? `Diperbarui ${this.formatDateTime(updatedAt)}` : "Belum ada waktu update"}</span>
      </div>`;
  },

  getStaffStatusComposition(summary = {}) {
    const palette = this.chartPalette();
    return [
      { label: "Belum Dikerjakan", value: summary.tugasBaru || 0, color: palette.red },
      { label: "Sedang Diproses", value: summary.sedangDiproses || 0, color: palette.purple },
      { label: "Pending", value: summary.pending || 0, color: palette.orange },
      { label: "Sudah Selesai", value: summary.selesai || 0, color: palette.green }
    ];
  },

  renderStaffTaskFilterControls(summary = {}) {
    const filters = [
      { id: "todo", label: "Belum Dikerjakan", count: summary.tugasBaru || 0 },
      { id: "process", label: "Sedang Diproses", count: summary.sedangDiproses || 0 },
      { id: "pending", label: "Pending", count: summary.pending || 0 },
      { id: "done", label: "Sudah Selesai", count: summary.selesai || 0 }
    ];

    return `
      <div class="staff-task-toolbar">
        <span class="staff-task-label">Filter</span>
        <div class="segmented-control staff-task-filter" role="group" aria-label="Filter prioritas tugas">
          ${filters.map((filter) => `
            <button class="segment-btn ${this.staffTaskFilter === filter.id ? "active" : ""}" onclick="Dashboard.setStaffTaskFilter('${filter.id}')">
              <span>${this.escapeHtml(filter.label)}</span>
              <strong>${this.escapeHtml(filter.count)}</strong>
            </button>`).join("")}
        </div>
      </div>`;
  },

  setStaffTaskFilter(filter) {
    this.staffTaskFilter = filter || "todo";
    this.renderDashboard();
  },

  renderStaffStatusPage(statusKey = "todo") {
    if (this.session.role === "admin") {
      document.getElementById("contentBody").innerHTML = this.renderEmptyState("shield", "Halaman khusus staff", "Daftar status tugas hanya tampil saat login sebagai staff.");
      return;
    }

    const config = this.staffStatusPageConfig(statusKey);
    this.staffTaskFilter = config.key;
    const allTasks = this.getSessionStaffTasks();
    const summary = this.getStaffTaskSummary(allTasks);
    const filtered = this.getFilteredStaffTasks(allTasks, config.key);
    const totalPages = Math.ceil(filtered.length / this.perPage);
    if (totalPages && this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.perPage;
    const pageData = filtered.slice(start, start + this.perPage);
    const body = document.getElementById("contentBody");

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">${this.escapeHtml(config.eyebrow)}</p>
          <h2>${this.escapeHtml(config.title)}</h2>
        </div>
        <div class="intro-badge">${this.icon(config.icon)} <span>${this.escapeHtml(this.firstName(this.session.nama))}</span></div>
      </section>
      <div class="stats-grid compact fade-in">
        ${this.renderStatCard("blue", "Total Tugas Saya", summary.total, "database")}
        ${this.renderStatCard("red", "Belum Dikerjakan", summary.tugasBaru, "hourglass")}
        ${this.renderStatCard("purple", "Sedang Diproses", summary.sedangDiproses, "play")}
        ${this.renderStatCard("yellow", "Pending", summary.pending, "settings")}
        ${this.renderStatCard("green", "Sudah Selesai", summary.selesai, "checkCircle")}
      </div>
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">Daftar tugas staff</p>
            <h3>${this.escapeHtml(config.title)} (${filtered.length})</h3>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table surat-table surat-table-staff">
            <thead>
              <tr>
                <th>No</th><th>Jenis</th><th>Naskah Surat</th><th>Tanggal</th><th>Durasi</th><th>Status Baca</th><th>Status Proses</th><th>Status Terakhir</th><th>Aksi</th>
              </tr>
            </thead>
            <tbody>${pageData.length ? this.renderStaffTaskRows(pageData, start) : `
              <tr><td colspan="9">${this.renderEmptyState(config.icon, config.emptyTitle, config.emptyMessage)}</td></tr>`}</tbody>
          </table>
        </div>
        ${this.renderPagination(totalPages)}
      </div>`;
  },

  splitOwnerNames(value) {
    return String(value || "")
      .split(/\n+|;\s*|\|\s*|,\s*/)
      .map((part) => part.replace(/^>\s*/, "").split(/\s+-\s+/)[0].trim())
      .filter(Boolean);
  },

  getSuratTaskOwnerNames(item = {}) {
    const staffList = DataLoader.getStaffList();
    const names = [];
    const add = (value) => {
      const clean = String(value || "").trim();
      if (!clean || clean === "-") return;
      const key = DataLoader.normalizeLookup(clean);
      if (!key || names.some((name) => DataLoader.normalizeLookup(name) === key)) return;
      names.push(clean);
    };

    if (item.assignedTo) {
      const staff = DataLoader.getStaffById(item.assignedTo);
      add(staff?.nama || item.assignedTo);
    }
    (item.staffNames || []).forEach(add);
    (item.recipientDetails || []).forEach((recipient) => {
      add(recipient.user_nama || recipient.nama);
    });
    this.splitOwnerNames(item.kepada).forEach(add);

    return names;
  },

  isCurrentStaffTask(item = {}) {
    if (!this.session || this.session.role !== "staff") return false;
    if (item.assignedTo === this.session.id) return true;
    const owners = this.getSuratTaskOwnerNames(item);
    return DataLoader.resolveStaffIdByNames([this.session], owners) === this.session.id;
  },

  renderTaskOwnerCell(item = {}) {
    const owners = this.getSuratTaskOwnerNames(item);
    if (!owners.length) return '<span class="muted">Belum ada penanggung jawab</span>';
    return `
      <div class="owner-list-cell">
        ${owners.slice(0, 4).map((name) => `<span>${this.escapeHtml(name)}</span>`).join("")}
        ${owners.length > 4 ? `<small>+${owners.length - 4} lainnya</small>` : ""}
      </div>`;
  },

  getCariSuratResults() {
    const query = DataLoader.normalizeLookup(this.cariSuratQuery);
    if (!query) return [];

    return DataLoader.getNaskahSuratList()
      .filter((item) => !this.isCurrentStaffTask(item))
      .filter((item) => {
        const owners = this.getSuratTaskOwnerNames(item).join(" ");
        const haystack = [
          this.suratNumber(item),
          this.suratTitle(item),
          this.suratOriginLine(item),
          this.suratOriginName(item),
          this.suratOriginMeta(item),
          this.suratTypeLabel(item),
          this.readStatusInfo(item).label,
          this.suratProcessStatus(item),
          owners,
          item.id,
          item.naskahMasukId
        ].join(" ");
        return DataLoader.normalizeLookup(haystack).includes(query);
      });
  },

  renderCariSuratPage() {
    const body = document.getElementById("contentBody");
    if (this.session.role === "admin") {
      body.innerHTML = this.renderEmptyState("shield", "Halaman khusus staff", "Cari Surat digunakan staff untuk mencari surat di luar tugasnya.");
      return;
    }

    const results = this.getCariSuratResults();
    const hasQuery = Boolean(DataLoader.normalizeLookup(this.cariSuratQuery));
    const totalPages = Math.ceil(results.length / this.perPage);
    if (totalPages && this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.perPage;
    const pageData = results.slice(start, start + this.perPage);

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Pencarian lintas tugas</p>
          <h2>Cari Surat</h2>
        </div>
        <div class="intro-badge">${this.icon("search")} <span>Bukan tugas saya</span></div>
      </section>
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">Cari surat lain</p>
            <h3>${hasQuery ? `Hasil Pencarian (${results.length})` : "Masukkan kata kunci surat"}</h3>
          </div>
          <div class="table-filters cari-surat-filters">
            <div class="filter-input">
              ${this.icon("search")}
              <input type="text" placeholder="Cari nomor surat, perihal, asal, atau staff" id="cariSuratInput" value="${this.escapeAttr(this.cariSuratQuery)}" onkeydown="if(event.key==='Enter')Dashboard.onCariSuratSearch(this.value)">
            </div>
            <button class="btn btn-sm btn-primary" onclick="Dashboard.onCariSuratSearch(document.getElementById('cariSuratInput').value)">
              ${this.icon("search")}
              <span>Cari</span>
            </button>
            ${hasQuery ? `<button class="btn btn-sm btn-outline" onclick="Dashboard.clearCariSuratSearch()">${this.icon("x")}<span>Bersihkan</span></button>` : ""}
          </div>
        </div>
        ${hasQuery ? `
          <div class="table-scroll">
            <table class="data-table cari-surat-table">
              <thead>
                <tr>
                  <th>No</th><th>Naskah Surat</th><th>Pemilik/Tugas</th><th>Status Baca</th><th>Status Proses</th><th>Status Terakhir</th><th>Aksi</th>
                </tr>
              </thead>
              <tbody>${pageData.length ? this.renderCariSuratRows(pageData, start) : `
                <tr><td colspan="7">${this.renderEmptyState("search", "Surat tidak ditemukan", "Coba cari berdasarkan nomor surat, perihal, asal kampus, atau nama staff.")}</td></tr>`}</tbody>
            </table>
          </div>
          ${this.renderPagination(totalPages)}` : this.renderEmptyState("search", "Cari surat di luar tugas saya", "Tekan Enter atau tombol Cari setelah memasukkan kata kunci.")}
      </div>`;
  },

  renderCariSuratRows(items = [], startIdx = 0) {
    return items.map((item, index) => {
      const id = this.escapeAttr(item.id);
      return `
        <tr>
          <td class="table-number">${startIdx + index + 1}</td>
          <td>${this.renderSuratNaskahCell(item)}</td>
          <td>${this.renderTaskOwnerCell(item)}</td>
          <td>${this.readStatusCell(item)}</td>
          <td>${this.renderProcessStatusCell(item)}</td>
          <td>${this.renderLastStatusCell(item)}</td>
          <td class="actions-cell">
            <button class="btn btn-sm btn-outline" onclick="Dashboard.showDetail('${id}')">
              ${this.icon("fileText")}
              <span>Detail</span>
            </button>
          </td>
        </tr>`;
    }).join("");
  },

  onCariSuratSearch(query) {
    this.cariSuratQuery = String(query || "").trim();
    this.currentPage = 1;
    this.renderCariSuratPage();
  },

  clearCariSuratSearch() {
    this.cariSuratQuery = "";
    this.currentPage = 1;
    this.renderCariSuratPage();
  },

  renderStaffHistoryList(items = []) {
    if (!items.length) {
      return this.renderEmptyState("clipboardList", "Belum ada history", "Aktivitas staff akan tampil setelah ada tugas atau update status.");
    }

    return `
      <div class="staff-history-list">
        ${items.map((item) => `
          <div class="staff-history-item">
            <div>
              <span class="activity-type ${this.escapeAttr(this.getStaffTaskStatusKey(item))}">${this.escapeHtml(item.detailSource || "Tugas")}</span>
              <strong>${this.escapeHtml(this.suratTitle(item))}</strong>
              <small>${this.escapeHtml(item.institusi || item.nomorNaskah || "-")}</small>
            </div>
            <div>
              ${this.badge(item.processStatus || this.suratProcessStatus(item))}
              <small>${this.formatDateTime(item.updatedAt || item.tanggalKoordinasi || item.tanggalNaskah)}</small>
            </div>
          </div>`).join("")}
      </div>`;
  },

  getRecentDataActivity() {
    const surat = DataLoader.getSuratMasuk().map((item) => ({
      type: "Naskah Surat",
      tone: "blue",
      title: this.suratTitle(item),
      meta: item.institusi || item.dariLengkap || "-",
      date: this.suratDate(item)
    }));
    const logs = DataLoader.getLogKoordinasi().map((item) => ({
      type: DataLoader.getKoordinasiLogType(item).hasLintas ? "Lintas Kerja" : "Koordinasi Internal",
      tone: "purple",
      title: item.perihal || item.nomorNaskah || "-",
      meta: `${item.dari || "-"} -> ${(item.staffNames || []).join(", ") || item.kepada || "-"}`,
      date: item.tanggalKoordinasiRaw || item.tanggalKoordinasi || ""
    }));
    const koordinasi = DataLoader.getKoordinasiMasuk().map((item) => ({
      type: "Koordinasi Masuk",
      tone: "yellow",
      title: item.perihal || "-",
      meta: `${item.dariLengkap || item.namaPengirim || "-"} -> ${item.kepada || "LLDIKTI"}`,
      date: item.tanggalKoordinasi || item.tanggalNaskah || ""
    }));

    return [...surat, ...logs, ...koordinasi]
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
      .slice(0, 10);
  },

  getStaffHistory() {
    const history = [];
    const push = (entry) => {
      if (!entry.date) return;
      history.push(entry);
    };

    DataLoader.getSuratMasuk().forEach((surat) => {
      (surat.riwayat || []).forEach((item) => {
        push({
          type: "Staff",
          tone: "green",
          title: this.suratTitle(surat),
          meta: `${item.oleh || "-"} - ${item.aksi || item.detail || "Update status"}`,
          date: item.waktu || ""
        });
      });
      (surat.catatan || []).forEach((item) => {
        push({
          type: "Catatan",
          tone: "yellow",
          title: this.suratTitle(surat),
          meta: `${item.oleh || "-"} - ${item.text || "Catatan staff"}`,
          date: item.waktu || ""
        });
      });
    });

    DataLoader.getLogKoordinasi().forEach((log) => {
      (log.recipientDetails || []).forEach((item) => {
        push({
          type: "SRIKANDI",
          tone: "purple",
          title: log.perihal || log.nomorNaskah || "-",
          meta: `${item.user_nama || "-"} - ${item.status || (item.is_read ? "Sudah Dibaca" : "Belum Dibaca")}`,
          date: item.updated_at || item.created_at || log.tanggalKoordinasiRaw || log.tanggalKoordinasi || ""
        });
      });
    });

    return history
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
      .slice(0, 10);
  },

  renderRecentDataActivity(items, emptyTitle = "Belum ada data") {
    if (!items.length) {
      return this.renderEmptyState("database", emptyTitle, "Belum ada aktivitas dari sumber data.");
    }

    return `
      <div class="activity-list">
        ${items.map((item) => `
          <div class="activity-item">
            <span class="activity-type ${this.escapeAttr(item.tone)}">${this.escapeHtml(item.type)}</span>
            <div class="activity-content">
              <div class="activity-title">${this.escapeHtml(item.title)}</div>
              <div class="activity-meta">${this.escapeHtml(item.meta)} - ${this.escapeHtml(this.formatActivityDate(item.date))}</div>
            </div>
          </div>`).join("")}
      </div>`;
  },

  renderStatusFilterOptions() {
    const options = [
      ["all", "Semua Tindak Lanjut"],
      ["Baru", "Baru"],
      ["Belum Dikoordinasikan", "Belum Dikoordinasikan"],
      ["Belum Dikerjakan", "Belum Dikerjakan"],
      ["Belum Dibaca", "Belum Dibaca"],
      ["Sudah Dibaca", "Sudah Dibaca"]
    ];
    DataLoader.getProcessStatuses().forEach((status) => {
      options.push([status.value, status.label]);
    });
    options.push(
      ["Belum Selesai", "Belum Selesai"],
      ["Selesai", "Selesai"],
      ["Dikembalikan", "Dikembalikan"]
    );

    const seen = new Set();
    return options
      .filter(([value]) => {
        const key = DataLoader.normalizeLookup(value);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(([value, label]) => `<option value="${this.escapeAttr(value)}">${this.escapeHtml(label)}</option>`)
      .join("");
  },

  renderSuratMasuk() {
    const isAdmin = this.session.role === "admin";
    const staffList = DataLoader.getStaffList();
    const surat = isAdmin
      ? DataLoader.getNaskahSuratList()
      : this.getSessionStaffTasks();
    const dashboardStats = DataLoader.getStats();

    const body = document.getElementById("contentBody");
    body.innerHTML = `
      ${isAdmin ? `
        <div class="stats-grid fade-in compact">
          ${this.renderStatCard("blue", "Naskah Surat", dashboardStats.totalDataSrikandi || surat.length, "fileText")}
          ${this.renderStatCard("red", "Belum Dikoordinasikan", dashboardStats.naskahSuratAktif, "hourglass")}
          ${this.renderStatCard("red", "Belum Dibaca", dashboardStats.belumDibaca, "hourglass")}
          ${this.renderStatCard("green", "Sudah Dibaca", dashboardStats.sudahDibaca, "checkCircle")}
          ${this.renderStatCard("yellow", "Sedang Diproses/Pending", dashboardStats.pendingProses, "settings")}
          ${this.renderStatCard("red", "Belum Selesai", dashboardStats.belumSelesai, "rotateCcw")}
          ${this.renderStatCard("green", "Selesai", dashboardStats.sudahSelesai, "checkCircle")}
        </div>` : ""}
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">${isAdmin ? "Arsip gabungan SRIKANDI" : "Daftar tugas"}</p>
            <h3>${isAdmin ? "Daftar Tugas" : "Daftar Tugas Saya"} (${surat.length})</h3>
          </div>
          <div class="table-filters">
            <div class="filter-input">
              ${this.icon("search")}
              <input type="text" placeholder="Cari naskah, perihal, atau institusi" id="searchInput" value="${this.escapeAttr(this.searchQuery)}" oninput="Dashboard.onSearch(this.value)">
            </div>
            <label class="select-shell">
              ${this.icon("filter")}
              <select class="filter-select" id="filterStatus" onchange="Dashboard.onFilter(this.value)">
                ${this.renderStatusFilterOptions()}
              </select>
            </label>
            ${isAdmin ? `
              <label class="select-shell">
                ${this.icon("users")}
                <select class="filter-select" id="filterStaff" onchange="Dashboard.onStaffFilter(this.value)">
                  <option value="all">Semua Staff</option>
                  <option value="unassigned">Belum Ada Tugas</option>
                  ${staffList.map((staff) => `<option value="${this.escapeAttr(staff.id)}">${this.escapeHtml(this.firstName(staff.nama))}</option>`).join("")}
                </select>
              </label>` : ""}
            <button class="btn btn-sm btn-secondary" onclick="Dashboard.exportSuratExcel()">
              ${this.icon("spreadsheet")}
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>
        <div id="suratTableBody"></div>
      </div>`;

    const filter = document.getElementById("filterStatus");
    if (filter) filter.value = this.currentFilter;
    const staffFilter = document.getElementById("filterStaff");
    if (staffFilter) staffFilter.value = this.currentStaffFilter;
    this.refreshSuratTable();
  },

  renderKoordinasiMasuk() {
    const body = document.getElementById("contentBody");
    const data = DataLoader.getKoordinasiLintasKerja();
    body.innerHTML = `
      <div class="table-card slide-up">
        <div class="table-header koordinasi-header">
          <div>
            <p class="eyebrow">Koordinasi lintas kerja</p>
            <h3>Daftar Koordinasi Lintas Kerja (${data.length})</h3>
          </div>
          <div class="table-filters koordinasi-filters">
            <div class="filter-input">
              ${this.icon("search")}
              <input type="text" placeholder="Cari perihal, pengirim, atau unit" id="koordinasiSearchInput" value="${this.escapeAttr(this.koordinasiSearchQuery)}" oninput="Dashboard.onKoordinasiMasukSearch(this.value)">
            </div>
            <button class="btn btn-sm btn-secondary" onclick="Dashboard.exportKoordinasiMasukExcel()">
              ${this.icon("spreadsheet")}
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>
        <div id="koordinasiMasukTableBody"></div>
      </div>`;
    this.refreshKoordinasiMasukTable();
  },

  onKoordinasiMasukSearch(query) {
    this.koordinasiSearchQuery = String(query || "").toLowerCase();
    this.currentPage = 1;
    this.refreshKoordinasiMasukTable();
  },

  getFilteredKoordinasiMasukList() {
    let data = DataLoader.getKoordinasiLintasKerja();
    if (this.koordinasiSearchQuery) {
      data = data.filter((item) => {
        const lintasRecipients = DataLoader.getKoordinasiLintasRecipients(item)
          .map((recipient) => [recipient.nama, recipient.jabatan, recipient.organisasi_nama].filter(Boolean).join(" "));
        const haystack = [
          item.perihal,
          item.nomorNaskah,
          item.asalKampus,
          item.dari,
          item.kepada,
          (item.staffNames || []).join(" "),
          lintasRecipients.join(" "),
          item.status,
          item.pesan
        ].join(" ").toLowerCase();
        return haystack.includes(this.koordinasiSearchQuery);
      });
    }
    return data;
  },

  refreshKoordinasiMasukTable() {
    const data = this.getFilteredKoordinasiMasukList();

    const totalPages = Math.ceil(data.length / this.perPage);
    if (totalPages && this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.perPage;
    const pageData = data.slice(start, start + this.perPage);
    const container = document.getElementById("koordinasiMasukTableBody");
    if (!container) return;

    if (!pageData.length) {
      container.innerHTML = this.renderEmptyState("send", "Tidak ada koordinasi lintas kerja", "Coba ubah pencarian atau lakukan sync SRIKANDI.");
      return;
    }

    container.innerHTML = `
      <div class="table-scroll koordinasi-table-wrap">
        <table class="data-table koordinasi-lintas-table">
          <thead>
            <tr><th>No</th><th>Naskah Surat</th><th>Dari</th><th>Ketua/Bagian Tujuan</th><th>Waktu Dikoordinasikan</th><th>Status</th><th>Aksi</th></tr>
          </thead>
          <tbody>${pageData.map((item, index) => this.renderKoordinasiMasukRow(item, start + index + 1)).join("")}</tbody>
        </table>
      </div>
      ${this.renderPagination(totalPages)}`;
  },

  renderKoordinasiMasukRow(item, number) {
    const id = this.escapeAttr(item.id);
    const recipients = DataLoader.getKoordinasiLintasRecipients(item);
    return `
      <tr>
        <td class="table-number">${number}</td>
        <td>
          <div class="lintas-naskah-cell">
            <strong>${this.escapeHtml(String(item.perihal || "-").toUpperCase())}</strong>
            <span>Asal: ${this.escapeHtml(item.asalKampus || item.institusi || "-")}</span>
            <span>No: ${this.escapeHtml(item.nomorNaskah || item.nomorSurat || "-")}</span>
          </div>
        </td>
        <td>
          <div class="lintas-from-cell">
            <strong>${this.escapeHtml(item.dari || "-")}</strong>
            <span>Koordinator</span>
          </div>
        </td>
        <td>${this.renderLintasTargetCell(recipients)}</td>
        <td class="date-cell">${this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi)}</td>
        <td>${this.renderKoordinasiLintasStatus(item)}</td>
        <td class="actions-cell">
          <button class="btn btn-sm btn-outline" onclick="Dashboard.showKoordinasiMasukDetail('${id}')">
            ${this.icon("fileText")}
            <span>Detail</span>
          </button>
        </td>
      </tr>`;
  },

  showKoordinasiMasukDetail(id) {
    const item = DataLoader.getKoordinasiLintasKerja().find((row) => row.id === id);
    if (!item) return;
    const recipients = DataLoader.getKoordinasiLintasRecipients(item);
    const recipientRows = recipients.map((recipient) => [
      recipient.nama,
      recipient.jabatan,
      recipient.organisasi_nama
    ].filter(Boolean).join(" - ")).join("\n");

    const modal = document.getElementById("mainModal");
    modal.querySelector(".modal-header h3").textContent = "Detail Koordinasi Lintas Kerja";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="detail-grid">
        ${this.detailRow("ID", item.id || "-")}
        ${this.detailRow("Nomor Naskah", item.nomorNaskah || "-")}
        ${this.detailRow("Perihal", item.perihal || "-", true)}
        ${this.detailRow("Asal Kampus", item.asalKampus || item.institusi || "-")}
        ${this.detailRow("Dari", item.dari || "-", true)}
        ${this.detailRow("Ketua Tujuan", recipientRows || "-", true)}
        ${this.detailRow("Waktu di Koordinasikan", this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi))}
        <div class="detail-row">
          <div class="detail-label">Status</div>
          <div class="detail-value">${this.renderKoordinasiLintasStatus(item)}</div>
        </div>
        <div class="detail-row detail-full">
          <div class="detail-label">Instruksi/Catatan</div>
          <div class="detail-value">${this.formatMultiline(item.pesan || item.instruksi || "-")}</div>
        </div>
      </div>`;
    modal.querySelector(".modal-footer").innerHTML = `<button class="btn btn-sm btn-outline" onclick="Dashboard.closeModal()">Tutup</button>`;
    modal.classList.add("show");
  },

  onSearch(query) {
    this.searchQuery = String(query || "").toLowerCase();
    this.currentPage = 1;

    if (this.currentView !== "surat") {
      this.navigate("surat", { preserveFilters: true });
      return;
    }

    this.refreshSuratTable();
  },

  onFilter(filter) {
    this.currentFilter = filter;
    this.currentPage = 1;
    this.refreshSuratTable();
  },

  onStaffFilter(staffId) {
    this.currentStaffFilter = staffId || "all";
    this.currentPage = 1;
    this.refreshSuratTable();
  },

  onLogSearch(query) {
    this.logSearchQuery = String(query || "").toLowerCase();
    this.currentPage = 1;
    this.renderKoordinasi();
  },

  onLogStaffFilter(value) {
    this.logStaffFilter = value || "all";
    this.currentPage = 1;
    this.renderKoordinasi();
  },

  onLogStatusFilter(value) {
    this.logStatusFilter = value || "all";
    this.currentPage = 1;
    this.renderKoordinasi();
  },

  onLogTypeFilter(value) {
    this.logTypeFilter = value || "all";
    this.currentPage = 1;
    this.renderKoordinasi();
  },

  getFilteredSuratList() {
    const isAdmin = this.session.role === "admin";
    let surat = isAdmin
      ? DataLoader.getNaskahSuratList()
      : this.getSessionStaffTasks();

    if (this.currentFilter !== "all") surat = surat.filter((s) => this.suratMatchesFilter(s, this.currentFilter));
    if (isAdmin && this.currentStaffFilter !== "all") {
      surat = this.currentStaffFilter === "unassigned"
        ? surat.filter((s) => !s.assignedTo)
        : surat.filter((s) => s.assignedTo === this.currentStaffFilter);
    }
    if (this.searchQuery) {
      surat = surat.filter((s) => {
        const haystack = [
          this.suratTitle(s),
          this.suratSubtitle(s),
          this.suratTypeLabel(s),
          this.suratNumber(s),
          this.readStatusInfo(s).label,
          this.suratProcessStatus(s),
          s.nomorNaskah,
          s.nomorSurat,
          s.naskahMasukId,
          s.namaPengirim,
          s.institusi,
          s.asalKampus,
          s.asalSurat,
          s.dari,
          s.kepada,
          s.sourceLabel,
          s.jabatanPengirim,
          s.id
        ].join(" ").toLowerCase();
        return haystack.includes(this.searchQuery);
      });
    }
    return surat;
  },

  refreshSuratTable() {
    const isAdmin = this.session.role === "admin";
    const surat = this.getFilteredSuratList();

    const totalPages = Math.ceil(surat.length / this.perPage);
    const start = (this.currentPage - 1) * this.perPage;
    const pageData = surat.slice(start, start + this.perPage);
    const container = document.getElementById("suratTableBody");
    if (!container) return;

    if (!pageData.length) {
      container.innerHTML = this.renderEmptyState("inbox", "Tidak ada surat", "Coba ubah pencarian atau filter status.");
      return;
    }

    let rows = "";
    if (isAdmin) {
      rows = pageData.map((suratItem, index) => this.renderAdminSuratRow(suratItem, start + index + 1)).join("");
    } else {
      rows = this.renderStaffTaskRows(pageData, start);
    }
    const headers = isAdmin
      ? `<th>No</th><th>Jenis</th><th>Naskah Surat</th><th>Tanggal</th><th>Durasi</th><th>Tindak Lanjut</th><th>Status Baca</th><th>Status Proses</th><th>Staff</th><th>Assign</th><th>Aksi</th>`
      : `<th>No</th><th>Jenis</th><th>Naskah Surat</th><th>Tanggal</th><th>Durasi</th><th>Status Baca</th><th>Status Proses</th><th>Status Terakhir</th><th>Aksi</th>`;

    container.innerHTML = `
      <div class="table-scroll">
        <table class="data-table surat-table ${isAdmin ? "surat-table-admin" : "surat-table-staff"}">
          <thead>
            <tr>${headers}</tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${this.renderPagination(totalPages)}`;
  },

  renderAdminSuratRow(s, number) {
    const staffList = DataLoader.getStaffList();
    const assignedStaff = staffList.find((staff) => staff.id === s.assignedTo);
    const assignedLabel = assignedStaff ? this.firstName(assignedStaff.nama) : s.assignedTo;
    const id = this.escapeAttr(s.id);
    const assignControl = !s.canAssign
      ? `<span class="assignment-locked">${this.icon("database")} <span>${this.escapeHtml(s.sourceLabel || "Riwayat SRIKANDI")}</span></span>`
      : s.assignedTo
      ? `<span class="assignment-locked">${this.icon("checkCircle")} <span>${s.assignmentSource === "spreadsheet" ? "Sudah dikoordinasikan" : "Sudah diberi tugas"}</span></span>`
      : `
          <div class="assign-inline">
            <select class="filter-select" id="assign-${id}">
              <option value="">Pilih staff</option>
              ${staffList.map((staff) => `<option value="${this.escapeAttr(staff.id)}">${this.escapeHtml(this.firstName(staff.nama))}</option>`).join("")}
            </select>
            <button class="btn btn-sm btn-primary" onclick="Dashboard.assignSurat('${id}')">
              ${this.icon("send")}
              <span>Tugaskan</span>
            </button>
          </div>`;

    return `
      <tr>
        <td class="table-number">${number}</td>
        <td>${this.badge(this.suratTypeLabel(s))}</td>
        <td>${this.renderSuratNaskahCell(s)}</td>
        <td>${this.formatDate(this.suratDate(s))}</td>
        <td>${this.escapeHtml(this.completionDurationLabel(s))}</td>
        <td>${this.workflowBadge(s)}</td>
        <td>${this.readStatusCell(s)}</td>
        <td>${this.renderProcessStatusCell(s)}</td>
        <td>${s.assignedTo ? this.escapeHtml(assignedLabel || s.assignedTo) : '<span class="muted">-</span>'}</td>
        <td>${assignControl}</td>
        <td class="actions-cell">
          <button class="btn btn-sm btn-outline" onclick="Dashboard.showDetail('${id}')">
            ${this.icon("fileText")}
            <span>Detail</span>
          </button>
        </td>
      </tr>`;
  },

  renderStaffRows(data, startIdx = 0) {
    return data.map((s, index) => {
      const id = this.escapeAttr(s.id);
      return `
        <tr>
          <td class="table-number">${startIdx + index + 1}</td>
          <td>${this.badge(this.suratTypeLabel(s))}</td>
          <td>${this.renderSuratNaskahCell(s)}</td>
          <td>${this.formatDate(this.suratDate(s))}</td>
          <td>${this.escapeHtml(this.completionDurationLabel(s))}</td>
          <td>${this.workflowBadge(s)}</td>
          <td>${this.readStatusCell(s)}</td>
          <td>${this.renderProcessStatusCell(s)}</td>
          <td class="actions-cell">
            <div class="row-actions">
              <button class="btn btn-sm btn-outline" onclick="Dashboard.showDetail('${id}')">
                ${this.icon("fileText")}
                <span>Detail</span>
              </button>
              ${s.statusWorkflow !== "Selesai" ? `
                <button class="btn btn-sm btn-success" onclick="Dashboard.showStatusModal('${id}')">
                  ${this.icon("play")}
                  <span>Tindak Lanjut</span>
                </button>` : ""}
            </div>
          </td>
      </tr>`;
    }).join("");
  },

  renderStaffTaskRows(data, startIdx = 0) {
    if (!data.length) {
      return `
        <tr>
          <td colspan="9">
            ${this.renderEmptyState("clipboardList", "Tidak ada tugas pada filter ini", "Pilih status lain untuk melihat tugas staff.")}
          </td>
        </tr>`;
    }

    return data.map((item, index) => {
      const isLog = item.detailType === "log" || item.processSource === "SRIKANDI";
      const id = this.escapeAttr(item.id);
      const statusKey = this.getStaffTaskStatusKey(item);
      const detailAction = isLog
        ? `Dashboard.showLogDetail('${id}')`
        : `Dashboard.showDetail('${id}')`;
      return `
        <tr>
          <td class="table-number">${startIdx + index + 1}</td>
          <td>${this.badge(item.detailSource || this.suratTypeLabel(item))}</td>
          <td>${this.renderSuratNaskahCell(item)}</td>
          <td>${this.formatDate(this.suratDate(item))}</td>
          <td>${this.escapeHtml(this.completionDurationLabel(item))}</td>
          <td>${this.readStatusCell(item)}</td>
          <td>
            <div class="process-status-cell">
              ${this.badge(item.processStatus || this.suratProcessStatus(item))}
              <span>${this.escapeHtml(item.processSource || this.suratProcessSource(item))}</span>
            </div>
          </td>
          <td>${this.renderLastStatusCell(item)}</td>
          <td class="actions-cell">
            <div class="row-actions">
              <button class="btn btn-sm btn-outline" onclick="${detailAction}">
                ${this.icon("fileText")}
                <span>Detail</span>
              </button>
              ${!isLog && statusKey !== "done" ? `
                <button class="btn btn-sm btn-success" onclick="Dashboard.showStatusModal('${id}')">
                  ${this.icon("play")}
                  <span>Tindak Lanjut</span>
                </button>` : ""}
            </div>
          </td>
        </tr>`;
    }).join("");
  },

  renderStaffHistoryRows(items = []) {
    if (!items.length) {
      return `
        <tr>
          <td colspan="7">
            ${this.renderEmptyState("clipboardList", "Belum ada history", "Riwayat aktivitas/tugas staff akan muncul setelah ada data.")}
          </td>
        </tr>`;
    }

    return items.map((item, index) => {
      const isLog = item.detailType === "log" || item.processSource === "SRIKANDI";
      const id = this.escapeAttr(item.id);
      const detailAction = isLog
        ? `Dashboard.showLogDetail('${id}')`
        : `Dashboard.showDetail('${id}')`;
      return `
        <tr>
          <td class="table-number">${index + 1}</td>
          <td>${this.renderSuratNaskahCell(item)}</td>
          <td>${this.escapeHtml(item.detailSource || this.suratTypeLabel(item))}</td>
          <td>${this.badge(item.processStatus || this.suratProcessStatus(item))}</td>
          <td>${this.renderLastStatusCell(item)}</td>
          <td>${this.escapeHtml(item.processSource || this.suratProcessSource(item))}</td>
          <td class="actions-cell">
            <button class="btn btn-sm btn-outline" onclick="${detailAction}">
              ${this.icon("fileText")}
              <span>Detail</span>
            </button>
          </td>
        </tr>`;
    }).join("");
  },

  exportSuratExcel() {
    const staffList = DataLoader.getStaffList();
    const staffName = (id) => staffList.find((staff) => staff.id === id)?.nama || id || "";
    const rows = this.getFilteredSuratList().map((item, index) => {
      const origin = this.suratOriginParts(item);
      return [
        index + 1,
        this.suratTypeLabel(item),
        this.suratNumber(item),
        this.suratTitle(item),
        origin.nama,
        origin.jabatan,
        origin.instansi,
        this.formatDate(this.suratDate(item)),
        this.displayStatusLabel(item.statusWorkflow || ""),
        this.readStatusInfo(item).label,
        this.suratProcessStatus(item),
        this.suratProcessSource(item),
        staffName(item.assignedTo),
        this.completionDurationLabel(item),
        item.instruksi || "",
        (item.catatan || []).map((catatan) => `${catatan.oleh || "-"}: ${catatan.text || ""}`).join(" | ")
      ];
    });

    this.exportCsv("naskah-surat", [
      "No",
      "Jenis",
      "Nomor Surat",
      "Naskah",
      "Nama Pengirim",
      "Jabatan Pengirim",
      "Instansi Pengirim",
      "Tanggal",
      "Tindak Lanjut",
      "Status Baca",
      "Status Proses",
      "Sumber Status Proses",
      "Staff",
      "Jangka Waktu",
      "Instruksi",
      "Catatan"
    ], rows);
  },

  exportLogExcel() {
    const rows = this.getFilteredLogList().map((log, index) => [
      index + 1,
      DataLoader.getKoordinasiLogType(log).label,
      [
        log.perihal || "-",
        `Asal: ${log.asalKampus || log.institusi || log.namaPengirim || "-"}`,
        `Nomor Naskah: ${log.nomorSurat || log.nomorNaskah || "-"}`
      ].join("\n"),
      log.dari || "",
      (log.staffNames || []).join(", ") || log.kepada || "",
      this.formatDate(log.tanggalDisposisiRaw || log.tanggalDisposisi || log.tanggalKoordinasiRaw || log.tanggalKoordinasi),
      log.status || "",
      this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi),
      log.statusBaca || "",
      log.pesan || ""
    ]);

    this.exportCsv("log-koordinasi", [
      "No",
      "Jenis",
      "Naskah Surat",
      "Dari",
      "Kepada",
      "Tanggal Disposisi",
      "Status",
      "Dikoordinasikan",
      "Status Baca",
      "Catatan"
    ], rows);
  },

  exportKoordinasiMasukExcel() {
    const rows = this.getFilteredKoordinasiMasukList().map((item, index) => {
      const status = this.getKoordinasiLintasStatusInfo(item);
      return [
        index + 1,
        item.nomorNaskah || "",
        item.perihal || "",
        item.asalKampus || item.institusi || "",
        item.dari || "",
        DataLoader.getKoordinasiLintasRecipients(item)
          .map((recipient) => [recipient.nama, recipient.jabatan, recipient.organisasi_nama].filter(Boolean).join(" - "))
          .join(" | "),
        this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi),
        status.read.label,
        status.finish.label,
        item.pesan || ""
      ];
    });

    this.exportCsv("koordinasi-lintas-kerja", [
      "No",
      "Nomor Naskah",
      "Perihal",
      "Asal Kampus",
      "Dari",
      "Ketua Tujuan",
      "Waktu di Koordinasikan",
      "Status Baca",
      "Status Selesai",
      "Catatan"
    ], rows);
  },

  exportCsv(baseName, headers, rows) {
    const separator = ";";
    const today = new Date().toISOString().slice(0, 10);
    const csvRows = [headers, ...rows].map((row) => row.map((cell) => this.csvCell(cell, separator)).join(separator));
    const blob = new Blob([`\uFEFF${csvRows.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${baseName}-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    this.notify("success", "Ekspor Excel", `${rows.length} baris data berhasil disiapkan.`);
  },

  csvCell(value, separator = ";") {
    let text = String(value ?? "").replace(/\r?\n/g, " ").trim();
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    const escaped = text.replace(/"/g, '""');
    return escaped.includes(separator) || escaped.includes('"') ? `"${escaped}"` : escaped;
  },

  renderPagination(totalPages) {
    if (totalPages <= 1) return "";
    let html = '<div class="pagination">';
    if (this.currentPage > 1) {
      html += `<button class="page-btn page-btn-wide" onclick="Dashboard.goPage(1)">First Page</button>`;
      html += `<button class="page-btn" onclick="Dashboard.goPage(${this.currentPage - 1})">&lt;</button>`;
    }

    const start = Math.max(1, this.currentPage - 2);
    const end = Math.min(totalPages, start + 4);
    for (let page = start; page <= end; page++) {
      html += `<button class="page-btn ${page === this.currentPage ? "active" : ""}" onclick="Dashboard.goPage(${page})">${page}</button>`;
    }

    if (this.currentPage < totalPages) {
      html += `<button class="page-btn" onclick="Dashboard.goPage(${this.currentPage + 1})">&gt;</button>`;
      html += `<button class="page-btn page-btn-wide" onclick="Dashboard.goPage(${totalPages})">Last Page</button>`;
    }
    return `${html}</div>`;
  },

  renderEmptyState(icon, title, message) {
    return `
      <div class="empty-state">
        <div class="empty-icon">${this.icon(icon)}</div>
        <h3>${this.escapeHtml(title)}</h3>
        <p>${this.escapeHtml(message)}</p>
      </div>`;
  },

  goPage(page) {
    this.currentPage = Math.max(1, Number(page) || 1);
    if (this.currentView === "koordinasi") {
      this.renderKoordinasi();
      return;
    }
    if (this.currentView === "koordinasiMasuk") {
      this.refreshKoordinasiMasukTable();
      return;
    }
    const statusRoutes = {
      taskTodo: "todo",
      taskProcess: "process",
      taskPending: "pending",
      taskDone: "done"
    };
    if (statusRoutes[this.currentView]) {
      this.renderStaffStatusPage(statusRoutes[this.currentView]);
      return;
    }
    if (this.currentView === "cariSurat") {
      this.renderCariSuratPage();
      return;
    }
    this.refreshSuratTable();
  },

  async assignSurat(suratId) {
    const surat = DataLoader.getSuratById(suratId);
    if (surat.canAssign === false) {
      alert("Data ini berasal dari riwayat SRIKANDI, jadi tidak bisa diberi tugas ulang dari TEMAN SRIKANDI.");
      this.refreshSuratTable();
      return;
    }
    if (surat.assignedTo) {
      alert("Surat ini sudah memiliki staff. Penugasan manual hanya tersedia untuk surat yang masih kosong.");
      this.refreshSuratTable();
      return;
    }

    const select = document.getElementById(`assign-${suratId}`);
    if (!select || !select.value) {
      alert("Pilih staff terlebih dahulu.");
      return;
    }

    let assigned = null;
    try {
      assigned = await DataLoader.assignSurat(suratId, select.value, this.session.nama);
    } catch (error) {
      alert(error.message || "Penugasan surat gagal.");
      this.refreshSuratTable();
      return;
    }

    if (!assigned) {
      alert("Surat ini sudah memiliki staff atau tidak ditemukan.");
      this.refreshSuratTable();
      return;
    }

    this.renderSidebar();
    this.refreshSuratTable();
  },

  showDetail(suratId) {
    const s = DataLoader.getSuratById(suratId);
    const isAdmin = this.session.role === "admin";
    const staff = s.assignedTo ? DataLoader.getStaffById(s.assignedTo) : null;
    const modal = document.getElementById("mainModal");
    const origin = this.suratOriginParts(s);

    modal.querySelector(".modal-header h3").textContent = "Detail Surat";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="detail-grid">
        ${this.detailRow("ID Surat", s.id)}
        ${this.detailRow("Jenis", this.suratTypeLabel(s))}
        ${this.detailRow("Nomor Surat", this.suratNumber(s))}
        ${this.detailRow("Perihal", this.suratTitle(s), true)}
        ${this.detailRow("Nama Pengirim", origin.nama || "-")}
        ${this.detailRow("Jabatan Pengirim", origin.jabatan || "-")}
        ${this.detailRow("Instansi Pengirim", origin.instansi || "-")}
        ${this.detailRow("Tanggal Naskah", this.formatDate(this.suratDate(s)))}
        ${this.detailRow("Tanggal Disposisi", this.formatDate(s.tanggalDisposisi))}
        ${this.detailRow("Jangka Waktu", this.completionDurationLabel(s))}
        <div class="detail-row detail-full">
          <div class="detail-label">Instruksi</div>
          <div class="detail-value">${this.formatMultiline(s.instruksi || "-")}</div>
        </div>
        <div class="detail-row">
          <div class="detail-label">Status Workflow</div>
          <div class="detail-value">${this.workflowBadge(s)}</div>
        </div>
        <div class="detail-row">
          <div class="detail-label">Status Baca</div>
          <div class="detail-value">
            ${this.readBadge(s)}
            ${s.tanggalDilihat ? `<div class="small-muted">Dilihat: ${this.formatDateTime(s.tanggalDilihat)}</div>` : ""}
          </div>
        </div>
        <div class="detail-row">
          <div class="detail-label">Status Proses</div>
          <div class="detail-value">
            ${this.badge(this.suratProcessStatus(s))}
            <div class="small-muted">${this.escapeHtml(this.suratProcessSource(s) === "WhatsApp" ? "Sumber: WhatsApp" : "Sumber: sistem")}</div>
          </div>
        </div>
        ${this.detailRow("Status Terakhir", this.statusLastText(s))}
        <div class="detail-row">
          <div class="detail-label">${s.assignmentSource === "spreadsheet" ? "Dikoordinasikan Kepada" : "Tugas Kepada"}</div>
          <div class="detail-value">${staff ? this.escapeHtml(staff.nama) : '<span class="muted">Belum ada tugas</span>'}</div>
        </div>
        ${s.link ? `
          <div class="detail-row detail-full">
            <div class="detail-label">Link Srikandi</div>
            <div class="detail-value">
              <a href="${this.escapeAttr(s.link)}" target="_blank" rel="noreferrer" class="inline-link">
                ${this.icon("externalLink")}
                <span>Buka di Srikandi</span>
              </a>
            </div>
          </div>` : ""}
      </div>
      <div class="detail-section">
        <div class="detail-label">Catatan</div>
        ${(s.catatan && s.catatan.length) ? `
          <ul class="catatan-list">
            ${s.catatan.map((catatan) => `
              <li class="catatan-item">
                <div class="catatan-meta">${this.escapeHtml(catatan.oleh)} - ${this.escapeHtml(new Date(catatan.waktu).toLocaleString("id-ID"))}</div>
                <div class="catatan-text">${this.escapeHtml(catatan.text)}</div>
              </li>`).join("")}
          </ul>` : '<div class="detail-value muted">Belum ada catatan</div>'}
      </div>
      <div class="detail-section">
        <div class="detail-label">Riwayat</div>
        ${(s.riwayat && s.riwayat.length) ? `
          <div class="timeline">
            ${s.riwayat.map((item) => `
              <div class="timeline-item">
                <div class="time">${this.escapeHtml(new Date(item.waktu).toLocaleString("id-ID"))} - ${this.escapeHtml(item.oleh)}</div>
                <div class="event">${this.escapeHtml(item.detail)}</div>
              </div>`).join("")}
          </div>` : '<div class="detail-value muted">Belum ada riwayat</div>'}
      </div>
      ${!isAdmin && s.statusWorkflow !== "Selesai" ? `
        <div class="detail-section">
          <div class="form-group">
            <label for="newCatatan">Tambah Catatan</label>
            <textarea class="form-input" id="newCatatan" placeholder="Tulis catatan..."></textarea>
          </div>
          <button class="btn btn-sm btn-primary" onclick="Dashboard.addCatatan('${this.escapeAttr(s.id)}')">
            ${this.icon("note")}
            <span>Simpan Catatan</span>
          </button>
        </div>` : ""}`;

    let footer = "";
    if (!isAdmin && s.statusWorkflow !== "Selesai") {
      const id = this.escapeAttr(s.id);
      footer = `
        <button class="btn btn-sm btn-warning" onclick="Dashboard.showReturnModal('${id}')">
          ${this.icon("cornerUpLeft")}
          <span>Kembalikan</span>
        </button>
        ${this.renderStatusActionButtons(id)}`;
    }

    modal.querySelector(".modal-footer").innerHTML = footer;
    modal.classList.add("show");
  },

  renderStatusActionButtons(suratId) {
    const allowedTones = new Set(["primary", "secondary", "outline", "success", "warning"]);
    return DataLoader.getProcessStatuses()
      .map((status) => {
        const tone = allowedTones.has(status.tone) ? status.tone : "secondary";
        return `
          <button class="btn btn-sm btn-${this.escapeAttr(tone)}" onclick="Dashboard.changeStatus('${this.escapeAttr(suratId)}','${this.escapeAttr(status.value)}')">
            ${this.icon(status.icon || "settings")}
            <span>${this.escapeHtml(status.label)}</span>
          </button>`;
      })
      .join("");
  },

  detailRow(label, value, full = false) {
    return `
      <div class="detail-row ${full ? "detail-full" : ""}">
        <div class="detail-label">${this.escapeHtml(label)}</div>
        <div class="detail-value">${this.escapeHtml(value)}</div>
      </div>`;
  },

  showStatusModal(suratId) {
    this.showDetail(suratId);
  },

  showReturnModal(suratId) {
    const modal = document.getElementById("mainModal");
    modal.querySelector(".modal-header h3").textContent = "Kembalikan Surat ke Admin";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="form-group">
        <label for="returnReason">Alasan Pengembalian</label>
        <textarea class="form-input" id="returnReason" placeholder="Contoh: Surat ini terkait bidang akademik, bukan bidang saya"></textarea>
      </div>`;
    modal.querySelector(".modal-footer").innerHTML = `
      <button class="btn btn-sm btn-outline" onclick="Dashboard.closeModal()">Batal</button>
      <button class="btn btn-sm btn-danger" onclick="Dashboard.returnSurat('${this.escapeAttr(suratId)}')">
        ${this.icon("cornerUpLeft")}
        <span>Kembalikan</span>
      </button>`;
    modal.classList.add("show");
  },

  async changeStatus(suratId, status) {
    try {
      await DataLoader.updateStatus(suratId, status, this.session.nama);
    } catch (error) {
      alert(error.message || "Status surat gagal diubah.");
      return;
    }

    this.closeModal();
    this.renderSidebar();
    if (this.currentView === "surat") this.refreshSuratTable();
    else this.navigate(this.currentView);
  },

  async addCatatan(suratId) {
    const input = document.getElementById("newCatatan");
    const text = input ? input.value.trim() : "";
    if (!text) return;

    try {
      await DataLoader.addCatatan(suratId, text, this.session.nama);
    } catch (error) {
      alert(error.message || "Catatan gagal disimpan.");
      return;
    }

    this.showDetail(suratId);
  },

  async returnSurat(suratId) {
    const input = document.getElementById("returnReason");
    const reason = input ? input.value.trim() : "";
    if (!reason) {
      alert("Silakan isi alasan pengembalian.");
      return;
    }

    try {
      await DataLoader.returnToAdmin(suratId, reason, this.session.nama);
    } catch (error) {
      alert(error.message || "Surat gagal dikembalikan.");
      return;
    }

    this.closeModal();
    this.renderSidebar();
    if (this.currentView === "surat") this.refreshSuratTable();
    else this.navigate(this.currentView);
  },

  closeModal() {
    document.getElementById("mainModal").classList.remove("show");
  },

  getFilteredLogList() {
    let logs = DataLoader.getLogKoordinasi();

    if (this.logTypeFilter !== "all") {
      logs = logs.filter((log) => {
        const type = DataLoader.getKoordinasiLogType(log);
        return this.logTypeFilter === "internal" ? type.hasInternal : type.hasLintas;
      });
    }

    if (this.logStaffFilter !== "all") {
      const staffNeedle = this.logStaffFilter.toLowerCase();
      logs = logs.filter((log) => {
        const haystack = [log.kepada, (log.staffNames || []).join(" ")].join(" ").toLowerCase();
        return haystack.includes(staffNeedle);
      });
    }

    if (this.logStatusFilter !== "all") {
      const filterKey = this.logStatusFilter.toLowerCase();
      logs = logs.filter((log) => (
        this.getLogStatusLabels(log)
          .map((status) => String(status || "").toLowerCase())
          .includes(filterKey)
      ));
    }

    if (this.logSearchQuery) {
      logs = logs.filter((log) => {
        const haystack = [
          log.nomorNaskah,
          log.nomorSurat,
          log.perihal,
          log.asalKampus,
          log.dari,
          log.kepada,
          (log.staffNames || []).join(" "),
          log.status,
          this.logRecipientStatusText(log),
          log.pesan,
          log.tanggalKoordinasi
        ].join(" ").toLowerCase();
        return haystack.includes(this.logSearchQuery);
      });
    }

    return logs;
  },

  logNaskahAsal(log = {}) {
    return log.asalKampus || log.institusi || log.namaPengirim || log.asalSurat || "-";
  },

  logTanggalDisposisi(log = {}) {
    return log.tanggalDisposisiRaw ||
      log.tanggalDisposisi ||
      log.tanggalKoordinasiRaw ||
      log.tanggalKoordinasi ||
      "";
  },

  renderKoordinasi() {
    let logs = DataLoader.getLogKoordinasi();
    const body = document.getElementById("contentBody");
    const totalLogs = logs.length;
    const breakdown = DataLoader.getLogKoordinasiBreakdown();
    const staffList = DataLoader.getStaffList();
    const logStatuses = Array.from(new Set(
      logs.flatMap((log) => this.getLogStatusLabels(log)).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));
    logs = this.getFilteredLogList();

    const totalPages = Math.ceil(logs.length / this.logPerPage);
    if (totalPages && this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.logPerPage;
    const pageData = logs.slice(start, start + this.logPerPage);
    const end = Math.min(start + pageData.length, logs.length);

    body.innerHTML = `
      <div class="dashboard-metric-strip fade-in log-summary-strip">
        ${this.renderMetricChip("yellow", "Jumlah Lintas Kerja", breakdown.lintas, "send")}
        ${this.renderMetricChip("purple", "Jumlah Internal", breakdown.internal, "users")}
      </div>
      <div class="table-card slide-up">
        <div class="table-header table-header-log">
          <div class="table-title-block">
            <p class="eyebrow">Arsip koordinasi</p>
            <h3>Log Koordinasi (${logs.length}${this.logSearchQuery ? ` dari ${totalLogs}` : ""})</h3>
            ${logs.length ? `<p class="table-title-meta">Menampilkan ${start + 1}-${end} dari ${logs.length} data</p>` : ""}
          </div>
          <div class="table-filters log-filter-toolbar">
            <div class="filter-input">
              ${this.icon("search")}
              <input type="text" placeholder="Cari nomor surat, perihal, unit, catatan" id="logSearchInput" value="${this.escapeAttr(this.logSearchQuery)}" onkeydown="if(event.key==='Enter'){event.preventDefault();Dashboard.onLogSearch(this.value)}">
            </div>
            <label class="select-shell">
              ${this.icon("send")}
              <select class="filter-select" id="logTypeFilter" onchange="Dashboard.onLogTypeFilter(this.value)">
                <option value="all">Semua Jenis</option>
                <option value="internal">Internal Staff (${breakdown.internal})</option>
                <option value="lintas">Lintas Kerja (${breakdown.lintas})</option>
              </select>
            </label>
            <label class="select-shell">
              ${this.icon("users")}
              <select class="filter-select" id="logStaffFilter" onchange="Dashboard.onLogStaffFilter(this.value)">
                <option value="all">Semua Staff</option>
                ${staffList.map((staff) => `<option value="${this.escapeAttr(staff.nama)}">${this.escapeHtml(this.firstName(staff.nama))}</option>`).join("")}
              </select>
            </label>
            <label class="select-shell">
              ${this.icon("filter")}
              <select class="filter-select" id="logStatusFilter" onchange="Dashboard.onLogStatusFilter(this.value)">
                <option value="all">Semua Status</option>
                ${logStatuses.map((status) => `<option value="${this.escapeAttr(status)}">${this.escapeHtml(status)}</option>`).join("")}
              </select>
            </label>
            <button class="btn btn-sm btn-secondary" onclick="Dashboard.exportLogExcel()">
              ${this.icon("spreadsheet")}
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>
        ${pageData.length ? `
          <div class="table-scroll">
            <table class="data-table log-table">
              <thead><tr><th>No</th><th>Jenis</th><th>Naskah Surat</th><th>Alur Koordinasi</th><th>Tanggal Disposisi</th><th>Status</th><th>Dikoordinasikan</th><th>Aksi</th></tr></thead>
              <tbody>${pageData.map((log, index) => {
                const nomorNaskah = log.nomorSurat || log.nomorNaskah || "-";
                const asal = this.logNaskahAsal(log);
                return `
                  <tr>
                    <td>${start + index + 1}</td>
                    <td>${this.badge(DataLoader.getKoordinasiLogType(log).label)}</td>
                    <td>
                      <div class="log-naskah-cell">
                        <strong>${this.escapeHtml(log.perihal || "-")}</strong>
                        <span>Asal: ${this.escapeHtml(asal)}</span>
                        <span>Nomor Naskah: ${this.escapeHtml(nomorNaskah)}</span>
                      </div>
                    </td>
                    <td>
                      <div class="log-flow-cell">
                        <div><span>Dari</span><strong>${this.escapeHtml(log.dari || "-")}</strong></div>
                        <div><span>Kepada</span><strong>${this.escapeHtml((log.staffNames || []).join(", ") || "-")}</strong></div>
                      </div>
                    </td>
                    <td>${this.formatDate(this.logTanggalDisposisi(log))}</td>
                    <td>${this.logRecipientStatusHtml(log)}</td>
                    <td>${this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi)}</td>
                    <td>
                      <button class="btn btn-sm btn-outline" onclick="Dashboard.showLogDetail('${this.escapeAttr(log.id)}')">
                        ${this.icon("fileText")}
                        <span>Detail</span>
                      </button>
                    </td>
                  </tr>`;
              }).join("")}</tbody>
            </table>
          </div>
          ${this.renderPagination(totalPages)}` : this.renderEmptyState(
            "clipboardList",
            this.logSearchQuery ? "Log tidak ditemukan" : "Belum ada log",
            this.logSearchQuery ? "Coba gunakan kata kunci lain." : "Data log koordinasi belum tersedia."
          )}
      </div>`;

    const typeFilter = document.getElementById("logTypeFilter");
    if (typeFilter) typeFilter.value = this.logTypeFilter;
    const staffFilter = document.getElementById("logStaffFilter");
    if (staffFilter) staffFilter.value = this.logStaffFilter;
    const statusFilter = document.getElementById("logStatusFilter");
    if (statusFilter) statusFilter.value = this.logStatusFilter;
  },

  showLogDetail(logId) {
    const log = DataLoader.getLogKoordinasi().find((item) => item.id === logId);
    if (!log) return;

    const recipientStatuses = this.getLogRecipientStatusItems(log);
    const modal = document.getElementById("mainModal");
    modal.querySelector(".modal-header h3").textContent = "Detail Log Koordinasi";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="detail-grid">
        ${this.detailRow("Nomor Naskah", log.nomorNaskah || "-")}
        ${this.detailRow("Asal Kampus", log.asalKampus || "-")}
        ${this.detailRow("Dari", log.dari || "-")}
        ${this.detailRow("Kepada", (log.staffNames || []).join(", ") || log.kepada || "-", true)}
        ${this.detailRow("Status", this.displayStatusLabel(log.status || "-"))}
        ${this.detailRow("Status Terakhir", this.statusLastText(log))}
        ${this.detailRow("Status Baca", log.statusBaca || "-")}
        ${this.detailRow("Dilihat Pada", log.tanggalDilihatRaw ? this.formatDateTime(log.tanggalDilihatRaw) : this.formatDateTime(log.tanggalDilihat))}
        ${this.detailRow("Tanggal Disposisi", this.formatDate(this.logTanggalDisposisi(log)))}
        ${this.detailRow("Dikoordinasikan Pada", this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi))}
        ${this.detailRow("Perihal", log.perihal || "-", true)}
        ${this.detailRow("Catatan", log.pesan || "-", true)}
        ${recipientStatuses.length ? `
          <div class="detail-row detail-full">
            <div class="detail-label">Kasi yang Dikoordinasikan</div>
            <div class="detail-value">
              <div class="recipient-list">
                ${recipientStatuses.map((item) => `
                  <div class="recipient-item">
                    <div>
                      <strong>${this.escapeHtml(item.nama || "-")}</strong>
                      <span>${this.escapeHtml(item.jabatan || item.organisasi_nama || "-")}</span>
                    </div>
                    <div class="recipient-badges">
                      ${this.badge(item.status || "Koordinasi")}
                    </div>
                  </div>`).join("")}
              </div>
            </div>
          </div>` : ""}
        ${this.detailRow("Lampiran", log.lampiran || "-", true)}
        ${log.link ? `
          <div class="detail-row detail-full">
            <div class="detail-label">Link SRIKANDI</div>
            <div class="detail-value">
              <a href="${this.escapeAttr(log.link)}" target="_blank" rel="noreferrer" class="inline-link">
                ${this.icon("externalLink")}
                <span>Buka di SRIKANDI</span>
              </a>
            </div>
          </div>` : ""}
      </div>`;
    modal.querySelector(".modal-footer").innerHTML = "";
    modal.classList.add("show");
  },

  getStaffWorkloadDetail(staffId) {
    const staff = DataLoader.getStaffList().find((item) => item.id === staffId);
    if (!staff) return null;

    const workload = DataLoader.getStaffWorkload().find((item) => item.id === staffId) || {
      ...staff,
      total: 0,
      ditugaskan: 0,
      diproses: 0,
      pending: 0,
      belumSelesai: 0,
      selesai: 0
    };
    const staffKey = DataLoader.normalizeLookup(staff.nama);
    const manualItems = DataLoader.getSuratMasuk()
      .filter((item) => item.assignedTo === staff.id && item.assignmentSource !== "spreadsheet")
      .map((item) => ({
        ...item,
        detailType: "surat",
        detailSource: "Tugas Manual",
        processStatus: this.suratProcessStatus(item),
        processSource: this.suratProcessSource(item),
        statusUpdatedAt: this.statusUpdatedAt(item)
      }));
    const logItems = DataLoader.getLogKoordinasi()
      .filter((log) => DataLoader.resolveStaffIdByNames([staff], log.staffNames || []) === staff.id)
      .map((log) => {
        const recipient = this.getLogRecipientStatusItems(log).find((item) => DataLoader.normalizeLookup(item.nama) === staffKey);
        const status = recipient?.status || log.status || "Koordinasi";
        const processStatus = recipient?.statusProses || recipient?.status_proses || log.statusProses || log.status_process || status;
        const statusUpdatedAt = this.latestStatusMoment([
          recipient?.updatedAt,
          recipient?.tanggalSelesai,
          recipient?.tanggalDibaca,
          log.updatedAt,
          log.tanggalKoordinasiRaw,
          log.tanggalKoordinasi,
          log.tanggalDisposisiRaw,
          log.tanggalDisposisi
        ]);
        return {
          id: log.id,
          nomorNaskah: log.nomorNaskah,
          nomorSurat: log.nomorSurat,
          perihal: log.perihal,
          institusi: log.asalKampus,
          asalKampus: log.asalKampus,
          namaPengirim: log.namaPengirim,
          jabatanPengirim: log.jabatanPengirim,
          tanggalKoordinasi: log.tanggalKoordinasiRaw || log.tanggalKoordinasi,
          tanggalNaskah: log.tanggalKoordinasiRaw || log.tanggalKoordinasi,
          statusBaca: log.statusBaca,
          tanggalDilihat: log.tanggalDilihatRaw || log.tanggalDilihat,
          detailType: "log",
          detailSource: DataLoader.isLintasKoordinasiLog(log) ? "Lintas Kerja" : "Koordinasi Internal",
          processStatus: this.staffProcessStatus(processStatus, log),
          processSource: recipient?.statusProses || log.statusProses ? "WhatsApp" : "SRIKANDI",
          statusUpdatedAt,
          updatedAt: statusUpdatedAt,
          rawStatus: status
        };
      });
    const items = [...manualItems, ...logItems].sort((a, b) => {
      const bTime = this.parseTimeValue(b.updatedAt || b.tanggalKoordinasi || b.tanggalNaskah)?.getTime() || 0;
      const aTime = this.parseTimeValue(a.updatedAt || a.tanggalKoordinasi || a.tanggalNaskah)?.getTime() || 0;
      return bTime - aTime;
    });

    return {
      staff,
      counts: {
        tugasBaru: workload.ditugaskan || 0,
        sedangDiproses: workload.diproses || 0,
        pending: workload.pending || 0,
        belumSelesai: workload.belumSelesai || 0,
        selesai: workload.selesai || 0,
        total: workload.total || 0
      },
      items
    };
  },

  staffProcessSource(status, item = {}) {
    const key = DataLoader.normalizeLookup([
      status,
      (item.riwayat || []).map((history) => `${history.aksi || ""} ${history.detail || ""}`).join(" "),
      (item.catatan || []).map((note) => note.text || "").join(" ")
    ].join(" "));
    return key.includes("wa") || key.includes("whatsapp") ? "WhatsApp" : "TEMAN SRIKANDI";
  },

  staffProcessStatus(status, item = {}) {
    const raw = String(status || "").trim();
    const historyText = (item.riwayat || []).map((history) => `${history.aksi || ""} ${history.detail || ""}`).join(" ");
    const noteText = (item.catatan || []).map((note) => note.text || "").join(" ");
    const key = DataLoader.normalizeLookup([raw, historyText, noteText].join(" "));
    const configured = DataLoader.getProcessStatuses().find((processStatus) => (
      DataLoader.normalizeLookup(processStatus.value) === DataLoader.normalizeLookup(raw) ||
      DataLoader.normalizeLookup(processStatus.label) === DataLoader.normalizeLookup(raw)
    ));
    if (configured) return configured.label;

    if (key.includes("selesai") && !key.includes("belum")) return "Selesai";
    if (key.includes("belum") && key.includes("selesai")) return "Belum Selesai";
    if (key.includes("pending")) return "Pending";
    if (key.includes("wa") || key.includes("whatsapp")) return "Di-WA";
    if (key.includes("proses") || key.includes("diproses")) return "Sedang Diproses";
    if (key.includes("ditugaskan") || key.includes("koordinasi") || key.includes("baru") || key.includes("belum dikerjakan")) return "Belum Dikerjakan";
    return this.displayStatusLabel(raw || "Belum Dikerjakan");
  },

  showStaffWorkloadDetail(staffId) {
    const detail = this.getStaffWorkloadDetail(staffId);
    if (!detail) return;

    const modal = document.getElementById("mainModal");
    modal.querySelector(".modal-header h3").textContent = `Detail Beban Kerja - ${this.firstName(detail.staff.nama)}`;
    modal.querySelector(".modal-body").innerHTML = `
      <div class="workload-detail-head">
        <div>
          <p class="eyebrow">Beban kerja staff</p>
          <h3>${this.escapeHtml(detail.staff.nama)}</h3>
          <span>${this.escapeHtml(detail.staff.jabatan || "Staff")}</span>
        </div>
        <div class="workload-detail-total">
          <span>Total</span>
          <strong>${this.escapeHtml(detail.counts.total)}</strong>
        </div>
      </div>
      ${this.renderWorkloadDetailCards(detail.counts)}
      ${this.renderWorkloadProcessSummary(detail.items)}
      ${this.renderWorkloadProcessTable(detail.items)}
    `;
    modal.querySelector(".modal-footer").innerHTML = `<button class="btn btn-sm btn-outline" onclick="Dashboard.closeModal()">Tutup</button>`;
    modal.classList.add("show");
  },

  renderWorkloadDetailCards(counts) {
    const cards = [
      ["Belum Dikerjakan", counts.tugasBaru, "hourglass", "red"],
      ["Sedang Diproses", counts.sedangDiproses, "settings", "purple"],
      ["Pending", counts.pending, "hourglass", "yellow"],
      ["Belum Selesai", counts.belumSelesai, "rotateCcw", "red"],
      ["Selesai", counts.selesai, "checkCircle", "green"],
      ["Total", counts.total, "database", "blue"]
    ];

    return `
      <div class="workload-detail-grid">
        ${cards.map(([label, value, icon, tone]) => `
          <div class="workload-detail-card ${this.escapeAttr(tone)}">
            <span>${this.icon(icon)}</span>
            <div>
              <small>${this.escapeHtml(label)}</small>
              <strong>${this.escapeHtml(value)}</strong>
            </div>
          </div>`).join("")}
      </div>`;
  },

  renderWorkloadProcessSummary(items) {
    const counts = items.reduce((summary, item) => {
      summary[item.processStatus] = (summary[item.processStatus] || 0) + 1;
      return summary;
    }, {});
    const order = ["Di-WA", "Sedang Diproses", "Pending", "Belum Dikerjakan", "Belum Selesai", "Selesai"];
    const visible = order.filter((label) => counts[label]);

    return `
      <div class="workload-process-panel">
        <div>
          <p class="eyebrow">Status proses WhatsApp</p>
          <h4>Ringkasan Proses</h4>
        </div>
        <div class="workload-process-chips">
          ${visible.length ? visible.map((label) => `
            <span class="process-chip">
              ${this.badge(label)}
              <strong>${this.escapeHtml(counts[label])}</strong>
            </span>`).join("") : '<span class="muted">Belum ada status proses.</span>'}
        </div>
      </div>`;
  },

  renderWorkloadProcessTable(items) {
    if (!items.length) return this.renderEmptyState("clipboardList", "Belum ada beban kerja", "Staff ini belum memiliki naskah atau koordinasi.");

    return `
      <div class="workload-process-table">
        <div class="table-scroll">
          <table class="data-table compact-table">
            <thead>
              <tr><th>No</th><th>Naskah</th><th>Sumber</th><th>Status Proses</th><th>Status Terakhir</th><th>Status Dari</th></tr>
            </thead>
            <tbody>
              ${items.slice(0, 20).map((item, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>
                    <div class="perihal">${this.escapeHtml(this.suratTitle(item))}</div>
                    <div class="institusi">${this.escapeHtml(item.nomorNaskah || item.institusi || "-")}</div>
                  </td>
                  <td>${this.escapeHtml(item.detailSource || "-")}</td>
                  <td>${this.badge(item.processStatus)}</td>
                  <td>${this.renderLastStatusCell(item)}</td>
                  <td>${this.escapeHtml(item.processSource || "-")}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
        ${items.length > 20 ? `<div class="summary-note">Menampilkan 20 data terbaru dari ${this.escapeHtml(items.length)} beban kerja.</div>` : ""}
      </div>`;
  },

  getWorkloadTotals(workload = []) {
    return workload.reduce((summary, staff) => ({
      staffAktif: summary.staffAktif + ((staff.total || 0) > 0 ? 1 : 0),
      tugasBaru: summary.tugasBaru + (staff.ditugaskan || 0),
      sedangDiproses: summary.sedangDiproses + (staff.diproses || 0),
      pending: summary.pending + (staff.pending || 0),
      belumSelesai: summary.belumSelesai + (staff.belumSelesai || 0),
      selesai: summary.selesai + (staff.selesai || 0),
      total: summary.total + (staff.total || 0)
    }), {
      staffAktif: 0,
      tugasBaru: 0,
      sedangDiproses: 0,
      pending: 0,
      belumSelesai: 0,
      selesai: 0,
      total: 0
    });
  },

  renderWorkloadRecap(totals) {
    const items = [
      ["Belum Dikerjakan", totals.tugasBaru, "red"],
      ["Sedang Diproses", totals.sedangDiproses, "purple"],
      ["Pending", totals.pending, "yellow"],
      ["Belum Selesai", totals.belumSelesai, "red"],
      ["Selesai", totals.selesai, "green"],
      ["Total", totals.total, "blue"]
    ];

    return `
      <div class="workload-recap-sticky">
        <div class="workload-recap-title">
          <p class="eyebrow">Rekap beban kerja</p>
          <strong>${this.escapeHtml(totals.staffAktif)} staff aktif</strong>
        </div>
        <div class="workload-recap-grid">
          ${items.map(([label, value, tone]) => `
            <div class="workload-recap-item ${this.escapeAttr(tone)}">
              <span>${this.escapeHtml(label)}</span>
              <strong>${this.escapeHtml(value)}</strong>
            </div>`).join("")}
        </div>
      </div>`;
  },

  renderWorkloadTotalRow(totals) {
    return `
      <tr class="workload-total-row">
        <td colspan="4">Total seluruh staff</td>
        <td><span class="count-pill">${this.escapeHtml(totals.tugasBaru)}</span></td>
        <td><span class="count-pill">${this.escapeHtml(totals.sedangDiproses)}</span></td>
        <td><span class="count-pill">${this.escapeHtml(totals.pending)}</span></td>
        <td><span class="count-pill">${this.escapeHtml(totals.belumSelesai)}</span></td>
        <td><span class="count-pill">${this.escapeHtml(totals.selesai)}</span></td>
        <td class="strong">${this.escapeHtml(totals.total)}</td>
      </tr>`;
  },

  renderStaffView() {
    const stats = DataLoader.getStats();
    const workload = DataLoader.getStaffWorkload();
    const workloadTotals = this.getWorkloadTotals(workload);
    const latest = this.getRecentDataActivity().slice(0, 6);
    const body = document.getElementById("contentBody");

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Monitoring tindak lanjut</p>
          <h2>Pergerakan Surat dan Koordinasi</h2>
        </div>
        <div class="intro-badge">${this.icon("refresh")} <span>Akumulatif setelah sync</span></div>
      </section>
      <div class="stats-grid fade-in compact">
        ${this.renderStatCard("blue", "Total Naskah Historis", stats.totalSurat, "database")}
        ${this.renderStatCard("green", "Belum Dikoordinasikan", stats.naskahSuratAktif, "inbox")}
        ${this.renderStatCard("yellow", "Koordinasi Lintas Kerja", stats.koordinasiMasuk, "send")}
        ${this.renderStatCard("purple", "Koordinasi Internal", stats.koordinasiInternal, "users")}
        ${this.renderStatCard("red", "Belum Selesai", stats.belumSelesai, "hourglass")}
        ${this.renderStatCard("green", "Selesai", stats.sudahSelesai, "checkCircle")}
        ${this.renderStatCard("green", "Staff Aktif", workload.filter((w) => w.total > 0).length, "users")}
      </div>
      <div class="dashboard-data-grid slide-up">
        <div class="chart-card">
          <div class="chart-header">
            <div>
              <p class="eyebrow">Data terbaru</p>
              <h3>Naskah Terbaru Setelah Sync</h3>
            </div>
          </div>
          ${this.renderRecentDataActivity(latest)}
        </div>
        <div class="chart-card">
          <div class="chart-header">
            <div>
              <p class="eyebrow">Progress</p>
              <h3>Ringkasan Koordinasi</h3>
            </div>
          </div>
          ${this.renderCoordinationSummary(stats)}
        </div>
      </div>
      <div class="table-card workload-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">Beban kerja</p>
            <h3>Semua Naskah Masuk ke Staff</h3>
          </div>
        </div>
        ${this.renderWorkloadRecap(workloadTotals)}
        <div class="table-scroll workload-table-scroll">
          <table class="data-table workload-table">
            <thead><tr><th>No</th><th>Nama</th><th>Jabatan</th><th>Beban Kerja</th><th>Belum Dikerjakan</th><th>Sedang Diproses</th><th>Pending</th><th>Belum Selesai</th><th>Selesai</th><th>Total</th></tr></thead>
            <tbody>${workload.map((staff, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${this.escapeHtml(staff.nama)}</td>
                <td class="small-muted">${this.escapeHtml(staff.jabatan)}</td>
                <td>
                  <button class="btn btn-sm btn-outline workload-detail-btn" onclick="Dashboard.showStaffWorkloadDetail('${this.escapeAttr(staff.id)}')">
                    ${this.icon("clipboardList")}
                    <span>Detail</span>
                  </button>
                </td>
                <td><span class="count-pill">${staff.ditugaskan}</span></td>
                <td><span class="count-pill">${staff.diproses}</span></td>
                <td><span class="count-pill">${staff.pending || 0}</span></td>
                <td><span class="count-pill">${staff.belumSelesai || 0}</span></td>
                <td><span class="count-pill">${staff.selesai}</span></td>
                <td class="strong">${staff.total}</td>
              </tr>`).join("")}</tbody>
            <tfoot>${this.renderWorkloadTotalRow(workloadTotals)}</tfoot>
          </table>
        </div>
      </div>`;
  },

  renderStaffHistoryPage() {
    const body = document.getElementById("contentBody");
    if (this.session.role === "admin") {
      body.innerHTML = this.renderEmptyState("shield", "Halaman khusus staff", "History staff hanya tampil saat login sebagai staff.");
      return;
    }

    const detail = this.getStaffWorkloadDetail(this.session.id) || {
      staff: this.session,
      counts: { total: 0 },
      items: []
    };
    const items = detail.items || [];
    const summary = this.getStaffTaskSummary(items);

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">History staff</p>
          <h2>Riwayat Aktivitas dan Tugas Saya</h2>
        </div>
        <div class="intro-badge">${this.icon("clipboardList")} <span>${this.escapeHtml(this.firstName(this.session.nama))}</span></div>
      </section>
      <div class="stats-grid compact fade-in">
        ${this.renderStatCard("blue", "Total", summary.total, "database")}
        ${this.renderStatCard("red", "Belum Dikerjakan", summary.tugasBaru, "hourglass")}
        ${this.renderStatCard("purple", "Sedang Diproses", summary.sedangDiproses, "settings")}
        ${this.renderStatCard("yellow", "Pending", summary.pending, "hourglass")}
        ${this.renderStatCard("red", "Belum Selesai", summary.belumSelesai, "rotateCcw")}
        ${this.renderStatCard("green", "Selesai", summary.selesai, "checkCircle")}
      </div>
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">Riwayat kerja</p>
            <h3>History ${this.escapeHtml(this.firstName(this.session.nama))} (${items.length})</h3>
          </div>
        </div>
        <div class="table-scroll staff-history-table-scroll">
          <table class="data-table staff-history-table">
            <thead>
              <tr><th>No</th><th>Naskah Surat</th><th>Sumber</th><th>Status Proses</th><th>Status Terakhir</th><th>Status Dari</th><th>Aksi</th></tr>
            </thead>
            <tbody>${this.renderStaffHistoryRows(items)}</tbody>
          </table>
        </div>
      </div>`;
  },

  renderCoordinationSummary(stats) {
    const totalTindakLanjut = Math.max(1, stats.totalTindakLanjut || ((stats.sudahSelesai || 0) + (stats.belumSelesai || 0)) || stats.naskahSurat || stats.totalSurat || 0);
    const donePercent = Math.min(100, Math.round(((stats.sudahSelesai || 0) / totalTindakLanjut) * 100));
    const pendingPercent = Math.min(100, Math.round(((stats.belumSelesai || 0) / totalTindakLanjut) * 100));
    return `
      <div class="summary-stack">
        <div class="summary-row">
          <div>
            <span class="summary-label">Sudah selesai</span>
            <strong>${this.escapeHtml(stats.sudahSelesai || 0)}</strong>
          </div>
          <div class="workload-bar"><div class="workload-fill teal" style="width:${donePercent}%"></div></div>
          <span class="summary-percent">${donePercent}%</span>
        </div>
        <div class="summary-row">
          <div>
            <span class="summary-label">Belum selesai</span>
            <strong>${this.escapeHtml(stats.belumSelesai || 0)}</strong>
          </div>
          <div class="workload-bar"><div class="workload-fill red" style="width:${pendingPercent}%"></div></div>
          <span class="summary-percent">${pendingPercent}%</span>
        </div>
        <div class="summary-note">Total surat bersifat akumulatif: data lama tetap disimpan, data baru dari sync berikutnya ditambahkan atau diperbarui.</div>
      </div>`;
  },

  async refreshData() {
    const button = document.getElementById("refreshDataBtn");
    if (button) button.disabled = true;

    if (this.session?.localFallback) {
      this.renderCachedDashboard();
      DataLoader.sourceMeta = {
        ...DataLoader.getSourceMeta(),
        source: "Data lokal/cache",
        loadedAt: DataLoader.getSourceMeta().loadedAt || new Date().toISOString(),
        error: "Mode lokal: Apps Script belum tersambung"
      };
      this.updateSourceStatus();
      this.showToast(
        "Mode Lokal",
        "Data terakhir ditampilkan dari cache. Login ulang saat Apps Script sudah aktif untuk sync terbaru.",
        "warning"
      );
      if (button) button.disabled = false;
      return;
    }

    const renderedCache = this.renderCachedDashboard();
    if (!renderedCache) {
      this.setLoading("Mengambil data terbaru...");
    } else {
      DataLoader.sourceMeta = {
        ...DataLoader.getSourceMeta(),
        error: "Mengambil pembaruan"
      };
      this.updateSourceStatus();
    }

    try {
      await DataLoader.refreshFromSource();
      this.updateSourceStatus();
      this.renderSidebar();
      this.navigate(this.currentView);
    } catch (error) {
      console.error(error);
      const fallbackRendered = renderedCache || this.renderCachedDashboard();
      if (fallbackRendered) {
        DataLoader.sourceMeta = {
          ...DataLoader.getSourceMeta(),
          error: "Data terbaru belum bisa dimuat"
        };
        this.updateSourceStatus();
      } else {
        this.setErrorState(
          "Refresh data gagal",
          error.message || "Periksa URL Apps Script atau login ulang."
        );
      }
    } finally {
      if (button) button.disabled = false;
    }
  },

  syncTone(status) {
    if (status === "success") return "success";
    if (status === "partial" || status === "empty" || status === "cooldown" || status === "skipped") return "warning";
    return "error";
  },

  syncStatusLabel(status) {
    const labels = {
      success: "Berhasil",
      partial: "Sebagian",
      empty: "Kosong",
      skipped: "Dilewati",
      cooldown: "Menunggu",
      error: "Gagal"
    };
    return labels[status] || status || "-";
  },

  showSyncResult(result) {
    this.showSyncResultModal(result);
  },

  clearSyncProgressTimers() {
    this.syncProgressTimers.forEach((timer) => clearTimeout(timer));
    this.syncProgressTimers = [];
  },

  setSyncProgress(percent, label) {
    const fill = document.getElementById("syncProgressFill");
    const text = document.getElementById("syncProgressText");
    if (fill) fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    if (text) text.textContent = label;
  },

  showSyncProgress() {
    const modal = document.getElementById("mainModal");
    if (!modal) return;

    this.clearSyncProgressTimers();
    modal.querySelector(".modal-header h3").textContent = "Sync SRIKANDI";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="sync-progress-panel">
        <div class="sync-progress-icon">${this.icon("refresh", "icon spin")}</div>
        <div>
          <div class="sync-progress-title">Menjalankan sinkronisasi</div>
          <div class="sync-progress-subtitle" id="syncProgressText">Menyiapkan token dan konfigurasi...</div>
        </div>
        <div class="sync-progress-track">
          <div class="sync-progress-fill" id="syncProgressFill" style="width:18%"></div>
        </div>
        <div class="sync-progress-steps">
          <span>Token</span>
          <span>Disposisi</span>
          <span>Koordinasi</span>
          <span>Log</span>
          <span>Dashboard</span>
        </div>
      </div>`;
    modal.querySelector(".modal-footer").innerHTML = "";
    modal.classList.add("show");

    this.syncProgressTimers = [
      setTimeout(() => this.setSyncProgress(36, "Mengambil disposisi masuk..."), 700),
      setTimeout(() => this.setSyncProgress(58, "Mengambil koordinasi masuk..."), 1600),
      setTimeout(() => this.setSyncProgress(78, "Mengambil log koordinasi staff..."), 2600),
      setTimeout(() => this.setSyncProgress(90, "Merapikan data dan menunggu respons Apps Script..."), 4200)
    ];
  },

  showTokenModal() {
    this.navigate("token");
  },

  renderConfigPage() {
    const body = document.getElementById("contentBody");
    if (this.session?.role !== "admin") {
      body.innerHTML = this.renderEmptyState("shield", "Akses terbatas", "Halaman konfigurasi hanya tersedia untuk administrator.");
      return;
    }

    const statuses = DataLoader.getProcessStatuses();
    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Konfigurasi</p>
          <h2>Status Proses Tindak Lanjut</h2>
        </div>
        <div class="intro-badge">${this.icon("settings")} <span>Khusus Administrator</span></div>
      </section>
      <div class="config-page-grid slide-up">
        <div class="table-card config-card">
          <div class="table-header">
            <div>
              <p class="eyebrow">Tambah status proses</p>
              <h3>Status Baru</h3>
            </div>
          </div>
          <div class="config-card-body">
            <div class="form-group">
              <label for="processStatusInput">Nama Status Proses</label>
              <input class="form-input" id="processStatusInput" type="text" placeholder="Contoh: Menunggu balasan WhatsApp" onkeydown="if(event.key==='Enter'){event.preventDefault();Dashboard.addProcessStatus()}">
            </div>
            <div class="config-help">
              ${this.icon("note")}
              <span>Status yang ditambahkan akan muncul pada tombol status staff dan filter Naskah Surat.</span>
            </div>
            <div class="row-actions">
              <button class="btn btn-primary" onclick="Dashboard.addProcessStatus()">
                ${this.icon("settings")}
                <span>Simpan Status</span>
              </button>
            </div>
            <div class="token-result" id="configResult"></div>
          </div>
        </div>
        <div class="table-card config-card">
          <div class="table-header">
            <div>
              <p class="eyebrow">Daftar status proses</p>
              <h3>${this.escapeHtml(statuses.length)} Status Tersedia</h3>
            </div>
          </div>
          <div class="config-status-list">
            ${statuses.map((status) => this.renderConfigStatusItem(status)).join("")}
          </div>
        </div>
        <div class="table-card config-card config-reset-card">
          <div class="table-header">
            <div>
              <h3>Reset Data Percobaan Website</h3>
            </div>
          </div>
          <div class="config-card-body">
            <div class="config-help warning">
              ${this.icon("rotateCcw")}
              <span>Menghapus assign manual, perubahan status, catatan, dan pengembalian yang dibuat dari website. Data hasil sync SRIKANDI tetap dipertahankan.</span>
            </div>
            <div class="row-actions">
              <button class="btn btn-danger" id="resetWorkflowBtn" onclick="Dashboard.resetWorkflowToSrikandi()">
                ${this.icon("rotateCcw")}
                <span>Kembalikan ke Data SRIKANDI</span>
              </button>
            </div>
            <div class="token-result" id="configResetResult"></div>
          </div>
        </div>
      </div>`;
  },

  renderConfigStatusItem(status) {
    return `
      <div class="config-status-item">
        <span class="config-status-icon">${this.icon(status.icon || "settings")}</span>
        <div>
          <strong>${this.escapeHtml(status.label)}</strong>
          <span>${status.locked ? "Status bawaan sistem" : "Status tambahan admin"}</span>
        </div>
        ${status.locked ? '<span class="badge badge-selesai">Bawaan</span>' : `
          <button class="btn btn-sm btn-outline" onclick="Dashboard.removeProcessStatus('${this.escapeAttr(status.value)}')">
            ${this.icon("x")}
            <span>Hapus</span>
          </button>`}
      </div>`;
  },

  async addProcessStatus() {
    const input = document.getElementById("processStatusInput");
    const resultBox = document.getElementById("configResult");
    const label = input ? input.value.trim() : "";
    if (!label) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">Nama status proses belum diisi.</div>`;
      return;
    }

    try {
      await DataLoader.addProcessStatus(label, this.session?.nama || "Administrator");
      if (input) input.value = "";
      this.showToast("Status Ditambahkan", `"${label}" sudah masuk ke konfigurasi proses.`, "success");
      this.renderConfigPage();
    } catch (error) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">${this.escapeHtml(error.message || "Status proses gagal disimpan.")}</div>`;
    }
  },

  async removeProcessStatus(value) {
    try {
      await DataLoader.removeProcessStatus(value);
      this.showToast("Status Dihapus", `"${value}" dihapus dari konfigurasi proses.`, "success");
      this.renderConfigPage();
    } catch (error) {
      this.showToast("Gagal Menghapus", error.message || "Status proses belum bisa dihapus.", "error");
    }
  },

  async resetWorkflowToSrikandi() {
    if (this.session?.role !== "admin") return;
    const confirmed = window.confirm("Kembalikan tampilan ke data asli SRIKANDI dan hapus workflow percobaan dari website?");
    if (!confirmed) return;

    const button = document.getElementById("resetWorkflowBtn");
    const resultBox = document.getElementById("configResetResult");
    if (button) button.disabled = true;
    if (resultBox) {
      resultBox.innerHTML = `<div class="token-alert warning">Membersihkan workflow percobaan dan memuat ulang data SRIKANDI...</div>`;
    }

    try {
      const result = await DataLoader.resetWorkflowToSrikandi(this.session?.nama || "Administrator");
      const removedRows = result?.remote?.removedRows ?? 0;
      this.currentView = "dashboard";
      this.showToast(
        "Data Percobaan Direset",
        `${removedRows} catatan workflow dibersihkan. Tampilan kembali mengikuti data SRIKANDI.`,
        "success"
      );
      this.renderLoadedDashboard();
    } catch (error) {
      const message = error.message || "Workflow percobaan belum bisa direset.";
      if (resultBox) {
        resultBox.innerHTML = `
          <div class="token-alert error">
            ${this.escapeHtml(message)}
            ${message.includes("Action tidak dikenali") ? "<br>Deploy ulang Apps Script dengan file Code.gs terbaru, lalu coba lagi." : ""}
          </div>`;
      }
      this.showToast("Reset Gagal", message, "error");
    } finally {
      if (button) button.disabled = false;
    }
  },

  renderTokenPage() {
    const body = document.getElementById("contentBody");
    if (this.session?.role !== "admin" || !this.canUseSrikandiSync()) {
      body.innerHTML = this.renderEmptyState("shield", "Akses terbatas", "Halaman token hanya tersedia untuk administrator.");
      return;
    }

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Integrasi SRIKANDI</p>
          <h2>Kelola Token API</h2>
        </div>
        <div class="intro-badge">${this.icon("shield")} <span>Admin Only</span></div>
      </section>
      <div class="token-page-grid slide-up">
        <div class="table-card token-page-card">
          <div class="table-header">
            <div>
              <p class="eyebrow">Token utama</p>
              <h3>Update Token SRIKANDI</h3>
            </div>
          </div>
          <div class="token-page-body">
            <div class="form-group">
              <label for="srikandiTokenInput">Token Baru</label>
              <textarea class="form-input token-textarea" id="srikandiTokenInput" spellcheck="false" autocomplete="off" placeholder="Tempel token SRIKANDI di sini. Boleh dengan atau tanpa awalan Bearer."></textarea>
            </div>
            <div class="security-note">
              ${this.icon("shield")}
              <span>Token disimpan di Apps Script/Spreadsheet, bukan di file website. Jangan membagikan token ke chat atau screenshot.</span>
            </div>
            <div class="token-actions">
              <button class="btn btn-primary" id="saveTokenBtn" onclick="Dashboard.saveSrikandiToken()">
                ${this.icon("keyRound")}
                <span>Simpan Token</span>
              </button>
              <button class="btn btn-outline" onclick="Dashboard.loadTokenStatus()">
                ${this.icon("refresh")}
                <span>Cek Status</span>
              </button>
            </div>
            <div class="token-result" id="tokenResult"></div>
          </div>
        </div>
        <div class="table-card token-page-card">
          <div class="table-header">
            <div>
              <p class="eyebrow">Status</p>
              <h3>Informasi Token</h3>
            </div>
          </div>
          <div class="token-page-body" id="tokenStatusPanel">
            <div class="loading-state compact">
              ${this.icon("refresh", "icon spin")}
              <p>Memeriksa token...</p>
            </div>
          </div>
        </div>
        <div class="table-card token-page-card">
          <div class="table-header">
            <div>
              <p class="eyebrow">Agent</p>
              <h3>Token Agent</h3>
            </div>
          </div>
          <div class="token-page-body">
            <div class="token-status-grid">
              ${this.detailRow("Mode", "Aman")}
              ${this.detailRow("Auto Refresh", "Aktif jika token_refresh_url resmi diisi")}
              ${this.detailRow("Jeda Sync", "Mengikuti cooldown_minutes")}
            </div>
            <div class="token-actions">
              <button class="btn btn-primary" onclick="Dashboard.syncSrikandi()">
                ${this.icon("refresh")}
                <span>Jalankan Agent Sync</span>
              </button>
            </div>
          </div>
        </div>
      </div>`;

    window.setTimeout(() => document.getElementById("srikandiTokenInput")?.focus(), 80);
    this.loadTokenStatus();
  },

  async loadTokenStatus() {
    const panel = document.getElementById("tokenStatusPanel");
    if (!panel) return;

    panel.innerHTML = `
      <div class="loading-state compact">
        ${this.icon("refresh", "icon spin")}
        <p>Memeriksa token...</p>
      </div>`;

    try {
      const info = await AppScriptClient.debugSrikandiToken();
      const tone = !info.tokenConfigured ? "warning" : info.expired || info.notYetValid ? "error" : "success";
      const statusLabel = !info.tokenConfigured
        ? "Belum Ada Token"
        : info.expired
          ? "Token Kadaluarsa"
          : info.notYetValid
            ? "Token Belum Aktif"
            : "Token Aktif";

      panel.innerHTML = `
        <div class="token-alert ${tone}">
          <strong>${this.escapeHtml(statusLabel)}</strong>
          <span>${info.expiresAt ? `Berlaku sampai ${this.escapeHtml(this.formatDateTime(info.expiresAt))}.` : "Masa berlaku token tidak terbaca."}</span>
        </div>
        <div class="token-status-grid">
          ${this.detailRow("Subjek", info.subject || "-")}
          ${this.detailRow("Issuer", info.issuer || "-", true)}
          ${this.detailRow("Mulai Aktif", info.notBefore ? this.formatDateTime(info.notBefore) : "-")}
          ${this.detailRow("Waktu Cek", info.now ? this.formatDateTime(info.now) : "-")}
        </div>`;
    } catch (error) {
      panel.innerHTML = `<div class="token-alert error">${this.escapeHtml(error.message || "Status token belum bisa dibaca.")}</div>`;
    }
  },

  async saveSrikandiToken() {
    if (this.savingSrikandiToken) return;
    const input = document.getElementById("srikandiTokenInput");
    const button = document.getElementById("saveTokenBtn");
    const resultBox = document.getElementById("tokenResult");
    const token = input ? input.value.trim() : "";

    if (!token) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">Token belum diisi.</div>`;
      return;
    }

    const oldHtml = button ? button.innerHTML : "";
    this.savingSrikandiToken = true;
    if (button) {
      button.disabled = true;
      button.innerHTML = `${this.icon("refresh", "icon spin")}<span>Menyimpan...</span>`;
    }

    try {
      const result = await AppScriptClient.saveSrikandiToken(token, this.session?.nama || "Administrator");
      if (input) input.value = "";
      if (resultBox) {
        resultBox.innerHTML = `
          <div class="token-alert ${result.expired || result.notYetValid ? "warning" : "success"}">
            <strong>${this.escapeHtml(result.message || "Token berhasil disimpan.")}</strong>
            <span>${result.expiresAt ? `Berlaku sampai ${this.escapeHtml(this.formatDateTime(result.expiresAt))}.` : "Masa berlaku token tidak terbaca."}</span>
          </div>`;
      }
      if (this.currentView === "token") await this.loadTokenStatus();
    } catch (error) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">${this.escapeHtml(error.message || "Token gagal disimpan.")}</div>`;
    } finally {
      this.savingSrikandiToken = false;
      if (button) {
        button.disabled = false;
        button.innerHTML = oldHtml;
      }
    }
  },

  showSyncResultModal(result) {
    this.clearSyncProgressTimers();
    const modal = document.getElementById("mainModal");
    if (!modal) return;

    const summaries = Array.isArray(result.summaries) ? result.summaries : [];
    modal.querySelector(".modal-header h3").textContent = "Hasil Sync SRIKANDI";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="sync-summary-grid">
        <div class="sync-summary-card">
          <span>Status</span>
          <strong>${this.escapeHtml(this.syncStatusLabel(result.status))}</strong>
        </div>
        <div class="sync-summary-card">
          <span>Total Data</span>
          <strong>${this.escapeHtml(result.totalRows || 0)}</strong>
        </div>
        <div class="sync-summary-card">
          <span>Sync Berikutnya</span>
          <strong>${this.escapeHtml(this.formatDateTime(result.nextSyncAt))}</strong>
        </div>
      </div>
      ${result.tokenAgent ? `
        <div class="detail-section">
          <div class="detail-label">Token Agent</div>
          <div class="detail-value">
            ${this.escapeHtml(result.tokenAgent.status || "-")} - ${this.escapeHtml(result.tokenAgent.message || "-")}
            ${result.tokenAgent.expiresAt ? `<br>Berlaku sampai ${this.escapeHtml(this.formatDateTime(result.tokenAgent.expiresAt))}` : ""}
          </div>
        </div>` : ""}
      <div class="detail-section">
        <div class="detail-label">Kemungkinan Penyebab Data 0</div>
        <div class="detail-value">
          Jika muncul HTTP 401 atau 403, token kemungkinan kadaluarsa/tidak valid. Jika HTTP 200 tetapi status endpoint kosong, token diterima tetapi endpoint, payload, filter, atau format response belum cocok.
        </div>
      </div>
      <div class="detail-section">
        <div class="detail-label">Detail Endpoint</div>
        <div class="sync-endpoint-list">
          ${summaries.length ? summaries.map((item) => this.renderSyncEndpoint(item)).join("") : `
            <div class="sync-endpoint">
              <div class="sync-endpoint-meta">${this.escapeHtml(result.message || "Tidak ada detail endpoint.")}</div>
            </div>`}
        </div>
      </div>`;
    modal.querySelector(".modal-footer").innerHTML = `
      <button class="btn btn-sm btn-outline" onclick="Dashboard.closeModal()">Tutup</button>`;
    modal.classList.add("show");
  },

  renderSyncEndpoint(item) {
    const status = item.status || "-";
    const keys = Array.isArray(item.responseKeys) && item.responseKeys.length
      ? `<div>Response keys: ${this.escapeHtml(item.responseKeys.join(", "))}</div>`
      : "";
    const delta = item.insertedCount !== undefined || item.updatedCount !== undefined || item.unchangedCount !== undefined
      ? `<div>Perubahan: baru ${this.escapeHtml(item.insertedCount || 0)}, update ${this.escapeHtml(item.updatedCount || 0)}, tetap ${this.escapeHtml(item.unchangedCount || 0)}</div>`
      : "";
    return `
      <div class="sync-endpoint">
        <div class="sync-endpoint-head">
          <div class="sync-endpoint-title">${this.escapeHtml(item.label || item.key || "-")}</div>
          <span class="badge badge-${this.statusClass(status)}">${this.escapeHtml(this.syncStatusLabel(status))}</span>
        </div>
        <div class="sync-endpoint-meta">
          <div>Sheet: ${this.escapeHtml(item.sheetName || "-")}</div>
          <div>HTTP: ${this.escapeHtml(item.httpCode || "-")} - Method: ${this.escapeHtml(item.methodUsed || "-")} - Data: ${this.escapeHtml(item.rowCount || 0)}</div>
          <div>${this.escapeHtml(item.message || "-")}</div>
          ${delta}
          ${keys}
        </div>
      </div>`;
  },

  async syncSrikandi() {
    if (this.syncInProgress) return;
    if (!this.canUseSrikandiSync()) {
      this.showSyncResult({
        status: "error",
        totalRows: 0,
        summaries: [{
          label: "Apps Script",
          sheetName: "-",
          status: "error",
          rowCount: 0,
          message: "Isi URL Web App di apps-script-config.js terlebih dahulu."
        }]
      });
      return;
    }

    const button = document.getElementById("syncSrikandiBtn");
    const oldHtml = button ? button.innerHTML : "";
    this.syncInProgress = true;
    if (button) {
      button.disabled = true;
      button.innerHTML = `${this.icon("refresh", "icon spin")}<span>Menyinkronkan...</span>`;
    }
    this.showSyncProgress();

    try {
      const result = await AppScriptClient.syncSrikandi();
      this.setSyncProgress(100, "Sinkronisasi selesai. Memuat ulang dashboard...");
      this.showSyncResult(result);

      if (!result.skipped && result.status !== "error") {
        try {
          await DataLoader.refreshFromSource();
          this.updateSourceStatus();
          this.renderSidebar();
          this.navigate(this.currentView, { preserveFilters: true });
        } catch (refreshError) {
          if (this.isAuthError(refreshError)) {
            this.clearSession();
            window.location.href = "index.html";
            return;
          }
          DataLoader.sourceMeta = { ...DataLoader.getSourceMeta(), error: "Pembaruan tampilan belum berhasil. Muat ulang data untuk melihat hasil Sync terbaru." };
          this.updateSourceStatus();
          this.showToast("Hasil Sync Tersimpan", "Dashboard belum berhasil memuat ulang data. Gunakan tombol muat ulang data.", "warning");
        }
      }
    } catch (error) {
      this.showSyncResult({
        status: "error",
        totalRows: 0,
        summaries: [{
          label: "Apps Script",
          sheetName: "-",
          status: "error",
          rowCount: 0,
          message: error.message || "Periksa token dan endpoint di spreadsheet."
        }]
      });
    } finally {
      this.syncInProgress = false;
      if (button) {
        button.disabled = false;
        button.innerHTML = oldHtml;
      }
    }
  },

  toggleSidebar() {
    document.getElementById("sidebar").classList.toggle("open");
  },

  async logout() {
    if (typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled()) {
      try {
        await AppScriptClient.logout();
      } catch (error) {
        console.warn("Logout Apps Script gagal:", error);
      }
    }
    this.clearSession();
    window.location.href = "index.html";
  }
};

document.addEventListener("DOMContentLoaded", () => {
  const headerDate = document.getElementById("headerDate");
  if (headerDate) {
    headerDate.textContent = new Date().toLocaleDateString("id-ID", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric"
    });
  }

  Icons.mount();
  Dashboard.init();
});
