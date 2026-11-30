/*
 * SIMAS Apps Script configuration.
 *
 * Isi webAppUrl setelah Google Apps Script dideploy sebagai Web App.
 * Spreadsheet tetap private; Apps Script yang membaca/menulis datanya.
 */
window.SIMAS_APPS_SCRIPT = {
  enabled: true,
  webAppUrl: "https://script.google.com/macros/s/AKfycbzR4LFj-15M-15RN5N7clI0Oeq8HMT8kQmAhVVa2XsNexg9jUL69nq0Dwacxm3ti98s/exec",
  fallbackToLocal: false,
  allowLocalLoginFallback: ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname),
  // Beri ruang untuk cold start Apps Script dan pembacaan dataset yang besar.
  timeoutMs: 60000,
  loginTimeoutMs: 20000,
  statusTimeoutMs: 20000,
  // Sinkronisasi SRIKANDI saat ini membutuhkan sekitar 2-3 menit.
  syncTimeoutMs: 300000
};
