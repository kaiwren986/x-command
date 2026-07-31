"use strict";

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const {
  createAuthStore,
  parseToken,
} = require(path.join(__dirname, "../src/services/xCommand/xCommandAuth"));
const {
  executeXCommandChatCommand,
  getDefaultLocalUrl,
} = require(path.join(
  __dirname,
  "../src/services/xCommand/xCommandChatCommand",
));
const {
  buildExpiredSessionCookie,
  buildSessionCookie,
  getRequestToken,
  normalizeHttpOrigin,
  revokeRequestSession,
  setCorsHeaders,
} = require(path.join(__dirname, "../src/_secondary/xCommand/httpAuth"));
const {
  DEFAULT_UI_ROOT,
  UI_SECURITY_HEADERS,
  isWithinRoot,
  resolveUiAssetPath,
} = require(path.join(__dirname, "../src/_secondary/xCommand/staticUi"));

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createMemoryRepo() {
  const tables = {};
  const failures = [];
  const segments = (value) => String(value || "/").split("/").filter(Boolean);
  function shouldFail(pathArg) {
    const index = failures.findIndex((prefix) =>
      String(pathArg || "").startsWith(prefix));
    if (index < 0) return false;
    failures.splice(index, 1);
    return true;
  }
  return {
    failNextWrite(prefix) {
      failures.push(String(prefix));
    },
    read(table, pathArg) {
      let value = tables[table];
      for (const segment of segments(pathArg)) {
        value = value && typeof value === "object" ? value[segment] : undefined;
      }
      return { success: true, data: clone(value) };
    },
    write(table, pathArg, value) {
      if (shouldFail(pathArg)) {
        return { success: false, errorMsg: "TEST_WRITE_FAILED" };
      }
      if (!tables[table]) tables[table] = {};
      const parts = segments(pathArg);
      let target = tables[table];
      for (const part of parts.slice(0, -1)) {
        if (!target[part] || typeof target[part] !== "object") target[part] = {};
        target = target[part];
      }
      target[parts[parts.length - 1]] = clone(value);
      return { success: true };
    },
    remove(table, pathArg) {
      const parts = segments(pathArg);
      let target = tables[table];
      for (const part of parts.slice(0, -1)) target = target && target[part];
      if (target && typeof target === "object") {
        delete target[parts[parts.length - 1]];
      }
      return { success: true };
    },
  };
}

function verifyOneTimeExchange() {
  const auth = createAuthStore({
    repo: createMemoryRepo(),
    config: {
      xCommandLinkMinutes: 5,
      xCommandSessionHours: 1,
    },
  });
  const existing = auth.issueForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 1000);
  assert.equal(existing.success, true);

  const link = auth.issueLinkForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 2000);
  assert.equal(link.success, true);
  assert.equal(link.data.expiresAtMs - link.data.issuedAtMs, 5 * 60 * 1000);
  assert.equal(auth.verify(existing.data.token, 3000).success, true);
  assert.equal(
    auth.verify(link.data.token, 3000).errorMsg,
    "X_COMMAND_TOKEN_EXCHANGE_ONLY",
  );

  const session = auth.exchangeLink(link.data.token, 4000);
  assert.equal(session.success, true);
  assert.equal(
    session.data.expiresAtMs - session.data.issuedAtMs,
    60 * 60 * 1000,
  );
  assert.equal(auth.exchangeLink(link.data.token, 5000).success, false);
  assert.equal(auth.verify(link.data.token, 5000).success, false);
  assert.equal(auth.verify(existing.data.token, 5000).success, false);
  assert.equal(auth.verify(session.data.token, 5000).success, true);
}

function verifySafeReplacementFailures() {
  const repo = createMemoryRepo();
  const auth = createAuthStore({
    repo,
    config: {
      xCommandLinkMinutes: 5,
      xCommandSessionHours: 1,
    },
  });
  let active = auth.issueForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 1000);
  assert.equal(active.success, true);

  repo.failNextWrite("/links/");
  const failedLink = auth.issueLinkForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 2000);
  assert.equal(failedLink.success, false);
  assert.equal(auth.verify(active.data.token, 2500).success, true);

  let link = auth.issueLinkForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 3000);
  assert.equal(link.success, true);
  repo.failNextWrite("/sessions/");
  assert.equal(auth.exchangeLink(link.data.token, 4000).success, false);
  assert.equal(auth.verify(active.data.token, 4500).success, true);
  const firstExchange = auth.exchangeLink(link.data.token, 5000);
  assert.equal(firstExchange.success, true);
  active = firstExchange;

  link = auth.issueLinkForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 6000);
  assert.equal(link.success, true);
  repo.failNextWrite("/characters/9001");
  assert.equal(auth.exchangeLink(link.data.token, 7000).success, false);
  assert.equal(auth.verify(active.data.token, 7500).success, true);
  const retried = auth.exchangeLink(link.data.token, 8000);
  assert.equal(retried.success, true);
  assert.equal(auth.verify(active.data.token, 8500).success, false);
  assert.equal(auth.verify(retried.data.token, 8500).success, true);

  repo.failNextWrite("/characters/9001");
  const failedDirectSession = auth.issueForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 9000);
  assert.equal(failedDirectSession.success, false);
  assert.equal(auth.verify(retried.data.token, 9500).success, true);
}

function verifyLinkLifetimeClamp() {
  const auth = createAuthStore({
    repo: createMemoryRepo(),
    config: {
      xCommandLinkMinutes: 999,
      xCommandSessionHours: 1,
    },
  });
  const link = auth.issueLinkForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 1000);
  assert.equal(link.success, true);
  assert.equal(link.data.expiresAtMs - link.data.issuedAtMs, 30 * 60 * 1000);
}

