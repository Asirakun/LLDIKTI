/*
 * SIMAS - Google Apps Script Client
 * Uses JSONP so the static website can read a private spreadsheet through
 * an Apps Script Web App.
 */
const AppScriptClient = {
  config() {
    return {
      enabled: false,
      webAppUrl: "",
      fallbackToLocal: true,
      allowLocalLoginFallback: typeof window !== "undefined" && ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname),
      timeoutMs: 12000,
      loginTimeoutMs: 7000,
      statusTimeoutMs: 8000,
      syncTimeoutMs: 120000,
      ...(window.SIMAS_APPS_SCRIPT || {})
    };
  },

  isEnabled() {
    const config = this.config();
    return Boolean(config.enabled && config.webAppUrl);
  },

  shouldFallback() {
    return Boolean(this.config().fallbackToLocal);
  },

  getSession() {
    try {
      return JSON.parse(localStorage.getItem("simas_session") || "null");
    } catch (error) {
      return null;
    }
  },

  getSessionToken() {
    const session = this.getSession();
    return session?.sessionToken || "";
  },

  async request(action, payload = {}, options = {}) {
    if (!this.isEnabled()) {
      throw Object.assign(new Error("Apps Script belum aktif."), { status: 0 });
    }

    const requestPayload = { ...(payload || {}) };
    if (options.auth !== false) {
      const token = this.getSessionToken();
      if (token) requestPayload.sessionToken = token;
    }

    return this.jsonp(action, requestPayload, options);
  },

  jsonp(action, payload = {}, options = {}) {
    return new Promise((resolve, reject) => {
      const config = this.config();
      const timeoutMs = Number(options.timeoutMs || config.timeoutMs || 20000);
      let url;
      try {
        url = new URL(config.webAppUrl);
        if (!["https:", "http:"].includes(url.protocol)) throw new Error("Unsupported protocol");
      } catch (error) {
        reject(Object.assign(new Error("URL Web App Apps Script tidak valid."), { status: 0 }));
        return;
      }
      const callbackName = `__simasApps_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const script = document.createElement("script");
      let settled = false;
      const cleanup = (allowLateResponse = false) => {
        settled = true;
        if (allowLateResponse) {
          // Removing a script does not always cancel an already downloaded response.
          window[callbackName] = () => { delete window[callbackName]; };
          setTimeout(() => { delete window[callbackName]; }, 120000);
        } else {
          delete window[callbackName];
        }
        script.remove();
        clearTimeout(timer);
      };
      const timer = setTimeout(() => {
        cleanup(true);
        const message = action === "syncSrikandi"
          ? "Batas waktu menunggu Sync tercapai. Proses di server mungkin masih berjalan; periksa log sinkronisasi sebelum mengulang."
          : "Apps Script terlalu lama merespons. Data terakhir tetap ditampilkan jika tersedia.";
        reject(Object.assign(new Error(message), { status: 0 }));
      }, timeoutMs);

      window[callbackName] = (response) => {
        if (settled) return;
        cleanup();
        if (!response?.ok) {
          reject(Object.assign(new Error(response?.error || "Request Apps Script gagal."), {
            status: response?.status || 400,
            payload: response
          }));
          return;
        }
        resolve(response.data);
      };

      script.onerror = () => {
        if (settled) return;
        cleanup();
        reject(Object.assign(new Error("Apps Script belum bisa dihubungi. Cek URL Web App, akses deployment, dan jaringan internet."), { status: 0 }));
      };

      url.searchParams.set("action", action);
      url.searchParams.set("payload", JSON.stringify(payload || {}));
      url.searchParams.set("callback", callbackName);
      url.searchParams.set("_", String(Date.now()));
      script.src = url.toString();
      document.head.appendChild(script);
    });
  },

  async getData(options = {}) {
    return this.request("data", options, { timeoutMs: this.config().timeoutMs || 12000 });
  },

  async getLoginOptions() {
    return this.request("loginOptions", {}, { auth: false, timeoutMs: this.config().statusTimeoutMs || 8000 });
  },

  async login(credentials = {}) {
    return this.request("login", credentials, { auth: false, timeoutMs: this.config().loginTimeoutMs || 7000 });
  },

  async logout() {
    return this.request("logout", {}, { auth: true });
  },

  async setupSrikandi() {
    return this.request("setupSrikandi", {}, { timeoutMs: 60000 });
  },

  async getSrikandiStatus() {
    return this.request("srikandiStatus", {}, { timeoutMs: this.config().statusTimeoutMs || 8000 });
  },

  async debugSrikandiToken() {
    return this.request("debugToken", {}, { timeoutMs: this.config().statusTimeoutMs || 8000 });
  },

  async syncSrikandi(options = {}) {
    return this.request("syncSrikandi", options, { timeoutMs: this.config().syncTimeoutMs || 120000 });
  },

  async saveSrikandiToken(token, actor = "") {
    return this.request("saveSrikandiToken", { token, actor }, { timeoutMs: 30000 });
  },

  async addProcessStatus(label, actor = "") {
    return this.request("addProcessStatus", { label, actor });
  },

  async removeProcessStatus(value) {
    return this.request("removeProcessStatus", { value });
  },

  async resetWorkflow(actor = "") {
    return this.request("resetWorkflow", { actor });
  },

  async assignSurat(suratId, staffId, actor) {
    return this.request("assign", { suratId, staffId, actor });
  },

  async updateStatus(suratId, status, actor) {
    return this.request("status", { suratId, status, actor });
  },

  async addCatatan(suratId, text, actor) {
    return this.request("catatan", { suratId, text, actor });
  },

  async returnSurat(suratId, reason, actor) {
    return this.request("return", { suratId, reason, actor });
  }
};
