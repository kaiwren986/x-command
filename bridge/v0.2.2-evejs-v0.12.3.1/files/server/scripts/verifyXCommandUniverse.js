"use strict";

const assert = require("assert");
const path = require("path");

const {
  createUniverseAdapter,
} = require(path.join(
  __dirname,
  "../src/services/xCommand/xCommandUniverseAdapter",
));
const {
  __testHooks: {
    handleRequest,
  },
} = require(path.join(__dirname, "../src/_secondary/xCommand/server"));
const sessionRegistry = require(path.join(
  __dirname,
  "../src/services/chat/sessionRegistry",
));

function makeWorldData() {
  const counters = {
    getSolarSystems: 0,
    getStations: 0,
    getStargatesForSystem: 0,
  };
  const systems = [
    {
      solarSystemID: 10,
      solarSystemName: "Alpha",
      constellationID: 100,
      regionID: 1000,
      factionID: 500001,
      security: 0.9,
      securityClass: "A",
      position: { x: 1, y: 2, z: 3 },
      internalSecret: "must-not-leak",
    },
    {
      solarSystemID: 20,
      solarSystemName: "Beta",
      constellationID: 100,
      regionID: 1000,
      factionID: 500001,
      security: 0.5,
      securityClass: "B",
      position: { x: 4, y: 5, z: 6 },
    },
    {
      solarSystemID: 30,
      solarSystemName: "Gamma",
      constellationID: 200,
      regionID: 2000,
      security: -0.2,
      securityClass: "F",
      position: { x: 7, y: 8, z: 9 },
    },
  ];
  const systemsByID = new Map(
    systems.map((system) => [system.solarSystemID, system]),
  );
  const gatesBySystem = new Map([
    [10, [{
      itemID: 1001,
      destinationID: 2001,
      destinationSolarSystemID: 20,
      hiddenRuntimeState: "must-not-leak",
    }]],
    [20, [{
      itemID: 2001,
      destinationID: 1001,
      destinationSolarSystemID: 10,
    }]],
    [30, []],
  ]);
  const stations = [{
    stationID: 6001,
    stationName: "Alpha Trade Hub",
    solarSystemID: 10,
    constellationID: 100,
    regionID: 1000,
    stationTypeID: 1531,
    corporationID: 999,
    dockingSecret: "must-not-leak",
  }];
  return {
    counters,
    getSolarSystemByID(solarSystemID) {
      return systemsByID.get(Number(solarSystemID)) || null;
    },
    getSolarSystems() {
      counters.getSolarSystems += 1;
      return systems;
    },
    getStargatesForSystem(solarSystemID) {
      counters.getStargatesForSystem += 1;
      return gatesBySystem.get(Number(solarSystemID)) || [];
    },
    getStations() {
      counters.getStations += 1;
      return stations;
    },
  };
}

function makeAdapter(overrides = {}) {
  const sourceWorldData = overrides.worldData || makeWorldData();
  const listCalls = [];
  const contractService = overrides.contractService || {
    listForCharacter(characterID) {
      listCalls.push(characterID);
      return {
        success: true,
        data: {
          enabled: true,
          contracts: [
            {
              contractID: "owned-contract",
              ownerCharacterID: characterID,
              contractKind: "mining_crew",
              role: "miner",
              state: "active",
              order: "standby",
              crewName: "Owned Crew",
              assignedSystemID: 10,
              tokenHash: "must-not-leak",
            },
            {
              contractID: "foreign-contract",
              ownerCharacterID: characterID + 1,
              contractKind: "mining_crew",
              role: "miner",
              state: "active",
              order: "standby",
              crewName: "Foreign Crew",
            },
          ],
        },
      };
    },
  };
  const adapter = createUniverseAdapter({
    worldData: sourceWorldData,
    marketTopology: overrides.marketTopology || {
      getShortestPath(fromSolarSystemID, toSolarSystemID) {
        if (fromSolarSystemID === 10 && toSolarSystemID === 20) {
          return [10, 20];
        }
        return fromSolarSystemID === toSolarSystemID
          ? [fromSolarSystemID]
          : [];
      },
    },
    mapTelemetryState: overrides.mapTelemetryState || {
      listSolarSystemVisits(characterID) {
        assert.strictEqual(characterID, 9001);
        return [{
          lastDateTime: "123",
          lastDateTimeMs: 777,
          solarSystemID: 10,
          visits: 3,
        }];
      },
      listSolarSystemVisitRows() {
        throw new Error("Snapshot must use the ownership-scoped visit reader.");
      },
      msFromFiletime() {
        throw new Error("Stored visit milliseconds should not need conversion.");
      },
    },
    findSessionByCharacterID: overrides.findSessionByCharacterID || ((characterID) => ({
      characterID,
      characterName: "Test Pilot",
      stationid: 6001,
      _space: {
        systemID: 10,
        shipID: 7001,
      },
    })),
    contractService,
    siteCatalog: overrides.siteCatalog || {
      describeSite() {
        return null;
      },
      describeSystem(systemID) {
        return {
          systemID,
          systemName: sourceWorldData.getSolarSystemByID(systemID)?.solarSystemName || "",
        };
      },
    },
    now: () => 1000,
  });
  return { adapter, listCalls, worldData: sourceWorldData };
}

