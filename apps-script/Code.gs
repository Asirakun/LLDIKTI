/**
 * TEMAN SRIKANDI - Google Apps Script backend.
 *
 * Handles authentication, authorization, Spreadsheet access, workflow,
 * application configuration, and synchronization with the SRIKANDI API.
 */
const SIMAS_CONFIG = {
  spreadsheetId: '1xgQksysRivJGktnttXTyXoZ8IJiEwLmvWTkNRO1Zvx0',
  sheets: {
    suratMasuk: ['DISPOSISI MASUK', 'Surat Masuk', 'Disposisi Masuk', 'Disposisi', 'Sheet1'],
    logKoordinasi: ['LOG STAFF (OUT)', 'Log Koordinasi', 'LOG KOORDINASI', 'Log Staff (Out)', 'Log Staff Out'],
    koordinasiMasuk: [
      'KOORDINASI MASUK',
      'Koordinasi Masuk',
      'Koordinasi Lintas Kerja',
      'KOORDINASI LINTAS KERJA',
      'Koordinasi Lintas Bagian',
      'KOORDINASI LINTAS BAGIAN',
      'Koordinasi'
    ],
    staff: ['Staff', 'STAFF', 'Pegawai', 'Daftar Staff']
  },
  workflowSheet: '_simas_workflow',
  appConfigSheet: '_teman_srikandi_config',
  auth: {
    sessionHours: 8,
    sessionPrefix: 'simas_session_',
    admin: { id: 'admin', nama: 'Administrator', password: 'admin123' }
  },
  srikandi: {
    configSheet: '_simas_srikandi_config',
    syncLogSheet: '_simas_srikandi_sync_log',
    cooldownMinutes: 60,
    mappings: [
      {
        key: 'disposisi',
        label: 'Disposisi Masuk',
        sheetName: 'DISPOSISI MASUK',
        urlKey: 'disposisi_url',
        methodKey: 'disposisi_method',
        payloadKey: 'disposisi_payload',
        contentTypeKey: 'disposisi_content_type',
        defaultMethod: 'POST',
        defaultPayload: 'cursor=null&rows=2000&sortField=&sortOrder=null&search=&tindak_lanjut_jenis=DISPOSISI&disposisi_jenis=MASUK&filters%5Btanggal_disposisi%5D%5Bvalue%5D=&filters%5Btanggal_naskah%5D%5Bvalue%5D=&filters%5Buraian%5D%5Bvalue%5D=&filters%5Binstruksi%5D%5Bvalue%5D=&filters%5Bcatatan%5D%5Bvalue%5D=&filters%5Bstatus_baca%5D%5Bvalue%5D=&filters%5Bstatus_tindak_lanjut%5D%5Bvalue%5D=&filters%5Bstatus_berkas%5D%5Bvalue%5D=',
        defaultContentType: 'application/x-www-form-urlencoded',
        payloadProfile: 'disposisi_masuk'
      },
      {
        key: 'koordinasi',
        label: 'Koordinasi Masuk',
        sheetName: 'KOORDINASI MASUK',
        urlKey: 'koordinasi_url',
        methodKey: 'koordinasi_method',
        payloadKey: 'koordinasi_payload',
        contentTypeKey: 'koordinasi_content_type',
        defaultMethod: 'POST',
        defaultPayload: 'cursor=null&rows=500&sortField=&sortOrder=null&search=&tindak_lanjut_jenis=KOORDINASI&disposisi_jenis=MASUK',
        defaultContentType: 'application/x-www-form-urlencoded',
        payloadProfile: 'koordinasi_masuk'
      },
      {
        key: 'log_koordinasi',
        label: 'Log Staff Out',
        sheetName: 'LOG STAFF (OUT)',
        urlKey: 'log_koordinasi_url',
        methodKey: 'log_koordinasi_method',
        payloadKey: 'log_koordinasi_payload',
        contentTypeKey: 'log_koordinasi_content_type',
        jenisKey: 'log_koordinasi_jenis',
        defaultMethod: 'POST',
        defaultPayload: 'draw=1&start=0&length=500&search[value]=&search[regex]=false',
        defaultContentType: 'application/x-www-form-urlencoded',
        payloadProfile: 'log_staff_out'
      }
    ]
  }
};

// Apps Script initializes globals per execution; reuse one Spreadsheet handle.
let simasSpreadsheetInstance_ = null;

function doGet(e) {
  e = e || { parameter: {} };
  const params = e.parameter || {};
  const callback = (params.callback || '').trim();
  const result = routeRequest(params.action || 'data', parsePayload_(params.payload));
  return output_(result, callback);
}

function routeRequest(action, payload) {
  try {
    payload = payload || {};

    if (action === 'loginOptions') return ok_(getLoginOptions_());
    if (action === 'login') return ok_(login_(payload));
    if (action === 'logout') return ok_(logout_(payload));

    const session = requireSession_(payload);

    if (action === 'data') return ok_(getData_(session));
    if (action === 'debug') return ok_(requireAdmin_(session) && getDebug_());
    if (action === 'debugToken') return ok_(requireAdmin_(session) && getTokenDebug_());
    if (action === 'setupSrikandi') return ok_(requireAdmin_(session) && setupSrikandi_());
    if (action === 'srikandiStatus') return ok_(requireAdmin_(session) && getSrikandiStatus_());
    if (action === 'saveSrikandiToken') return ok_(requireAdmin_(session) && saveSrikandiToken_(withActor_(payload, session)));
    if (action === 'syncSrikandi') return ok_(requireAdmin_(session) && syncSrikandi_(withActor_(payload, session)));
    if (action === 'addProcessStatus') return ok_(requireAdmin_(session) && addProcessStatus_(withActor_(payload, session)));
    if (action === 'removeProcessStatus') return ok_(requireAdmin_(session) && removeProcessStatus_(withActor_(payload, session)));
    if (action === 'resetWorkflow') return ok_(requireAdmin_(session) && resetWorkflow_(withActor_(payload, session)));
    if (action === 'assign') return ok_(requireAdmin_(session) && appendWorkflow_('assign', withActor_(payload, session)));
    if (action === 'status') return ok_(appendWorkflow_('status', withActor_(payload, session)));
    if (action === 'catatan') return ok_(appendWorkflow_('catatan', withActor_(payload, session)));
    if (action === 'return') return ok_(appendWorkflow_('return', withActor_(payload, session)));
    return error_('Action tidak dikenali.');
  } catch (err) {
    return error_(err && err.message ? err.message : String(err), err && err.status);
  }
}

function getLoginOptions_() {
  const staffSheet = getSheetPayload_(SIMAS_CONFIG.sheets.staff);
  const logKoordinasiSheet = getSheetPayload_(SIMAS_CONFIG.sheets.logKoordinasi);
  const staff = mergeStaffFromLogRows_(parseStaff_(staffSheet.rows), logKoordinasiSheet.rows);
  return {
    staff: sanitizeStaff_(staff),
    meta: {
      source: 'Google Apps Script',
      loadedAt: new Date().toISOString()
    }
  };
}

function login_(payload) {
  payload = payload || {};
  const role = String(payload.role || '').trim().toLowerCase();
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  const staffId = String(payload.staffId || '').trim();

  if (!password) throw statusError_('Password wajib diisi.', 401);

  let user = null;
  if (role === 'admin') {
    const admin = SIMAS_CONFIG.auth.admin;
    if (username === admin.id && password === admin.password) {
      user = { role: 'admin', id: admin.id, nama: admin.nama, jabatan: 'Administrator' };
    }
  } else if (role === 'staff') {
    const staffSheet = getSheetPayload_(SIMAS_CONFIG.sheets.staff);
    const logKoordinasiSheet = getSheetPayload_(SIMAS_CONFIG.sheets.logKoordinasi);
    const staff = mergeStaffFromLogRows_(parseStaff_(staffSheet.rows), logKoordinasiSheet.rows)
      .find(function(item) {
        return item.id === staffId;
      });
    if (staff && password === staff.password) {
      user = { role: 'staff', id: staff.id, nama: staff.nama, jabatan: staff.jabatan };
    }
  }

  if (!user) throw statusError_('Username atau password salah.', 401);
  return createSession_(user);
}

function logout_(payload) {
  payload = payload || {};
  const token = String(payload.sessionToken || '').trim();
  if (token) {
    PropertiesService.getScriptProperties().deleteProperty(SIMAS_CONFIG.auth.sessionPrefix + token);
  }
  return { loggedOut: true };
}

function createSession_(user) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  const now = Date.now();
  const expiresAt = new Date(now + SIMAS_CONFIG.auth.sessionHours * 60 * 60 * 1000).toISOString();
  const session = {
    role: user.role,
    id: user.id,
    nama: user.nama,
    jabatan: user.jabatan || '',
    sessionToken: token,
    loginTime: new Date(now).toISOString(),
    expiresAt: expiresAt
  };
  PropertiesService.getScriptProperties().setProperty(
    SIMAS_CONFIG.auth.sessionPrefix + token,
    JSON.stringify(session)
  );
  return session;
}

function requireSession_(payload) {
  const token = String((payload || {}).sessionToken || '').trim();
  if (!token) throw statusError_('Sesi login tidak ditemukan. Silakan masuk ulang.', 401);

  const store = PropertiesService.getScriptProperties();
  const raw = store.getProperty(SIMAS_CONFIG.auth.sessionPrefix + token);
  if (!raw) throw statusError_('Sesi login tidak valid. Silakan masuk ulang.', 401);

  let session = null;
  try {
    session = JSON.parse(raw);
  } catch (err) {
    store.deleteProperty(SIMAS_CONFIG.auth.sessionPrefix + token);
    throw statusError_('Sesi login rusak. Silakan masuk ulang.', 401);
  }

  if (!session.expiresAt || new Date(session.expiresAt).getTime() <= Date.now()) {
    store.deleteProperty(SIMAS_CONFIG.auth.sessionPrefix + token);
    throw statusError_('Sesi login sudah berakhir. Silakan masuk ulang.', 401);
  }

  return session;
}

function requireAdmin_(session) {
  if (!session || session.role !== 'admin') {
    throw statusError_('Akses administrator diperlukan.', 403);
  }
  return true;
}

function withActor_(payload, session) {
  const next = payload || {};
  next.actor = session && session.nama ? session.nama : next.actor || 'Sistem';
  next.actorId = session && session.id ? session.id : '';
  next.actorRole = session && session.role ? session.role : '';
  return next;
}

function authorizeExternalRequest() {
  const response = UrlFetchApp.fetch('https://www.googleapis.com/discovery/v1/apis', {
    muteHttpExceptions: true
  });
  Logger.log('Authorization check HTTP ' + response.getResponseCode());
}

function authorizeExternalRequest_() {
  authorizeExternalRequest();
}

/** Run from the Apps Script editor. No token or Spreadsheet access is needed. */
function cekAksesSrikandi() {
  const targets = [
    { key: 'google', url: 'https://www.googleapis.com/discovery/v1/apis' },
    { key: 'disposisi', url: 'https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/disposisi/list' },
    { key: 'log_koordinasi', url: 'https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/log-disposisi' }
  ];
  const results = targets.map(function(target) {
    try {
      const response = UrlFetchApp.fetch(target.url, {
        method: 'get',
        muteHttpExceptions: true,
        followRedirects: false,
        headers: { Accept: 'application/json' }
      });
      const code = response.getResponseCode();
      return {
        key: target.key,
        url: target.url,
        httpCode: code,
        receivedHttpResponse: true,
        message: code === 401 && target.key !== 'google'
          ? 'Koneksi tersedia. HTTP 401 wajar karena tes tidak mengirim token.'
          : 'Respons HTTP diterima. Status ini belum membuktikan token atau payload sync valid.'
      };
    } catch (err) {
      const failure = srikandiRequestError_(err, 'get', target.url);
      return {
        key: target.key,
        url: target.url,
        httpCode: '',
        receivedHttpResponse: false,
        errorType: failure.errorType,
        message: failure.message
      };
    }
  });

  const report = { checkedAt: new Date().toISOString(), results: results };
  Logger.log(JSON.stringify(report, null, 2));
  return report;
}

function setupSrikandiManual() {
  return setupSrikandi_();
}

function getDebug_() {
  const spreadsheet = getSpreadsheet_();
  const suratMasukSheet = getSheetPayload_(SIMAS_CONFIG.sheets.suratMasuk);
  const logKoordinasiSheet = getSheetPayload_(SIMAS_CONFIG.sheets.logKoordinasi);
  const koordinasiMasukSheet = getSheetPayload_(SIMAS_CONFIG.sheets.koordinasiMasuk);
  const staffSheet = getSheetPayload_(SIMAS_CONFIG.sheets.staff);

  return {
    spreadsheetId: SIMAS_CONFIG.spreadsheetId,
    availableSheets: spreadsheet.getSheets().map(function(sheet) {
      return sheet.getName();
    }),
    allSheets: spreadsheet.getSheets().map(function(sheet) {
      return debugSheet_(sheetToPayload_(sheet));
    }),
    selectedSheets: {
      suratMasuk: debugSheet_(suratMasukSheet),
      logKoordinasi: debugSheet_(logKoordinasiSheet),
      koordinasiMasuk: debugSheet_(koordinasiMasukSheet),
      staff: debugSheet_(staffSheet)
    },
    workflowSheet: SIMAS_CONFIG.workflowSheet,
    srikandi: getSrikandiStatus_(),
    checkedAt: new Date().toISOString()
  };
}

