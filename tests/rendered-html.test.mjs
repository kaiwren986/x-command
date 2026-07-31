import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { BridgeAuthorizationError, chooseBridgeLink, createBridgeBootstrap, exchangeBridgeLink, isCurrentLinkGeneration, loadBridgeSession } from "../app/bridge-link.mjs";
import { groupUniverseOperations, normalizeUniverseRoute, normalizeUniverseSnapshot, normalizeUniverseTopology } from "../app/universe-data.mjs";

const appSourceUrl = new URL("../app/x-command.tsx", import.meta.url);
const cssSourceUrl = new URL("../app/globals.css", import.meta.url);
const bridgeSourceUrl = new URL("../app/bridge-link.mjs", import.meta.url);
const universeSourceUrl = new URL("../app/universe-map.tsx", import.meta.url);
const universeDataSourceUrl = new URL("../app/universe-data.mjs", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the X Command application", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>X Command .* Capsuleer Operations<\/title>/i);
  assert.match(html, />Operations</);
  assert.match(html, /Industrial Crews/);
  assert.match(html, /Interface preview/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|Building your site/i);
});

test("industrial command is site-centric and uses the authoritative bridge schema", async () => {
  const source = await readFile(appSourceUrl, "utf8");
  assert.match(source, /systems\?: LiveIndustrialSystem\[\]/);
  assert.match(source, /assignedContractIDs\?: string\[\]/);
  assert.match(source, /const industrial = isConnected \? bridge\.data\?\.industrial/);
  assert.match(source, /"assign_site"/);
  assert.match(source, /selector: selectedMiner\.contractID, siteID: site\.siteID/);
  assert.match(source, /Operational systems/);
  assert.match(source, /Assigned miner/);
  assert.match(source, /Move miner here/);
  assert.match(source, /Interface preview/);

  const crewCard = source.slice(source.indexOf("function CrewCard"), source.indexOf("function Industrial"));
  assert.doesNotMatch(crewCard, /Integrity|100%|Uitra|6h 42m/);
  assert.match(crewCard, /details\.map/);
});