function verifyTopologyIsSanitizedCachedAndImmutable() {
  const { adapter, worldData } = makeAdapter();
  const first = adapter.getTopology();
  const second = adapter.getTopology();
  assert.strictEqual(first.success, true);
  assert.strictEqual(first.data, second.data);
  assert.strictEqual(worldData.counters.getSolarSystems, 1);
  assert.strictEqual(worldData.counters.getStations, 1);
  assert.strictEqual(worldData.counters.getStargatesForSystem, 3);
  assert.deepStrictEqual(first.data.counts, {
    systems: 3,
    connectedSystems: 2,
    connections: 1,
    stations: 1,
  });
  assert.deepStrictEqual(first.data.connections[0], {
    fromSolarSystemID: 10,
    toSolarSystemID: 20,
    fromStargateID: 1001,
    toStargateID: 2001,
  });
  assert.strictEqual(first.data.systems[0].hasStargateConnection, true);
  assert.strictEqual(first.data.systems[2].hasStargateConnection, false);
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(first.data.systems[0], "internalSecret"),
    false,
  );
  assert.deepStrictEqual(first.data.stations[0], {
    stationID: 6001,
    stationName: "Alpha Trade Hub",
    solarSystemID: 10,
    constellationID: 100,
    regionID: 1000,
    stationTypeID: 1531,
  });
  assert.strictEqual(Object.isFrozen(first.data), true);
  assert.strictEqual(Object.isFrozen(first.data.systems), true);
  assert.strictEqual(Object.isFrozen(first.data.systems[0].position), true);
  assert.match(first.data.topologyVersion, /^[a-f0-9]{16}$/);
}

function verifyShortestRouteResponses() {
  const { adapter } = makeAdapter();
  const route = adapter.getRoute(10, 20);
  assert.strictEqual(route.success, true);
  assert.strictEqual(route.data.reachable, true);
  assert.strictEqual(route.data.jumps, 1);
  assert.deepStrictEqual(route.data.systemIDs, [10, 20]);
  assert.strictEqual(route.data.systems[1].solarSystemName, "Beta");

  const unreachable = adapter.getRoute(10, 30);
  assert.strictEqual(unreachable.success, true);
  assert.strictEqual(unreachable.data.reachable, false);
  assert.strictEqual(unreachable.data.jumps, null);
  assert.deepStrictEqual(unreachable.data.systemIDs, []);

  assert.strictEqual(adapter.getRoute(0, 20).success, false);
  assert.strictEqual(
    adapter.getRoute(10, 999).errorMsg,
    "X_COMMAND_UNIVERSE_SYSTEM_NOT_FOUND",
  );
}

function verifySnapshotIsCharacterScopedAndPureRead() {
  let sessionLookupCharacterID = 0;
  const sourceWorldData = makeWorldData();
  const { adapter, listCalls } = makeAdapter({
    worldData: sourceWorldData,
    findSessionByCharacterID(characterID, lookupOptions) {
      sessionLookupCharacterID = characterID;
      assert.deepStrictEqual(lookupOptions, { indexedOnly: true });
      return {
        characterID,
        characterName: "Test Pilot",
        stationid: 6001,
        _space: { systemID: 10, shipID: 7001 },
      };
    },
  });
  const result = adapter.getSnapshot(9001, {
    authRecord: {
      characterID: 9001,
      characterName: "Fallback Name",
      tokenHash: "must-not-leak",
    },
  });
  assert.strictEqual(result.success, true);
  assert.strictEqual(sessionLookupCharacterID, 9001);
  assert.deepStrictEqual(listCalls, [9001]);
  assert.strictEqual(sourceWorldData.counters.getSolarSystems, 0);
  assert.strictEqual(sourceWorldData.counters.getStations, 0);
  assert.strictEqual(sourceWorldData.counters.getStargatesForSystem, 0);
  assert.deepStrictEqual(result.data.character, {
    characterID: 9001,
    characterName: "Test Pilot",
    online: true,
    docked: true,
    dockedLocationID: 6001,
    solarSystemID: 10,
    shipID: 7001,
    solarSystemName: "Alpha",
  });
  assert.deepStrictEqual(result.data.visits, [{
    solarSystemID: 10,
    solarSystemName: "Alpha",
    visits: 3,
    lastVisitedAtMs: 777,
  }]);
  assert.strictEqual(result.data.industrial.contracts.length, 1);
  assert.strictEqual(
    result.data.industrial.contracts[0].contractID,
    "owned-contract",
  );
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(
      result.data.industrial.contracts[0],
      "tokenHash",
    ),
    false,
  );
  assert.strictEqual(result.data.serverTimeMs, 1000);
}

