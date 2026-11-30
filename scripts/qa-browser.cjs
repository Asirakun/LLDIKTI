// Isolated browser smoke tests. All API responses and accounts are synthetic.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
if (typeof WebSocket !== "function") throw new Error("Browser QA requires Node.js 22 or newer.");

const root = path.resolve(__dirname, "..");
const siteRoot = process.argv.includes("--built") ? path.join(root, "dist") : root;
const output = path.join(root, "artifacts", "qa");
const chrome = process.env.SRIKANDI_QA_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const calls = [];
const session = { role: "admin", id: "qa-admin", nama: "Penguji Lokal", sessionToken: "synthetic-session", expiresAt: "2099-01-01T00:00:00Z" };
const staff = [{ id: "qa-staff", nama: "Staf Pengujian", jabatan: "Staf" }];
const sheets = {
  suratMasuk: [
    ["No", "id", "tanggal_disposisi", "tanggal_naskah", "nomor_surat", "perihal", "nama_pengirim", "instansi_pengirim", "status_tindak_lanjut"],
    ["1", "qa-1", "2026-11-30", "2026-11-30", "QA/001", "Pengujian aplikasi", "Pengirim Uji", "Instansi Uji", "BELUM"]
  ],
  logKoordinasi: [], koordinasiMasuk: [], staff: [["id", "nama", "jabatan"], ["qa-staff", "Staf Pengujian", "Staf"]]
};

const fixture = `
window.__qaErrors = [];
window.addEventListener('error', event => window.__qaErrors.push(event.message));
window.addEventListener('unhandledrejection', event => window.__qaErrors.push(String(event.reason)));
document.addEventListener('DOMContentLoaded', async () => {
  const mode = new URLSearchParams(location.search).get('qa') || localStorage.getItem('__qaMode');
  const check = (value, message) => { if (!value) throw new Error(message); };
  const wait = async (condition, message) => {
    for (let i=0;i<250;i++) { if(condition()) return; await new Promise(resolve=>setTimeout(resolve,20)); }
    throw new Error(message);
  };
  const finish = value => { const el=document.createElement('output'); el.id='qa-result'; el.textContent=JSON.stringify(value); el.style.display='none'; document.body.appendChild(el); };
  try {
    if (location.pathname === '/index.html') {
      await wait(()=>!document.getElementById('loginBtn').disabled,'Login button remained disabled');
      check(staffOptionsRequest === null,'Admin unexpectedly requested staff list');
      if(mode === 'login') {
        document.getElementById('username').value='qa-admin';
        document.getElementById('password').value='wrong-password';
        document.getElementById('loginBtn').click();
        await wait(()=>document.getElementById('loginError').style.display==='block','Invalid login did not show error');
        document.querySelector('[data-role="staff"]').click();
        await wait(()=>!!document.querySelector('#staffSelect option[value="qa-staff"]'),'Staff options did not load');
        document.querySelector('[data-role="admin"]').click();
        document.getElementById('password').value='';
        check(window.__qaErrors.length===0,window.__qaErrors.join('; '));
        finish({passed:true,checks:['admin has no initial staff request','invalid login error','staff selection loads on demand'],errors:window.__qaErrors});
      } else {
        localStorage.setItem('__qaMode','dashboard');
        document.getElementById('username').value='qa-admin';
        document.getElementById('password').value='qa-password';
        document.getElementById('loginBtn').click();
      }
    } else {
      await wait(()=>!!document.querySelector('[data-view="surat"]'),'Dashboard did not load');
      document.querySelector('[data-view="surat"]').click();
      check(document.getElementById('contentBody').textContent.includes('Pengujian aplikasi'),'Correspondence row missing');
      for(const view of ['koordinasiMasuk','koordinasi','staff','config']) {
        document.querySelector('[data-view="'+view+'"]').click();
        check(!document.getElementById('contentBody').textContent.includes('undefined'),'Undefined content in '+view);
      }
      document.querySelector('[data-view="token"]').click();
      await wait(()=>document.getElementById('tokenStatusPanel').textContent.includes('Token Aktif'),'Token status did not load');
      document.getElementById('srikandiTokenInput').value='synthetic-jwt';
      document.getElementById('saveTokenBtn').click();
      await wait(()=>document.getElementById('tokenResult').textContent.includes('Token berhasil disimpan'),'Token save result missing');
      document.querySelector('[data-view="dashboard"]').click();
      document.getElementById('syncSrikandiBtn').click();
      await wait(()=>!Dashboard.syncInProgress,'Sync did not finish');
      check(document.getElementById('mainModal').textContent.includes('Hasil Sync'),'Sync summary missing');
      document.querySelector('#mainModal .modal-close').click();
      check(document.documentElement.scrollWidth <= window.innerWidth + 1,'Page overflows horizontally');
      check(window.__qaErrors.length===0,window.__qaErrors.join('; '));
      finish({passed:true,checks:['successful login and redirect','dashboard loads data','correspondence table','coordination views','staff view','configuration view','token status and save','sync and reload'],errors:window.__qaErrors});
    }
  } catch(error) { finish({passed:false,error:error.message,errors:window.__qaErrors}); }
});`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/__qa/backend") {
      const action = url.searchParams.get("action");
      calls.push(action);
      const payload = JSON.parse(url.searchParams.get("payload") || "{}");
      let result = { ok: true, data: {} };
      if (action === "login") result = payload.password === "qa-password" ? { ok: true, data: session } : { ok: false, status: 401, error: "Username atau password salah." };
      if (action === "loginOptions") result.data = { staff };
      if (action === "data") result.data = { sheets, staff, config: {}, workflow: {}, meta: { source: "Uji lokal", loadedAt: new Date().toISOString() } };
      if (action === "debugToken") result.data = { tokenConfigured: true, expired: false, notYetValid: false, expiresAt: session.expiresAt };
      if (action === "saveSrikandiToken") result.data = { message: "Token berhasil disimpan.", expiresAt: session.expiresAt };
      if (action === "syncSrikandi") result.data = { status: "success", totalRows: 1, summaries: [{ key: "disposisi", label: "Disposisi Masuk", status: "success", httpCode: 200, rowCount: 1, message: "Pengujian lokal selesai." }] };
      res.writeHead(200, { "Content-Type": "application/javascript" });
      res.end(`${url.searchParams.get("callback")}(${JSON.stringify(result)});`);
      return;
    }
    const filename = path.resolve(siteRoot, "." + decodeURIComponent(url.pathname));
    const relative = path.relative(siteRoot, filename);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid path");
    let body = await fs.readFile(filename);
    if (url.pathname.endsWith("apps-script-config.js")) {
      body = Buffer.from(`window.SIMAS_APPS_SCRIPT={enabled:true,webAppUrl:'http://127.0.0.1:${server.address().port}/__qa/backend',allowLocalLoginFallback:false,timeoutMs:10000};`);
    }
    if (url.pathname.endsWith(".html")) body = Buffer.from(body.toString().replace("</body>", `<script>${fixture}</script></body>`));
    const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2", ".png": "image/png" };
    res.writeHead(200, { "Content-Type": types[path.extname(filename)] || "application/octet-stream" });
    res.end(body);
  } catch (error) {
    res.writeHead(404);
    res.end("Not found");
  }
});