function getTokenDebug_() {
  const config = readSrikandiConfig_();
  const raw = String(config.access_token || '').trim();
  const normalized = normalizeSrikandiToken_(raw);
  const bearerHeader = buildSrikandiAuthHeader_(normalized);
  const jwt = bearerHeader.replace(/^Bearer\s+/i, '');
  const payload = decodeJwtPayload_(jwt);

  return {
    tokenConfigured: Boolean(raw),
    rawStartsWithAuthorization: /^authorization\s*:/i.test(raw),
    rawStartsWithBearerWithSpace: /^bearer\s+/i.test(raw),
    rawStartsWithBearerWithoutSpace: /^bearereyJ/i.test(raw),
    normalizedStartsWithBearer: /^bearer\s+/i.test(normalized),
    jwtLooksValid: jwt.split('.').length === 3,
    jwtPayloadReadable: Boolean(payload),
    subject: payload ? payload.sub || '' : '',
    issuer: payload ? payload.iss || '' : '',
    notBefore: payload && payload.nbf ? new Date(Number(payload.nbf) * 1000).toISOString() : '',
    expiresAt: payload && payload.exp ? new Date(Number(payload.exp) * 1000).toISOString() : '',
    now: new Date().toISOString(),
    expired: payload && payload.exp ? Date.now() >= Number(payload.exp) * 1000 : null,
    notYetValid: payload && payload.nbf ? Date.now() < Number(payload.nbf) * 1000 : null
  };
}

function saveSrikandiToken_(payload) {
  payload = payload || {};
  setupSrikandi_();

  const rawToken = String(payload.token || '').trim();
  if (!rawToken) throw new Error('Token SRIKANDI belum diisi.');

  const normalized = normalizeSrikandiToken_(rawToken);
  const bearerHeader = buildSrikandiAuthHeader_(normalized);
  const jwt = bearerHeader.replace(/^Bearer\s+/i, '');
  const tokenPayload = decodeJwtPayload_(jwt);
  if (!tokenPayload) {
    throw new Error('Token tidak terbaca sebagai JWT. Pastikan token yang ditempel lengkap.');
  }

  const now = new Date();
  const expiresAt = tokenPayload.exp ? new Date(Number(tokenPayload.exp) * 1000).toISOString() : '';
  const notBefore = tokenPayload.nbf ? new Date(Number(tokenPayload.nbf) * 1000).toISOString() : '';
  const expired = tokenPayload.exp ? now.getTime() >= Number(tokenPayload.exp) * 1000 : false;
  const notYetValid = tokenPayload.nbf ? now.getTime() < Number(tokenPayload.nbf) * 1000 : false;

  writeSrikandiConfigValue_('access_token', bearerHeader);
  writeSrikandiConfigValue_('token_updated_at', now.toISOString());
  writeSrikandiConfigValue_('token_updated_by', String(payload.actor || '').trim() || 'Dashboard');
  writeSrikandiConfigValue_('token_expires_at', expiresAt);
  writeSrikandiConfigValue_('token_subject', tokenPayload.sub || tokenPayload.id || '');
  writeSrikandiConfigValue_('last_attempt_at', '');

  return {
    tokenConfigured: true,
    subject: tokenPayload.sub || tokenPayload.id || '',
    issuer: tokenPayload.iss || '',
    notBefore,
    expiresAt,
    expired,
    notYetValid,
    savedAt: now.toISOString(),
    message: expired
      ? 'Token tersimpan, tetapi token sudah kadaluarsa.'
      : 'Token SRIKANDI berhasil disimpan.'
  };
}

function setupSrikandi_() {
  ensureSrikandiConfigSheet_();
  ensureSrikandiSyncLogSheet_();
  SIMAS_CONFIG.srikandi.mappings.forEach(function(mapping) {
    ensureSheet_(mapping.sheetName);
  });

  return {
    ready: true,
    configSheet: SIMAS_CONFIG.srikandi.configSheet,
    syncLogSheet: SIMAS_CONFIG.srikandi.syncLogSheet,
    targetSheets: SIMAS_CONFIG.srikandi.mappings.map(function(mapping) {
      return mapping.sheetName;
    }),
    message: 'Konfigurasi SRIKANDI sudah disiapkan. Isi token dan 3 endpoint di sheet konfigurasi.'
  };
}

function getSrikandiStatus_() {
  const config = readSrikandiConfig_();
  const cooldown = getCooldownMinutes_(config);
  const lastAttemptAt = config.last_attempt_at || '';
  const nextSyncAt = getNextSyncAt_(lastAttemptAt, cooldown);

  return {
    configSheet: SIMAS_CONFIG.srikandi.configSheet,
    syncLogSheet: SIMAS_CONFIG.srikandi.syncLogSheet,
    tokenConfigured: Boolean(config.access_token),
    cooldownMinutes: cooldown,
    lastAttemptAt,
    lastSuccessAt: config.last_success_at || '',
    nextSyncAt,
    endpointStatus: SIMAS_CONFIG.srikandi.mappings.map(function(mapping) {
      return {
        key: mapping.key,
        label: mapping.label,
        sheetName: mapping.sheetName,
        urlConfigured: Boolean(config[mapping.urlKey]),
        method: (config[mapping.methodKey] || 'GET').toUpperCase()
      };
    })
  };
}

function syncSrikandi_(payload) {
  payload = payload || {};
  setupSrikandi_();

  const config = readSrikandiConfig_();
  let token = normalizeSrikandiToken_(config.access_token);
  if (!token) throw new Error('Token SRIKANDI belum diisi di sheet ' + SIMAS_CONFIG.srikandi.configSheet + '.');
  const tokenAgent = refreshSrikandiTokenIfConfigured_(config, token);
  token = tokenAgent.token || token;

  const cooldown = getCooldownMinutes_(config);
  const lastAttemptAt = config.last_attempt_at || '';
  const nextSyncAt = getNextSyncAt_(lastAttemptAt, cooldown);
  const now = new Date();

  if (!payload.force && nextSyncAt && now.getTime() < new Date(nextSyncAt).getTime()) {
    return {
      skipped: true,
      status: 'cooldown',
      message: 'Sinkronisasi belum dijalankan karena belum lewat ' + cooldown + ' menit.',
      lastAttemptAt,
      nextSyncAt
    };
  }

  const startedAt = now.toISOString();
  writeSrikandiConfigValue_('last_attempt_at', startedAt);

  const summaries = [];
  let totalRows = 0;
  let successCount = 0;

  SIMAS_CONFIG.srikandi.mappings.forEach(function(mapping) {
    try {
      const result = syncSrikandiMapping_(mapping, config, token, startedAt);
      summaries.push(result);
      totalRows += result.rowCount || 0;
      if (result.status === 'success') successCount++;
    } catch (err) {
      summaries.push({
        key: mapping.key,
        label: mapping.label,
        sheetName: mapping.sheetName,
        status: 'error',
        errorType: err && err.errorType ? err.errorType : '',
        httpCode: err && err.httpCode ? err.httpCode : '',
        methodUsed: err && err.method ? String(err.method).toUpperCase() : '',
        rowCount: 0,
        message: err && err.message ? err.message : String(err)
      });
    }
  });

  const finishedAt = new Date().toISOString();
  if (successCount > 0) writeSrikandiConfigValue_('last_success_at', finishedAt);
  appendSrikandiSyncLog_(startedAt, finishedAt, summaries);
  const errorCount = summaries.filter(function(item) {
    return item.status === 'error';
  }).length;
  const emptyCount = summaries.filter(function(item) {
    return item.status === 'empty';
  }).length;
  const skippedCount = summaries.filter(function(item) {
    return item.status === 'skipped';
  }).length;

  return {
    skipped: false,
    status: getSyncStatus_(successCount, errorCount, emptyCount, skippedCount),
    tokenAgent: publicSrikandiTokenAgent_(tokenAgent),
    startedAt,
    finishedAt,
    totalRows,
    successCount,
    errorCount,
    emptyCount,
    skippedCount,
    nextSyncAt: getNextSyncAt_(startedAt, cooldown),
    summaries
  };
}

function publicSrikandiTokenAgent_(tokenAgent) {
  const result = Object.assign({}, tokenAgent);
  delete result.token;
  return result;
}

function refreshSrikandiTokenIfConfigured_(config, currentToken) {
  const refreshUrl = String(config.token_refresh_url || '').trim();
  if (!refreshUrl) {
    return {
      status: 'manual',
      refreshed: false,
      token: currentToken,
      message: 'Endpoint refresh token resmi belum diisi.'
    };
  }

  const payload = getSrikandiTokenPayload_(currentToken);
  const expiresAt = payload && payload.exp ? new Date(Number(payload.exp) * 1000) : null;
  const stillValid = expiresAt && expiresAt.getTime() - Date.now() > 5 * 60 * 1000;
  if (stillValid) {
    return {
      status: 'valid',
      refreshed: false,
      token: currentToken,
      expiresAt: expiresAt.toISOString(),
      message: 'Token masih valid.'
    };
  }

  try {
    const response = fetchSrikandi_(refreshUrl, {
      method: config.token_refresh_method || 'POST',
      payload: String(config.token_refresh_payload || ''),
      contentType: config.token_refresh_content_type || 'application/x-www-form-urlencoded'
    }, currentToken);
    const nextToken = extractTokenFromResponse_(response.json);
    if (!nextToken) {
      return {
        status: 'not-found',
        refreshed: false,
        token: currentToken,
        httpCode: response.code,
        message: 'Response refresh token tidak berisi token baru.'
      };
    }

    const saved = saveSrikandiToken_({
      token: nextToken,
      actor: 'Token Agent'
    });
    return {
      status: 'refreshed',
      refreshed: true,
      token: normalizeSrikandiToken_(nextToken),
      httpCode: response.code,
      expiresAt: saved.expiresAt || '',
      message: 'Token diperbarui otomatis melalui endpoint refresh resmi.'
    };
  } catch (err) {
    return {
      status: 'error',
      refreshed: false,
      token: currentToken,
      message: err && err.message ? err.message : String(err)
    };
  }
}

function extractTokenFromResponse_(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const normalized = normalizeSrikandiToken_(value);
    const jwt = buildSrikandiAuthHeader_(normalized).replace(/^Bearer\s+/i, '');
    return jwt.split('.').length === 3 ? normalized : '';
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = extractTokenFromResponse_(value[i]);
      if (found) return found;
    }
    return '';
  }
  if (typeof value === 'object') {
    const preferred = ['access_token', 'token', 'bearer', 'authorization', 'jwt'];
    for (let i = 0; i < preferred.length; i++) {
      if (value[preferred[i]]) {
        const found = extractTokenFromResponse_(value[preferred[i]]);
        if (found) return found;
      }
    }
    const keys = Object.keys(value);
    for (let j = 0; j < keys.length; j++) {
      const nested = extractTokenFromResponse_(value[keys[j]]);
      if (nested) return nested;
    }
  }
  return '';
}

function syncSrikandiMapping_(mapping, config, token, syncedAt) {
  const url = String(config[mapping.urlKey] || '').trim();
  if (!url) {
    return {
      key: mapping.key,
      label: mapping.label,
      sheetName: mapping.sheetName,
      status: 'skipped',
      rowCount: 0,
      message: 'Endpoint belum diisi.'
    };
  }

  const tokenPayload = getSrikandiTokenPayload_(token);
  const payload = getSrikandiRequestPayload_(mapping, config, tokenPayload, 'full');
  const retryPayload = getSrikandiRequestPayload_(mapping, config, tokenPayload, 'compact');
  let responseBundle;
  try {
    responseBundle = fetchSrikandiMappingPages_(url, mapping, config, token, payload, retryPayload);
  } catch (err) {
    if (mapping.key === 'log_koordinasi' && isLogStaffJenisInvalid_(err)) {
      const fallbackResponse = retryLogStaffOutJenisCandidates_(url, mapping, config, token, tokenPayload);
      if (fallbackResponse) {
        responseBundle = buildSrikandiResponseBundle_([fallbackResponse]);
      } else {
        err.message = (err && err.message ? err.message : String(err)) +
          ' Jenis yang dipakai: ' + getLogStaffOutJenis_(config) +
          '. Kandidat otomatis belum cocok. Ambil nilai jenis asli dari Network tab SRIKANDI lalu isi ke log_koordinasi_jenis.';
        throw err;
      }
    } else {
      throw err;
    }
  }
  const records = responseBundle.records;
  const writeResult = writeRecordsToSheet_(mapping.sheetName, records, syncedAt, mapping.key);
  const rowCount = writeResult.total || 0;
  const isEmpty = rowCount === 0;

  return {
    key: mapping.key,
    label: mapping.label,
    sheetName: mapping.sheetName,
    status: isEmpty ? 'empty' : 'success',
    httpCode: responseBundle.httpCode,
    methodUsed: responseBundle.methodUsed,
    rowCount,
    remoteTotal: responseBundle.remoteTotal || 0,
    pageCount: responseBundle.pageCount || 1,
    insertedCount: writeResult.inserted || 0,
    updatedCount: writeResult.updated || 0,
    unchangedCount: writeResult.unchanged || 0,
    responseKeys: responseBundle.responseKeys,
    message: isEmpty
      ? 'API merespons, tetapi data array kosong atau format response belum dikenali.'
      : responseBundle.retryNote || ('Data berhasil disinkronkan. Baru: ' + (writeResult.inserted || 0) + ', update: ' + (writeResult.updated || 0) + ', tetap: ' + (writeResult.unchanged || 0) + '. Halaman API: ' + (responseBundle.pageCount || 1) + '.')
  };
}

