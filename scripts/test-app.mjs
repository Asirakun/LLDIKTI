import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import test from "node:test";
import vm from "node:vm";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const quiet = { log() {}, warn() {}, error() {} };

function script(file, name, extras = {}) {
  const context = vm.createContext({ console: quiet, document: { addEventListener() {}, getElementById: () => null }, window: { location: {} }, ...extras });
  vm.runInContext(read(file) + `\nglobalThis.subject = ${name};`, context);
  return { context, subject: context.subject };
}

function storage(failWrites = false) {
  const values = new Map();
  const writes = [];
  return {
    values, writes,
    getItem: key => values.get(key) || null,
    removeItem: key => values.delete(key),
    setItem(key, value) {
      writes.push(key);
      if (failWrites) throw new Error("QuotaExceededError");
      values.set(key, value);
    }
  };
}

class Sheet {
  constructor(name, rows = [], maxRows = 1000, maxColumns = 26) {
    Object.assign(this, { name, rows: rows.map(r => [...r]), maxRows, maxColumns });
    this.ops = { reads: 0, ranges: 0, writes: 0, clears: 0, resizes: 0 };
  }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map(row => row.length)); }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxColumns; }
  insertRowsAfter(n, amount) { this.maxRows += amount; }
  insertColumnsAfter(n, amount) { this.maxColumns += amount; }
  insertRowBefore(n) { this.rows.splice(n - 1, 0, []); }
  autoResizeColumns() { this.ops.resizes++; }
  clearContents() { this.ops.clears++; this.rows = []; }
  appendRow(row) { this.rows.push([...row]); }
  getDataRange() {
    return { getDisplayValues: () => { this.ops.reads++; return this.rows.length ? this.rows.map(r => [...r]) : [[""]]; } };
  }
  getRange(row, col, count = 1, width = 1) {
    this.ops.ranges++;
    if (row + count - 1 > this.maxRows || col + width - 1 > this.maxColumns) throw new Error("Range outside grid");
    const put = values => {
      this.ops.writes++;
      values.forEach((r, i) => r.forEach((value, j) => {
        this.rows[row + i - 1] ||= [];
        this.rows[row + i - 1][col + j - 1] = value;
      }));
    };
    return {
      getDisplayValues: () => {
        this.ops.reads++;
        return Array.from({ length: count }, (_, i) => Array.from({ length: width }, (_, j) => this.rows[row + i - 1]?.[col + j - 1] ?? ""));
      },
      setValues: put,
      setValue: value => put([[value]]),
      clearContent: () => { this.ops.clears++; put(Array.from({ length: count }, () => Array(width).fill(""))); }
    };
  }
}

