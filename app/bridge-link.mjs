export class BridgeAuthorizationError extends Error {}

export function isCurrentLinkGeneration(startedGeneration, currentGeneration) {
  return startedGeneration === currentGeneration;
}

export function chooseBridgeLink(incomingApi, incomingToken, storedLink, legacyApi, legacyToken) {
  const queryLink = incomingApi && incomingToken ? { apiBase: incomingApi, token: incomingToken } : null;
  const legacyLink = legacyApi && legacyToken ? { apiBase: legacyApi, token: legacyToken } : null;
  return queryLink || storedLink || legacyLink || null;
}

function buildBridgeHeaders(token, extraHeaders = {}) {
  const headers = { accept: "application/json", ...extraHeaders };
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

export async function exchangeBridgeLink(apiBase, token, fetchImplementation = fetch) {
  const response = await fetchImplementation(`${apiBase.replace(/\/$/, "")}/api/v1/auth/exchange`, {
    method: "POST",
    headers: buildBridgeHeaders("", { "content-type": "application/json" }),
    body: JSON.stringify({ token }),
    credentials: "include",
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    throw new BridgeAuthorizationError(payload.error?.message || "This character link has expired.");
  }
  if (!response.ok || payload.success !== true) {
    throw new Error(payload.error?.message || "The EveJS bridge could not establish a browser session.");
  }
  return payload.data || {};
}

export async function loadBridgeSession(apiBase, token, fetchImplementation = fetch) {
  const response = await fetchImplementation(`${apiBase.replace(/\/$/, "")}/api/v1/session`, {
    headers: buildBridgeHeaders(token),
    credentials: "include",
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    throw new BridgeAuthorizationError(payload.error?.message || "This character link has expired.");
  }
  if (!response.ok || payload.success !== true || !payload.data) {
    throw new Error(payload.error?.message || "The EveJS bridge rejected this character link.");
  }
  return payload.data;
}

export function createBridgeBootstrap(
  exchangeImplementation = exchangeBridgeLink,
  sessionImplementation = loadBridgeSession,
) {
  let pending = null;
  return {
    load(apiBase, oneTimeToken) {
      if (pending?.apiBase === apiBase) return pending.promise;
      const promise = oneTimeToken
        ? exchangeImplementation(apiBase, oneTimeToken)
          .then(() => sessionImplementation(apiBase, ""))
        : sessionImplementation(apiBase, "");
      pending = { apiBase, promise };
      return promise;
    },
    clear() {
      pending = null;
    },
  };
}