function fetchSrikandiMappingPages_(url, mapping, config, token, payload, retryPayload) {
  const baseRequest = {
      method: config[mapping.methodKey] || mapping.defaultMethod || 'POST',
      payload,
      retryPayload,
      contentType: config[mapping.contentTypeKey] || mapping.defaultContentType || 'application/x-www-form-urlencoded'
  };

  const firstResponse = fetchSrikandiWithRetry_(url, baseRequest, token);
  const firstMeta = extractSrikandiRecordsWithMeta_(firstResponse.json);
  const pageSize = getSrikandiPageSizeFromPayload_(payload, mapping);
  const remoteTotal = firstMeta.remoteTotal || 0;
  const shouldPage = mapping.payloadProfile === 'naskah' && pageSize > 0 && remoteTotal > firstMeta.records.length;
  if (!shouldPage) return buildSrikandiResponseBundle_([firstResponse]);

  const responses = [firstResponse];
  const maxPages = Math.min(8, Math.ceil(remoteTotal / pageSize));

  for (let pageIndex = 1; pageIndex < maxPages; pageIndex++) {
    const start = pageIndex * pageSize;
    const pagePayload = upsertPayloadParam_(payload, 'start', String(start));
    const pageRetryPayload = upsertPayloadParam_(retryPayload || payload, 'start', String(start));
    const pageResponse = fetchSrikandiWithRetry_(url, {
      method: baseRequest.method,
      payload: pagePayload,
      retryPayload: pageRetryPayload,
      contentType: baseRequest.contentType
    }, token);
    responses.push(pageResponse);

    const pageMeta = extractSrikandiRecordsWithMeta_(pageResponse.json);
    if (!pageMeta.records.length || pageMeta.records.length < pageSize) break;
  }

  return buildSrikandiResponseBundle_(responses);
}

function buildSrikandiResponseBundle_(responses) {
  const allRecords = [];
  let remoteTotal = 0;
  let responseKeys = [];
  let retryNote = '';

  (responses || []).forEach(function(response) {
    const extracted = extractSrikandiRecordsWithMeta_(response.json);
    allRecords.push.apply(allRecords, extracted.records || []);
    if (extracted.remoteTotal > remoteTotal) remoteTotal = extracted.remoteTotal;
    if (!responseKeys.length) responseKeys = extracted.responseKeys || [];
    if (!retryNote && response.retryNote) retryNote = response.retryNote;
  });

  return {
    records: allRecords,
    remoteTotal,
    responseKeys,
    retryNote,
    pageCount: (responses || []).length,
    httpCode: responses && responses[0] ? responses[0].code : '',
    methodUsed: responses && responses[0] && responses[0].method ? String(responses[0].method).toUpperCase() : ''
  };
}

function getSrikandiPageSizeFromPayload_(payload, mapping) {
  const key = mapping && mapping.payloadProfile === 'naskah' ? 'length' : 'rows';
  const value = getPayloadParamValue_(payload, key);
  const size = Number(value || 0);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

function getSrikandiRequestPayload_(mapping, config, tokenPayload, mode) {
  const configuredPayload = String(config[mapping.payloadKey] || '').trim();
  if (configuredPayload && !shouldUseGeneratedPayload_(mapping, configuredPayload)) {
    return normalizeSrikandiPayloadLimit_(mapping, configuredPayload);
  }

  return buildDefaultSrikandiPayload_(mapping, tokenPayload, mode, config);
}

function normalizeSrikandiPayloadLimit_(mapping, payload) {
  let next = String(payload || '').trim();
  if (!next) return next;

  const profile = mapping && mapping.payloadProfile || 'naskah';
  if (profile === 'log_staff_out') {
    next = upsertPayloadParam_(next, 'rows', '2000');
    next = upsertPayloadParam_(next, 'cursor', 'null');
  } else if (profile === 'koordinasi_masuk') {
    next = upsertPayloadParam_(next, 'rows', '500');
    next = upsertPayloadParam_(next, 'cursor', 'null');
  } else if (profile === 'disposisi_masuk') {
    next = next.replace(/(^|&)rows(\d+)/i, '$1rows=$2');
    next = upsertPayloadParam_(next, 'rows', '2000');
    next = upsertPayloadParam_(next, 'cursor', 'null');
  } else {
    next = upsertPayloadParam_(next, 'length', '2000');
    next = upsertPayloadParam_(next, 'start', '0');
  }

  return next;
}

function upsertPayloadParam_(payload, key, value) {
  const parts = String(payload || '').replace(/^\?/, '').split('&').filter(Boolean);
  const targetKey = normalizeQueryKey_(key);
  let found = false;
  const next = parts.map(function(part) {
    const currentKey = queryParamKey_(part);
    if (currentKey !== targetKey) return part;
    found = true;
    return encodeURIComponent(key) + '=' + encodeURIComponent(value);
  });

  if (!found) next.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
  return next.join('&');
}

function shouldUseGeneratedPayload_(mapping, payload) {
  if (mapping && mapping.defaultPayload && String(payload).trim() === mapping.defaultPayload.trim()) return true;
  if (isLegacyDefaultSrikandiPayload_(payload)) return true;
  if (mapping && mapping.payloadProfile === 'koordinasi_masuk') {
    const normalized = String(payload || '').replace(/\s+/g, '').toLowerCase();
    return normalized.indexOf('tindak_lanjut_jenis=koordinasi') === -1 ||
      normalized.indexOf('disposisi_jenis=masuk') === -1;
  }
  if (mapping && mapping.payloadProfile === 'disposisi_masuk') {
    const normalized = String(payload || '').replace(/\s+/g, '').toLowerCase();
    return isLegacyDefaultSrikandiPayload_(payload) ||
      normalized.indexOf('tindak_lanjut_jenis=disposisi') === -1 ||
      normalized.indexOf('disposisi_jenis=masuk') === -1 ||
      normalized.indexOf('rows=') === -1 ||
      normalized.indexOf('rows2000') !== -1;
  }
  return false;
}

function isLegacyDefaultSrikandiPayload_(payload) {
  const normalized = String(payload || '').replace(/\s+/g, '').toLowerCase();
  return normalized === 'draw=1&start=0&length=500&search[value]=&search[regex]=false' ||
    normalized === 'draw=1&start=0&length=2000&search[value]=&search[regex]=false';
}

function getSrikandiTokenPayload_(token) {
  const bearerHeader = buildSrikandiAuthHeader_(token);
  const jwt = bearerHeader.replace(/^Bearer\s+/i, '');
  return decodeJwtPayload_(jwt) || {};
}

function buildDefaultSrikandiPayload_(mapping, tokenPayload, mode, config) {
  const pairs = [];
  const profile = mapping.payloadProfile || 'naskah';
  const isCompact = mode === 'compact';
  const logStaffJenis = getLogStaffOutJenis_(config);
  const userId = tokenPayload.id || tokenPayload.sub || '';
  const organisationId = tokenPayload.organisasi_id || '';
  const publicOrganisationId = tokenPayload.public_organisasi_id || '';
  const roleId = tokenPayload.role_id || tokenPayload.role || '';
  const groupRole = tokenPayload.group_role || '';

  if (profile === 'log_staff_out') {
    addPayloadPair_(pairs, 'cursor', 'null');
    addPayloadPair_(pairs, 'rows', '2000');
    addPayloadPair_(pairs, 'sortField', '');
    addPayloadPair_(pairs, 'sortOrder', 'null');
    addPayloadPair_(pairs, 'role_id', roleId);
    addPayloadPair_(pairs, 'group_role', groupRole);
    addPayloadPair_(pairs, 'user_id', userId);
    addPayloadPair_(pairs, 'organisasi_id', organisationId);
    addPayloadPair_(pairs, 'public_organisasi_id', publicOrganisationId);
    addPayloadPair_(pairs, 'jenis', logStaffJenis);
    addPayloadPair_(pairs, 'filters[nomor][value]', '');
    addPayloadPair_(pairs, 'filters[hal][value]', '');
    addPayloadPair_(pairs, 'filters[kepada][value]', '');
    addPayloadPair_(pairs, 'filters[catatan][value]', '');
    return encodePayloadPairs_(pairs);
  }

  if (profile === 'koordinasi_masuk') {
    addPayloadPair_(pairs, 'cursor', 'null');
    addPayloadPair_(pairs, 'rows', '500');
    addPayloadPair_(pairs, 'sortField', '');
    addPayloadPair_(pairs, 'sortOrder', 'null');
    addPayloadPair_(pairs, 'search', '');
    addPayloadPair_(pairs, 'role_id', roleId);
    addPayloadPair_(pairs, 'group_role', groupRole);
    addPayloadPair_(pairs, 'user_id', userId);
    addPayloadPair_(pairs, 'organisasi_id', organisationId);
    addPayloadPair_(pairs, 'tindak_lanjut_jenis', 'KOORDINASI');
    addPayloadPair_(pairs, 'disposisi_jenis', 'MASUK');
    addPayloadPair_(pairs, 'filters[tanggal_disposisi][value]', '');
    addPayloadPair_(pairs, 'filters[tanggal_naskah][value]', '');
    addPayloadPair_(pairs, 'filters[uraian][value]', '');
    addPayloadPair_(pairs, 'filters[catatan][value]', '');
    addPayloadPair_(pairs, 'filters[status_baca][value]', '');
    addPayloadPair_(pairs, 'filters[status_tindak_lanjut][value]', '');
    addPayloadPair_(pairs, 'filters[status_berkas][value]', '');
    return encodePayloadPairs_(pairs);
  }

  if (profile === 'disposisi_masuk') {
    addPayloadPair_(pairs, 'cursor', 'null');
    addPayloadPair_(pairs, 'rows', '2000');
    addPayloadPair_(pairs, 'sortField', '');
    addPayloadPair_(pairs, 'sortOrder', 'null');
    addPayloadPair_(pairs, 'search', '');
    addPayloadPair_(pairs, 'role_id', roleId);
    addPayloadPair_(pairs, 'group_role', groupRole);
    addPayloadPair_(pairs, 'user_id', userId);
    addPayloadPair_(pairs, 'organisasi_id', organisationId);
    addPayloadPair_(pairs, 'public_organisasi_id', publicOrganisationId);
    addPayloadPair_(pairs, 'tindak_lanjut_jenis', 'DISPOSISI');
    addPayloadPair_(pairs, 'disposisi_jenis', 'MASUK');
    addPayloadPair_(pairs, 'filters[tanggal_disposisi][value]', '');
    addPayloadPair_(pairs, 'filters[tanggal_naskah][value]', '');
    addPayloadPair_(pairs, 'filters[uraian][value]', '');
    addPayloadPair_(pairs, 'filters[instruksi][value]', '');
    addPayloadPair_(pairs, 'filters[catatan][value]', '');
    addPayloadPair_(pairs, 'filters[status_baca][value]', '');
    addPayloadPair_(pairs, 'filters[status_tindak_lanjut][value]', '');
    addPayloadPair_(pairs, 'filters[status_berkas][value]', '');
    return encodePayloadPairs_(pairs);
  }

  addPayloadPair_(pairs, 'draw', '1');
  addPayloadPair_(pairs, 'start', '0');
  addPayloadPair_(pairs, 'length', '2000');
  addPayloadPair_(pairs, 'search[value]', '');
  addPayloadPair_(pairs, 'search[regex]', 'false');
  addPayloadPair_(pairs, 'order[0][column]', '0');
  addPayloadPair_(pairs, 'order[0][dir]', 'desc');

  addPayloadPair_(pairs, 'user_id', userId);
  addPayloadPair_(pairs, 'role_id', roleId);
  addPayloadPair_(pairs, 'group_role', groupRole);
  addPayloadPair_(pairs, 'organisasi_id', organisationId);
  addPayloadPair_(pairs, 'public_organisasi_id', publicOrganisationId);

  if (!isCompact) {
    addSrikandiColumnPayload_(pairs, profile);
  }
  addSrikandiFilterPayload_(pairs, profile, logStaffJenis);

  return encodePayloadPairs_(pairs);
}

function addSrikandiColumnPayload_(pairs, profile) {
  const columns = profile === 'log_staff_out'
    ? ['no', 'nomor_naskah', 'hal', 'kepada', 'jenis', 'tanggal_koordinasi', 'status', 'aksi']
    : ['no', 'nomor_naskah', 'tanggal_naskah', 'tanggal_disposisi', 'hal', 'dari', 'instruksi', 'status_baca', 'status_berkas', 'aksi'];

  columns.forEach(function(column, index) {
    addPayloadPair_(pairs, 'columns[' + index + '][data]', column);
    addPayloadPair_(pairs, 'columns[' + index + '][name]', '');
    addPayloadPair_(pairs, 'columns[' + index + '][searchable]', 'true');
    addPayloadPair_(pairs, 'columns[' + index + '][orderable]', index === 0 ? 'false' : 'true');
    addPayloadPair_(pairs, 'columns[' + index + '][search][value]', '');
    addPayloadPair_(pairs, 'columns[' + index + '][search][regex]', 'false');
  });
}

function addSrikandiFilterPayload_(pairs, profile, logStaffJenis) {
  const filterKeys = profile === 'log_staff_out'
    ? ['jenis', 'tanggal_koordinasi', 'tanggal_naskah', 'pegawai', 'status']
    : ['tanggal_naskah', 'tanggal_disposisi', 'tanggal_koordinasi', 'status_berkas', 'status_baca', 'instruksi', 'hal', 'dari'];

  filterKeys.forEach(function(key) {
    const value = profile === 'log_staff_out' && key === 'jenis' ? logStaffJenis : '';
    addPayloadPair_(pairs, 'filters[' + key + '][value]', value);
    addPayloadPair_(pairs, 'filters[' + key + '][operator]', '');
  });

  if (profile === 'log_staff_out') {
    addPayloadPair_(pairs, 'jenis', logStaffJenis);
  }
}

function getLogStaffOutJenis_(config) {
  const value = String(config && config.log_koordinasi_jenis || '').trim();
  return value || 'KOORDINASI';
}

function isLogStaffJenisInvalid_(err) {
  const text = [
    err && err.message,
    err && err.responseText
  ].filter(Boolean).join(' ').toLowerCase();

  return text.indexOf('jenis') !== -1 &&
    (text.indexOf('tidak valid') !== -1 || text.indexOf('invalid') !== -1);
}

function retryLogStaffOutJenisCandidates_(url, mapping, config, token, tokenPayload) {
  const currentJenis = getLogStaffOutJenis_(config);
  const candidates = getLogStaffOutJenisCandidates_(currentJenis);
  const contentType = config[mapping.contentTypeKey] || mapping.defaultContentType || 'application/x-www-form-urlencoded';

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const candidateConfig = Object.assign({}, config, {
      log_koordinasi_jenis: candidate
    });
    const candidatePayload = getSrikandiRequestPayload_(mapping, candidateConfig, tokenPayload, 'compact');

    try {
      const response = fetchSrikandi_(url, {
        method: 'GET',
        payload: candidatePayload,
        contentType
      }, token);
      response.retryNote = 'Log Staff Out berhasil setelah jenis diganti otomatis ke "' + candidate + '". Nilai ini sudah disimpan ke log_koordinasi_jenis.';
      writeSrikandiConfigValue_('log_koordinasi_jenis', candidate);
      return response;
    } catch (candidateErr) {
      if (!isLogStaffJenisInvalid_(candidateErr)) throw candidateErr;
    }
  }

  return null;
}

