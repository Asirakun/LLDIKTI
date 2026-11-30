import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
const endpoint = "https://example.invalid/list";

function response(code, json = { data: [] }) {
  return {
    getResponseCode: () => code,
    getContentText: () => JSON.stringify(json)
  };
}

function backend(fetch) {
  const calls = [];
  const sleeps = [];
  const logs = [];
  const context = vm.createContext({
    UrlFetchApp: {
      fetch(url, options) {
        calls.push({ url, options });
        return fetch(url, options, calls.length);
      }
    },
    Utilities: { sleep: ms => sleeps.push(ms) },
    Logger: { log: value => logs.push(value) }
  });
  vm.runInContext(source + "\nglobalThis.projectConfig = SIMAS_CONFIG;", context);
  return { context, calls, sleeps, logs };
}

test("connection errors retain the method without exposing query parameters", () => {
  const { context } = backend(() => {
    throw new Error("Alamat tidak tersedia: " + endpoint + "?user_id=private");
  });
  assert.throws(() => context.fetchSrikandi_(endpoint, {
    method: "GET", payload: "user_id=private"
  }, "synthetic-token"), error => {
    assert.equal(error.errorType, "connection");
    assert.equal(error.method, "get");
    assert.equal(error.httpCode, "");
    assert.match(error.message, /cekAksesSrikandi/);
    assert.doesNotMatch(error.message, /private|synthetic-token/);
    return true;
  });
});

test("temporary connection failure replays the same list request once", () => {
  const { context, calls, sleeps } = backend((url, options, count) => {
    if (count === 1) throw new Error("Address unavailable");
    return response(200, { data: [{ id: 1 }] });
  });
  const result = context.fetchSrikandiWithRetry_(endpoint, {
    method: "POST", payload: "rows=500", retryPayload: "rows=100"
  }, "synthetic-token");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
  assert.deepEqual(sleeps, [1000]);
  assert.match(result.retryNote, /satu kali/);
});

test("permanent connection failure stops after two attempts", () => {
  const { context, calls } = backend(() => { throw new Error("Address unavailable"); });
  assert.throws(() => context.fetchSrikandiWithRetry_(endpoint, {
    method: "POST", payload: "rows=500"
  }, "synthetic-token"), error => error.errorType === "connection" && error.method === "post");
  assert.equal(calls.length, 2);
});

test("HTTP authentication errors are not retried as connection failures", () => {
  const { context, calls, sleeps } = backend(() => response(401, { message: "Token tidak valid" }));
  assert.throws(() => context.fetchSrikandiWithRetry_(endpoint, {
    method: "GET"
  }, "synthetic-token"), error => error.httpCode === 401);
  assert.equal(calls.length, 1);
  assert.equal(sleeps.length, 0);
});

test("Apps Script permission failures remain distinct and are not retried", () => {
  const { context, calls } = backend(() => {
    throw new Error("You do not have permission to call UrlFetchApp.fetch. Required: script.external_request");
  });
  assert.throws(() => context.fetchSrikandiWithRetry_(endpoint, {
    method: "GET"
  }, "synthetic-token"), error => error.errorType === "authorization");
  assert.equal(calls.length, 1);
});

test("invalid URL errors and unknown exceptions are not retried", () => {
  for (const [message, expectedType] of [["Invalid argument: url", "url"], ["Unexpected service exception", "request"]]) {
    const { context, calls } = backend(() => { throw new Error(message); });
    assert.throws(() => context.fetchSrikandiWithRetry_(endpoint, {
      method: "GET"
    }, "synthetic-token"), error => error.errorType === expectedType);
    assert.equal(calls.length, 1);
  }
});

test("HTTP 405 still switches methods with the configured compact payload", () => {
  const { context, calls } = backend((url, options, count) => {
    return count === 1 ? response(405) : response(200);
  });
  const result = context.fetchSrikandiWithRetry_(endpoint, {
    method: "POST", payload: "rows=500", retryPayload: "rows=100"
  }, "synthetic-token");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, "get");
  assert.match(calls[1].url, /rows=100/);
  assert.match(result.retryNote, /405/);
});

test("connectivity diagnostic sends no credentials and does not log response bodies", () => {
  const { context, calls, logs } = backend(url => response(
    url.includes("googleapis.com") ? 200 : 401,
    { message: "body-must-not-be-logged" }
  ));
  const report = context.cekAksesSrikandi();
  assert.equal(report.results.length, 3);
  assert.equal(report.results[1].httpCode, 401);
  assert.equal(report.results[1].receivedHttpResponse, true);
  for (const { options } of calls) {
    assert.equal(options.method, "get");
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.followRedirects, false);
    assert.equal(options.payload, undefined);
  }
  assert.doesNotMatch(logs.join(""), /body-must-not-be-logged/);
});

test("diagnostic distinguishes a reachable control host from unavailable API hosts", () => {
  const { context } = backend(url => {
    if (url.includes("googleapis.com")) return response(200);
    throw new Error("Address unavailable");
  });
  const report = context.cekAksesSrikandi();
  assert.equal(report.results[0].receivedHttpResponse, true);
  assert.equal(report.results[1].receivedHttpResponse, false);
  assert.equal(report.results[1].errorType, "connection");
  assert.equal(report.results[2].errorType, "connection");
});

test("log endpoint connection failure does not suggest changing jenis", () => {
  const { context } = backend(() => { throw new Error("Address unavailable"); });
  const mapping = context.projectConfig.srikandi.mappings[2];
  context.getSrikandiTokenPayload_ = () => ({});
  context.getSrikandiRequestPayload_ = () => "rows=500";
  assert.throws(() => context.syncSrikandiMapping_(mapping, {
    log_koordinasi_url: endpoint
  }, "synthetic-token", "2026-11-30T00:00:00.000Z"), error => {
    assert.equal(error.errorType, "connection");
    assert.doesNotMatch(error.message, /jenis|log_koordinasi_jenis/i);
    return true;
  });
});

test("real jenis validation failures still include configuration guidance", () => {
  const { context } = backend(() => response(200));
  const mapping = context.projectConfig.srikandi.mappings[2];
  context.getSrikandiTokenPayload_ = () => ({});
  context.getSrikandiRequestPayload_ = () => "rows=500";
  context.fetchSrikandiMappingPages_ = () => { throw new Error("Jenis tidak valid"); };
  context.retryLogStaffOutJenisCandidates_ = () => null;
  assert.throws(() => context.syncSrikandiMapping_(mapping, {
    log_koordinasi_url: endpoint
  }, "synthetic-token", "2026-11-30T00:00:00.000Z"), /log_koordinasi_jenis/);
});

test("sync summary includes transport metadata and excludes the raw token", () => {
  const { context } = backend(() => { throw new Error("Address unavailable"); });
  const config = { access_token: "synthetic-private-token", cooldown_minutes: "60" };
  context.setupSrikandi_ = () => {};
  context.readSrikandiConfig_ = () => config;
  context.writeSrikandiConfigValue_ = () => {};
  context.appendSrikandiSyncLog_ = () => {};
  context.syncSrikandiMapping_ = () => {
    throw context.srikandiRequestError_(new Error("Address unavailable"), "get", endpoint);
  };
  const result = context.syncSrikandi_({});
  assert.equal(result.status, "error");
  assert.equal(result.summaries[0].methodUsed, "GET");
  assert.equal(result.summaries[0].errorType, "connection");
  assert.equal(result.tokenAgent.status, "manual");
  assert.equal(result.tokenAgent.token, undefined);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-private-token/);
});
