"use strict";

const COOKIE_NAME = "xc_session";

function parseCookies(headerValue) {
  const cookies = {};
  for (const pair of String(headerValue || "").split(";")) {
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(pair.slice(separator + 1).trim());
    } catch {
      cookies[name] = "";
    }
  }
  return cookies;
}

function getBearerToken(req) {
  const match = String(req && req.headers && req.headers.authorization || "")
    .match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function getRequestToken(req) {
  return getBearerToken(req) ||
    String(parseCookies(req && req.headers && req.headers.cookie)[COOKIE_NAME] || "");
}

function isSecureRequest(req) {
  if (req && req.socket && req.socket.encrypted) return true;
  return String(
    req && req.headers && req.headers["x-forwarded-proto"] || "",
  ).split(",")[0].trim().toLowerCase() === "https";
}

function buildSessionCookie(token, expiresAtMs, req) {
  const expires = new Date(Math.max(Date.now(), Number(expiresAtMs) || 0));
  const attributes = [
    `${COOKIE_NAME}=${encodeURIComponent(String(token || ""))}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Expires=${expires.toUTCString()}`,
  ];
  if (isSecureRequest(req)) attributes.push("Secure");
  return attributes.join("; ");
}

function buildExpiredSessionCookie(req) {
  const attributes = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
  ];
  if (isSecureRequest(req)) attributes.push("Secure");
  return attributes.join("; ");
}

function normalizeHttpOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.toLowerCase() === "null") return "";
  try {
    const parsed = new URL(raw);
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    if (parsed.username || parsed.password) return "";
    if (parsed.pathname !== "/" || parsed.search || parsed.hash) return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

function getAllowedOrigins(sourceConfig = {}) {
  const origins = new Set();
  const configuredInterface = normalizeHttpOrigin(
    sourceConfig.xCommandPublicUrl,
  );
  if (configuredInterface) origins.add(configuredInterface);
  String(sourceConfig.xCommandAllowedOrigins || "")
    .split(",")
    .map(normalizeHttpOrigin)
    .filter(Boolean)
    .forEach((origin) => origins.add(origin));
  return origins;
}

function setCorsHeaders(req, res, sourceConfig = {}) {
  const headers = req && req.headers || {};
  if (!Object.prototype.hasOwnProperty.call(headers, "origin")) return true;

  const origin = normalizeHttpOrigin(headers.origin);
  if (!origin) return false;
  const requestOrigin = normalizeHttpOrigin(
    `${isSecureRequest(req) ? "https" : "http"}://${headers.host || ""}`,
  );
  if (
    !requestOrigin ||
    origin !== requestOrigin &&
      !getAllowedOrigins(sourceConfig).has(origin)
  ) {
    return false;
  }
  res.setHeader("access-control-allow-origin", origin);
  res.setHeader("access-control-allow-credentials", "true");
  res.setHeader("vary", "Origin");
  res.setHeader(
    "access-control-allow-headers",
    "authorization,content-type,if-none-match",
  );
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  res.setHeader("access-control-max-age", "600");
  return true;
}

function revokeRequestSession(authStore, req) {
  if (!authStore || typeof authStore.verify !== "function") {
    return { success: false, errorMsg: "X_COMMAND_AUTH_UNAVAILABLE" };
  }
  const verified = authStore.verify(getRequestToken(req));
  if (!verified || verified.success !== true) {
    return { success: true, data: { revoked: false } };
  }
  if (typeof authStore.revokeTokenID !== "function") {
    return { success: false, errorMsg: "X_COMMAND_AUTH_UNAVAILABLE" };
  }
  const revoked = authStore.revokeTokenID(
    verified.data && verified.data.tokenID,
  );
  if (!revoked || revoked.success !== true) {
    return revoked || {
      success: false,
      errorMsg: "X_COMMAND_AUTH_REVOKE_FAILED",
    };
  }
  return { success: true, data: { revoked: true } };
}

module.exports = {
  COOKIE_NAME,
  buildExpiredSessionCookie,
  buildSessionCookie,
  getAllowedOrigins,
  getBearerToken,
  getRequestToken,
  isSecureRequest,
  normalizeHttpOrigin,
  parseCookies,
  revokeRequestSession,
  setCorsHeaders,
};
