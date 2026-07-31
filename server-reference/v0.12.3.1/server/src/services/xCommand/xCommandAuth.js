"use strict";

const crypto = require("crypto");
const path = require("path");

const config = require(path.join(__dirname, "../../config"));
const {
  createTableRepository,
} = require(path.join(__dirname, "../../gameStore/tableRepository"));

const TABLE_NAME = "xCommandAuth";
const TOKEN_PREFIX = "xc1";
const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_LINK_MINUTES = 5;
const MIN_LINK_MINUTES = 1;
const MAX_LINK_MINUTES = 30;

function toPositiveInt(value, fallback = 0) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : fallback;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function hashToken(tokenID, secret) {
  return crypto
    .createHash("sha256")
    .update(`${tokenID}:${secret}`, "utf8")
    .digest("hex");
}

function safeHashEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ""), "hex");
  const rightBuffer = Buffer.from(String(right || ""), "hex");
  return leftBuffer.length > 0 &&
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function parseToken(token) {
  const match = String(token || "")
    .trim()
    .match(/^xc1_([a-f0-9]{24})_([A-Za-z0-9_-]{43})$/);
  return match ? { tokenID: match[1], secret: match[2] } : null;
}

function isSuccess(result) {
  return Boolean(result && result.success === true);
}

function normalizeNowMs(nowMs) {
  return Math.max(0, Math.trunc(Number(nowMs) || Date.now()));
}

