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
  timeoutMs: 120000
};
