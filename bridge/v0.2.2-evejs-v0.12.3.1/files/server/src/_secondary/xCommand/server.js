"use strict";

const http = require("http");
const path = require("path");

const config = require(path.join(__dirname, "../../config"));
const log = require(path.join(__dirname, "../../utils/logger"));
const sessionRegistry = require(path.join(__dirname, "../../services/chat/sessionRegistry"));
const { getDefaultAuthStore } = require(path.join(
  __dirname,
  "../../services/xCommand/xCommandAuth",
));
const { buildModuleManifest } = require(path.join(
  __dirname,
  "../../services/xCommand/xCommandRegistry",
));
const industrialAdapter = require(path.join(
  __dirname,
  "../../services/xCommand/xCommandIndustrialAdapter",
));
const {
  getDefaultUniverseAdapter,
} = require(path.join(
  __dirname,
  "../../services/xCommand/xCommandUniverseAdapter",
));
const {
  buildExpiredSessionCookie,
  buildSessionCookie,
  getAllowedOrigins,
  getRequestToken,
  normalizeHttpOrigin,
  revokeRequestSession,
  setCorsHeaders,
} = require("./httpAuth");
const { serveUiRequest } = require("./staticUi");

const MAX_BODY_BYTES = 32 * 1024;
const POST_WINDOW_MS = 5000;
const POST_LIMIT = 10;
const postWindows = new Map();

function toPositiveInt(value, fallback = 0) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : fallback;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, statusCode, code, message, extraHeaders = {}) {
  sendJson(res, statusCode, {
    success: false,
    error: { code, message },
  }, extraHeaders);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let failed = false;
    const chunks = [];
    req.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        failed = true;
        reject(Object.assign(new Error("Request body is too large."), { code: "BODY_TOO_LARGE" }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {});
      } catch {
        reject(Object.assign(new Error("Request body is not valid JSON."), { code: "JSON_INVALID" }));
      }
    });
    req.on("error", reject);
  });
}

function checkPostRateLimit(tokenID, nowMs = Date.now()) {
  const key = String(tokenID || "");
  const now = Math.max(0, Math.trunc(Number(nowMs) || Date.now()));
  let window = postWindows.get(key);
  if (!window || now - window.startedAtMs >= POST_WINDOW_MS) {
    window = { startedAtMs: now, count: 0 };
    postWindows.set(key, window);
  }
  window.count += 1;
  return window.count <= POST_LIMIT;
}

function buildCharacterSnapshot(authRecord) {
  const characterID = toPositiveInt(authRecord && authRecord.characterID, 0);
  const session = sessionRegistry.findSessionByCharacterID(characterID);
  return {
    characterID,
    characterName: String(
      session && (session.characterName || session.charname) ||
      authRecord && authRecord.characterName ||
      `Character ${characterID}`,
    ),
    ...industrialAdapter.getSessionLocation(session),
  };
}