function getLogStaffOutJenisCandidates_(currentJenis) {
  const rawCandidates = [
    currentJenis,
    'KOORDINASI',
    'koordinasi',
    'KELUAR',
    'keluar',
    'LOG_KELUAR',
    'log_keluar',
    'NASKAH_KELUAR',
    'naskah_keluar',
    'SURAT_KELUAR',
    'surat_keluar',
    '2',
    '1'
  ];
  const seen = {};
  const current = String(currentJenis || '').trim().toLowerCase();

  return rawCandidates
    .map(function(value) {
      return String(value || '').trim();
    })
    .filter(function(value) {
      const key = value.toLowerCase();
      if (!value || key === current || seen[key]) return false;
      seen[key] = true;
      return true;
    });
}

function encodePayloadPairs_(pairs) {
  return pairs.map(function(pair) {
    return encodeURIComponent(pair.key) + '=' + encodeURIComponent(pair.value);
  }).join('&');
}

function addPayloadPair_(pairs, key, value) {
  pairs.push({
    key: key,
    value: value === undefined || value === null ? '' : String(value)
  });
}

function getSyncStatus_(successCount, errorCount, emptyCount, skippedCount) {
  if (successCount > 0 && errorCount === 0) return emptyCount || skippedCount ? 'partial' : 'success';
  if (successCount > 0) return 'partial';
  if (errorCount > 0) return 'error';
  if (emptyCount > 0) return 'empty';
  return 'skipped';
}

function fetchSrikandiWithRetry_(url, request, token) {
  const firstMethod = String(request.method || 'POST').toUpperCase();
  try {
    return fetchSrikandiWithConnectionRetry_(url, request, token);
  } catch (firstErr) {
    if (!isSrikandiMethodError_(firstErr)) throw firstErr;

    const retryMethod = firstMethod === 'GET' ? 'POST' : 'GET';
    const retryRequest = {
      method: retryMethod,
      payload: request.retryPayload || request.payload || '',
      contentType: request.contentType || 'application/x-www-form-urlencoded'
    };

    try {
      const retryResponse = fetchSrikandiWithConnectionRetry_(url, retryRequest, token);
      retryResponse.retryNote = [
        'Request pertama memakai ' + firstMethod + ' terkena 405, berhasil setelah dicoba ulang memakai ' + retryMethod + '.',
        retryResponse.retryNote || ''
      ].filter(Boolean).join(' ');
      return retryResponse;
    } catch (secondErr) {
      secondErr.message = 'Method ' + firstMethod + ' terkena 405 dan retry ' + retryMethod + ' juga gagal. ' + (secondErr.message || String(secondErr));
      throw secondErr;
    }
  }
}

// Only list requests use this retry; token refresh requests are not replayed.
function fetchSrikandiWithConnectionRetry_(url, request, token) {
  try {
    return fetchSrikandi_(url, request, token);
  } catch (err) {
    if (!err || err.errorType !== 'connection') throw err;
    Utilities.sleep(1000);
    const response = fetchSrikandi_(url, request, token);
    response.retryNote = 'Koneksi pertama gagal; request yang sama berhasil setelah satu kali percobaan ulang.';
    return response;
  }
}