function backend(sheets = {}) {
  let opens = 0;
  const book = { getSheetByName: name => sheets[name] || null, getSheets: () => Object.values(sheets), insertSheet() { throw new Error("Unexpected sheet creation"); } };
  const result = script("apps-script/Code.gs", "SIMAS_CONFIG", {
    SpreadsheetApp: { openById: () => { opens++; return book; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" },
      computeDigest: (algorithm, text) => [...createHash("sha256").update(text).digest()]
    }
  });
  return { ...result, opens: () => opens };
}

test("configuration reads use one Spreadsheet read and perform no writes", () => {
  const { context, opens } = backend();
  const sheet = new Sheet("config", context.getSrikandiConfigRows_());
  context.getSpreadsheet_ = () => ({ getSheetByName: () => sheet });
  const config = context.readSrikandiConfig_();
  assert.equal(config.cooldown_minutes, "60");
  assert.deepEqual(sheet.ops, { reads: 1, ranges: 0, writes: 0, clears: 0, resizes: 0 });
  assert.equal(opens(), 0);
});

test("missing configuration does not create sheets while reading the dashboard", () => {
  const { context, opens } = backend();
  assert.equal(context.readSrikandiConfig_().access_token, "");
  context.getSpreadsheet_();
  assert.equal(opens(), 1);
});

test("existing config setup does not reread individual cells or resize columns", () => {
  const { context } = backend();
  const sheet = new Sheet("config", context.getSrikandiConfigRows_());
  context.ensureSheet_ = () => sheet;
  context.ensureSrikandiConfigSheet_();
  assert.deepEqual(sheet.ops, { reads: 1, ranges: 0, writes: 0, clears: 0, resizes: 0 });
});

test("missing configuration rows are appended in one batch", () => {
  const { context } = backend();
  const defaults = context.getSrikandiConfigRows_();
  const sheet = new Sheet("config", defaults.slice(0, 3));
  context.upsertSrikandiConfigRows_(sheet, defaults);
  assert.equal(sheet.ops.writes, 1);
  assert.equal(sheet.rows.length, defaults.length);
});

test("latest sync summary reads only the header and final history row", () => {
  const rows = [["started_at", "finished_at", "status", "total_rows", "summary"]];
  for (let i = 0; i < 1000; i++) rows.push(["start", "end", "success", "1", '[{"key":"disposisi"}]']);
  const sheet = new Sheet("log", rows, 2000);
  const { context } = backend({ _simas_srikandi_sync_log: sheet });
  assert.equal(context.getLatestSrikandiSyncSummary_().totalRows, 1);
  assert.equal(sheet.ops.reads, 2);
  assert.equal(sheet.ops.ranges, 2);
});

test("dashboard reads the populated canonical sync sheet and can fall back to legacy data", () => {
  const canonical = new Sheet("DISPOSISI MASUK", [["No", "id"], ["1", "new"]]);
  const legacy = new Sheet("Surat Masuk", [["No", "id"], ["1", "old"]]);
  const { context, subject } = backend({ "DISPOSISI MASUK": canonical, "Surat Masuk": legacy });
  assert.equal(context.getSheetPayload_(subject.sheets.suratMasuk).rows[1][1], "new");
  canonical.rows = [["No", "id"]];
  assert.equal(context.getSheetPayload_(subject.sheets.suratMasuk).rows[1][1], "old");
});

test("all default endpoint payloads include user context and filters", () => {
  const { context, subject } = backend();
  const config = Object.fromEntries(context.getSrikandiConfigRows_().slice(1).map(row => [row[0], row[1]]));
  for (const mapping of subject.srikandi.mappings) {
    const body = new URLSearchParams(context.getSrikandiRequestPayload_(mapping, config, { id: "test-user", role_id: "test-role", organisasi_id: "test-org" }, "full"));
    assert.equal(body.get("user_id"), "test-user");
    assert.equal(body.get("role_id"), "test-role");
    assert.equal(body.get("organisasi_id"), "test-org");
    assert.ok([...body.keys()].some(key => key.startsWith("filters[")));
  }
});

test("validation and authentication failures in HTTP 200 are rejected", () => {
  const { context } = backend();
  for (const body of [{ success: false, message: "Jenis tidak valid", errors: [{ field: "jenis" }] }, { success: 401, message: "Token tidak valid" }, { message: "Unauthenticated." }]) {
    context.UrlFetchApp = { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(body) }) };
    assert.throws(() => context.fetchSrikandi_("https://example.invalid", { method: "GET" }, "synthetic"), error => error.httpCode === 200 && error.errorType === "api");
  }
  assert.equal(context.extractSrikandiRecords_({ errors: [{ field: "jenis" }] }).length, 0);
});

test("sync expands the Spreadsheet grid before writing and avoids clearing the whole sheet", () => {
  const sheet = new Sheet("records", [], 1, 3);
  const { context } = backend();
  context.ensureSheet_ = () => sheet;
  const result = context.writeRecordsToSheet_("records", [{ id: "test", naskah_masuk: { id: "n1", nomor: "TEST/001", hal: "Test" } }], "2026-11-30T00:00:00Z", "disposisi");
  assert.equal(result.inserted, 1);
  assert.ok(sheet.maxColumns > 26);
  assert.equal(sheet.maxRows, 2);
  assert.equal(sheet.ops.clears, 0);
  assert.equal(sheet.ops.resizes, 0);
});

