"use strict";

const path = require("path");
const config = require(path.join(__dirname, "../../config"));
const { getDefaultAuthStore } = require(path.join(__dirname, "./xCommandAuth"));

function toPositiveInt(value, fallback = 0) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : fallback;
}

function parseConfiguredUrl(value, label) {
  const raw = String(value || "").trim();
  if (!raw) {
    return { success: false, message: `${label} is not configured.` };
  }
  try {
    const parsed = new URL(raw);
    if (!/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]+\/?$/.test(raw)) {
      return {
        success: false,
        message: `${label} must contain only an origin, without a path, query, or fragment.`,
      };
    }
    if (parsed.username || parsed.password) {
      return {
        success: false,
        message: `${label} must not include URL credentials.`,
      };
    }
    const localHttp = parsed.protocol === "http:" &&
      ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !localHttp) {
      return { success: false, message: `${label} must use HTTPS unless it is loopback-only.` };
    }
    return { success: true, url: new URL(`${parsed.origin}/`) };
  } catch {
    return { success: false, message: `${label} is not a valid absolute URL.` };
  }
}

function getDefaultLocalUrl(sourceConfig = config) {
  const configuredHost = String(
    sourceConfig.xCommandApiBindHost || "127.0.0.1",
  ).trim();
  const host = ["", "0.0.0.0", "::"].includes(configuredHost)
    ? "127.0.0.1"
    : configuredHost === "::1"
      ? "[::1]"
      : configuredHost;
  const port = Math.max(
    1,
    Math.min(65535, toPositiveInt(sourceConfig.xCommandApiPort, 26500)),
  );
  return `http://${host}:${port}/`;
}

function resolveInterfaceUrl(sourceConfig = config) {
  const configured = String(sourceConfig.xCommandPublicUrl || "").trim();
  return parseConfiguredUrl(
    configured || getDefaultLocalUrl(sourceConfig),
    "xCommandPublicUrl",
  );
}

function resolveApiUrl(sourceConfig, interfaceUrl) {
  const configured = String(sourceConfig.xCommandApiPublicUrl || "").trim();
  return parseConfiguredUrl(
    configured || new URL("/", interfaceUrl).toString(),
    "xCommandApiPublicUrl",
  );
}

function executeXCommandChatCommand(session, argumentText = "", options = {}) {
  const sourceConfig = options.config || config;
  if (sourceConfig.xCommandEnabled !== true) {
    return { success: false, message: "X Command is disabled on this server." };
  }
  const characterID = toPositiveInt(session && session.characterID, 0);
  if (!characterID) {
    return { success: false, message: "Select a character before opening X Command." };
  }
  const authStore = options.authStore || getDefaultAuthStore();
  const command = String(argumentText || "").trim().toLowerCase() || "open";
  if (["help", "?"].includes(command)) {
    return { success: true, message: "X Command: /x opens a fresh one-click character link; /x status shows its expiry; /x reset revokes it." };
  }
  if (command === "status") {
    const status = authStore.getCharacterStatus(characterID, options.nowMs);
    return {
      success: true,
      message: status.linked
        ? `X Command is linked to ${status.characterName}. The current link expires ${new Date(status.expiresAtMs).toISOString()}. Use /x to replace it or /x reset to revoke it.`
        : "This character does not have an active X Command link. Use /x to create one.",
    };
  }
  if (command === "reset") {
    const revoked = authStore.revokeCharacter(characterID);
    return revoked && revoked.success === true
      ? { success: true, message: "X Command link revoked. Use /x whenever you want a new one." }
      : { success: false, message: "EveJS could not revoke the X Command link." };
  }
  if (command !== "open") {
    return { success: false, message: "Usage: /x [open|status|reset]" };
  }

  const interfaceUrl = resolveInterfaceUrl(sourceConfig);
  if (!interfaceUrl.success) {
    return { success: false, message: interfaceUrl.message };
  }
  const apiUrl = resolveApiUrl(sourceConfig, interfaceUrl.url);
  if (!apiUrl.success) {
    return { success: false, message: apiUrl.message };
  }
  const issued = authStore.issueLinkForCharacter({
    characterID,
    characterName: String(session.characterName || session.charname || `Character ${characterID}`),
  }, options.nowMs);
  if (!issued || issued.success !== true) {
    return { success: false, message: "EveJS could not create the X Command character link." };
  }
  const fragment = new URLSearchParams(interfaceUrl.url.hash.replace(/^#/, ""));
  fragment.set("xc_api", apiUrl.url.toString());
  fragment.set("xc_token", issued.data.token);
  interfaceUrl.url.hash = fragment.toString();
  return {
    success: true,
    message:
      `Open X Command for ${issued.data.characterName}: ${interfaceUrl.url.toString()} ` +
      "This one-time sign-in link expires shortly. An already signed-in browser stays connected until this link is opened.",
  };
}

module.exports = {
  executeXCommandChatCommand,
  getDefaultLocalUrl,
  parseConfiguredUrl,
  resolveApiUrl,
  resolveInterfaceUrl,
};