function srikandiRequestError_(err, method, url) {
  const original = err && err.message ? err.message : String(err);
  const target = String(url || '').split(/[?#]/)[0];
  let errorType = 'request';
  let message = 'Apps Script gagal mengirim request ke ' + target + '. Periksa log eksekusi Apps Script.';

  if (/address unavailable|alamat tidak tersedia|dns|name resolution|host.*not found|could not resolve|timed?\s*out|connection|koneksi|ssl|tls|certificate|sertifikat|network|jaringan/i.test(original)) {
    errorType = 'connection';
    message = 'Koneksi Apps Script ke ' + target + ' gagal sebelum menerima respons HTTP. ' +
      'Jalankan cekAksesSrikandi dari editor Apps Script. Jika berulang, periksa DNS, TLS, atau pembatasan akses dari jaringan Google bersama pengelola API.';
  } else if (/permission|authorization|otorisasi|izin|script\.external_request/i.test(original)) {
    errorType = 'authorization';
    message = 'Apps Script belum memiliki izin request eksternal. Jalankan authorizeExternalRequest dari editor dan setujui izin script.external_request.';
  } else if (/invalid (argument|url)|url.*(invalid|tidak valid)|argumen.*tidak valid/i.test(original)) {
    errorType = 'url';
    message = 'URL atau parameter request Apps Script tidak valid untuk ' + target + '. Periksa URL endpoint dan konfigurasi request.';
  }

  return Object.assign(new Error(message), {
    errorType: errorType,
    httpCode: '',
    method: method
  });
}

function isSrikandiMethodError_(err) {
  const text = String((err && err.message) || '') + ' ' + String((err && err.responseText) || '');
  return err && (err.httpCode === 405 || /(^|[^0-9])405([^0-9]|$)|method not allowed|metode tidak diizinkan/i.test(text));
}

function fetchSrikandi_(url, request, token) {
  const method = String(request.method || 'GET').toLowerCase();
  const payload = String(request.payload || '').trim();
  let targetUrl = url;
  const authHeader = buildSrikandiAuthHeader_(token);
  const options = {
    method,
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      Accept: 'application/json',
      Authorization: authHeader
    }
  };

  if (method === 'get') {
    if (payload) targetUrl = appendQueryString_(targetUrl, payload);
  } else if (payload) {
    options.payload = payload;
    options.contentType = request.contentType ||
      (/^\s*[\[{]/.test(payload) ? 'application/json' : 'application/x-www-form-urlencoded');
  }

  let res;
  try {
    res = UrlFetchApp.fetch(targetUrl, options);
  } catch (err) {
    throw srikandiRequestError_(err, method, targetUrl);
  }
  const code = res.getResponseCode();
  const text = res.getContentText() || '';
  if (code < 200 || code >= 300) {
    throw Object.assign(new Error('HTTP ' + code + ': ' + text.slice(0, 300)), {
      httpCode: code,
      method,
      responseText: text
    });
  }

  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw Object.assign(new Error('Response SRIKANDI bukan JSON valid: ' + text.slice(0, 200)), { httpCode: code, method: method });
  }
  const apiError = detectSrikandiApiError_(json);
  if (apiError) throw Object.assign(new Error(apiError), { httpCode: code, method: method, errorType: 'api' });
  return { code, json, method };
}

function normalizeSrikandiToken_(value) {
  let token = String(value || '').trim();
  token = token.replace(/^["']|["']$/g, '').trim();
  token = token.replace(/^authorization\s*:\s*/i, '').trim();
  token = token.replace(/^bearer\s*:\s*/i, 'Bearer ').trim();
  token = token.replace(/^bearer\s+/i, 'Bearer ').trim();
  if (/^bearereyJ/i.test(token)) {
    token = token.replace(/^bearer/i, '').trim();
  }
  token = token.replace(/\s+/g, ' ');
  return token;
}

function buildSrikandiAuthHeader_(token) {
  token = normalizeSrikandiToken_(token);
  return token.toLowerCase().indexOf('bearer ') === 0 ? token : 'Bearer ' + token;
}

function decodeJwtPayload_(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    let payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (payload.length % 4) payload += '=';
    return JSON.parse(Utilities.newBlob(Utilities.base64Decode(payload)).getDataAsString());
  } catch (err) {
    return null;
  }
}

function detectSrikandiApiError_(json) {
  if (!json || typeof json !== 'object') return '';
  const fields = [
    json.message,
    json.error,
    json.statusText,
    json.status_message,
    json.meta && json.meta.message,
    json.response && json.response.message
  ].filter(Boolean).join(' ');
  const text = String(fields || '').toLowerCase();
  const authKeywords = [
    'unauthorized',
    'unauthenticated',
    'forbidden',
    'invalid token',
    'token expired',
    'expired token',
    'jwt expired',
    'token tidak valid',
    'token kadaluarsa',
    'sesi berakhir'
  ];
  const isExplicitFailure = json.status === false || json.success === false || json.ok === false ||
    Number(json.status) >= 400 || Number(json.success) >= 400 || Number(json.code) >= 400 || Boolean(json.error);
  const isAuthMessage = authKeywords.some(function(keyword) {
    return text.indexOf(keyword) !== -1;
  });
  if (isAuthMessage) return 'API SRIKANDI menolak token: ' + String(fields).slice(0, 240);
  if (isExplicitFailure || /jenis.*(tidak valid|invalid)/i.test(text)) {
    return 'API SRIKANDI gagal: ' + String(fields || 'Respons menyatakan request gagal.').slice(0, 240);
  }
  return '';
}

function extractSrikandiRecords_(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];

  const preferredKeys = ['data', 'rows', 'result', 'results', 'items', 'records', 'list', 'aaData'];
  for (let i = 0; i < preferredKeys.length; i++) {
    const key = preferredKeys[i];
    if (Array.isArray(value[key])) return value[key];
    if (value[key] && typeof value[key] === 'object') {
      const nested = extractSrikandiRecords_(value[key]);
      if (nested.length) return nested;
    }
  }

  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    if (['error', 'errors', 'meta', 'metadata', 'pagination', 'paging', 'links', 'filters', 'columns'].indexOf(keys[i]) !== -1) continue;
    const nestedValue = value[keys[i]];
    if (Array.isArray(nestedValue)) return nestedValue;
    if (nestedValue && typeof nestedValue === 'object') {
      const nested = extractSrikandiRecords_(nestedValue);
      if (nested.length) return nested;
    }
  }

  return [];
}

function extractSrikandiRecordsWithMeta_(value) {
  return {
    records: extractSrikandiRecords_(value),
    remoteTotal: extractSrikandiTotal_(value),
    responseKeys: value && typeof value === 'object' && !Array.isArray(value)
      ? Object.keys(value).slice(0, 20)
      : []
  };
}

function extractSrikandiTotal_(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;

  const directTotal = extractDirectSrikandiTotal_(value);
  if (directTotal) return directTotal;

  const containers = ['result', 'data', 'meta', 'metadata', 'pagination', 'paging', 'page'];
  for (let i = 0; i < containers.length; i++) {
    const nested = value[containers[i]];
    if (!nested || typeof nested !== 'object' || Array.isArray(nested)) continue;

    const nestedDirect = extractDirectSrikandiTotal_(nested);
    if (nestedDirect) return nestedDirect;

    for (let j = 0; j < containers.length; j++) {
      const child = nested[containers[j]];
      if (!child || typeof child !== 'object' || Array.isArray(child)) continue;
      const childDirect = extractDirectSrikandiTotal_(child);
      if (childDirect) return childDirect;
    }
  }

  return 0;
}

function extractDirectSrikandiTotal_(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;

  let preferredTotal = 0;
  let fallbackTotal = 0;
  const keys = Object.keys(value);

  keys.forEach(function(key) {
    const raw = value[key];
    if (!isSrikandiTotalKey_(key) || raw === null || typeof raw === 'object') return;

    const total = parseSrikandiCount_(raw);
    if (!Number.isFinite(total) || total <= 0) return;

    if (isPreferredSrikandiTotalKey_(key)) {
      if (total > preferredTotal) preferredTotal = total;
    } else if (total > fallbackTotal) {
      fallbackTotal = total;
    }
  });

  return preferredTotal || fallbackTotal;
}

function isSrikandiTotalKey_(key) {
  const normalized = String(key || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return [
    'recordstotal',
    'recordsfiltered',
    'itotalrecords',
    'itotaldisplayrecords',
    'total',
    'totaldata',
    'totalrows',
    'totalrecords',
    'totalcount',
    'totalitems',
    'totalall',
    'jumlah',
    'jumlahdata',
    'count'
  ].indexOf(normalized) !== -1;
}

function isPreferredSrikandiTotalKey_(key) {
  const normalized = String(key || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return [
    'recordstotal',
    'itotalrecords',
    'totaldata',
    'totalrecords',
    'totalrows',
    'jumlahdata'
  ].indexOf(normalized) !== -1;
}

function parseSrikandiCount_(value) {
  if (value === undefined || value === null || value === '') return 0;
  const raw = String(value).trim();
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const total = Number(digits);
  return Number.isFinite(total) ? total : 0;
}

function writeRecordsToSheet_(sheetName, records, syncedAt, sourceKey) {
  if (!records || !records.length) {
    return { total: 0, inserted: 0, updated: 0, unchanged: 0 };
  }

  const flattened = records.map(function(record) {
    return flattenRecord_(enrichSrikandiRecord_(record, sourceKey));
  });
  const sheet = ensureSheet_(sheetName);
  const existingRows = sheet.getDataRange().getDisplayValues();
  const existingHeaders = existingRows.length ? existingRows[0] : [];
  const existingData = existingRows.slice(1).map(function(row) {
    return rowToObject_(existingHeaders, row);
  });
  const existingById = {};
  existingData.forEach(function(record, index) {
    const id = record._record_id || getRecordIdentity_(record, index);
    if (id) existingById[id] = record;
  });

  const incoming = flattened.map(function(record, index) {
    const id = getRecordIdentity_(record, index);
    const hash = stableRecordHash_(record);
    return Object.assign({}, record, {
      _record_id: id,
      _record_hash: hash,
      _synced_at: syncedAt
    });
  });

  let inserted = 0;
  let updated = 0;
  let unchanged = 0;
  incoming.forEach(function(record) {
    const existing = existingById[record._record_id];
    if (!existing) {
      record._updated_at = syncedAt;
      existingById[record._record_id] = record;
      inserted++;
      return;
    }

    if (String(existing._record_hash || '') === String(record._record_hash || '')) {
      existing._synced_at = syncedAt;
      existingById[record._record_id] = existing;
      unchanged++;
      return;
    }

    record._updated_at = syncedAt;
    existingById[record._record_id] = Object.assign({}, existing, record);
    updated++;
  });

  const merged = Object.keys(existingById).map(function(id) {
    return existingById[id];
  });
  const keys = orderedKeys_(merged.filter(Boolean).map(function(record) {
    const clean = Object.assign({}, record);
    delete clean._record_id;
    delete clean._record_hash;
    delete clean._synced_at;
    delete clean._updated_at;
    return clean;
  }));
  const headers = ['No'].concat(keys).concat(['_record_id', '_record_hash', '_synced_at', '_updated_at']);
  const values = merged.map(function(record, index) {
    return [index + 1].concat(keys.map(function(key) {
      return formatSheetValue_(record[key]);
    })).concat([
      record._record_id || '',
      record._record_hash || '',
      record._synced_at || '',
      record._updated_at || ''
    ]);
  });

  ensureSheetCapacity_(sheet, values.length + 1, headers.length);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(2, 1, values.length, headers.length).setValues(values);
  // Clear only obsolete cells after the new values have been written.
  if (existingRows.length > values.length + 1) {
    sheet.getRange(values.length + 2, 1, existingRows.length - values.length - 1, Math.max(headers.length, existingHeaders.length)).clearContent();
  }
  if (existingHeaders.length > headers.length) {
    sheet.getRange(1, headers.length + 1, values.length + 1, existingHeaders.length - headers.length).clearContent();
  }
  return {
    total: incoming.length,
    sheetRows: values.length,
    inserted,
    updated,
    unchanged
  };
}

function rowToObject_(headers, row) {
  const output = {};
  (headers || []).forEach(function(header, index) {
    const key = String(header || '').trim();
    if (key) output[key] = row[index];
  });
  return output;
}

function getRecordIdentity_(record, index) {
  const candidates = [
    'id',
    'naskah_masuk_id',
    'id_naskah',
    'id_naskah_dinas',
    'id_disposisi',
    'tindak_lanjut_id',
    'nomor_naskah',
    'nomor_surat',
    'naskah_masuk.id',
    'naskah_masuk.nomor',
    'naskah_masuk.nomor_surat',
    'naskah_masuk.nomor_naskah',
    'histori_naskah.id',
    'histori_naskah.naskah_masuk.id',
    'histori_naskah.naskah_masuk.nomor',
    'histori_naskah.naskah_masuk.nomor_surat',
    'histori_naskah.naskah_masuk.nomor_naskah'
  ];

  for (let i = 0; i < candidates.length; i++) {
    const value = record[candidates[i]];
    if (value !== undefined && value !== null && String(value).trim()) {
      return normalizeLookup_(candidates[i] + '-' + value);
    }
  }

  const fallback = [
    record.hal || record.perihal || '',
    record.kepada || '',
    record.tanggal_naskah || record.tanggal_koordinasi || '',
    record.jenis || ''
  ].join('|');
  return normalizeLookup_(fallback || ('record-' + index));
}

function stableRecordHash_(record) {
  const keys = Object.keys(record || {}).sort();
  const normalized = {};
  keys.forEach(function(key) {
    normalized[key] = record[key] === undefined || record[key] === null ? '' : String(record[key]);
  });
  const raw = JSON.stringify(normalized);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return bytes.map(function(byte) {
    const value = byte < 0 ? byte + 256 : byte;
    return ('0' + value.toString(16)).slice(-2);
  }).join('');
}

function enrichSrikandiRecord_(record, sourceKey) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return record;

  const next = Object.assign({}, record);
  const tindakLanjut = record.tindak_lanjut || {};
  const naskah = record.naskah_masuk || tindakLanjut.naskah_masuk || record.naskah || {};
  const histori = record.histori_naskah || {};
  const disposisi = Array.isArray(record.disposisi)
    ? record.disposisi
    : Array.isArray(tindakLanjut.disposisi)
      ? tindakLanjut.disposisi
      : [];
  const tujuan = disposisi.map(function(item) {
    return item && typeof item === 'object' ? item : {};
  });

  const tujuanNama = tujuan.map(function(item) {
    return item.user_nama || '';
  }).filter(Boolean);
  const tujuanJabatan = tujuan.map(function(item) {
    return item.jabatan_nama || '';
  }).filter(Boolean);
  const tujuanStatus = tujuan.map(function(item) {
    return item.status || '';
  }).filter(Boolean);
  const tujuanBaca = tujuan.map(function(item) {
    if (item.is_read === true) return 'Sudah dibaca';
    if (item.is_read === false) return 'Belum dibaca';
    if (item.read_at || item.seen_at || item.tanggal_dilihat) return 'Sudah dibaca';
    return '';
  }).filter(Boolean);

  next.koordinator_nama = record.user_nama || histori.pengirim || '';
  next.koordinator_jabatan = record.jabatan_nama || histori.asal || '';
  next.kepada_nama = tujuanNama.join(', ');
  next.kepada_jabatan = tujuanJabatan.join(', ');
  next.kepada_status = tujuanStatus.join(', ');
  next.kepada_status_baca = tujuanBaca.join(', ');
  next.status_baca = record.status_baca || tindakLanjut.status_baca || naskah.status_baca || next.kepada_status_baca || '';
  next.is_read = record.is_read !== undefined && record.is_read !== null
    ? record.is_read
    : tindakLanjut.is_read !== undefined && tindakLanjut.is_read !== null
      ? tindakLanjut.is_read
      : naskah.is_read !== undefined && naskah.is_read !== null
        ? naskah.is_read
        : '';
  next.tanggal_dilihat = record.tanggal_dilihat || record.read_at || record.seen_at || tindakLanjut.tanggal_dilihat || tindakLanjut.read_at || naskah.tanggal_dilihat || naskah.read_at || '';
  next.kepada = tujuan.map(function(item) {
    return [
      item.user_nama || '',
      item.jabatan_nama || '',
      item.status || ''
    ].filter(Boolean).join(' - ');
  }).filter(Boolean).join('\n');

  next.naskah_masuk_id = record.naskah_masuk_id || tindakLanjut.naskah_masuk_id || naskah.id || record.id_naskah || '';
  next.id_naskah = record.id_naskah || naskah.id || '';
  const nomorSurat = naskah.nomor_surat || naskah.nomor || naskah.nomor_naskah || record.nomor_surat || record.nomor_naskah || tindakLanjut.nomor_surat || tindakLanjut.nomor_naskah || '';
  next.nomor_naskah = nomorSurat;
  next.nomor_surat = nomorSurat;
  next.perihal = naskah.hal || naskah.perihal || naskah.ringkasan || record.hal || record.perihal || tindakLanjut.hal || tindakLanjut.perihal || '';
  next.hal = next.perihal;
  next.nama_pengirim = naskah.nama_pengirim || record.nama_pengirim || tindakLanjut.nama_pengirim || '';
  next.instansi_pengirim = naskah.instansi_pengirim || record.instansi_pengirim || tindakLanjut.instansi_pengirim || '';
  next.jabatan_pengirim = naskah.jabatan_pengirim || record.jabatan_pengirim || tindakLanjut.jabatan_pengirim || '';
  next.tanggal_naskah = naskah.tanggal || naskah.tanggal_naskah || record.tanggal_naskah || tindakLanjut.tanggal_naskah || '';
  next.tanggal_diterima = naskah.received_at || naskah.tanggal_diterima || record.tanggal_diterima || '';
  const tanggalDisposisi = record.tanggal_disposisi || tindakLanjut.created_at || record.created_at || '';
  const tanggalKoordinasi = histori.tanggal || record.tanggal_koordinasi || record.created_at || tindakLanjut.created_at || '';
  const waktuDisposisi = new Date(tanggalDisposisi).getTime();
  const waktuKoordinasi = new Date(tanggalKoordinasi).getTime();
  const tanggalLogTertukar = sourceKey === 'log_koordinasi' &&
    !isNaN(waktuDisposisi) && !isNaN(waktuKoordinasi) &&
    waktuKoordinasi < waktuDisposisi;

  next.tanggal_disposisi = tanggalLogTertukar ? tanggalKoordinasi : tanggalDisposisi;
  next.tanggal_koordinasi = tanggalLogTertukar ? tanggalDisposisi : tanggalKoordinasi;
  next.catatan_koordinasi = record.catatan || record.catatan_koordinasi || histori.pesan || tindakLanjut.catatan || '';
  next.jenis_log = record.jenis || histori.jenis_naskah || '';
  next.file_naskah = naskah.file_name_original || naskah.file || record.file_naskah || '';
  next.file_path_naskah = naskah.file_path || record.file_path_naskah || '';

  return next;
}

function flattenRecord_(record, prefix, output) {
  output = output || {};
  prefix = prefix || '';

  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    output[prefix || 'value'] = record;
    return output;
  }

  Object.keys(record).forEach(function(key) {
    const value = record[key];
    const nextKey = prefix ? prefix + '.' + key : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenRecord_(value, nextKey, output);
    } else {
      output[nextKey] = value;
    }
  });

  return output;
}

