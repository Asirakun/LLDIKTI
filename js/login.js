/**
 * TEMAN SRIKANDI - Login controller.
 *
 * Handles role selection, server authentication, localhost fallback,
 * and browser-session persistence for the login page.
 */
let currentRole = "admin";
let staffList = [];
let localLoginData = null;
let staffOptionsRequest = null;
let staffOptionsLoaded = false;
let loginInProgress = false;

async function init() {
  Icons.mount();

  const session = readSession();
  if (session && isSessionUsable(session)) {
    window.location.href = "dashboard.html";
    return;
  }
  localStorage.removeItem("simas_session");

  const loginBtn = document.getElementById("loginBtn");
  loginBtn.disabled = false;

  const cachedData = DataLoader.readStoredData();
  staffList = Array.isArray(cachedData?.staff) && cachedData.staff.length
    ? cachedData.staff
    : DataLoader.defaultStaff();
  populateStaffSelect();

  try {
    if (typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled()) {
      // Administrator login needs no staff list or full correspondence snapshot.
      return;
    }

    await DataLoader.loadData();
    staffList = DataLoader.getData().staff || [];
    populateStaffSelect();
  } catch (error) {
    console.warn("Init login memakai data lokal/cache:", error);
  } finally {
    loginBtn.disabled = false;
  }
}

function loadStaffOptions() {
  if (staffOptionsLoaded || !AppScriptClient.isEnabled()) return Promise.resolve();
  if (staffOptionsRequest) return staffOptionsRequest;
  staffOptionsRequest = AppScriptClient.getLoginOptions()
    .then((options) => {
      if (Array.isArray(options.staff)) staffList = options.staff;
      staffOptionsLoaded = true;
      populateStaffSelect();
    })
    .catch((error) => console.warn("Login options belum bisa dimuat:", error))
    .finally(() => { staffOptionsRequest = null; });
  return staffOptionsRequest;
}

async function loadLocalLoginData() {
  const cached = DataLoader.readStoredData();
  const cachedHasCredentials = Boolean(cached?.admin?.password) ||
    (Array.isArray(cached?.staff) && cached.staff.some((staff) => staff.password));

  if (cached && cachedHasCredentials) {
    const normalized = DataLoader.normalizeDataset(cached);
    DataLoader.cacheData(normalized);
    return normalized;
  }

  const jsonData = await DataLoader.fetchJsonData();
  const normalized = DataLoader.normalizeDataset(jsonData);
  DataLoader.cacheData(normalized);
  DataLoader.writeJson(DataLoader.SOURCE_META_KEY, {
    source: "data/data.json",
    loadedAt: new Date().toISOString(),
    error: ""
  });
  return normalized;
}

function populateStaffSelect() {
  const select = document.getElementById("staffSelect");
  if (!select) return;

  const selected = select.value;
  select.innerHTML = '<option value="">Pilih nama staff</option>';
  staffList.forEach((staff) => {
    const opt = document.createElement("option");
    opt.value = staff.id;
    opt.textContent = `${staff.nama} - ${staff.jabatan}`;
    select.appendChild(opt);
  });
  if (staffList.some((staff) => staff.id === selected)) select.value = selected;
}

function switchRole(role) {
  currentRole = role;
  document.querySelectorAll(".role-tab").forEach((tab) => tab.classList.remove("active"));
  document.querySelector(`[data-role="${role}"]`).classList.add("active");
  document.getElementById("staffSelectGroup").style.display = role === "staff" ? "block" : "none";
  document.getElementById("usernameGroup").style.display = role === "admin" ? "block" : "none";
  document.getElementById("loginError").style.display = "none";
  if (role === "staff") loadStaffOptions();
}