function verifyIndexedSessionLookupAvoidsFallbackScan() {
  const unindexed = {
    socket: { destroyed: false },
    characterID: 0,
  };
  sessionRegistry.register(unindexed);
  unindexed.characterID = 99117;
  try {
    assert.strictEqual(
      sessionRegistry.findSessionByCharacterID(99117),
      unindexed,
    );
    assert.strictEqual(
      sessionRegistry.findSessionByCharacterID(99117, { indexedOnly: true }),
      null,
    );
  } finally {
    sessionRegistry.unregister(unindexed);
  }
}

function createResponseRecorder() {
  return {
    headers: {},
    statusCode: 0,
    body: "",
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      for (const [name, value] of Object.entries(headers)) {
        this.headers[String(name).toLowerCase()] = value;
      }
    },
    end(body = "") {
      this.body = String(body || "");
    },
  };
}

async function requestUniverse(url, universeAdapter, headers = {}) {
  const req = {
    method: "GET",
    url,
    headers: {
      authorization: "Bearer test",
      ...headers,
    },
  };
  const res = createResponseRecorder();
  await handleRequest(req, res, {
    authStore: {
      verify() {
        return {
          success: true,
          data: {
            tokenID: "test-token",
            characterID: 9001,
            characterName: "Test Pilot",
          },
        };
      },
    },
    universeAdapter,
  });
  return res;
}

async function verifyHttpEndpoints() {
  const calls = [];
  const universeAdapter = {
    getTopology() {
      calls.push(["topology"]);
      return {
        success: true,
        data: {
          topologyVersion: "abc123",
          systems: [],
          connections: [],
          stations: [],
        },
      };
    },
    getRoute(fromSolarSystemID, toSolarSystemID) {
      calls.push(["route", fromSolarSystemID, toSolarSystemID]);
      return {
        success: true,
        data: {
          fromSolarSystemID: Number(fromSolarSystemID),
          toSolarSystemID: Number(toSolarSystemID),
          reachable: true,
          jumps: 1,
          systemIDs: [10, 20],
        },
      };
    },
    getSnapshot(characterID, context) {
      calls.push([
        "snapshot",
        characterID,
        context && context.authRecord && context.authRecord.characterID,
      ]);
      return {
        success: true,
        data: {
          character: { characterID },
          visits: [],
          industrial: { contracts: [] },
        },
      };
    },
  };

  const topology = await requestUniverse(
    "/api/v1/universe/topology",
    universeAdapter,
  );
  assert.strictEqual(topology.statusCode, 200);
  assert.strictEqual(topology.headers.etag, "\"xc-universe-abc123\"");
  assert.strictEqual(
    topology.headers["cache-control"],
    "private, max-age=3600",
  );
  assert.strictEqual(JSON.parse(topology.body).success, true);

  const unchanged = await requestUniverse(
    "/api/v1/universe/topology",
    universeAdapter,
    { "if-none-match": "\"xc-universe-abc123\"" },
  );
  assert.strictEqual(unchanged.statusCode, 304);
  assert.strictEqual(unchanged.body, "");

  const route = await requestUniverse(
    "/api/v1/universe/route?from=10&to=20",
    universeAdapter,
  );
  assert.strictEqual(route.statusCode, 200);
  assert.deepStrictEqual(JSON.parse(route.body).data.systemIDs, [10, 20]);

  const snapshot = await requestUniverse(
    "/api/v1/universe/snapshot",
    universeAdapter,
  );
  assert.strictEqual(snapshot.statusCode, 200);
  assert.strictEqual(
    JSON.parse(snapshot.body).data.character.characterID,
    9001,
  );
  assert.deepStrictEqual(calls, [
    ["topology"],
    ["topology"],
    ["route", "10", "20"],
    ["snapshot", 9001, 9001],
  ]);
}

async function main() {
  verifyTopologyIsSanitizedCachedAndImmutable();
  verifyShortestRouteResponses();
  verifySnapshotIsCharacterScopedAndPureRead();
  verifyIndexedSessionLookupAvoidsFallbackScan();
  await verifyHttpEndpoints();
  console.log("X Command universe verification passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