function orderedKeys_(records) {
  const seen = {};
  const keys = [];
  const preferred = [
    'id',
    'naskah_masuk_id',
    'koordinator_nama',
    'koordinator_jabatan',
    'kepada_nama',
    'kepada_jabatan',
    'kepada_status',
    'kepada_status_baca',
    'id_naskah',
    'id_naskah_dinas',
    'nomor_naskah',
    'nomor_surat',
    'tanggal_naskah',
    'tanggal_diterima',
    'tanggal_disposisi',
    'tanggal_koordinasi',
    'hal',
    'perihal',
    'nama_pengirim',
    'instansi_pengirim',
    'jabatan_pengirim',
    'dari',
    'pengirim',
    'kepada',
    'catatan_koordinasi',
    'jenis_log',
    'instruksi',
    'status_tindak_lanjut',
    'status',
    'link'
  ];

  function addKey(key) {
    if (!seen[key]) {
      seen[key] = true;
      keys.push(key);
    }
  }

  preferred.forEach(function(key) {
    records.forEach(function(record) {
      if (record[key] !== undefined) addKey(key);
    });
  });
  records.forEach(function(record) {
    Object.keys(record).forEach(addKey);
  });

  return keys;
}

function formatSheetValue_(value) {
  if (value === undefined || value === null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function ensureSrikandiConfigSheet_() {
  const sheet = ensureSheet_(SIMAS_CONFIG.srikandi.configSheet);
  const existingRows = sheet.getDataRange().getDisplayValues();
  const rows = getSrikandiConfigRows_();

  if (!existingRows.some(function(row) { return String(row[0] || '').trim(); })) {
    sheet.clearContents();
    sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sheet.autoResizeColumns(1, 3);
    return sheet;
  }

  upsertSrikandiConfigRows_(sheet, rows, existingRows);
  return sheet;
}

function getSrikandiConfigRows_() {
  return [
    ['key', 'value', 'keterangan'],
    ['access_token', '', 'Token utama/API endpoint setup SRIKANDI. Boleh ditulis dengan atau tanpa awalan Bearer.'],
    ['token_updated_at', '', 'Diisi otomatis saat token disimpan dari dashboard.'],
    ['token_updated_by', '', 'Diisi otomatis oleh dashboard saat token diperbarui.'],
    ['token_expires_at', '', 'Diisi otomatis dari JWT token jika tersedia.'],
    ['token_subject', '', 'Diisi otomatis dari JWT token jika tersedia.'],
    ['token_refresh_url', '', 'Opsional: endpoint refresh token resmi SRIKANDI jika tersedia.'],
    ['token_refresh_method', 'POST', 'Opsional: method refresh token resmi.'],
    ['token_refresh_payload', '', 'Opsional: payload/form data refresh token resmi.'],
    ['token_refresh_content_type', 'application/x-www-form-urlencoded', 'Opsional: Content-Type refresh token resmi.'],
    ['cooldown_minutes', String(SIMAS_CONFIG.srikandi.cooldownMinutes), 'Jeda minimal pemakaian token/API. Default 60 menit.'],
    ['last_attempt_at', '', 'Diisi otomatis saat sync dimulai.'],
    ['last_success_at', '', 'Diisi otomatis saat sync berhasil.'],
    ['disposisi_total_override', '', 'Opsional. Isi total Disposisi dari halaman SRIKANDI jika metadata API tidak terbaca. Contoh: 1114.'],
    ['koordinasi_total_override', '', 'Opsional. Isi total Koordinasi dari halaman SRIKANDI jika metadata API tidak terbaca. Contoh: 30.'],
    ['disposisi_url', 'https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/disposisi/list', 'Endpoint API Disposisi Masuk SRIKANDI.'],
    ['disposisi_method', 'POST', 'Otomatis. Tidak perlu diubah kecuali endpoint wajib GET.'],
    ['disposisi_payload', 'cursor=null&rows=2000&sortField=&sortOrder=null&search=&tindak_lanjut_jenis=DISPOSISI&disposisi_jenis=MASUK&filters%5Btanggal_disposisi%5D%5Bvalue%5D=&filters%5Btanggal_naskah%5D%5Bvalue%5D=&filters%5Buraian%5D%5Bvalue%5D=&filters%5Binstruksi%5D%5Bvalue%5D=&filters%5Bcatatan%5D%5Bvalue%5D=&filters%5Bstatus_baca%5D%5Bvalue%5D=&filters%5Bstatus_tindak_lanjut%5D%5Bvalue%5D=&filters%5Bstatus_berkas%5D%5Bvalue%5D=', 'Otomatis. Payload Disposisi Masuk sesuai request SRIKANDI.'],
    ['disposisi_content_type', 'application/x-www-form-urlencoded', 'Otomatis.'],
    ['koordinasi_url', 'https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/disposisi/list', 'Endpoint API Koordinasi Masuk SRIKANDI. Pakai URL dasar tanpa query.'],
    ['koordinasi_method', 'POST', 'Otomatis. Tidak perlu diubah kecuali endpoint wajib GET.'],
    ['koordinasi_payload', 'cursor=null&rows=500&sortField=&sortOrder=null&search=&tindak_lanjut_jenis=KOORDINASI&disposisi_jenis=MASUK', 'Otomatis. Payload Koordinasi Masuk sesuai request SRIKANDI.'],
    ['koordinasi_content_type', 'application/x-www-form-urlencoded', 'Otomatis.'],
    ['log_koordinasi_url', 'https://api.arsip.go.id/naskah-masuk/api/naskah-dinas/log-disposisi', 'Endpoint API Log Staff Out/Log Koordinasi SRIKANDI.'],
    ['log_koordinasi_jenis', 'KOORDINASI', 'Nilai parameter jenis untuk Log Staff Out/Log Koordinasi dari payload asli SRIKANDI.'],
    ['log_koordinasi_method', 'POST', 'Otomatis. Tidak perlu diubah kecuali endpoint wajib GET.'],
    ['log_koordinasi_payload', 'draw=1&start=0&length=500&search[value]=&search[regex]=false', 'Otomatis. Payload default untuk endpoint list/DataTables.'],
    ['log_koordinasi_content_type', 'application/x-www-form-urlencoded', 'Otomatis.']
  ];
}

function upsertSrikandiConfigRows_(sheet, defaults, existingRows) {
  const rows = existingRows || sheet.getDataRange().getDisplayValues();
  const missingRows = [];
  const indexByKey = {};
  rows.forEach(function(row, index) {
    const key = String(row[0] || '').trim();
    if (key) indexByKey[key] = index + 1;
  });

  if (String(rows[0] && rows[0][0] || '').trim() !== 'key') {
    sheet.insertRowBefore(1);
    sheet.getRange(1, 1, 1, 3).setValues([defaults[0]]);
    rows.unshift(defaults[0]);
    Object.keys(indexByKey).forEach(function(key) {
      indexByKey[key] += 1;
    });
  }

  defaults.slice(1).forEach(function(defaultRow) {
    const key = defaultRow[0];
    const defaultValue = defaultRow[1];
    const description = defaultRow[2];
    const rowIndex = indexByKey[key];

    if (!rowIndex) {
      missingRows.push(defaultRow);
      return;
    }

    const currentRow = rows[rowIndex - 1] || [];
    const currentValue = String(currentRow[1] || '').trim();
    if ((!currentValue && defaultValue) || shouldRepairSrikandiConfigDefault_(key, currentValue, defaultValue)) {
      sheet.getRange(rowIndex, 2).setValue(defaultValue);
    }
    if (!String(currentRow[2] || '').trim()) {
      sheet.getRange(rowIndex, 3).setValue(description);
    }
  });
  if (missingRows.length) {
    ensureSheetCapacity_(sheet, rows.length + missingRows.length, 3);
    sheet.getRange(rows.length + 1, 1, missingRows.length, 3).setValues(missingRows);
  }
}

function shouldRepairSrikandiConfigDefault_(key, currentValue, defaultValue) {
  if (!currentValue || !defaultValue) return false;
  const normalizedCurrent = currentValue.replace(/\s+/g, '').toLowerCase();
  const normalizedDefault = defaultValue.replace(/\s+/g, '').toLowerCase();
  const koordinasiProfile = 'cursor=null&rows=500&sortfield=&sortorder=null&search=&tindak_lanjut_jenis=koordinasi&disposisi_jenis=masuk';

  if (key === 'koordinasi_payload' && isLegacyDefaultSrikandiPayload_(currentValue)) return true;
  if (key === 'disposisi_payload' && (
    normalizedCurrent === koordinasiProfile ||
    isLegacyDefaultSrikandiPayload_(currentValue) ||
    normalizedCurrent.indexOf('tindak_lanjut_jenis=disposisi') === -1 ||
    normalizedCurrent.indexOf('disposisi_jenis=masuk') === -1 ||
    normalizedCurrent.indexOf('rows=') === -1 ||
    normalizedCurrent.indexOf('rows2000') !== -1
  )) return true;
  return false;
}

function ensureSrikandiSyncLogSheet_() {
  const sheet = ensureSheet_(SIMAS_CONFIG.srikandi.syncLogSheet);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['started_at', 'finished_at', 'status', 'total_rows', 'summary']);
  }
  return sheet;
}

function readSrikandiConfig_() {
  const defaults = {};
  getSrikandiConfigRows_().slice(1).forEach(function(row) { defaults[row[0]] = row[1]; });
  const sheet = getSpreadsheet_().getSheetByName(SIMAS_CONFIG.srikandi.configSheet);
  return Object.assign(defaults, sheet ? readKeyValueSheet_(sheet) : {});
}

function readKeyValueSheet_(sheet) {
  const rows = sheet.getDataRange().getDisplayValues();
  const config = {};
  rows.slice(1).forEach(function(row) {
    const key = String(row[0] || '').trim();
    if (key) config[key] = String(row[1] || '').trim();
  });
  return config;
}

function writeSrikandiConfigValue_(key, value) {
  const sheet = getSpreadsheet_().getSheetByName(SIMAS_CONFIG.srikandi.configSheet) || ensureSrikandiConfigSheet_();
  const rows = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value, 'Diisi otomatis']);
}

function appendSrikandiSyncLog_(startedAt, finishedAt, summaries) {
  const totalRows = summaries.reduce(function(total, item) {
    return total + (item.rowCount || 0);
  }, 0);
  const hasError = summaries.some(function(item) {
    return item.status === 'error';
  });
  ensureSrikandiSyncLogSheet_().appendRow([
    startedAt,
    finishedAt,
    hasError ? 'partial/error' : 'success',
    totalRows,
    JSON.stringify(summaries)
  ]);
}

function getLatestSrikandiSyncSummary_() {
  const sheet = getSpreadsheet_().getSheetByName(SIMAS_CONFIG.srikandi.syncLogSheet);
  if (!sheet) return { summaries: [] };
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { summaries: [] };
  const columns = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, columns).getDisplayValues()[0];
  const last = sheet.getRange(lastRow, 1, 1, columns).getDisplayValues()[0];
  const summaryIndex = headers.indexOf('summary');
  let summaries = [];

  if (summaryIndex >= 0 && last[summaryIndex]) {
    try {
      summaries = JSON.parse(last[summaryIndex]);
    } catch (error) {
      summaries = [];
    }
  }

  return {
    startedAt: last[headers.indexOf('started_at')] || '',
    finishedAt: last[headers.indexOf('finished_at')] || '',
    status: last[headers.indexOf('status')] || '',
    totalRows: Number(last[headers.indexOf('total_rows')] || 0) || 0,
    summaries: Array.isArray(summaries) ? summaries : []
  };
}

function getSrikandiTotalsFromSummaries_(summaries, config) {
  config = config || {};
  const totals = {
    disposisi: 0,
    koordinasi: 0,
    koordinasiMasuk: 0,
    logKoordinasi: 0
  };

  (summaries || []).forEach(function(item) {
    const key = String(item && item.key || '').trim();
    const value = Number(item && item.remoteTotal || 0) || 0;
    if (!key || value <= 0) return;
    if (key === 'disposisi') totals.disposisi = value;
    if (key === 'koordinasi') {
      totals.koordinasi = value;
      totals.koordinasiMasuk = value;
    }
    if (key === 'log_koordinasi') totals.logKoordinasi = value;
  });

  const disposisiOverride = parseSrikandiCount_(config.disposisi_total_override);
  const koordinasiOverride = parseSrikandiCount_(config.koordinasi_total_override);
  if (disposisiOverride > 0) totals.disposisi = disposisiOverride;
  if (koordinasiOverride > 0) {
    totals.koordinasi = koordinasiOverride;
    totals.koordinasiMasuk = koordinasiOverride;
  }

  return totals;
}

