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
  syncProgressTimers: [],
  currentView: "dashboard",
  session: null,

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
      if (renderedCache) {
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
    const cached = DataLoader.readStoredData();
    if (!cached) return false;

    DataLoader.data = DataLoader.normalizeDataset(cached);
    DataLoader.sourceMeta = DataLoader.readJson(DataLoader.SOURCE_META_KEY) || {
      source: "Cache browser",
      loadedAt: "",
      error: "Memuat pembaruan"
    };
    this.renderLoadedDashboard();
    return true;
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
      if (this.canUseSrikandiSync()) {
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
    return typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled();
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

  badge(status) {
    const label = status || "Baru";
    return `<span class="badge badge-${this.statusClass(label)}">${this.escapeHtml(label)}</span>`;
  },

  workflowBadge(surat = {}) {
    const label = surat.assignmentSource === "spreadsheet" && surat.statusWorkflow === "Ditugaskan"
      ? "Dikoordinasikan"
      : surat.statusWorkflow || "Baru";
    return this.badge(label);
  },

  readStatusInfo(surat = {}) {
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
    return { label: "Belum Dibaca", className: "belum-dibaca" };
  },

  readBadge(surat = {}) {
    const info = this.readStatusInfo(surat);
    return `<span class="badge badge-${info.className}">${this.escapeHtml(info.label)}</span>`;
  },

  suratMatchesFilter(surat = {}, filter = "all") {
    if (!filter || filter === "all") return true;
    if (filter === "Belum Dibaca") return this.readStatusInfo(surat).label === "Belum Dibaca";
    if (filter === "Sudah Dibaca") return this.readStatusInfo(surat).label === "Sudah Dibaca";
    if (filter === "Belum Selesai") return surat.statusWorkflow !== "Selesai";
    if (filter === "Proses") {
      return ["Diproses", "Pending Proses", "Di-WA"].includes(surat.statusWorkflow);
    }
    return surat.statusWorkflow === filter;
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
      const stats = DataLoader.getStats();
      return (stats.baru || 0) + (stats.dikembalikan || 0);
    }

    return DataLoader.getSuratMasuk()
      .filter((surat) => surat.assignedTo === session.id)
      .filter((surat) => surat.statusWorkflow !== "Selesai")
      .length;
  },

  renderSidebar() {
    const session = this.session;
    const isAdmin = session.role === "admin";
    const badge = this.getSidebarSuratBadgeCount();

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
          <span>Naskah Surat</span>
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
      surat: "Naskah Surat",
      koordinasiMasuk: "Koordinasi Lintas Kerja",
      koordinasi: "Log Koordinasi",
      staff: "Monitoring Tindak Lanjut",
      token: "Token SRIKANDI"
    };
    document.getElementById("pageTitle").textContent = titles[view] || "Dashboard";
    document.getElementById("sidebar").classList.remove("open");

    if (view === "dashboard") this.renderDashboard();
    else if (view === "surat") this.renderSuratMasuk();
    else if (view === "koordinasiMasuk") this.renderKoordinasiMasuk();
    else if (view === "koordinasi") this.renderKoordinasi();
    else if (view === "staff") this.renderStaffView();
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
      const staffSurat = DataLoader.getSuratMasuk().filter((s) => s.assignedTo === this.session.id);
      const myStats = {
        total: staffSurat.length,
        ditugaskan: staffSurat.filter((s) => s.statusWorkflow === "Ditugaskan").length,
        diproses: staffSurat.filter((s) => DataLoader.isProcessStatus(s.statusWorkflow)).length,
        selesai: staffSurat.filter((s) => s.statusWorkflow === "Selesai").length
      };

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
          ${this.renderStatCard("yellow", "Belum Dikerjakan", myStats.ditugaskan, "hourglass")}
          ${this.renderStatCard("green", "Selesai", myStats.selesai, "checkCircle")}
          ${this.renderStatCard("purple", "Diproses", myStats.diproses, "settings")}
        </div>
        <div class="table-card slide-up">
          <div class="table-header">
            <div>
              <p class="eyebrow">Prioritas</p>
              <h3>Tugas Terbaru Saya</h3>
            </div>
          </div>
          <div class="table-scroll">
            <table class="data-table surat-table">
              <thead>
                <tr>
                  <th>No</th><th>Nomor Surat</th><th>Naskah</th><th>Asal Surat</th><th>Tanggal</th><th>Durasi</th><th>Status</th><th>Aksi</th>
                </tr>
              </thead>
              <tbody>${this.renderStaffRows(staffSurat.slice(0, 10))}</tbody>
            </table>
          </div>
        </div>`;
      return;
    }

    body.innerHTML = `
      <section class="workspace-intro fade-in">
        <div>
          <p class="eyebrow">Monitoring akademik</p>
          <h2>Ringkasan Surat LLDIKTI Wilayah I</h2>
        </div>
        <div class="intro-badge">${this.icon("calendar")} <span>${this.escapeHtml(new Date().toLocaleDateString("id-ID", { month: "long", year: "numeric" }))}</span></div>
      </section>
      <div class="stats-grid fade-in compact">
        ${this.renderStatCard("blue", "Total Data SRIKANDI", stats.totalDataSrikandi, "database")}
        ${this.renderStatCard("green", "Naskah Surat", stats.naskahSurat, "inbox")}
        ${this.renderStatCard("yellow", "Koordinasi Lintas Kerja", stats.koordinasiLintasKerja, "send")}
        ${this.renderStatCard("purple", "Koordinasi Internal", stats.koordinasiInternal, "users")}
        ${this.renderStatCard("red", "Belum Selesai", stats.belumSelesai, "rotateCcw")}
        ${this.renderStatCard("green", "Selesai", stats.sudahSelesai, "checkCircle")}
      </div>
      <div class="dashboard-metric-strip fade-in">
        ${this.renderMetricChip("blue", "Naskah Aktif", stats.naskahSuratAktif, "fileText")}
        ${this.renderMetricChip("purple", "Log Koordinasi", stats.logKoordinasi, "clipboardList")}
        ${this.renderMetricChip("purple", "Log Lintas Kerja", stats.koordinasiLintasBagian, "send")}
        ${this.renderMetricChip("red", "Belum Dibaca", stats.belumDibaca, "hourglass")}
        ${this.renderMetricChip("green", "Sudah Dibaca", stats.sudahDibaca, "checkCircle")}
        ${this.renderMetricChip("yellow", "Proses/Pending", stats.diproses, "settings")}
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
      const labels = timeline.map((m) => m.key);
      const palette = this.chartPalette();

      Charts.drawBarChart("monthlyChart", labels, [
        { label: "Naskah Surat", data: timeline.map((m) => m.disposisi), color: palette.blue },
        { label: "Koordinasi Masuk", data: timeline.map((m) => m.koordinasi), color: palette.yellow },
        { label: "Log Koordinasi", data: timeline.map((m) => m.log), color: palette.purple }
      ]);

      const compositionColorMap = {
        "Ditugaskan": palette.yellow,
        "Belum Dibaca": palette.orange,
        "Sudah Dibaca": palette.blue,
        "Proses/Pending": palette.purple,
        "Belum Selesai": palette.red,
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
    return s.perihal || s.nomorNaskah || s.naskahMasukId || s.id || "-";
  },

  suratNumber(s = {}) {
    return s.nomorNaskah || s.nomorSurat || s.naskahMasukId || "-";
  },

  suratSubtitle(s = {}) {
    return s.institusi || s.namaPengirim || s.dariLengkap || s.nomorNaskah || "";
  },

  cleanDisplayValue(value) {
    const text = String(value || "").trim();
    return !text || text === "-" ? "" : text;
  },

  suratOriginName(s = {}) {
    return this.cleanDisplayValue(s.namaPengirim) ||
      this.cleanDisplayValue(s.dariLengkap) ||
      this.cleanDisplayValue(s.institusi) ||
      this.cleanDisplayValue(s.asalKampus) ||
      this.cleanDisplayValue(s.jabatanPengirim) ||
      this.cleanDisplayValue(s.dari) ||
      this.cleanDisplayValue(s.asalSurat) ||
      "-";
  },

  suratOriginMeta(s = {}) {
    const primary = this.suratOriginName(s);
    return [
      this.cleanDisplayValue(s.institusi || s.asalKampus),
      this.cleanDisplayValue(s.jabatanPengirim)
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
        const role = meaningful(recipient.jabatan);
        push(
          target,
          "",
          log.tanggalKoordinasiRaw || log.tanggalKoordinasi || "",
          log.status,
          {
            key: target,
            meta: `Dari: ${source}${role ? ` - ${role}` : ""}`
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

  renderStatusLegend(items = []) {
      const target = document.getElementById("statusLegend");
    if (!target) return;
    target.innerHTML = items.map((item) => `
      <div class="status-legend-item">
        <span class="status-dot" style="background:${this.escapeAttr(item.color)}"></span>
        <span>${this.escapeHtml(item.label)}</span>
        <strong>${this.escapeHtml(item.value)}</strong>
      </div>`).join("");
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

  renderSuratMasuk() {
    const isAdmin = this.session.role === "admin";
    const staffList = DataLoader.getStaffList();
    const surat = isAdmin
      ? DataLoader.getNaskahSuratList()
      : DataLoader.getSuratMasuk().filter((s) => s.assignedTo === this.session.id);
    const tindakStats = DataLoader.getTindakLanjutStats();

    const body = document.getElementById("contentBody");
    body.innerHTML = `
      ${isAdmin ? `
        <div class="stats-grid fade-in compact">
          ${this.renderStatCard("blue", "Naskah Surat", surat.length, "fileText")}
          ${this.renderStatCard("yellow", "Ditugaskan", tindakStats.ditugaskan, "send")}
          ${this.renderStatCard("red", "Belum Dibaca", tindakStats.belumDibaca, "hourglass")}
          ${this.renderStatCard("green", "Sudah Dibaca", tindakStats.sudahDibaca, "checkCircle")}
          ${this.renderStatCard("yellow", "Proses/Pending", tindakStats.proses, "settings")}
          ${this.renderStatCard("red", "Belum Selesai", tindakStats.belumSelesai, "rotateCcw")}
          ${this.renderStatCard("green", "Selesai", tindakStats.selesai, "checkCircle")}
        </div>` : ""}
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">${isAdmin ? "Arsip gabungan SRIKANDI" : "Daftar tugas"}</p>
            <h3>Daftar Naskah Surat (${surat.length})</h3>
          </div>
          <div class="table-filters">
            <div class="filter-input">
              ${this.icon("search")}
              <input type="text" placeholder="Cari naskah, perihal, atau institusi" id="searchInput" value="${this.escapeAttr(this.searchQuery)}" oninput="Dashboard.onSearch(this.value)">
            </div>
            <label class="select-shell">
              ${this.icon("filter")}
              <select class="filter-select" id="filterStatus" onchange="Dashboard.onFilter(this.value)">
                <option value="all">Semua Tindak Lanjut</option>
                <option value="Baru">Baru</option>
                <option value="Ditugaskan">Ditugaskan</option>
                <option value="Belum Dibaca">Belum Dibaca</option>
                <option value="Sudah Dibaca">Sudah Dibaca</option>
                <option value="Proses">Proses/Pending</option>
                <option value="Diproses">Diproses</option>
                <option value="Pending Proses">Pending Proses</option>
                <option value="Di-WA">Di-WA</option>
                <option value="Belum Selesai">Belum Selesai</option>
                <option value="Selesai">Selesai</option>
                <option value="Dikembalikan">Dikembalikan</option>
              </select>
            </label>
            ${isAdmin ? `
              <label class="select-shell">
                ${this.icon("users")}
                <select class="filter-select" id="filterStaff" onchange="Dashboard.onStaffFilter(this.value)">
                  <option value="all">Semua Staff</option>
                  <option value="unassigned">Belum Ditugaskan</option>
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
            <tr><th>No</th><th>Naskah</th><th>Dari</th><th>Ketua Tujuan</th><th>Tanggal</th><th>Status</th><th>Aksi</th></tr>
          </thead>
          <tbody>${pageData.map((item, index) => this.renderKoordinasiMasukRow(item, start + index + 1)).join("")}</tbody>
        </table>
      </div>
      ${this.renderPagination(totalPages)}`;
  },

  renderKoordinasiMasukRow(item, number) {
    const id = this.escapeAttr(item.id);
    const recipients = DataLoader.getKoordinasiLintasRecipients(item);
    const recipientText = recipients.map((recipient) => recipient.nama).join(", ") || "-";
    const recipientMeta = recipients
      .map((recipient) => [recipient.jabatan, recipient.organisasi_nama].filter(Boolean).join(" - "))
      .filter(Boolean)
      .join(" | ");
    return `
      <tr>
        <td class="table-number">${number}</td>
        <td>
          <div class="perihal">${this.escapeHtml(item.perihal || "-")}</div>
          <div class="institusi">
            <span class="mono-small">${this.escapeHtml(item.nomorNaskah || "-")}</span>
            ${item.asalKampus || item.institusi ? `<span>${this.escapeHtml(item.asalKampus || item.institusi)}</span>` : ""}
          </div>
        </td>
        <td class="person-cell">${this.escapeHtml(item.dari || "-")}</td>
        <td>
          <div class="perihal">${this.escapeHtml(recipientText)}</div>
          <div class="institusi">${this.escapeHtml(recipientMeta)}</div>
        </td>
        <td class="date-cell">${this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi)}</td>
        <td>${this.badge(item.status || "Koordinasi")}</td>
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
        ${this.detailRow("Tanggal Koordinasi", this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi))}
        ${this.detailRow("Status", item.status || "-")}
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
      : DataLoader.getSuratMasuk().filter((s) => s.assignedTo === this.session.id);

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
          s.nomorNaskah,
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
      rows = this.renderStaffRows(pageData, start);
    }

    container.innerHTML = `
      <div class="table-scroll">
        <table class="data-table surat-table">
          <thead>
            <tr>
              <th>No</th><th>Nomor Surat</th><th>Naskah</th><th>Asal Surat</th><th>Tanggal</th><th>Durasi</th><th>Tindak Lanjut</th>
              ${isAdmin ? "<th>Baca</th><th>Staff</th><th>Assign</th>" : ""}
              <th>Aksi</th>
            </tr>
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
      ? `<span class="assignment-locked">${this.icon("checkCircle")} <span>${s.assignmentSource === "spreadsheet" ? "Sudah dikoordinasikan" : "Sudah ditugaskan"}</span></span>`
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
        <td>${number}</td>
        <td class="mono-small">${this.escapeHtml(this.suratNumber(s))}</td>
        <td>
          <div class="perihal">${this.escapeHtml(this.suratTitle(s))}</div>
          <div class="institusi">
            ${this.escapeHtml(this.suratSubtitle(s))}
            ${s.sourceLabel ? `<span class="source-chip">${this.escapeHtml(s.sourceLabel)}</span>` : ""}
          </div>
        </td>
        <td>
          <div class="perihal">${this.escapeHtml(this.suratOriginName(s))}</div>
          <div class="institusi">${this.escapeHtml(this.suratOriginMeta(s))}</div>
        </td>
        <td>${this.formatDate(this.suratDate(s))}</td>
        <td>${this.escapeHtml(this.completionDurationLabel(s))}</td>
        <td>${this.workflowBadge(s)}</td>
        <td>
          <div class="read-state">
            ${this.readBadge(s)}
            ${s.tanggalDilihat ? `<span class="read-time">${this.formatDateTime(s.tanggalDilihat)}</span>` : ""}
          </div>
        </td>
        <td>${s.assignedTo ? this.escapeHtml(assignedLabel || s.assignedTo) : '<span class="muted">-</span>'}</td>
        <td>${assignControl}</td>
        <td>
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
          <td>${startIdx + index + 1}</td>
          <td class="mono-small">${this.escapeHtml(this.suratNumber(s))}</td>
          <td>
            <div class="perihal">${this.escapeHtml(this.suratTitle(s))}</div>
            <div class="institusi">${this.escapeHtml(this.suratSubtitle(s))}</div>
          </td>
          <td>
            <div class="perihal">${this.escapeHtml(this.suratOriginName(s))}</div>
            <div class="institusi">${this.escapeHtml(this.suratOriginMeta(s))}</div>
          </td>
          <td>${this.formatDate(this.suratDate(s))}</td>
          <td>${this.escapeHtml(this.completionDurationLabel(s))}</td>
          <td>${this.workflowBadge(s)}</td>
          <td>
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

  exportSuratExcel() {
    const staffList = DataLoader.getStaffList();
    const staffName = (id) => staffList.find((staff) => staff.id === id)?.nama || id || "";
    const rows = this.getFilteredSuratList().map((item, index) => [
      index + 1,
      this.suratNumber(item),
      this.suratTitle(item),
      this.suratOriginName(item),
      item.institusi || item.asalKampus || "",
      item.jabatanPengirim || "",
      this.formatDate(this.suratDate(item)),
      item.statusWorkflow || "",
      this.readStatusInfo(item).label,
      staffName(item.assignedTo),
      this.completionDurationLabel(item),
      item.instruksi || "",
      (item.catatan || []).map((catatan) => `${catatan.oleh || "-"}: ${catatan.text || ""}`).join(" | ")
    ]);

    this.exportCsv("naskah-surat", [
      "No",
      "Nomor Surat",
      "Naskah",
      "Nama Pengirim",
      "Instansi Pengirim",
      "Jabatan Pengirim",
      "Tanggal",
      "Tindak Lanjut",
      "Status Baca",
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
      log.nomorNaskah || "",
      log.perihal || "",
      log.asalKampus || "",
      log.dari || "",
      (log.staffNames || []).join(", ") || log.kepada || "",
      log.status || "",
      this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi),
      log.statusBaca || "",
      log.pesan || ""
    ]);

    this.exportCsv("log-koordinasi", [
      "No",
      "Jenis",
      "Nomor Naskah",
      "Perihal",
      "Asal Kampus",
      "Dari",
      "Kepada",
      "Status",
      "Dikoordinasikan",
      "Status Baca",
      "Catatan"
    ], rows);
  },

  exportKoordinasiMasukExcel() {
    const rows = this.getFilteredKoordinasiMasukList().map((item, index) => [
      index + 1,
      item.nomorNaskah || "",
      item.perihal || "",
      item.asalKampus || item.institusi || "",
      item.dari || "",
      DataLoader.getKoordinasiLintasRecipients(item)
        .map((recipient) => [recipient.nama, recipient.jabatan, recipient.organisasi_nama].filter(Boolean).join(" - "))
        .join(" | "),
      this.formatDateTime(item.tanggalKoordinasiRaw || item.tanggalKoordinasi),
      item.status || "",
      item.statusBaca || "",
      item.pesan || ""
    ]);

    this.exportCsv("koordinasi-lintas-kerja", [
      "No",
      "Nomor Naskah",
      "Perihal",
      "Asal Kampus",
      "Dari",
      "Ketua Tujuan",
      "Tanggal",
      "Status",
      "Status Baca",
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
    if (this.currentPage > 1) html += `<button class="page-btn" onclick="Dashboard.goPage(${this.currentPage - 1})">&lt;</button>`;

    const start = Math.max(1, this.currentPage - 2);
    const end = Math.min(totalPages, start + 4);
    for (let page = start; page <= end; page++) {
      html += `<button class="page-btn ${page === this.currentPage ? "active" : ""}" onclick="Dashboard.goPage(${page})">${page}</button>`;
    }

    if (this.currentPage < totalPages) html += `<button class="page-btn" onclick="Dashboard.goPage(${this.currentPage + 1})">&gt;</button>`;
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
    this.currentPage = page;
    if (this.currentView === "koordinasi") {
      this.renderKoordinasi();
      return;
    }
    if (this.currentView === "koordinasiMasuk") {
      this.refreshKoordinasiMasukTable();
      return;
    }
    this.refreshSuratTable();
  },

  async assignSurat(suratId) {
    const surat = DataLoader.getSuratById(suratId);
    if (surat.canAssign === false) {
      alert("Data ini berasal dari riwayat SRIKANDI, jadi tidak bisa ditugaskan ulang dari TEMAN SRIKANDI.");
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

    modal.querySelector(".modal-header h3").textContent = "Detail Surat";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="detail-grid">
        ${this.detailRow("ID Surat", s.id)}
        ${this.detailRow("Nomor Surat", this.suratNumber(s))}
        ${this.detailRow("Perihal", this.suratTitle(s), true)}
        ${this.detailRow("Asal Surat", this.suratOriginName(s))}
        ${this.detailRow("Instansi Pengirim", s.institusi || s.asalKampus || "-")}
        ${this.detailRow("Jabatan Pengirim", s.jabatanPengirim || "-")}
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
          <div class="detail-label">${s.assignmentSource === "spreadsheet" ? "Dikoordinasikan Kepada" : "Ditugaskan Kepada"}</div>
          <div class="detail-value">${staff ? this.escapeHtml(staff.nama) : '<span class="muted">Belum ditugaskan</span>'}</div>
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
        <button class="btn btn-sm btn-outline" onclick="Dashboard.changeStatus('${id}','Di-WA')">
          ${this.icon("note")}
          <span>Di-WA</span>
        </button>
        <button class="btn btn-sm btn-warning" onclick="Dashboard.changeStatus('${id}','Pending Proses')">
          ${this.icon("hourglass")}
          <span>Pending</span>
        </button>
        <button class="btn btn-sm btn-success" onclick="Dashboard.changeStatus('${id}','Diproses')">
          ${this.icon("play")}
          <span>Proses</span>
        </button>
        <button class="btn btn-sm btn-primary" onclick="Dashboard.changeStatus('${id}','Selesai')">
          ${this.icon("checkCircle")}
          <span>Selesai</span>
        </button>`;
    }

    modal.querySelector(".modal-footer").innerHTML = footer;
    modal.classList.add("show");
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
      logs = logs.filter((log) => String(log.status || "").toLowerCase() === this.logStatusFilter.toLowerCase());
    }

    if (this.logSearchQuery) {
      logs = logs.filter((log) => {
        const haystack = [
          log.nomorNaskah,
          log.perihal,
          log.asalKampus,
          log.dari,
          log.kepada,
          (log.staffNames || []).join(" "),
          log.status,
          log.pesan,
          log.tanggalKoordinasi
        ].join(" ").toLowerCase();
        return haystack.includes(this.logSearchQuery);
      });
    }

    return logs;
  },

  renderKoordinasi() {
    let logs = DataLoader.getLogKoordinasi();
    const body = document.getElementById("contentBody");
    const totalLogs = logs.length;
    const breakdown = DataLoader.getLogKoordinasiBreakdown();
    const staffList = DataLoader.getStaffList();
    const logStatuses = Array.from(new Set(logs.map((log) => log.status).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    logs = this.getFilteredLogList();

    const totalPages = Math.ceil(logs.length / this.logPerPage);
    if (totalPages && this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.logPerPage;
    const pageData = logs.slice(start, start + this.logPerPage);
    const end = Math.min(start + pageData.length, logs.length);

    body.innerHTML = `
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
              <input type="text" placeholder="Cari nomor, perihal, unit, catatan" id="logSearchInput" value="${this.escapeAttr(this.logSearchQuery)}" onkeydown="if(event.key==='Enter'){event.preventDefault();Dashboard.onLogSearch(this.value)}">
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
              <thead><tr><th>No</th><th>Jenis</th><th>Nomor Naskah</th><th>Perihal</th><th>Asal Kampus</th><th>Dari</th><th>Kepada</th><th>Status</th><th>Dikoordinasikan</th><th>Aksi</th></tr></thead>
              <tbody>${pageData.map((log, index) => `
                <tr>
                  <td>${start + index + 1}</td>
                  <td>${this.badge(DataLoader.getKoordinasiLogType(log).label)}</td>
                  <td class="mono-small">${this.escapeHtml(log.nomorNaskah || "-")}</td>
                  <td><div class="perihal">${this.escapeHtml(log.perihal || "-")}</div></td>
                  <td class="small-muted">${this.escapeHtml(log.asalKampus || log.institusi || "-")}</td>
                  <td class="small-muted">${this.escapeHtml(log.dari || "-")}</td>
                  <td class="small-muted">${this.escapeHtml((log.staffNames || []).join(", ") || "-")}</td>
                  <td>${this.badge(log.status || "Koordinasi")}</td>
                  <td>${this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi)}</td>
                  <td>
                    <button class="btn btn-sm btn-outline" onclick="Dashboard.showLogDetail('${this.escapeAttr(log.id)}')">
                      ${this.icon("fileText")}
                      <span>Detail</span>
                    </button>
                  </td>
                </tr>`).join("")}</tbody>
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

    const modal = document.getElementById("mainModal");
    modal.querySelector(".modal-header h3").textContent = "Detail Log Koordinasi";
    modal.querySelector(".modal-body").innerHTML = `
      <div class="detail-grid">
        ${this.detailRow("Nomor Naskah", log.nomorNaskah || "-")}
        ${this.detailRow("Asal Kampus", log.asalKampus || "-")}
        ${this.detailRow("Dari", log.dari || "-")}
        ${this.detailRow("Kepada", (log.staffNames || []).join(", ") || log.kepada || "-", true)}
        ${this.detailRow("Status", log.status || "-")}
        ${this.detailRow("Status Baca", log.statusBaca || "-")}
        ${this.detailRow("Dilihat Pada", log.tanggalDilihatRaw ? this.formatDateTime(log.tanggalDilihatRaw) : this.formatDateTime(log.tanggalDilihat))}
        ${this.detailRow("Dikoordinasikan Pada", this.formatDateTime(log.tanggalKoordinasiRaw || log.tanggalKoordinasi))}
        ${this.detailRow("Perihal", log.perihal || "-", true)}
        ${this.detailRow("Catatan", log.pesan || "-", true)}
        ${(log.recipientDetails || []).length ? `
          <div class="detail-row detail-full">
            <div class="detail-label">Staff yang Dikoordinasikan</div>
            <div class="detail-value">
              <div class="recipient-list">
                ${log.recipientDetails.map((item) => `
                  <div class="recipient-item">
                    <div>
                      <strong>${this.escapeHtml(item.user_nama || "-")}</strong>
                      <span>${this.escapeHtml(item.jabatan_nama || item.organisasi_nama || "-")}</span>
                    </div>
                    <div class="recipient-badges">
                      ${this.badge(item.status || "Koordinasi")}
                      ${this.badge(item.is_read === true ? "Sudah Dibaca" : item.is_read === false ? "Belum Dibaca" : "Baca -")}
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

  renderStaffView() {
    const stats = DataLoader.getStats();
    const workload = DataLoader.getStaffWorkload();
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
        ${this.renderStatCard("green", "Naskah Aktif", stats.naskahSuratAktif, "inbox")}
        ${this.renderStatCard("yellow", "Koordinasi Lintas Kerja", stats.koordinasiLintasKerja, "send")}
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
      <div class="table-card slide-up">
        <div class="table-header">
          <div>
            <p class="eyebrow">Beban kerja</p>
            <h3>Semua Naskah Masuk ke Staff</h3>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>No</th><th>Nama</th><th>Jabatan</th><th>Ditugaskan</th><th>Proses</th><th>Pending</th><th>Belum Selesai</th><th>Selesai</th><th>Total</th></tr></thead>
            <tbody>${workload.map((staff, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${this.escapeHtml(staff.nama)}</td>
                <td class="small-muted">${this.escapeHtml(staff.jabatan)}</td>
                <td><span class="count-pill">${staff.ditugaskan}</span></td>
                <td><span class="count-pill">${staff.diproses}</span></td>
                <td><span class="count-pill">${staff.pending || 0}</span></td>
                <td><span class="count-pill">${staff.belumSelesai || 0}</span></td>
                <td><span class="count-pill">${staff.selesai}</span></td>
                <td class="strong">${staff.total}</td>
              </tr>`).join("")}</tbody>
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
    this.setLoading("Mengambil data terbaru...");

    try {
      await DataLoader.refreshFromSource();
      this.updateSourceStatus();
      this.renderSidebar();
      this.navigate(this.currentView);
    } catch (error) {
      console.error(error);
      this.setLoading("Refresh data gagal. Periksa URL Apps Script atau login ulang.");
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
    const input = document.getElementById("srikandiTokenInput");
    const button = document.getElementById("saveTokenBtn");
    const resultBox = document.getElementById("tokenResult");
    const token = input ? input.value.trim() : "";

    if (!token) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">Token belum diisi.</div>`;
      return;
    }

    const oldHtml = button ? button.innerHTML : "";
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
      await DataLoader.refreshFromSource();
      this.updateSourceStatus();
      if (this.currentView === "token") await this.loadTokenStatus();
    } catch (error) {
      if (resultBox) resultBox.innerHTML = `<div class="token-alert error">${this.escapeHtml(error.message || "Token gagal disimpan.")}</div>`;
    } finally {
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
    if (button) {
      button.disabled = true;
      button.innerHTML = `${this.icon("refresh", "icon spin")}<span>Menyinkronkan...</span>`;
    }
    this.showSyncProgress();

    try {
      const result = await AppScriptClient.syncSrikandi();
      this.setSyncProgress(100, "Sinkronisasi selesai. Memuat ulang dashboard...");
      this.showSyncResult(result);

      await DataLoader.refreshFromSource();
      this.updateSourceStatus();
      this.renderSidebar();
      this.navigate(this.currentView);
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