test("crew mode commissions complete server-authored packages with an explicit economy quote", async () => {
  const [source, css] = await Promise.all([
    readFile(appSourceUrl, "utf8"),
    readFile(cssSourceUrl, "utf8"),
  ]);

  assert.match(source, /type LiveCrewPackage = \{/);
  for (const field of [
    "crewTypeID",
    "tierLabel",
    "composition",
    "hullCount",
    "mobilizationFeeISK",
    "refundableLossEscrowISK",
    "activePayrollISKPerHour",
    "upfrontISK",
    "allowedSecurityClasses",
  ]) {
    assert.match(source, new RegExp(field));
  }
  assert.match(source, /crewModeEnabled\?: boolean/);
  assert.match(source, /economyEnabled\?: boolean/);
  assert.match(source, /crewPackages\?: LiveCrewPackage\[\]/);
  assert.match(source, /const previewIndustrialState:[\s\S]*crewModeEnabled: true/);
  assert.match(source, /const previewIndustrialState:[\s\S]*economyEnabled: false/);
  assert.match(source, /const previewIndustrialState:[\s\S]*crewTypeID: "venture_crew"/);
  assert.match(source, /const crewModeEnabled = industrial\?\.crewModeEnabled === true/);
  assert.match(source, /const economyEnabled = industrial\?\.economyEnabled === true/);
  assert.match(source, /industrial && !crewModeEnabled \? <>/);
  assert.match(source, /crewModeEnabled && <section className="panel crew-commission-panel"/);
  assert.match(source, /crewTypeID: selectedCrewPackage\.crewTypeID/);
  assert.match(source, />\s*Commission crew\s*<\/button>/);
  assert.match(source, /Refundable loss escrow/);
  assert.match(source, /Payroll \/ hour/);
  assert.match(source, /Quote only/);
  assert.match(source, /commissioning does not charge ISK/);
  assert.match(source, /<h2 id="crew-roster-title">Crew roster<\/h2>/);
  assert.doesNotMatch(source, /<h2 id="crew-roster-title">Industrial crews<\/h2>/);
  assert.match(css, /\.crew-commission-panel\s*\{/);
  assert.match(css, /\.crew-package-facts\s*\{/);
  assert.match(css, /\.crew-pricing-note\.pricing-quoted strong\s*\{/);
});

test("industrial controls preserve the full contract lifecycle", async () => {
  const source = await readFile(appSourceUrl, "utf8");
  for (const label of ["Hire miner", "Hire hauler", "Collect cargo", "Pause", "Standby", "Return home", "Withdraw", "Dismiss contract", "Delivery destination"]) {
    assert.match(source, new RegExp(label));
  }
  assert.match(source, /formatExpiry\(contract\.expiresAtMs, isPreview\)/);
  assert.match(source, /contract\.phase \|\| contract\.state/);
  assert.match(source, /contractLocation\(contract\)/);
  assert.match(source, /assignableMiners = miners\.filter\(\(contract\) => contract\.state\.toLowerCase\(\) === "active"\)/);
  assert.match(source, /activeContracts = contracts\.filter/);
  assert.match(source, /for \(const contract of activeContracts\)/);
  assert.doesNotMatch(source, /Promise\.all\(contracts\.map/);
  assert.match(source, /destinationStationID\?: number \| null/);
  assert.match(source, /committedDestination\?\.snapshot === destinationSnapshot/);
  assert.match(source, /if \(committed\) \{\s*setDestinations/);
  assert.doesNotMatch(source, /id: "industrial"[^\n]+badge:/);
});

test("site controls remain accessible and responsive", async () => {
  const [source, css] = await Promise.all([readFile(appSourceUrl, "utf8"), readFile(cssSourceUrl, "utf8")]);
  assert.match(source, /aria-label="Systems with industrial mining sites"/);
  assert.match(source, /aria-pressed=\{selected\}/);
  assert.match(source, /htmlFor="miner-select"/);
  assert.match(source, /aria-busy=\{Boolean\(pendingKey\) \|\| bridgeBusy\}/);
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /role="progressbar"[\s\S]*aria-valuenow=\{value\}/);
  assert.match(source, /className="table-link" onClick/);
  assert.match(source, /aria-expanded=\{navOpen\} aria-controls="x-command-navigation"/);
  assert.match(css, /button:focus-visible/);
  assert.match(css, /\.industrial-operations\s*\{/);
  assert.match(css, /grid-template-columns: minmax\(240px, 0\.42fr\) minmax\(0, 1fr\)/);
  assert.match(css, /@media \(max-width: 980px\)[\s\S]*\.industrial-operations \{ grid-template-columns: 1fr; \}/);
  assert.match(css, /\.action-constraint\s*\{/);
});

test("character links exchange fragment credentials for an HttpOnly browser session", async () => {
  const [source, bridgeSource] = await Promise.all([readFile(appSourceUrl, "utf8"), readFile(bridgeSourceUrl, "utf8")]);
  assert.match(source, /const bridgeLinkStorageKey = "x-command\.link"/);
  assert.match(bridgeSource, /const queryLink = incomingApi && incomingToken \? \{ apiBase: incomingApi, token: incomingToken \} : null/);
  assert.match(bridgeSource, /return queryLink \|\| storedLink \|\| legacyLink \|\| null/);
  assert.match(source, /new URLSearchParams\(window\.location\.hash\.replace\(\/\^#\/, ""\)\)/);
  assert.match(source, /initialBridgeBootstrap\.load\(normalizedApiBase, token\)/);
  assert.match(source, /queueMicrotask\(\(\) => \{\s*void connectBridge\(apiBase, candidate\.token, true\)/);
  assert.doesNotMatch(source.slice(source.indexOf("useEffect(() => {"), source.indexOf("const refreshBridge")), /cancelled/);
  assert.match(source, /parsed\.username \|\| parsed\.password/);
  assert.match(source, /parsed\.pathname !== "\/" \|\| parsed\.search \|\| parsed\.hash/);
  assert.match(source, /parsed\.origin !== window\.location\.origin/);
  assert.match(source, /return parsed\.origin/);
  assert.match(source, /JSON\.stringify\(\{ apiBase \}\)/);
  assert.doesNotMatch(source, /JSON\.stringify\(\{ apiBase, token:/);
  assert.doesNotMatch(source, /incomingApi \|\| window\.localStorage\.getItem/);
  assert.doesNotMatch(source, /incomingToken \|\| window\.localStorage\.getItem/);
  assert.match(source, /response\.status === 401[\s\S]*expireBridgeLink/);
  assert.match(source, /removeItem\(bridgeLinkStorageKey\)/);

  const stored = { apiBase: "https://trusted.example/", token: "saved-token" };
  assert.deepEqual(chooseBridgeLink("https://attacker.example/", "", stored, "", ""), stored);
  assert.deepEqual(chooseBridgeLink("", "attacker-token", stored, "", ""), stored);
  assert.deepEqual(chooseBridgeLink("https://new.example/", "new-token", stored, "", ""), { apiBase: "https://new.example/", token: "new-token" });
});

test("Strict Mode bootstrap shares one exchange while effects are replayed", async () => {
  let releaseExchange;
  let exchangeCount = 0;
  let sessionCount = 0;
  const exchangeGate = new Promise((resolve) => { releaseExchange = resolve; });
  const bootstrap = createBridgeBootstrap(
    async () => {
      exchangeCount += 1;
      await exchangeGate;
    },
    async (_apiBase, token) => {
      sessionCount += 1;
      assert.equal(token, "");
      return { character: { characterName: "Strict Pilot" } };
    },
  );
  const first = bootstrap.load("http://127.0.0.1:26500", "one-time");
  const replay = bootstrap.load("http://127.0.0.1:26500", "");
  assert.strictEqual(first, replay);
  releaseExchange();
  assert.deepEqual(await replay, { character: { characterName: "Strict Pilot" } });
  assert.equal(exchangeCount, 1);
  assert.equal(sessionCount, 1);
});

test("bridge session loader binds the token to the selected API and classifies 401", async () => {
  let request = null;
  const data = { character: { characterName: "Test Pilot" } };
  const loaded = await loadBridgeSession("https://trusted.example/", "bound-token", async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.deepEqual(loaded, data);
  assert.equal(request.url, "https://trusted.example/api/v1/session");
  assert.equal(request.init.headers.authorization, "Bearer bound-token");
  assert.equal(request.init.credentials, "include");

  await loadBridgeSession("https://trusted.example/", "", async (_url, init) => {
    assert.equal("authorization" in init.headers, false);
    assert.equal(init.credentials, "include");
    return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "content-type": "application/json" } });
  });

  await assert.rejects(
    loadBridgeSession("https://trusted.example", "expired", async () => new Response(JSON.stringify({ error: { message: "Expired" } }), { status: 401, headers: { "content-type": "application/json" } })),
    BridgeAuthorizationError,
  );
});

test("forgetting a character link invalidates late asynchronous completions", () => {
  const operationGeneration = 4;
  assert.equal(isCurrentLinkGeneration(operationGeneration, operationGeneration), true);
  assert.equal(isCurrentLinkGeneration(operationGeneration, operationGeneration + 1), false);
});

test("mutations reconcile with a fresh session on success and failure", async () => {
  const source = await readFile(appSourceUrl, "utf8");
  const actionSource = source.slice(source.indexOf("const runIndustrialAction"), source.indexOf("const forgetBridge"));
  assert.match(actionSource, /const refreshed = await refreshBridge\(false, true\)/);
  assert.match(actionSource, /catch \(error\)[\s\S]*const refreshed = await refreshBridge\(false, true\)/);
  assert.match(source, /sessionRequestGeneration = useRef\(0\)/);
  assert.match(source, /refreshInFlight\.current \|\| mutationInFlight\.current/);
  assert.match(source, /requestGeneration !== sessionRequestGeneration\.current/);
  assert.match(actionSource, /const activeLinkGeneration = linkGeneration\.current/);
  const successfulRefresh = actionSource.slice(actionSource.indexOf("const refreshed = await refreshBridge(false, true)"), actionSource.indexOf("} catch (error)"));
  assert.match(successfulRefresh, /isCurrentLinkGeneration\(activeLinkGeneration, linkGeneration\.current\)/);
  const failedRefresh = actionSource.slice(actionSource.indexOf("} catch (error)"));
  assert.match(failedRefresh, /await refreshBridge\(false, true\)[\s\S]*isCurrentLinkGeneration\(activeLinkGeneration, linkGeneration\.current\)/);
  assert.match(source, /disabled=\{forgetDisabled\}[\s\S]*Forget saved link/);
  assert.match(source, /\/api\/v1\/auth\/logout/);
  assert.match(source, /credentials: "include"/);
  assert.match(source, /initialBridgeBootstrap\.clear\(\)/);
  assert.match(source, /<Settings notify=\{setToast\} bridge=\{bridge\} bridgeBusy=\{bridgeBusy\}/);
  assert.match(source, /const refreshEverything = useCallback[\s\S]*setRefreshRevision/);
  assert.match(source, /className="button ghost chrome-refresh"[\s\S]*onClick=\{\(\) => void refreshEverything\(\)\}/);
  assert.equal((source.match(/>\s*Refresh\s*<\/button>/g) || []).length, 1);
  assert.doesNotMatch(source, /Refresh sites/);
});

test("connected screens hide preview records and expose authoritative constraints", async () => {
  const source = await readFile(appSourceUrl, "utf8");
  assert.match(source, /commandBlockReason[\s\S]*Industrial hirelings are disabled in the server configuration/);
  assert.match(source, /The linked character is offline\. Industrial status is read only/);
  assert.match(source, /Dock the linked character before hiring a crew/);
  assert.match(source, /isPreview \? <>[\s\S]*Authoritative adapter status/);
  assert.doesNotMatch(source, /Live contract offers are not exposed by the bridge yet/);
  assert.doesNotMatch(source, /Live Universe signal telemetry is not exposed by the bridge yet/);
  assert.match(source, /moduleExplicitlyDisabled \? "Industrial hirelings are disabled"/);
  assert.match(source, /contractStatusTone/);
  assert.match(source, /recovery\|required\|failed/);
});

test("universe topology normalization accepts the EveJS graph and removes duplicate lanes", () => {
  const topology = normalizeUniverseTopology({
    success: true,
    data: {
      version: "static-test",
      systems: [
        { solarSystemID: 30000142, solarSystemName: "Jita", position: { x: 10, z: 20 }, security: 0.9, regionID: 10000002 },
        { systemID: 30000144, systemName: "Perimeter", x: 30, z: 40, securityStatus: 1 },
      ],
      connections: [
        { fromSolarSystemID: 30000142, toSolarSystemID: 30000144 },
        { fromSystemID: 30000144, toSystemID: 30000142, gateID: 5002 },
      ],
      stations: [
        { stationID: 60003760, stationName: "Jita IV - Moon 4", solarSystemID: 30000142 },
      ],
    },
  });

  assert.equal(topology.version, "static-test");
  assert.equal(topology.systems.length, 2);
  assert.equal(topology.edges.length, 1);
  assert.deepEqual(topology.edges[0], { fromSystemID: 30000142, toSystemID: 30000144, gateID: 5002 });
  assert.deepEqual(topology.stations[0], { stationID: 60003760, stationName: "Jita IV - Moon 4", systemID: 30000142 });
});

test("universe snapshot adapts sanitized industrial contracts without inventing a location", () => {
  const snapshot = normalizeUniverseSnapshot({
    success: true,
    data: {
      character: { solarSystemID: 30000142 },
      contracts: [
        {
          contractID: "crew-17",
          contractKind: "mining_crew",
          crewName: "Venture Crew #0003",
          displayName: "Venture Crew #0003",
          shipName: "Carpon Austrenald",
          pilotName: "Carpon Austrenald",
          role: "miner",
          hullCount: 4,
          phase: "travelling",
          assignedSiteID: 40342620,
          assignedSiteName: "Uitra VII - Asteroid Belt 1",
          assignedSystemID: 30030141,
          assignedSystemName: "Uitra",
          navigation: { currentSystemID: 30000144, routeSystemIDs: [30000144, 30000142], routeIndex: 0 },
          homeStationID: 60003760,
        },
        { contractID: "crew-18", shipName: "Unlocated Crew", role: "hauler" },
      ],
    },
  });

  assert.equal(snapshot.characterSystemID, 30000142);
  assert.equal(snapshot.assets[0].name, "Venture Crew #0003");
  assert.equal(snapshot.assets[0].hullCount, 4);
  assert.equal(snapshot.assets[0].assignedSiteID, 40342620);
  assert.equal(snapshot.assets[0].assignedSiteName, "Uitra VII - Asteroid Belt 1");
  assert.equal(snapshot.assets[0].assignedSystemName, "Uitra");
  assert.equal(snapshot.assets[0].systemID, 30000144);
  assert.deepEqual(snapshot.assets[0].routeSystemIDs, [30000144, 30000142]);
  assert.equal(snapshot.assets[1].systemID, null);
});

test("universe operations group crew contracts by assigned site without exposing ships", () => {
  const operations = groupUniverseOperations([
    {
      assetID: "crew-1",
      name: "Venture Crew #0003",
      assignedSiteID: 40342620,
      assignedSiteName: "Uitra VII - Asteroid Belt 1",
      assignedSystemID: 30030141,
      assignedSystemName: "Uitra",
    },
    {
      assetID: "crew-2",
      name: "Venture Crew #0004",
      assignedSiteID: 40342620,
      assignedSiteName: "Uitra VII - Asteroid Belt 1",
      assignedSystemID: 30030141,
      assignedSystemName: "Uitra",
    },
  ]);

  assert.equal(operations.length, 1);
  assert.equal(operations[0].operationID, "site:40342620");
  assert.equal(operations[0].name, "Uitra VII - Asteroid Belt 1");
  assert.deepEqual(operations[0].crews.map((crew) => crew.name), ["Venture Crew #0003", "Venture Crew #0004"]);
});

test("an assigned travelling crew marker follows its current system", () => {
  const operations = groupUniverseOperations([
    {
      assetID: "crew-2-transit",
      name: "Venture Crew #0005",
      systemID: 30000144,
      assignedSiteID: 40342620,
      assignedSiteName: "Uitra VII - Asteroid Belt 1",
      assignedSystemID: 30030141,
      assignedSystemName: "Uitra",
      destinationSystemID: 30000120,
      routeSystemIDs: [30000144, 30000142, 30000120],
      state: "in_transit",
    },
  ]);

  assert.equal(operations.length, 1);
  assert.equal(operations[0].operationID, "site:40342620");
  assert.equal(operations[0].systemID, 30000144);
  assert.equal(operations[0].crews[0].systemID, 30000144);
});

test("a travelling crew remains mapped under a stable transit operation", () => {
  const operations = groupUniverseOperations([
    {
      assetID: "crew-3",
      name: "Venture Crew #0003",
      systemID: 30030141,
      assignedSiteID: null,
      assignedSystemID: null,
      destinationSystemID: 30000120,
      routeSystemIDs: [30030141, 30000142, 30000120],
      state: "in_transit",
    },
  ]);

  assert.equal(operations.length, 1);
  assert.equal(operations[0].operationID, "transit:30000120");
  assert.equal(operations[0].operationKind, "transit");
  assert.equal(operations[0].systemID, 30030141);
  assert.equal(operations[0].destinationSystemID, 30000120);
  assert.equal(operations[0].crews[0].name, "Venture Crew #0003");
});

test("universe route normalization preserves the authoritative server path", () => {
  assert.deepEqual(
    normalizeUniverseRoute({ success: true, data: { from: 1, to: 3, path: [{ systemID: 1 }, { systemID: 2 }, { systemID: 3 }] } }),
    { systemIDs: [1, 2, 3], jumps: 2, fromSystemID: 1, toSystemID: 3 },
  );
});

test("one-time bridge exchange keeps the link token out of the returned session", async () => {
  let request = null;
  const exchanged = await exchangeBridgeLink("http://127.0.0.1:26500/", "one-time-token", async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ success: true, data: { characterID: 7 } }), { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.deepEqual(exchanged, { characterID: 7 });
  assert.equal(request.url, "http://127.0.0.1:26500/api/v1/auth/exchange");
  assert.equal(request.init.credentials, "include");
  assert.deepEqual(JSON.parse(request.init.body), { token: "one-time-token" });
  assert.equal("authorization" in request.init.headers, false);
});

test("universe map uses the scoped read endpoints and existing destination command", async () => {
  const [appSource, universeSource, universeDataSource, css] = await Promise.all([
    readFile(appSourceUrl, "utf8"),
    readFile(universeSourceUrl, "utf8"),
    readFile(universeDataSourceUrl, "utf8"),
    readFile(cssSourceUrl, "utf8"),
  ]);

  assert.match(appSource, /active === "universe" && <UniverseMap/);
  assert.match(universeSource, /"\/api\/v1\/universe\/topology"/);
  assert.match(universeSource, /"\/api\/v1\/universe\/snapshot"/);
  assert.match(universeSource, /\/api\/v1\/universe\/route\?from=\$\{encodeURIComponent\(fromSystemID\)\}&to=\$\{encodeURIComponent\(toSystemID\)\}/);
  assert.match(universeSource, /calculateRoute\(capturedOriginID, capturedSystemID\)/);
  assert.match(universeSource, /onAction\("destination", \{\s*selector: capturedAsset\.contractID,\s*destination: String\(capturedStation\.stationID\)/);
  assert.match(universeSource, /route\.fromSystemID === routeSourceSystemID[\s\S]*route\.toSystemID === selectedSystem\.systemID/);
  assert.doesNotMatch(universeSource, /The route will be checked automatically when you issue the order/);
  assert.match(universeSource, /DEMO TOPOLOGY/);
  assert.match(universeSource, /role="tree" aria-label="Owned operations and their crews"/);
  assert.match(universeSource, /role="group" aria-label=\{`Crews assigned to/);
  assert.match(universeSource, /onDoubleClick=\{handleDoubleClick\}/);
  assert.match(universeSource, /MAP_MAX_ZOOM_MULTIPLIER = 2_048/);
  assert.match(universeSource, /drawableSystemIDs[\s\S]*topology\.edges/);
  assert.match(universeSource, /connectedSystemCount\.toLocaleString\(\)\} systems/);
  assert.match(universeSource, /onDoubleClick=\{\(\) => focusOperation\(operation\)\}/);
  assert.match(universeSource, /role="listbox" aria-label="Searchable solar systems"/);
  assert.match(universeSource, /tabIndex=\{0\}[\s\S]*onKeyDown=\{handleKeyDown\}/);
  assert.match(universeSource, /setInterval[\s\S]*10_000/);
  assert.match(universeDataSource, /Contracts without a[\s\S]*precise system remain in the accessible roster but are never plotted/);
  assert.match(css, /\.universe-canvas\s*\{/);
  assert.match(css, /touch-action: none/);
  assert.match(css, /\.universe-crew-tree\s*\{/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.universe-command-rail,[\s\S]*\.universe-lower-grid \{ grid-template-columns: 1fr; \}/);
});

test("healthy connection state and screen purpose are presented once", async () => {
  const [appSource, universeSource] = await Promise.all([
    readFile(appSourceUrl, "utf8"),
    readFile(universeSourceUrl, "utf8"),
  ]);

  assert.match(appSource, /if \(bridge\.mode === "connected"\) return null/);
  assert.match(appSource, /\{toast && <div className="toast"/);
  assert.match(appSource, /<h1 className="chrome-title">\{activeLabel\}<\/h1>/);
  assert.match(appSource, /sidebar-footer sidebar-status connection-/);
  assert.match(appSource, /label: linkedOnline \? "Online" : "Offline"/);
  assert.doesNotMatch(appSource, /<h1>\{title\}<\/h1>|title="Industrial crews"|title="Operations"/);
  assert.doesNotMatch(appSource, /COMMAND ACKNOWLEDGED|Bridge linked|Command state|Universe Intel/);
  assert.doesNotMatch(appSource.slice(appSource.indexOf("const navigate ="), appSource.indexOf("return (", appSource.indexOf("const navigate ="))), /setToast/);

  assert.doesNotMatch(universeSource, /Live topology|Empire command network|Command authority|Accessible navigator|mapped operation/);
  assert.doesNotMatch(universeSource, /<h1>Universe map<\/h1>|>Retry<\/button>/);
  assert.match(universeSource, /\[bridge\.apiBase, bridge\.data\?\.character\.solarSystemID, bridge\.mode, bridge\.token, loadSnapshot, refreshRevision\]/);
  assert.match(universeSource, /loadState === "ready" && loadMessage/);
});