function getSrikandiReadTotalsFromSheets_(sheets) {
  const disposisiRead = getSrikandiReadTotalsFromRows_(sheets && sheets.suratMasuk);
  const koordinasiRead = getSrikandiReadTotalsFromRows_(sheets && sheets.koordinasiMasuk);
  const sudahDibaca = disposisiRead.sudahDibaca + koordinasiRead.sudahDibaca;
  const belumDibaca = disposisiRead.belumDibaca + koordinasiRead.belumDibaca;
  const readTotal = sudahDibaca + belumDibaca;

  if (!readTotal) {
    const logRead = getSrikandiReadTotalsFromRows_(sheets && sheets.logKoordinasi);
    return {
      sudahDibaca: logRead.sudahDibaca,
      belumDibaca: logRead.belumDibaca,
      readTotal: logRead.sudahDibaca + logRead.belumDibaca,
      readSource: 'logKoordinasi'
    };
  }

  return {
    sudahDibaca,
    belumDibaca,
    readTotal,
    readSource: 'naskah'
  };
}

function getSrikandiReadTotalsFromRows_(rows) {
  const output = {
    sudahDibaca: 0,
    belumDibaca: 0
  };
  if (!rows || rows.length <= 1) return output;

  const headers = rows[0].map(normalizeKey_);
  const readIndex = findHeader_(headers, [
    'statusbaca',
    'baca',
    'isread',
    'readstatus',
    'read',
    'kepadastatusbaca',
    'tindaklanjutstatusbaca',
    'tindaklanjutisread'
  ]);
  const disposisiIndex = findHeader_(headers, [
    'disposisi',
    'tindaklanjutdisposisi'
  ]);
  const seenAtIndex = findHeader_(headers, [
    'tanggaldilihat',
    'tgldilihat',
    'dibacapada',
    'waktubaca',
    'readat',
    'seenat',
    'tindaklanjutreadat',
    'tindaklanjuttanggaldilihat'
  ]);

  rows.slice(1).forEach(function(row) {
    if (!row || !row.some(function(value) { return String(value || '').trim(); })) return;
    const readValue = readIndex >= 0
      ? cell_(row, readIndex)
      : disposisiIndex >= 0
        ? cell_(row, disposisiIndex)
        : '';
    const seenAt = seenAtIndex >= 0 ? cell_(row, seenAtIndex) : '';
    const state = getSrikandiReadState_(readValue, seenAt);
    if (state === true) output.sudahDibaca++;
    else if (state === false) output.belumDibaca++;
  });

  return output;
}

function getSrikandiReadState_(value, seenAt) {
  const seen = String(seenAt || '').trim();
  if (seen && seen !== '-') return true;

  if (value && typeof value === 'object') {
    if (Array.isArray(value)) {
      const states = value.map(function(item) {
        return getSrikandiReadState_(item);
      }).filter(function(state) {
        return state !== null;
      });
      if (states.some(Boolean)) return true;
      if (states.length) return false;
      return null;
    }

    const objectSeenAt = value.read_at || value.readAt || value.seen_at || value.seenAt || value.tanggal_dilihat || value.tanggalDilihat;
    if (String(objectSeenAt || '').trim() && String(objectSeenAt || '').trim() !== '-') return true;

    const candidates = [
      value.is_read,
      value.isRead,
      value.status_baca,
      value.statusBaca,
      value.kepada_status_baca,
      value.read,
      value.dibaca,
      value.disposisi
    ];
    for (let i = 0; i < candidates.length; i++) {
      const state = getSrikandiReadState_(candidates[i]);
      if (state !== null) return state;
    }
    return null;
  }

  const raw = String(value || '').trim();
  if ((raw.charAt(0) === '[' && raw.charAt(raw.length - 1) === ']') || (raw.charAt(0) === '{' && raw.charAt(raw.length - 1) === '}')) {
    try {
      return getSrikandiReadState_(JSON.parse(raw));
    } catch (err) {
      // Continue with plain text checks below.
    }
  }

  const key = normalizeLookup_(raw);
  if (!key) return null;
  if (key.indexOf('sudah') !== -1 || key.indexOf('terbaca') !== -1 || key === 'dibaca' || key === 'read' || key === 'true' || key === '1' || key === 'ya' || key === 'yes') return true;
  if (key.indexOf('belum') !== -1 || key.indexOf('tidak') !== -1 || key === 'unread' || key === 'false' || key === '0' || key === 'no') return false;
  return null;
}

function getCooldownMinutes_(config) {
  const value = Number(config.cooldown_minutes || SIMAS_CONFIG.srikandi.cooldownMinutes);
  return Number.isFinite(value) && value > 0 ? value : SIMAS_CONFIG.srikandi.cooldownMinutes;
}

function getNextSyncAt_(lastAttemptAt, cooldownMinutes) {
  if (!lastAttemptAt) return '';
  const last = new Date(lastAttemptAt);
  if (Number.isNaN(last.getTime())) return '';
  return new Date(last.getTime() + cooldownMinutes * 60000).toISOString();
}

function appendQueryString_(url, payload) {
  const query = payload.charAt(0) === '?' ? payload.slice(1) : payload;
  if (!query) return url;

  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const queryIndex = withoutHash.indexOf('?');
  const base = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const existingQuery = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';
  const incomingParts = query.split('&').filter(Boolean);
  const incomingKeys = {};

  incomingParts.forEach(function(part) {
    const key = queryParamKey_(part);
    if (key) incomingKeys[key] = true;
  });

  const existingParts = existingQuery.split('&').filter(function(part) {
    const key = queryParamKey_(part);
    return key && !incomingKeys[key];
  });
  const merged = existingParts.concat(incomingParts).join('&');
  return base + (merged ? '?' + merged : '') + hash;
}

function queryParamKey_(part) {
  return normalizeQueryKey_(String(part || '').split('=')[0]);
}

function getPayloadParamValue_(payload, key) {
  const targetKey = normalizeQueryKey_(key);
  const parts = String(payload || '').replace(/^\?/, '').split('&').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (queryParamKey_(part) !== targetKey) continue;
    const pieces = String(part || '').split('=');
    const raw = pieces.slice(1).join('=').replace(/\+/g, ' ');
    try {
      return decodeURIComponent(raw);
    } catch (err) {
      return raw;
    }
  }
  return '';
}

function normalizeQueryKey_(key) {
  const text = String(key || '').replace(/\+/g, ' ');
  try {
    return decodeURIComponent(text).toLowerCase();
  } catch (err) {
    return text.toLowerCase();
  }
}

function ensureSheet_(name) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  return sheet;
}

function ensureSheetCapacity_(sheet, rows, columns) {
  const currentRows = sheet.getMaxRows();
  const currentColumns = sheet.getMaxColumns();
  if (rows > currentRows) sheet.insertRowsAfter(currentRows, rows - currentRows);
  if (columns > currentColumns) sheet.insertColumnsAfter(currentColumns, columns - currentColumns);
}

function getData_(session) {
  const suratMasukSheet = getSheetPayload_(SIMAS_CONFIG.sheets.suratMasuk);
  const logKoordinasiSheet = getSheetPayload_(SIMAS_CONFIG.sheets.logKoordinasi);
  const koordinasiMasukSheet = getSheetPayload_(SIMAS_CONFIG.sheets.koordinasiMasuk);
  const staffSheet = getSheetPayload_(SIMAS_CONFIG.sheets.staff);
  const latestSrikandiSync = getLatestSrikandiSyncSummary_();
  const srikandiTotals = getSrikandiTotalsFromSummaries_(latestSrikandiSync.summaries || [], readSrikandiConfig_());
  const sheets = {
    suratMasuk: suratMasukSheet.rows,
    logKoordinasi: logKoordinasiSheet.rows,
    koordinasiMasuk: koordinasiMasukSheet.rows,
    staff: staffSheet.rows
  };
  const srikandiReadTotals = getSrikandiReadTotalsFromSheets_(sheets);
  Object.assign(srikandiTotals, srikandiReadTotals);

  const staff = mergeStaffFromLogRows_(parseStaff_(sheets.staff), sheets.logKoordinasi);
  // Authentication reads the original sheet separately; browser data needs no passwords.
  sheets.staff = [['id', 'nama', 'jabatan']].concat(sanitizeStaff_(staff).map(function(item) {
    return [item.id, item.nama, item.jabatan];
  }));
  return {
    sheets,
    staff: sanitizeStaff_(staff),
    admin: { id: SIMAS_CONFIG.auth.admin.id, nama: SIMAS_CONFIG.auth.admin.nama },
    config: readAppConfig_(),
    session: session || null,
    workflow: readWorkflow_(),
    meta: {
      source: 'Google Apps Script',
      loadedAt: new Date().toISOString(),
      spreadsheetId: SIMAS_CONFIG.spreadsheetId,
      totalStaff: staff.length,
      srikandiTotals,
      latestSrikandiSync,
      sheetNames: {
        suratMasuk: suratMasukSheet.name,
        logKoordinasi: logKoordinasiSheet.name,
        koordinasiMasuk: koordinasiMasukSheet.name,
        staff: staffSheet.name
      },
      rowCounts: {
        suratMasuk: sheets.suratMasuk.length,
        logKoordinasi: sheets.logKoordinasi.length,
        koordinasiMasuk: sheets.koordinasiMasuk.length,
        staff: sheets.staff.length
      },
      availableSheets: getSpreadsheet_().getSheets().map(function(sheet) {
        return sheet.getName();
      })
    }
  };
}

function getDefaultProcessStatuses_() {
  return [
    { value: 'Di-WA', label: 'Di-WA', icon: 'note', tone: 'outline', locked: true },
    { value: 'Pending Proses', label: 'Pending', icon: 'hourglass', tone: 'warning', locked: true },
    { value: 'Diproses', label: 'Sedang Diproses', icon: 'play', tone: 'success', locked: true },
    { value: 'Selesai', label: 'Selesai', icon: 'checkCircle', tone: 'primary', locked: true }
  ];
}

function ensureAppConfigSheet_() {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(SIMAS_CONFIG.appConfigSheet);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SIMAS_CONFIG.appConfigSheet);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['type', 'value', 'label', 'icon', 'tone', 'locked', 'created_at', 'created_by', 'active']);
  }
  return sheet;
}

function readAppConfig_() {
  const sheet = getSpreadsheet_().getSheetByName(SIMAS_CONFIG.appConfigSheet);
  if (!sheet || sheet.getLastRow() < 2) {
    return { processStatuses: getDefaultProcessStatuses_() };
  }

  const rows = sheet.getDataRange().getDisplayValues().slice(1);
  const statuses = getDefaultProcessStatuses_();
  rows.forEach(function(row) {
    const type = cell_(row, 0);
    const value = cell_(row, 1);
    const label = cell_(row, 2) || value;
    const icon = cell_(row, 3) || 'settings';
    const tone = cell_(row, 4) || 'secondary';
    const locked = String(cell_(row, 5)).toUpperCase() === 'TRUE';
    const active = String(cell_(row, 8) || 'TRUE').toUpperCase() !== 'FALSE';
    if (type !== 'process_status' || !value || !active) return;
    statuses.push({ value: value, label: label, icon: icon, tone: tone, locked: locked });
  });

  return { processStatuses: dedupeProcessStatuses_(statuses) };
}