test("full browser storage does not discard freshly fetched data in memory", async () => {
  const localStorage = storage(true);
  const { context, subject } = script("js/data-loader.js", "DataLoader", { localStorage });
  context.AppScriptClient = { getData: async () => ({ dataset: { suratMasuk: [], staff: [], config: {} }, meta: { loadedAt: "now" } }) };
  const data = await subject.loadFromAppsScript();
  assert.equal(subject.data, data);
  assert.equal(subject.sourceMeta.loadedAt, "now");
  assert.equal(localStorage.writes.includes(subject.WORKFLOW_KEY), false);
});

function dashboard(extras = {}) {
  const result = script("js/dashboard.js", "Dashboard", extras);
  Object.assign(result.subject, { canUseSrikandiSync: () => true, showSyncProgress() {}, setSyncProgress() {}, updateSourceStatus() {} });
  return result;
}

test("successful Sync remains successful when dashboard reload fails", async () => {
  const results = [];
  const notices = [];
  const { context, subject } = dashboard();
  subject.showSyncResult = value => results.push(value);
  subject.showToast = (...args) => notices.push(args);
  context.AppScriptClient = { syncSrikandi: async () => ({ status: "success", totalRows: 10 }) };
  context.DataLoader = { refreshFromSource: async () => { throw new Error("timeout"); }, getSourceMeta: () => ({}) };
  await subject.syncSrikandi();
  assert.equal(results.length, 1);
  assert.equal(results[0].totalRows, 10);
  assert.equal(notices.length, 1);
  assert.equal(subject.syncInProgress, false);
});

test("concurrent Sync clicks issue one server request", async () => {
  const { context, subject } = dashboard();
  let calls = 0;
  let finish;
  subject.showSyncResult = () => {};
  context.AppScriptClient = { syncSrikandi: () => { calls++; return new Promise(resolve => { finish = resolve; }); } };
  const running = subject.syncSrikandi();
  await subject.syncSrikandi();
  assert.equal(calls, 1);
  finish({ status: "cooldown", skipped: true });
  await running;
  assert.equal(subject.syncInProgress, false);
});

test("saving a token does not download the entire correspondence dataset", async () => {
  const elements = { srikandiTokenInput: { value: "synthetic" }, tokenResult: { innerHTML: "" } };
  const { context, subject } = dashboard({ document: { addEventListener() {}, getElementById: id => elements[id] || null } });
  context.AppScriptClient = { saveSrikandiToken: async () => ({ message: "Saved" }) };
  context.DataLoader = { refreshFromSource: () => { throw new Error("Unexpected full reload"); } };
  await subject.saveSrikandiToken();
  assert.match(elements.tokenResult.innerHTML, /Saved/);
  assert.equal(elements.srikandiTokenInput.value, "");
});

test("expired local sessions cannot bypass the dashboard expiry check", async () => {
  const localStorage = storage();
  localStorage.setItem("simas_session", JSON.stringify({ localFallback: true, expiresAt: "2000-01-01T00:00:00Z" }));
  const { subject } = dashboard({ localStorage });
  assert.equal(await subject.readSession(), null);
});

test("malformed cached data does not prevent a subsequent server load", () => {
  const { subject } = dashboard({ DataLoader: { readStoredData: () => ({}), normalizeDataset: () => { throw new Error("bad cached value"); } } });
  assert.equal(subject.renderCachedDashboard(), false);
});

function jsonpClient(url = "https://example.invalid/exec") {
  const timers = [];
  const scripts = [];
  const window = { SIMAS_APPS_SCRIPT: { enabled: true, webAppUrl: url }, location: { hostname: "example.invalid" } };
  const result = script("js/apps-script-client.js", "AppScriptClient", {
    window, URL, localStorage: storage(),
    document: { createElement: () => ({ remove() {} }), head: { appendChild: element => scripts.push(element) } },
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, clearTimeout() {}
  });
  return { ...result, window, timers, scripts };
}

