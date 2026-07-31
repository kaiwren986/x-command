"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_UI_ROOT = path.resolve(
  __dirname,
  "../../../assets/x-command",
);

const CONTENT_TYPES = Object.freeze({
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
});
const UI_SECURITY_HEADERS = Object.freeze({
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https://images.evetech.net; connect-src 'self'; " +
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
});

function isWithinRoot(rootPath, candidatePath) {
  const normalizedRoot = path.resolve(rootPath);
  const normalizedCandidate = path.resolve(candidatePath);
  return normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}${path.sep}`);
}

function decodePathname(pathname) {
  try {
    const decoded = decodeURIComponent(String(pathname || "/"));
    return decoded.includes("\0") ? null : decoded;
  } catch {
    return null;
  }
}

function resolveUiAssetPath(rootPath, pathname) {
  const decoded = decodePathname(pathname);
  if (decoded === null) return null;

  const normalizedRoot = path.resolve(rootPath);
  const relativePath = decoded === "/"
    ? "index.html"
    : decoded.replace(/^[/\\]+/, "");
  const candidatePath = path.resolve(normalizedRoot, relativePath);
  return isWithinRoot(normalizedRoot, candidatePath) ? candidatePath : null;
}

async function statFile(filePath) {
  try {
    const stat = await fs.promises.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

function getCacheControl(filePath) {
  if (path.basename(filePath).toLowerCase() === "index.html") {
    return "no-cache";
  }
  return /[-.][A-Za-z0-9_-]{8,}\.[^.]+$/.test(path.basename(filePath))
    ? "public, max-age=31536000, immutable"
    : "public, max-age=3600";
}

async function serveUiRequest(req, res, requestUrl, options = {}) {
  if (!req || !res || !requestUrl) return false;
  if (!["GET", "HEAD"].includes(String(req.method || "").toUpperCase())) {
    return false;
  }
  if (
    requestUrl.pathname === "/health" ||
    requestUrl.pathname.startsWith("/api/")
  ) {
    return false;
  }

  const rootPath = path.resolve(options.rootPath || DEFAULT_UI_ROOT);
  let filePath = resolveUiAssetPath(rootPath, requestUrl.pathname);
  if (!filePath) return false;

  let stat = await statFile(filePath);
  if (!stat && !path.extname(requestUrl.pathname)) {
    filePath = path.join(rootPath, "index.html");
    stat = await statFile(filePath);
  }
  if (!stat) return false;

  const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ||
    "application/octet-stream";
  res.writeHead(200, {
    "content-type": contentType,
    "content-length": stat.size,
    "cache-control": getCacheControl(filePath),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...UI_SECURITY_HEADERS,
  });
  if (String(req.method || "").toUpperCase() === "HEAD") {
    res.end();
    return true;
  }
  fs.createReadStream(filePath)
    .on("error", () => {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end();
    })
    .pipe(res);
  return true;
}

module.exports = {
  CONTENT_TYPES,
  DEFAULT_UI_ROOT,
  UI_SECURITY_HEADERS,
  decodePathname,
  getCacheControl,
  isWithinRoot,
  resolveUiAssetPath,
  serveUiRequest,
};