async function handleRequest(req, res, options = {}) {
  if (!setCorsHeaders(req, res, options.config || config)) {
    sendError(res, 403, "ORIGIN_NOT_ALLOWED", "This browser origin is not allowed to use X Command.");
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "cache-control": "no-store" });
    res.end();
    return;
  }
  const requestUrl = new URL(req.url || "/", "http://x-command.local");
  if (req.method === "GET" && requestUrl.pathname === "/health") {
    sendJson(res, 200, {
      success: true,
      service: "x-command",
      version: 1,
      modules: buildModuleManifest(),
    });
    return;
  }
  if (await serveUiRequest(req, res, requestUrl, options.staticUi)) {
    return;
  }
  if (!requestUrl.pathname.startsWith("/api/v1/")) {
    sendError(res, 404, "NOT_FOUND", "X Command endpoint not found.");
    return;
  }

  const authStore = options.authStore || getDefaultAuthStore();
  const universeAdapter = options.universeAdapter || getDefaultUniverseAdapter();
  if (req.method === "POST" && requestUrl.pathname === "/api/v1/auth/exchange") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendError(
        res,
        error && error.code === "BODY_TOO_LARGE" ? 413 : 400,
        error.code || "BODY_INVALID",
        error.message,
      );
      return;
    }
    const exchanged = authStore.exchangeLink(body.token);
    if (!exchanged || exchanged.success !== true) {
      const expired = exchanged && exchanged.errorMsg === "X_COMMAND_TOKEN_EXPIRED";
      sendError(
        res,
        401,
        expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
        expired
          ? "This character link expired. Use /x in game for a fresh link."
          : "This character link is invalid. Use /x in game for a fresh link.",
      );
      return;
    }
    const exchangeData = exchanged.data || {};
    sendJson(res, 200, {
      success: true,
      data: {
        characterID: toPositiveInt(exchangeData.characterID, 0),
        characterName: String(exchangeData.characterName || ""),
        expiresAtMs: toPositiveInt(exchangeData.expiresAtMs, 0),
      },
    }, {
      "set-cookie": buildSessionCookie(
        exchangeData.token,
        exchangeData.expiresAtMs,
        req,
      ),
    });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/v1/auth/logout") {
    const sessionCookie = buildExpiredSessionCookie(req);
    const logoutResult = revokeRequestSession(authStore, req);
    if (!logoutResult || logoutResult.success !== true) {
      sendError(
        res,
        500,
        "LOGOUT_REVOKE_FAILED",
        "The browser cookie was cleared, but EveJS could not revoke the server session.",
        { "set-cookie": sessionCookie },
      );
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        revoked: Boolean(
          logoutResult.data && logoutResult.data.revoked,
        ),
      },
    }, {
      "set-cookie": sessionCookie,
    });
    return;
  }

  const authResult = authStore.verify(getRequestToken(req));
  if (!authResult || authResult.success !== true) {
    const expired = authResult && authResult.errorMsg === "X_COMMAND_TOKEN_EXPIRED";
    sendError(res, 401, expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID", expired
      ? "This character link expired. Use /x in game for a fresh link."
      : "This character link is invalid. Use /x in game for a fresh link.");
    return;
  }
  const authRecord = authResult.data;
  const characterID = toPositiveInt(authRecord.characterID, 0);

  if (req.method === "GET" && requestUrl.pathname === "/api/v1/universe/topology") {
    const result = universeAdapter.getTopology();
    if (!result || result.success !== true) {
      sendError(res, 409, result && result.errorMsg || "UNIVERSE_TOPOLOGY_UNAVAILABLE", "Universe topology is unavailable.");
      return;
    }
    const topologyVersion = String(result.data && result.data.topologyVersion || "");
    const etag = `"xc-universe-${topologyVersion}"`;
    const cacheHeaders = {
      "cache-control": "private, max-age=3600",
      etag,
    };
    if (String(req.headers["if-none-match"] || "") === etag) {
      res.writeHead(304, cacheHeaders);
      res.end();
      return;
    }
    sendJson(res, 200, { success: true, data: result.data }, cacheHeaders);
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/v1/universe/route") {
    const result = universeAdapter.getRoute(
      requestUrl.searchParams.get("from"),
      requestUrl.searchParams.get("to"),
    );
    if (!result || result.success !== true) {
      sendError(res, 400, result && result.errorMsg || "UNIVERSE_ROUTE_INVALID", String(result && result.message || "The route could not be calculated."));
      return;
    }
    sendJson(res, 200, { success: true, data: result.data });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/v1/universe/snapshot") {
    const result = universeAdapter.getSnapshot(characterID, { authRecord });
    if (!result || result.success !== true) {
      sendError(res, 409, result && result.errorMsg || "UNIVERSE_SNAPSHOT_UNAVAILABLE", String(result && result.message || "The character map snapshot is unavailable."));
      return;
    }
    sendJson(res, 200, { success: true, data: result.data });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/v1/session") {
    const industrial = industrialAdapter.listForCharacter(characterID);
    sendJson(res, 200, {
      success: true,
      data: {
        character: buildCharacterSnapshot(authRecord),
        modules: buildModuleManifest(),
        industrial: industrial && industrial.success === true ? industrial.data : null,
        serverTimeMs: Date.now(),
      },
    });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/v1/industrial") {
    const result = industrialAdapter.listForCharacter(characterID);
    if (!result || result.success !== true) {
      sendError(res, 409, result && result.errorMsg || "INDUSTRIAL_UNAVAILABLE", "Industrial crew state is unavailable.");
      return;
    }
    sendJson(res, 200, { success: true, data: result.data });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/v1/industrial/action") {
    if (!checkPostRateLimit(authRecord.tokenID)) {
      sendError(res, 429, "RATE_LIMITED", "Too many orders were issued at once. Wait a few seconds.");
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendError(res, error && error.code === "BODY_TOO_LARGE" ? 413 : 400, error.code || "BODY_INVALID", error.message);
      return;
    }
    const result = industrialAdapter.performAction(characterID, body.action, body);
    if (!result || result.success !== true) {
      const offline = result && result.errorMsg === "X_COMMAND_CHARACTER_OFFLINE";
      sendError(res, offline ? 409 : 400, result && result.errorMsg || "ORDER_REJECTED", String(result && result.message || "EveJS rejected the order."));
      return;
    }
    sendJson(res, 200, { success: true, message: result.message, data: result.data });
    return;
  }

  sendError(res, 404, "NOT_FOUND", "X Command endpoint not found.");
}

let server = null;
function startServer() {
  if (server) return server;
  const host = String(config.xCommandApiBindHost || "127.0.0.1").trim() || "127.0.0.1";
  const port = Math.max(1, Math.min(65535, toPositiveInt(config.xCommandApiPort, 26500)));
  server = http.createServer((req, res) => {
    Promise.resolve(handleRequest(req, res)).catch((error) => {
      log.err(`[XCommand] request failed: ${error && error.message || error}`);
      if (!res.headersSent) sendError(res, 500, "SERVER_ERROR", "X Command could not complete the request.");
      else res.end();
    });
  });
  server.on("error", (error) => {
    log.err(`[XCommand] server error on ${host}:${port}: ${error.message}`);
  });
  server.listen(port, host, () => {
    log.info(`[XCommand] API listening on http://${host}:${port}`);
  });
  return server;
}

module.exports = {
  enabled: config.xCommandEnabled === true,
  serviceName: "xCommandServer",
  exec() {
    startServer();
  },
  __testHooks: {
    buildCharacterSnapshot,
    checkPostRateLimit,
    getAllowedOrigins: (sourceConfig = config) => getAllowedOrigins(sourceConfig),
    handleRequest,
    normalizeOrigin: normalizeHttpOrigin,
    setCorsHeaders: (req, res, sourceConfig = config) =>
      setCorsHeaders(req, res, sourceConfig),
  },
};