async function handleLogin(event) {
  event.preventDefault();
  if (loginInProgress) return;
  const password = document.getElementById("password").value;
  if (!password) {
    showError("Masukkan password terlebih dahulu.");
    return;
  }
  if (currentRole === "admin" && !document.getElementById("username").value.trim()) {
    showError("Masukkan username terlebih dahulu.");
    return;
  }

  if (typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled()) {
    await handleServerLogin(password);
    return;
  }

  const data = DataLoader.getData();

  if (currentRole === "admin") {
    const username = document.getElementById("username").value.trim();
    if (username === data.admin.id && password === data.admin.password) {
      localStorage.setItem("simas_session", JSON.stringify({
        role: "admin",
        id: "admin",
        nama: data.admin.nama,
        loginTime: new Date().toISOString()
      }));
      window.location.href = "dashboard.html";
      return;
    }
    showError("Username atau password salah.");
    return;
  }

  const staffId = document.getElementById("staffSelect").value;
  if (!staffId) {
    showError("Pilih nama staff terlebih dahulu.");
    return;
  }

  const staff = staffList.find((item) => item.id === staffId);
  if (staff && password === staff.password) {
    localStorage.setItem("simas_session", JSON.stringify({
      role: "staff",
      id: staff.id,
      nama: staff.nama,
      jabatan: staff.jabatan,
      loginTime: new Date().toISOString()
    }));
    window.location.href = "dashboard.html";
    return;
  }

  showError("Password staff salah.");
}

async function handleLocalLogin(password, reason = "") {
  const data = localLoginData || await loadLocalLoginData();

  if (currentRole === "admin") {
    const username = document.getElementById("username").value.trim();
    if (username === data.admin.id && password === data.admin.password) {
      localStorage.setItem("simas_session", JSON.stringify({
        role: "admin",
        id: "admin",
        nama: data.admin.nama,
        jabatan: "Administrator",
        loginTime: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        localFallback: Boolean(reason)
      }));
      window.location.href = "dashboard.html";
      return true;
    }
    return false;
  }

  const staffId = document.getElementById("staffSelect").value;
  if (!staffId) {
    showError("Pilih nama staff terlebih dahulu.");
    return true;
  }

  const staff = (data.staff || []).find((item) => item.id === staffId);
  if (staff && password === staff.password) {
    localStorage.setItem("simas_session", JSON.stringify({
      role: "staff",
      id: staff.id,
      nama: staff.nama,
      jabatan: staff.jabatan,
      loginTime: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
      localFallback: Boolean(reason)
    }));
    window.location.href = "dashboard.html";
    return true;
  }

  return false;
}

function canUseLocalLoginFallback() {
  return Boolean(AppScriptClient.config().allowLocalLoginFallback);
}

function shouldFallbackLogin(error) {
  const status = Number(error?.status || error?.payload?.status || 0);
  return status === 0 && canUseLocalLoginFallback();
}

async function handleServerLogin(password) {
  if (loginInProgress) return;
  loginInProgress = true;
  const loginBtn = document.getElementById("loginBtn");
  loginBtn.disabled = true;

  try {
    const credentials = currentRole === "admin"
      ? {
          role: "admin",
          username: document.getElementById("username").value.trim(),
          password
        }
      : {
          role: "staff",
          staffId: document.getElementById("staffSelect").value,
          password
        };

    if (currentRole === "staff" && !credentials.staffId) {
      showError("Pilih nama staff terlebih dahulu.");
      return;
    }

    const session = await AppScriptClient.login(credentials);
    localStorage.setItem("simas_session", JSON.stringify(session));
    window.location.href = "dashboard.html";
  } catch (error) {
    if (shouldFallbackLogin(error)) {
      const ok = await handleLocalLogin(password, error.message || "Apps Script belum bisa dihubungi");
      if (ok) return;
    }
    showError(error.message || "Login gagal. Periksa akun dan password.");
  } finally {
    loginInProgress = false;
    loginBtn.disabled = false;
  }
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem("simas_session") || "null");
  } catch (error) {
    return null;
  }
}

function isSessionUsable(session) {
  if (!session) return false;
  if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) return false;
  if (typeof AppScriptClient !== "undefined" && AppScriptClient.isEnabled() && !session.localFallback) {
    if (!session.sessionToken) return false;
    if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) return false;
  }
  return true;
}

function showError(message) {
  const errorEl = document.getElementById("loginError");
  errorEl.textContent = message;
  errorEl.style.display = "block";
}

document.addEventListener("DOMContentLoaded", init);
