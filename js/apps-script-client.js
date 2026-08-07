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
      timeoutMs: 120000,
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

    return this.jsonp(action, requestPayload);
  },

  jsonp(action, payload = {}) {
    return new Promise((resolve, reject) => {
      const config = this.config();
      const callbackName = `__simasApps_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const script = document.createElement("script");
      const cleanup = () => {
        delete window[callbackName];
        script.remove();
        clearTimeout(timer);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(Object.assign(new Error("Apps Script terlalu lama merespons."), { status: 0 }));
      }, config.timeoutMs);

      window[callbackName] = (response) => {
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
        cleanup();
        reject(Object.assign(new Error("Apps Script belum bisa dihubungi."), { status: 0 }));
      };

      const url = new URL(config.webAppUrl);
      url.searchParams.set("action", action);
      url.searchParams.set("payload", JSON.stringify(payload || {}));
      url.searchParams.set("callback", callbackName);
      url.searchParams.set("_", String(Date.now()));
      script.src = url.toString();
      document.head.appendChild(script);
    });
  },

  async getData(options = {}) {
    return this.request("data", options);
  },

  async getLoginOptions() {
    return this.request("loginOptions", {}, { auth: false });
  },

  async login(credentials = {}) {
    return this.request("login", credentials, { auth: false });
  },

  async logout() {
    return this.request("logout", {}, { auth: true });
  },

  async setupSrikandi() {
    return this.request("setupSrikandi");
  },

  async getSrikandiStatus() {
    return this.request("srikandiStatus");
  },

  async debugSrikandiToken() {
    return this.request("debugToken");
  },

  async syncSrikandi(options = {}) {
    return this.request("syncSrikandi", options);
  },

  async saveSrikandiToken(token, actor = "") {
    return this.request("saveSrikandiToken", { token, actor });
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