async function browserCheck(mode, width) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "teman-srikandi-qa-"));
  const screenshot = path.join(output, `${mode}-${width}.png`);
  let child;
  let protocol;
  try {
    child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
    let launchError;
    child.on("error", error => { launchError = error; });
    let port;
    for (let i = 0; i < 150; i++) {
      if (launchError) throw launchError;
      try { port = Number((await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(port, "Chrome debugging endpoint did not start");
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    protocol = await connectProtocol(pages.find(page => page.type === "page").webSocketDebuggerUrl);
    await protocol.send("Page.enable");
    await protocol.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    await protocol.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/index.html?qa=${mode}` });
    let resultText;
    for (let i = 0; i < 300; i++) {
      const state = await protocol.send("Runtime.evaluate", { expression: "document.querySelector('#qa-result')?.textContent", returnByValue: true });
      resultText = state.result?.value;
      if (resultText) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const html = (await protocol.send("Runtime.evaluate", { expression: "document.documentElement.outerHTML", returnByValue: true })).result.value;
    await fs.writeFile(path.join(output, `${mode}-${width}.html`), html);
    const capture = await protocol.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await fs.writeFile(screenshot, Buffer.from(capture.data, "base64"));
    assert.ok(resultText, `QA result missing: ${mode}-${width}`);
    const result = JSON.parse(resultText);
    assert.equal(result.passed, true, JSON.stringify(result));
    await protocol.send("Runtime.evaluate", {
      expression: "(async()=>{await document.fonts.ready;await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));return true;})()",
      awaitPromise: true
    });
    const settledCapture = await protocol.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await fs.writeFile(screenshot, Buffer.from(settledCapture.data, "base64"));
    const viewport = (await protocol.send("Runtime.evaluate", { expression: "window.innerWidth", returnByValue: true })).result.value;
    assert.equal(viewport, width, "Browser did not use the requested viewport");
    console.log(JSON.stringify({ mode, width, viewport, ...result, screenshot }));
    return result;
  } finally {
    if (protocol) {
      await protocol.send("Browser.close").catch(() => {});
      protocol.close();
    }
    if (child && child.exitCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { child.kill(); resolve(); }, 3000);
        child.once("exit", () => { clearTimeout(timer); resolve(); });
      });
    }
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith("teman-srikandi-qa-")) {
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
    }
  }
}

async function connectProtocol(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  });
  return {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`Chrome command timed out: ${method}`)); }, 10000);
        pending.set(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    },
    close: () => socket.close()
  };
}

(async () => {
  await fs.mkdir(output, { recursive: true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await browserCheck("login", 1440);
    await browserCheck("dashboard", 1440);
    await browserCheck("dashboard", 390);
    assert.equal(calls.includes("loginOptions"), true);
    await fs.writeFile(path.join(output, "report.json"), JSON.stringify({ checkedAt: new Date().toISOString(), apiCalls: calls }, null, 2));
  } finally { server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