function dedupeProcessStatuses_(statuses) {
  const seen = {};
  return (statuses || []).filter(function(status) {
    const key = normalizeLookup_(status && status.value);
    if (!key || seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

function addProcessStatus_(payload) {
  payload = payload || {};
  const label = String(payload.label || payload.value || '').replace(/\s+/g, ' ').trim();
  if (!label) throw new Error('Nama status proses wajib diisi.');

  const key = normalizeLookup_(label);
  const existing = readAppConfig_().processStatuses || [];
  const duplicate = existing.some(function(status) {
    return normalizeLookup_(status.value) === key;
  });
  if (duplicate) throw new Error('Status proses tersebut sudah ada.');

  const now = new Date().toISOString();
  const sheet = ensureAppConfigSheet_();
  sheet.appendRow([
    'process_status',
    label,
    label,
    'settings',
    'secondary',
    'FALSE',
    now,
    payload.actor || 'Administrator',
    'TRUE'
  ]);

  return {
    saved: true,
    processStatuses: readAppConfig_().processStatuses
  };
}

function removeProcessStatus_(payload) {
  payload = payload || {};
  const key = normalizeLookup_(payload.value);
  if (!key) throw new Error('Status proses tidak ditemukan.');

  const defaults = getDefaultProcessStatuses_();
  const isDefault = defaults.some(function(status) {
    return normalizeLookup_(status.value) === key;
  });
  if (isDefault) throw new Error('Status bawaan tidak dapat dihapus.');

  const sheet = ensureAppConfigSheet_();
  const rows = sheet.getDataRange().getDisplayValues();
  let changed = false;
  for (let i = 1; i < rows.length; i++) {
    if (cell_(rows[i], 0) === 'process_status' && normalizeLookup_(cell_(rows[i], 1)) === key) {
      sheet.getRange(i + 1, 9).setValue('FALSE');
      changed = true;
    }
  }

  return {
    saved: changed,
    processStatuses: readAppConfig_().processStatuses
  };
}

function getSpreadsheet_() {
  if (!simasSpreadsheetInstance_) {
    simasSpreadsheetInstance_ = SIMAS_CONFIG.spreadsheetId
      ? SpreadsheetApp.openById(SIMAS_CONFIG.spreadsheetId)
      : SpreadsheetApp.getActiveSpreadsheet();
  }
  return simasSpreadsheetInstance_;
}

function getSheetPayload_(names) {
  const spreadsheet = getSpreadsheet_();
  const aliases = Array.isArray(names) ? names : [names];
  let sheet = null;
  let usedName = '';
  let emptySheet = null;

  for (let i = 0; i < aliases.length; i++) {
    const candidate = spreadsheet.getSheetByName(aliases[i]);
    if (candidate && candidate.getLastRow() > 1) {
      sheet = candidate;
      usedName = aliases[i];
      break;
    }
    if (candidate && !emptySheet) emptySheet = candidate;
  }

  if (!sheet) {
    const aliasKeys = aliases.map(normalizeLookup_);
    const allSheets = spreadsheet.getSheets();
    for (let aliasIndex = 0; aliasIndex < aliasKeys.length && !sheet; aliasIndex++) {
      for (let i = 0; i < allSheets.length; i++) {
        const candidate = allSheets[i];
        if (normalizeLookup_(candidate.getName()) !== aliasKeys[aliasIndex]) continue;
        if (candidate.getLastRow() > 1) {
          sheet = candidate;
          usedName = candidate.getName();
          break;
        }
        if (!emptySheet) emptySheet = candidate;
      }
    }
  }

  if (!sheet && emptySheet) sheet = emptySheet;
  if (!sheet) return { name: '', rows: [] };
  return sheetToPayload_(sheet, usedName);
}

function sheetToPayload_(sheet, name) {
  const range = sheet.getDataRange();
  return {
    name: name || sheet.getName(),
    rows: range ? range.getDisplayValues() : []
  };
}

function debugSheet_(payload) {
  const rows = payload.rows || [];
  return {
    name: payload.name || '',
    rowCount: rows.length,
    columnCount: maxColumns_(rows),
    detectedHeader: detectHeader_(rows)
  };
}

function maxColumns_(rows) {
  let max = 0;
  rows.forEach(function(row) {
    if (row.length > max) max = row.length;
  });
  return max;
}

function detectHeader_(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const row = rows[i] || [];
    if (isHeaderRow_(row)) {
      return row.map(function(value) {
        return String(value || '').trim();
      }).filter(Boolean);
    }
  }
  return [];
}

function isHeaderRow_(row) {
  const keys = (row || []).map(normalizeKey_).filter(Boolean);
  if (!keys.length) return false;

  const candidates = [
    'no',
    'nomor',
    'tanggal',
    'tanggaldisposisi',
    'tanggalnaskah',
    'uraiainformasi',
    'uraianinformasi',
    'instruksi',
    'status',
    'perihal',
    'hal',
    'kepada',
    'link'
  ];
  const hits = keys.filter(function(key) {
    return candidates.some(function(candidate) {
      return key === candidate || key.indexOf(candidate) !== -1;
    });
  }).length;
  return hits >= 2 || (keys.indexOf('no') !== -1 && hits >= 1);
}

function parseStaff_(rows) {
  if (!rows || rows.length < 2) return defaultStaff_();
  const headers = rows[0].map(normalizeKey_);
  const idIndex = findHeader_(headers, ['id', 'staffid', 'kode']);
  const namaIndex = findHeader_(headers, ['nama', 'namastaff', 'name']);
  const jabatanIndex = findHeader_(headers, ['jabatan', 'posisi', 'role']);
  const passwordIndex = findHeader_(headers, ['password', 'sandi']);

  const staff = rows.slice(1).map(function(row, index) {
    const nama = cell_(row, namaIndex >= 0 ? namaIndex : 1);
    if (!nama) return null;
    return {
      id: cell_(row, idIndex >= 0 ? idIndex : 0) || normalizeLookup_(nama).replace(/\s+/g, '-') || 'staff-' + (index + 1),
      nama: nama,
      jabatan: cell_(row, jabatanIndex >= 0 ? jabatanIndex : 2) || 'Staff',
      password: cell_(row, passwordIndex >= 0 ? passwordIndex : 3) || 'staff123'
    };
  }).filter(Boolean);

  return staff.length ? staff : defaultStaff_();
}

function mergeStaffFromLogRows_(staff, logRows) {
  const merged = [];

  function addStaff(item, source) {
    item = item || {};
    const nama = String(item.nama || '').trim();
    if (!nama) return;

    const existing = findStaffByName_(merged, nama);
    if (existing) {
      if ((!existing.jabatan || existing.jabatan === 'Staff') && item.jabatan) existing.jabatan = item.jabatan;
      if (!existing.source && source) existing.source = source;
      return;
    }

    merged.push({
      id: String(item.id || '').trim() || normalizeLookup_(nama).replace(/\s+/g, '-') || 'staff-' + (merged.length + 1),
      nama: nama,
      jabatan: item.jabatan || 'Staff',
      password: item.password || 'staff123',
      source: source || 'manual'
    });
  }

  (staff && staff.length ? staff : defaultStaff_()).forEach(function(item) {
    addStaff(item, item.source || 'manual');
  });

  if (!logRows || logRows.length < 2) return merged;

  const headers = logRows[0].map(normalizeKey_);
  const disposisiIndex = findHeader_(headers, ['disposisi']);
  const kepadaIndex = findHeader_(headers, ['kepadanama', 'kepada', 'staff', 'namastaff']);
  const jabatanIndex = findHeader_(headers, ['kepadajabatan', 'jabatanstaff']);

  logRows.slice(1).forEach(function(row) {
    let recipients = [];
    const disposisiRaw = disposisiIndex >= 0 ? cell_(row, disposisiIndex) : '';

    if (disposisiRaw) {
      try {
        const parsed = JSON.parse(disposisiRaw);
        if (Array.isArray(parsed)) {
          recipients = parsed.map(function(item) {
            item = item || {};
            return {
              nama: item.user_nama || item.nama || '',
              jabatan: item.jabatan_nama || item.jabatan || ''
            };
          });
        }
      } catch (err) {
        recipients = [];
      }
    }

    if (!recipients.length && kepadaIndex >= 0) {
      const names = cell_(row, kepadaIndex).split(/\n+|,\s*/);
      const jabatan = jabatanIndex >= 0 ? cell_(row, jabatanIndex) : '';
      recipients = names.map(function(name) {
        return { nama: name, jabatan: jabatan };
      });
    }

    recipients.forEach(function(recipient) {
      addStaff({
        id: normalizeLookup_(recipient.nama).replace(/\s+/g, '-'),
        nama: recipient.nama,
        jabatan: recipient.jabatan,
        password: 'staff123'
      }, 'srikandi');
    });
  });

  return merged;
}

function findStaffByName_(staff, name) {
  const nameKey = normalizeLookup_(name);
  if (!nameKey) return null;
  for (let i = 0; i < (staff || []).length; i++) {
    const staffKey = normalizeLookup_(staff[i].nama);
    if (staffKey && (nameKey === staffKey || nameKey.indexOf(staffKey) !== -1 || staffKey.indexOf(nameKey) !== -1)) {
      return staff[i];
    }
  }
  return null;
}

function sanitizeStaff_(staff) {
  return (staff || []).map(function(item) {
    return {
      id: item.id || '',
      nama: item.nama || '',
      jabatan: item.jabatan || 'Staff'
    };
  });
}

function findHeader_(headers, candidates) {
  for (let i = 0; i < headers.length; i++) {
    if (headers[i] && candidates.indexOf(headers[i]) !== -1) return i;
  }
  return -1;
}

function ensureWorkflowSheet_() {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(SIMAS_CONFIG.workflowSheet);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SIMAS_CONFIG.workflowSheet);
    sheet.appendRow(['waktu', 'target_type', 'surat_id', 'action', 'status_workflow', 'assigned_to', 'actor', 'text']);
  }
  return sheet;
}

function appendWorkflow_(action, payload) {
  payload = payload || {};
  if (!payload.suratId) throw new Error('suratId wajib diisi.');

  const now = new Date().toISOString();
  const sheet = ensureWorkflowSheet_();
  sheet.appendRow([
    now,
    payload.targetType || 'suratMasuk',
    payload.suratId,
    action,
    payload.status || '',
    payload.staffId || '',
    payload.actor || '',
    payload.text || payload.reason || ''
  ]);

  return { saved: true, waktu: now };
}

function resetWorkflow_(payload) {
  payload = payload || {};
  const sheet = ensureWorkflowSheet_();
  const lastRow = sheet.getLastRow();
  const lastColumn = Math.max(sheet.getLastColumn(), 8);
  const removedRows = Math.max(0, lastRow - 1);

  if (removedRows > 0) {
    sheet.getRange(2, 1, removedRows, lastColumn).clearContent();
  }

  return {
    reset: true,
    removedRows,
    actor: payload.actor || '',
    resetAt: new Date().toISOString()
  };
}

function readWorkflow_() {
  const sheet = getSpreadsheet_().getSheetByName(SIMAS_CONFIG.workflowSheet);
  if (!sheet) return { suratMasuk: {}, koordinasiMasuk: {} };

  const rows = sheet.getDataRange().getDisplayValues().slice(1);
  const workflow = { suratMasuk: {}, koordinasiMasuk: {} };

  rows.forEach(function(row) {
    const waktu = cell_(row, 0);
    const targetType = cell_(row, 1) || 'suratMasuk';
    const suratId = cell_(row, 2);
    const action = cell_(row, 3);
    const status = cell_(row, 4);
    const assignedTo = cell_(row, 5);
    const actor = cell_(row, 6) || 'Sistem';
    const text = cell_(row, 7);
    if (!suratId || !workflow[targetType]) return;

    const current = workflow[targetType][suratId] || {
      statusWorkflow: '',
      assignedTo: '',
      assignedDate: '',
      assignmentSource: '',
      catatan: [],
      riwayat: []
    };

    if (action === 'assign') {
      current.assignedTo = assignedTo;
      current.assignedDate = waktu;
      current.assignmentSource = 'manual';
      current.statusWorkflow = 'Ditugaskan';
      current.riwayat.push({
        waktu,
        aksi: 'Ditugaskan',
        detail: 'Ditugaskan kepada ' + assignedTo,
        oleh: actor
      });
    } else if (action === 'status') {
      current.statusWorkflow = status;
      current.riwayat.push({
        waktu,
        aksi: 'Status: ' + status,
        detail: 'Status diubah menjadi "' + status + '"',
        oleh: actor
      });
    } else if (action === 'catatan') {
      current.catatan.push({ waktu, text, oleh: actor });
    } else if (action === 'return') {
      current.statusWorkflow = 'Dikembalikan';
      current.assignedTo = '';
      current.assignedDate = '';
      current.assignmentSource = 'manual';
      current.riwayat.push({
        waktu,
        aksi: 'Dikembalikan',
        detail: 'Dikembalikan oleh ' + actor + '. Alasan: ' + text,
        oleh: actor
      });
      current.catatan.push({ waktu, text: '[DIKEMBALIKAN] ' + text, oleh: actor });
    }

    workflow[targetType][suratId] = current;
  });

  return workflow;
}

function parsePayload_(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    return {};
  }
}

function output_(result, callback) {
  const json = JSON.stringify(result);
  if (callback) {
    return ContentService
      .createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function ok_(data) {
  return { ok: true, data: data };
}

function error_(message, status) {
  return { ok: false, error: message || 'Request gagal.', status: status || 400 };
}

function statusError_(message, status) {
  const err = new Error(message || 'Request gagal.');
  err.status = status || 400;
  return err;
}

function cell_(row, index) {
  return row[index] === undefined || row[index] === null ? '' : String(row[index]).trim();
}

function normalizeKey_(value) {
  return normalizeLookup_(value).replace(/\s+/g, '');
}

function normalizeLookup_(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function defaultStaff_() {
  return [
    { id: 'ridawati', nama: 'Ridawati Manik', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'vita', nama: 'Vita Okta Wizayanti', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'sri', nama: 'Sri Handayani', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'puji', nama: 'Puji Rahayu', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'zuraidah', nama: 'Zuraidah Lubis', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'saidinal', nama: 'Saidinal Akbar Saragih', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'rizky', nama: 'Muhammad Rizky Syawal', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'alifia', nama: 'Alifia Putri Rizky Jauhari', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'endi', nama: 'Endi Ikoni Ahfa', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'juanita', nama: 'Juanita Sarastia Ningsih', jabatan: 'Staf Bagian Umum', password: 'staff123' },
    { id: 'irawan', nama: 'Irawan Sukma', jabatan: 'Ketua Tim Kerja Bidang Akademik', password: 'staff123' },
    { id: 'rika', nama: 'Rika Devi Yanti Nasution', jabatan: 'Ketua Tim Kerja Bidang Kelembagaan', password: 'staff123' },
    { id: 'vina', nama: 'Vina Winda Sari', jabatan: 'Ketua Tim Kerja Bidang SDM', password: 'staff123' }
  ];
}