function verifyLegacyBearerFailsClosed() {
  const repo = createMemoryRepo();
  const auth = createAuthStore({
    repo,
    config: { xCommandSessionHours: 1 },
  });
  const session = auth.issueForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, 1000);
  const parsed = parseToken(session.data.token);
  const stored = repo.read(
    "xCommandAuth",
    `/sessions/${parsed.tokenID}`,
  ).data;
  delete stored.kind;
  repo.write("xCommandAuth", `/sessions/${parsed.tokenID}`, stored);
  assert.equal(auth.verify(session.data.token, 2000).success, false);
  assert.equal(auth.getCharacterStatus(9001, 2000).linked, false);
}

function verifyLocalLink() {
  const sourceConfig = {
    xCommandEnabled: true,
    xCommandApiBindHost: "127.0.0.1",
    xCommandApiPort: 26500,
    xCommandPublicUrl: "",
    xCommandApiPublicUrl: "",
  };
  assert.equal(getDefaultLocalUrl(sourceConfig), "http://127.0.0.1:26500/");
  const result = executeXCommandChatCommand(
    { characterID: 9001, characterName: "Map Pilot" },
    "open",
    {
      config: sourceConfig,
      authStore: {
        issueLinkForCharacter() {
          return {
            success: true,
            data: { characterName: "Map Pilot", token: "one-time-link" },
          };
        },
      },
    },
  );
  assert.equal(result.success, true);
  assert.match(result.message, /http:\/\/127\.0\.0\.1:26500\/#xc_api=/);
  assert.match(result.message, /xc_token=one-time-link/);
  assert.doesNotMatch(result.message, /\?xc_token=/);
}

function verifyOriginPolicy() {
  function responseRecorder() {
    const headers = {};
    return {
      headers,
      setHeader(name, value) {
        headers[String(name).toLowerCase()] = value;
      },
    };
  }
  assert.equal(normalizeHttpOrigin("null"), "");
  assert.equal(normalizeHttpOrigin("https://command.example/path"), "");
  assert.equal(normalizeHttpOrigin("https://command.example/"), "https://command.example");

  let res = responseRecorder();
  assert.equal(setCorsHeaders({ headers: { host: "127.0.0.1:26500" } }, res), true);
  res = responseRecorder();
  assert.equal(setCorsHeaders({
    headers: {
      host: "127.0.0.1:26500",
      origin: "null",
    },
  }, res), false);
  res = responseRecorder();
  assert.equal(setCorsHeaders({
    headers: {
      host: "127.0.0.1:26500",
      origin: "http://127.0.0.1:26500",
    },
  }, res), true);
  assert.equal(
    res.headers["access-control-allow-origin"],
    "http://127.0.0.1:26500",
  );
  res = responseRecorder();
  assert.equal(setCorsHeaders({
    headers: {
      host: "127.0.0.1:26500",
      origin: "https://command.example",
    },
  }, res, {
    xCommandAllowedOrigins: "https://command.example",
  }), true);
  res = responseRecorder();
  assert.equal(setCorsHeaders({
    headers: {
      host: "127.0.0.1:26500",
      origin: "https://untrusted.example",
    },
  }, res, {
    xCommandAllowedOrigins: "https://command.example",
  }), false);
}

function verifyCookieLogoutAndStaticPaths() {
  assert.equal(
    getRequestToken({ headers: { cookie: "other=1; xc_session=cookie-token" } }),
    "cookie-token",
  );
  const request = { headers: { "x-forwarded-proto": "https" } };
  const cookie = buildSessionCookie(
    "session-token",
    Date.now() + 60_000,
    request,
  );
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.match(buildExpiredSessionCookie(request), /Max-Age=0/);

  const auth = createAuthStore({
    repo: createMemoryRepo(),
    config: { xCommandSessionHours: 1 },
  });
  const nowMs = Date.now();
  const session = auth.issueForCharacter({
    characterID: 9001,
    characterName: "Map Pilot",
  }, nowMs);
  const logout = revokeRequestSession(auth, {
    headers: { cookie: `xc_session=${encodeURIComponent(session.data.token)}` },
  });
  assert.equal(logout.success, true);
  assert.equal(logout.data.revoked, true);
  assert.equal(auth.verify(session.data.token, nowMs + 1000).success, false);
  assert.equal(
    revokeRequestSession(auth, { headers: {} }).data.revoked,
    false,
  );

  const indexPath = resolveUiAssetPath(DEFAULT_UI_ROOT, "/");
  assert.equal(indexPath, path.join(DEFAULT_UI_ROOT, "index.html"));
  assert.equal(
    isWithinRoot(DEFAULT_UI_ROOT, path.resolve(DEFAULT_UI_ROOT, "..", "secret")),
    false,
  );
  assert.equal(resolveUiAssetPath(DEFAULT_UI_ROOT, "/../../secret"), null);
  assert.match(
    UI_SECURITY_HEADERS["content-security-policy"],
    /frame-ancestors 'none'/,
  );
  assert.match(
    UI_SECURITY_HEADERS["content-security-policy"],
    /https:\/\/images\.evetech\.net/,
  );
  assert.equal(UI_SECURITY_HEADERS["x-frame-options"], "DENY");
}

function verifyPackagedUiWhenPresent() {
  if (!fs.existsSync(DEFAULT_UI_ROOT)) return;
  assert.equal(fs.existsSync(path.join(DEFAULT_UI_ROOT, "index.html")), true);
}

verifyOneTimeExchange();
verifySafeReplacementFailures();
verifyLinkLifetimeClamp();
verifyLegacyBearerFailsClosed();
verifyLocalLink();
verifyOriginPolicy();
verifyCookieLogoutAndStaticPaths();
verifyPackagedUiWhenPresent();

console.log("X Command local UI verification passed.");