test("late JSONP response after timeout is safely ignored", async () => {
  const { subject, window, timers, scripts } = jsonpClient();
  const pending = subject.jsonp("data");
  const callback = new URL(scripts[0].src).searchParams.get("callback");
  timers[0].callback();
  await assert.rejects(pending, /terlalu lama/);
  assert.doesNotThrow(() => window[callback]({ ok: true, data: {} }));
  assert.equal(window[callback], undefined);
});

test("invalid backend URLs fail before scheduling a timer or adding a script", async () => {
  const { subject, timers, scripts } = jsonpClient("invalid-url");
  await assert.rejects(subject.jsonp("data"), /URL Web App/);
  assert.equal(timers.length, 0);
  assert.equal(scripts.length, 0);
});

test("administrator login initialization makes no data or staff requests", async () => {
  let requests = 0;
  const select = { value: "", innerHTML: "", appendChild() {} };
  const { subject } = script("js/login.js", "init", {
    localStorage: storage(), Icons: { mount() {} },
    document: { addEventListener() {}, getElementById: id => id === "staffSelect" ? select : {}, createElement: () => ({}) },
    AppScriptClient: { isEnabled: () => true, getLoginOptions: () => { requests++; } },
    DataLoader: { readStoredData: () => null, defaultStaff: () => [], fetchJsonData: () => { requests++; }, loadData: () => { requests++; } }
  });
  await subject();
  assert.equal(requests, 0);
});

test("staff list refresh preserves the selected user and shares pending requests", async () => {
  let finish;
  let calls = 0;
  const select = { value: "staff-1", appendChild() {}, set innerHTML(value) { this.value = ""; } };
  const { subject } = script("js/login.js", "loadStaffOptions", {
    document: { addEventListener() {}, getElementById: () => select, createElement: () => ({}) },
    AppScriptClient: { isEnabled: () => true, getLoginOptions: () => { calls++; return new Promise(resolve => { finish = resolve; }); } }
  });
  const first = subject();
  assert.equal(subject(), first);
  finish({ staff: [{ id: "staff-1", nama: "Test", jabatan: "Staff" }] });
  await first;
  assert.equal(calls, 1);
  assert.equal(select.value, "staff-1");
});

test("empty login credentials are rejected before contacting the backend", async () => {
  let requests = 0;
  const elements = { password: { value: "" }, username: { value: "qa-admin" }, loginError: { textContent: "", style: {} } };
  const { subject } = script("js/login.js", "handleLogin", {
    document: { addEventListener() {}, getElementById: id => elements[id] },
    AppScriptClient: { isEnabled: () => true, login: () => { requests++; } }
  });
  await subject({ preventDefault() {} });
  assert.match(elements.loginError.textContent, /password/);
  assert.equal(requests, 0);
});

test("dashboard response omits staff passwords from both staff representations", () => {
  const { context } = backend();
  const rawStaff = [["id", "nama", "jabatan", "password"], ["test-user", "Test User", "Staff", "synthetic-secret-password"]];
  context.getSheetPayload_ = names => ({ name: names[0], rows: names[0] === "Staff" ? rawStaff : [] });
  context.getLatestSrikandiSyncSummary_ = () => ({ summaries: [] });
  context.readSrikandiConfig_ = () => ({});
  context.readAppConfig_ = () => ({});
  context.readWorkflow_ = () => ({});
  context.getSpreadsheet_ = () => ({ getSheets: () => [] });
  const result = context.getData_({ role: "admin" });
  assert.equal(result.staff[0].nama, "Test User");
  assert.doesNotMatch(JSON.stringify(result), /synthetic-secret-password/);
  assert.equal(result.sheets.staff[0].includes("password"), false);
});