function createAuthStore(options = {}) {
  const repo = options.repo || createTableRepository("service:xCommand", {
    strict: true,
  });
  const sourceConfig = options.config || config;

  function read(pathArg, fallback = null) {
    const result = repo.read(TABLE_NAME, pathArg);
    return result && result.success === true && result.data != null
      ? clone(result.data)
      : clone(fallback);
  }

  function write(pathArg, value) {
    return repo.write(TABLE_NAME, pathArg, clone(value));
  }

  function remove(pathArg) {
    return repo.remove(TABLE_NAME, pathArg);
  }

  function createTokenRecord(input, kind, issuedAtMs, lifetimeMs) {
    const characterID = toPositiveInt(input && input.characterID, 0);
    const tokenID = crypto.randomBytes(12).toString("hex");
    const secret = crypto.randomBytes(32).toString("base64url");
    const token = `${TOKEN_PREFIX}_${tokenID}_${secret}`;
    const record = {
      schemaVersion: 2,
      kind,
      tokenID,
      tokenHash: hashToken(tokenID, secret),
      characterID,
      characterName: String(
        input && input.characterName || `Character ${characterID}`,
      ).slice(0, 128),
      issuedAtMs,
      expiresAtMs: issuedAtMs + lifetimeMs,
    };
    if (kind === "session") record.lastUsedAtMs = issuedAtMs;
    return { token, record };
  }

  function restoreIndex(pathArg, previous) {
    if (previous && previous.tokenID) return write(pathArg, previous);
    return remove(pathArg);
  }

  function revokeTokenID(tokenID) {
    const normalizedTokenID = String(tokenID || "").trim();
    if (!normalizedTokenID) {
      return { success: true, data: { revoked: false } };
    }
    const record = read(`/sessions/${normalizedTokenID}`, null);
    if (record && toPositiveInt(record.characterID, 0)) {
      const current = read(`/characters/${record.characterID}`, null);
      if (current && String(current.tokenID || "") === normalizedTokenID) {
        remove(`/characters/${record.characterID}`);
      }
    }
    const result = remove(`/sessions/${normalizedTokenID}`);
    return isSuccess(result)
      ? { success: true, data: { revoked: Boolean(record), record } }
      : result;
  }

  function revokeLinkTokenID(tokenID) {
    const normalizedTokenID = String(tokenID || "").trim();
    if (!normalizedTokenID) {
      return { success: true, data: { revoked: false } };
    }
    const record = read(`/links/${normalizedTokenID}`, null);
    if (record && toPositiveInt(record.characterID, 0)) {
      const current = read(`/pendingLinks/${record.characterID}`, null);
      if (current && String(current.tokenID || "") === normalizedTokenID) {
        remove(`/pendingLinks/${record.characterID}`);
      }
    }
    const result = remove(`/links/${normalizedTokenID}`);
    return isSuccess(result)
      ? { success: true, data: { revoked: Boolean(record), record } }
      : result;
  }

  function revokeCharacter(characterID) {
    const normalizedCharacterID = toPositiveInt(characterID, 0);
    if (!normalizedCharacterID) {
      return { success: false, errorMsg: "X_COMMAND_CHARACTER_REQUIRED" };
    }
    const indexRecord = read(`/characters/${normalizedCharacterID}`, null);
    const pendingLink = read(`/pendingLinks/${normalizedCharacterID}`, null);
    const sessionResult = indexRecord && indexRecord.tokenID
      ? revokeTokenID(indexRecord.tokenID)
      : { success: true, data: { revoked: false } };
    const linkResult = pendingLink && pendingLink.tokenID
      ? revokeLinkTokenID(pendingLink.tokenID)
      : { success: true, data: { revoked: false } };
    if (!isSuccess(sessionResult)) return sessionResult;
    if (!isSuccess(linkResult)) return linkResult;
    return {
      success: true,
      data: {
        revoked: Boolean(
          sessionResult.data && sessionResult.data.revoked ||
          linkResult.data && linkResult.data.revoked,
        ),
      },
    };
  }

  function issueForCharacter(input = {}, nowMs = Date.now()) {
    const characterID = toPositiveInt(input.characterID, 0);
    if (!characterID) {
      return { success: false, errorMsg: "X_COMMAND_CHARACTER_REQUIRED" };
    }
    const issuedAtMs = normalizeNowMs(nowMs);
    const lifetimeHours = Math.max(
      1,
      Math.min(8760, toPositiveInt(sourceConfig.xCommandSessionHours, 720)),
    );
    const current = read(`/characters/${characterID}`, null);
    const { token, record } = createTokenRecord(
      input,
      "session",
      issuedAtMs,
      lifetimeHours * 60 * 60 * 1000,
    );
    const sessionWrite = write(`/sessions/${record.tokenID}`, record);
    if (!isSuccess(sessionWrite)) {
      return sessionWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_WRITE_FAILED",
      };
    }
    const indexWrite = write(`/characters/${characterID}`, {
      tokenID: record.tokenID,
      characterID,
      issuedAtMs,
      expiresAtMs: record.expiresAtMs,
    });
    if (!isSuccess(indexWrite)) {
      remove(`/sessions/${record.tokenID}`);
      restoreIndex(`/characters/${characterID}`, current);
      return indexWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_INDEX_WRITE_FAILED",
      };
    }
    if (
      current &&
      current.tokenID &&
      String(current.tokenID) !== record.tokenID
    ) {
      remove(`/sessions/${current.tokenID}`);
    }
    return {
      success: true,
      data: {
        token,
        characterID,
        characterName: record.characterName,
        issuedAtMs,
        expiresAtMs: record.expiresAtMs,
      },
    };
  }

  function issueLinkForCharacter(input = {}, nowMs = Date.now()) {
    const characterID = toPositiveInt(input.characterID, 0);
    if (!characterID) {
      return { success: false, errorMsg: "X_COMMAND_CHARACTER_REQUIRED" };
    }
    const issuedAtMs = normalizeNowMs(nowMs);
    const lifetimeMinutes = Math.max(
      MIN_LINK_MINUTES,
      Math.min(
        MAX_LINK_MINUTES,
        toPositiveInt(sourceConfig.xCommandLinkMinutes, DEFAULT_LINK_MINUTES),
      ),
    );
    const current = read(`/pendingLinks/${characterID}`, null);
    const { token, record } = createTokenRecord(
      input,
      "exchange",
      issuedAtMs,
      lifetimeMinutes * 60 * 1000,
    );
    const linkWrite = write(`/links/${record.tokenID}`, record);
    if (!isSuccess(linkWrite)) {
      return linkWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_WRITE_FAILED",
      };
    }
    const indexWrite = write(`/pendingLinks/${characterID}`, {
      tokenID: record.tokenID,
      characterID,
      issuedAtMs,
      expiresAtMs: record.expiresAtMs,
    });
    if (!isSuccess(indexWrite)) {
      remove(`/links/${record.tokenID}`);
      restoreIndex(`/pendingLinks/${characterID}`, current);
      return indexWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_INDEX_WRITE_FAILED",
      };
    }
    if (
      current &&
      current.tokenID &&
      String(current.tokenID) !== record.tokenID
    ) {
      remove(`/links/${current.tokenID}`);
    }
    return {
      success: true,
      data: {
        token,
        characterID,
        characterName: record.characterName,
        issuedAtMs,
        expiresAtMs: record.expiresAtMs,
      },
    };
  }

  function verify(token, nowMs = Date.now()) {
    const parsed = parseToken(token);
    if (!parsed) {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const record = read(`/sessions/${parsed.tokenID}`, null);
    if (!record || !safeHashEqual(
      record.tokenHash,
      hashToken(parsed.tokenID, parsed.secret),
    )) {
      const linkRecord = read(`/links/${parsed.tokenID}`, null);
      if (
        linkRecord &&
        safeHashEqual(
          linkRecord.tokenHash,
          hashToken(parsed.tokenID, parsed.secret),
        )
      ) {
        return {
          success: false,
          errorMsg: "X_COMMAND_TOKEN_EXCHANGE_ONLY",
        };
      }
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    if (record.kind !== "session") {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const current = read(`/characters/${record.characterID}`, null);
    if (!current || String(current.tokenID || "") !== parsed.tokenID) {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const normalizedNowMs = normalizeNowMs(nowMs);
    if (toPositiveInt(record.expiresAtMs, 0) <= normalizedNowMs) {
      revokeTokenID(parsed.tokenID);
      return { success: false, errorMsg: "X_COMMAND_TOKEN_EXPIRED" };
    }
    if (
      normalizedNowMs - toPositiveInt(record.lastUsedAtMs, 0) >=
      LAST_USED_WRITE_INTERVAL_MS
    ) {
      const updated = { ...record, lastUsedAtMs: normalizedNowMs };
      write(`/sessions/${parsed.tokenID}`, updated);
      record.lastUsedAtMs = normalizedNowMs;
    }
    return { success: true, data: clone(record) };
  }

  function exchangeLink(token, nowMs = Date.now()) {
    const parsed = parseToken(token);
    if (!parsed) {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const linkRecord = read(`/links/${parsed.tokenID}`, null);
    if (
      !linkRecord ||
      linkRecord.kind !== "exchange" ||
      linkRecord.consumedAtMs ||
      !safeHashEqual(
        linkRecord.tokenHash,
        hashToken(parsed.tokenID, parsed.secret),
      )
    ) {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const characterID = toPositiveInt(linkRecord.characterID, 0);
    const pending = read(`/pendingLinks/${characterID}`, null);
    if (!pending || String(pending.tokenID || "") !== parsed.tokenID) {
      return { success: false, errorMsg: "X_COMMAND_TOKEN_INVALID" };
    }
    const normalizedNowMs = normalizeNowMs(nowMs);
    if (toPositiveInt(linkRecord.expiresAtMs, 0) <= normalizedNowMs) {
      revokeLinkTokenID(parsed.tokenID);
      return { success: false, errorMsg: "X_COMMAND_TOKEN_EXPIRED" };
    }

    const lifetimeHours = Math.max(
      1,
      Math.min(8760, toPositiveInt(sourceConfig.xCommandSessionHours, 720)),
    );
    const current = read(`/characters/${characterID}`, null);
    const { token: sessionToken, record: sessionRecord } = createTokenRecord(
      {
        characterID,
        characterName: linkRecord.characterName,
      },
      "session",
      normalizedNowMs,
      lifetimeHours * 60 * 60 * 1000,
    );
    const sessionWrite = write(
      `/sessions/${sessionRecord.tokenID}`,
      sessionRecord,
    );
    if (!isSuccess(sessionWrite)) {
      return sessionWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_WRITE_FAILED",
      };
    }

    const consumeWrite = write(`/links/${parsed.tokenID}`, {
      ...linkRecord,
      consumedAtMs: normalizedNowMs,
    });
    if (!isSuccess(consumeWrite)) {
      remove(`/sessions/${sessionRecord.tokenID}`);
      return consumeWrite || {
        success: false,
        errorMsg: "X_COMMAND_LINK_CONSUME_FAILED",
      };
    }

    const indexWrite = write(`/characters/${characterID}`, {
      tokenID: sessionRecord.tokenID,
      characterID,
      issuedAtMs: normalizedNowMs,
      expiresAtMs: sessionRecord.expiresAtMs,
    });
    if (!isSuccess(indexWrite)) {
      write(`/links/${parsed.tokenID}`, linkRecord);
      remove(`/sessions/${sessionRecord.tokenID}`);
      restoreIndex(`/characters/${characterID}`, current);
      return indexWrite || {
        success: false,
        errorMsg: "X_COMMAND_AUTH_INDEX_WRITE_FAILED",
      };
    }

    remove(`/pendingLinks/${characterID}`);
    remove(`/links/${parsed.tokenID}`);
    if (
      current &&
      current.tokenID &&
      String(current.tokenID) !== sessionRecord.tokenID
    ) {
      remove(`/sessions/${current.tokenID}`);
    }
    return {
      success: true,
      data: {
        token: sessionToken,
        characterID,
        characterName: sessionRecord.characterName,
        issuedAtMs: normalizedNowMs,
        expiresAtMs: sessionRecord.expiresAtMs,
      },
    };
  }

  function getCharacterStatus(characterID, nowMs = Date.now()) {
    const normalizedCharacterID = toPositiveInt(characterID, 0);
    const indexRecord = normalizedCharacterID
      ? read(`/characters/${normalizedCharacterID}`, null)
      : null;
    if (!indexRecord || !indexRecord.tokenID) {
      return { linked: false, characterID: normalizedCharacterID };
    }
    const record = read(`/sessions/${indexRecord.tokenID}`, null);
    const expiresAtMs = toPositiveInt(record && record.expiresAtMs, 0);
    if (
      !record ||
      record.kind !== "session" ||
      expiresAtMs <= normalizeNowMs(nowMs)
    ) {
      revokeTokenID(indexRecord.tokenID);
      return { linked: false, characterID: normalizedCharacterID };
    }
    return {
      linked: true,
      characterID: normalizedCharacterID,
      characterName: record.characterName,
      issuedAtMs: record.issuedAtMs,
      expiresAtMs,
      lastUsedAtMs: record.lastUsedAtMs,
    };
  }

  return Object.freeze({
    TABLE_NAME,
    exchangeLink,
    getCharacterStatus,
    issueForCharacter,
    issueLinkForCharacter,
    parseToken,
    revokeCharacter,
    revokeLinkTokenID,
    revokeTokenID,
    verify,
  });
}

let defaultStore = null;
function getDefaultAuthStore() {
  if (!defaultStore) {
    defaultStore = createAuthStore();
  }
  return defaultStore;
}

module.exports = {
  DEFAULT_LINK_MINUTES,
  MAX_LINK_MINUTES,
  MIN_LINK_MINUTES,
  TABLE_NAME,
  TOKEN_PREFIX,
  createAuthStore,
  getDefaultAuthStore,
  hashToken,
  parseToken,
};
