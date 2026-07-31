"use strict";

const crypto = require("crypto");
const path = require("path");

const worldData = require(path.join(__dirname, "../../space/worldData"));
const marketTopology = require(path.join(__dirname, "../market/marketTopology"));
const mapTelemetryState = require(path.join(__dirname, "../map/mapTelemetryState"));
const sessionRegistry = require(path.join(__dirname, "../chat/sessionRegistry"));
const {
  getDefaultContractService,
} = require(path.join(
  __dirname,
  "../industrialHirelings/industrialHirelingContracts",
));
const {
  getDefaultIndustrialMiningSiteCatalog,
} = require(path.join(
  __dirname,
  "../industrialHirelings/industrialHirelingSites",
));
const {
  getSessionLocation,
  sanitizeContract,
} = require(path.join(__dirname, "./xCommandIndustrialAdapter"));

const TOPOLOGY_SCHEMA_VERSION = 1;

function toPositiveInt(value, fallback = 0) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : fallback;
}

function toFiniteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function sanitizeSolarSystem(systemArg) {
  const system = systemArg && typeof systemArg === "object" ? systemArg : {};
  const solarSystemID = toPositiveInt(system.solarSystemID, 0);
  if (!solarSystemID) return null;
  const position = system.position && typeof system.position === "object"
    ? system.position
    : {};
  return {
    solarSystemID,
    solarSystemName: String(system.solarSystemName || `System ${solarSystemID}`),
    constellationID: toPositiveInt(system.constellationID, 0),
    regionID: toPositiveInt(system.regionID, 0),
    factionID: toPositiveInt(system.factionID, 0),
    security: toFiniteNumber(system.security, 0),
    securityClass: String(system.securityClass || ""),
    position: {
      x: toFiniteNumber(position.x, 0),
      y: toFiniteNumber(position.y, 0),
      z: toFiniteNumber(position.z, 0),
    },
  };
}

function sanitizeStation(stationArg) {
  const station = stationArg && typeof stationArg === "object" ? stationArg : {};
  const stationID = toPositiveInt(station.stationID, 0);
  const solarSystemID = toPositiveInt(station.solarSystemID, 0);
  if (!stationID || !solarSystemID) return null;
  return {
    stationID,
    stationName: String(station.stationName || `Station ${stationID}`),
    solarSystemID,
    constellationID: toPositiveInt(station.constellationID, 0),
    regionID: toPositiveInt(station.regionID, 0),
    stationTypeID: toPositiveInt(station.stationTypeID, 0),
  };
}

function buildStaticTopology(sourceWorldData = worldData) {
  const loadedSystemRows = sourceWorldData.getSolarSystems();
  const systemRows = Array.isArray(loadedSystemRows) ? loadedSystemRows : [];
  const sanitizedSystems = systemRows
    .map(sanitizeSolarSystem)
    .filter(Boolean)
    .sort((left, right) => left.solarSystemID - right.solarSystemID);
  const knownSystemIDs = new Set(
    sanitizedSystems.map((system) => system.solarSystemID),
  );
  const connectedSystemIDs = new Set();
  const connectionsByKey = new Map();

  for (const system of sanitizedSystems) {
    const gates = sourceWorldData.getStargatesForSystem(system.solarSystemID);
    for (const gateArg of Array.isArray(gates) ? gates : []) {
      const destinationSolarSystemID = toPositiveInt(
        gateArg && gateArg.destinationSolarSystemID,
        0,
      );
      if (
        !destinationSolarSystemID ||
        destinationSolarSystemID === system.solarSystemID ||
        !knownSystemIDs.has(destinationSolarSystemID)
      ) {
        continue;
      }
      const fromSolarSystemID = Math.min(
        system.solarSystemID,
        destinationSolarSystemID,
      );
      const toSolarSystemID = Math.max(
        system.solarSystemID,
        destinationSolarSystemID,
      );
      const key = `${fromSolarSystemID}:${toSolarSystemID}`;
      const gateID = toPositiveInt(gateArg && gateArg.itemID, 0);
      const destinationGateID = toPositiveInt(
        gateArg && gateArg.destinationID,
        0,
      );
      const candidate = {
        fromSolarSystemID,
        toSolarSystemID,
        fromStargateID: system.solarSystemID === fromSolarSystemID
          ? gateID
          : destinationGateID,
        toStargateID: system.solarSystemID === fromSolarSystemID
          ? destinationGateID
          : gateID,
      };
      const existing = connectionsByKey.get(key);
      if (!existing) {
        connectionsByKey.set(key, candidate);
      } else {
        if (!existing.fromStargateID && candidate.fromStargateID) {
          existing.fromStargateID = candidate.fromStargateID;
        }
        if (!existing.toStargateID && candidate.toStargateID) {
          existing.toStargateID = candidate.toStargateID;
        }
      }
      connectedSystemIDs.add(system.solarSystemID);
      connectedSystemIDs.add(destinationSolarSystemID);
    }
  }

  const systems = sanitizedSystems.map((system) => ({
    ...system,
    hasStargateConnection: connectedSystemIDs.has(system.solarSystemID),
  }));
  const connections = [...connectionsByKey.values()]
    .sort((left, right) => (
      left.fromSolarSystemID - right.fromSolarSystemID ||
      left.toSolarSystemID - right.toSolarSystemID
    ));
  const stationRows = typeof sourceWorldData.getStations === "function"
    ? sourceWorldData.getStations()
    : [];
  const stations = (Array.isArray(stationRows) ? stationRows : [])
    .map(sanitizeStation)
    .filter((station) => station && knownSystemIDs.has(station.solarSystemID))
    .sort((left, right) => left.stationID - right.stationID);
  const topologyBody = {
    systems,
    connections,
    stations,
  };
  const topologyVersion = crypto
    .createHash("sha256")
    .update(JSON.stringify(topologyBody), "utf8")
    .digest("hex")
    .slice(0, 16);

  return deepFreeze({
    schemaVersion: TOPOLOGY_SCHEMA_VERSION,
    topologyVersion,
    ...topologyBody,
    counts: {
      systems: systems.length,
      connectedSystems: connectedSystemIDs.size,
      connections: connections.length,
      stations: stations.length,
    },
  });
}

function sanitizeVisitRow(rowArg, sourceWorldData, telemetryState) {
  const row = Array.isArray(rowArg) ? rowArg : [];
  const solarSystemID = toPositiveInt(row[1], 0);
  const visits = toPositiveInt(row[2], 0);
  if (!solarSystemID || !visits) return null;
  const system = sourceWorldData.getSolarSystemByID(solarSystemID);
  return {
    solarSystemID,
    solarSystemName: String(
      system && system.solarSystemName ||
      `System ${solarSystemID}`,
    ),
    visits,
    lastVisitedAtMs: Math.max(
      0,
      Math.trunc(telemetryState.msFromFiletime(row[0], 0) || 0),
    ),
  };
}

function sanitizeVisitEntry(entryArg, sourceWorldData, telemetryState) {
  const entry = entryArg && typeof entryArg === "object" ? entryArg : {};
  const solarSystemID = toPositiveInt(entry.solarSystemID, 0);
  const visits = toPositiveInt(entry.visits, 0);
  if (!solarSystemID || !visits) return null;
  const system = sourceWorldData.getSolarSystemByID(solarSystemID);
  const lastVisitedAtMs = Math.max(
    0,
    Math.trunc(
      Number(entry.lastDateTimeMs) ||
      telemetryState.msFromFiletime(entry.lastDateTime, 0) ||
      0,
    ),
  );
  return {
    solarSystemID,
    solarSystemName: String(
      system && system.solarSystemName ||
      `System ${solarSystemID}`,
    ),
    visits,
    lastVisitedAtMs,
  };
}

function createUniverseAdapter(options = {}) {
  const sourceWorldData = options.worldData || worldData;
  const topologyService = options.marketTopology || marketTopology;
  const telemetryState = options.mapTelemetryState || mapTelemetryState;
  const findSessionByCharacterID = options.findSessionByCharacterID ||
    sessionRegistry.findSessionByCharacterID;
  const now = typeof options.now === "function" ? options.now : Date.now;
  let topologyCache = null;

  function getTopology() {
    if (!topologyCache) {
      topologyCache = buildStaticTopology(sourceWorldData);
    }
    return { success: true, data: topologyCache };
  }

  function getRoute(fromSolarSystemIDArg, toSolarSystemIDArg) {
    const fromSolarSystemID = toPositiveInt(fromSolarSystemIDArg, 0);
    const toSolarSystemID = toPositiveInt(toSolarSystemIDArg, 0);
    if (!fromSolarSystemID || !toSolarSystemID) {
      return {
        success: false,
        errorMsg: "X_COMMAND_UNIVERSE_ROUTE_SYSTEM_REQUIRED",
        message: "Choose valid origin and destination solar systems.",
      };
    }
    const fromSystem = sourceWorldData.getSolarSystemByID(fromSolarSystemID);
    const toSystem = sourceWorldData.getSolarSystemByID(toSolarSystemID);
    if (!fromSystem || !toSystem) {
      return {
        success: false,
        errorMsg: "X_COMMAND_UNIVERSE_SYSTEM_NOT_FOUND",
        message: "The selected solar system does not exist.",
      };
    }
    const systemIDs = topologyService.getShortestPath(
      fromSolarSystemID,
      toSolarSystemID,
    );
    const reachable = Array.isArray(systemIDs) && systemIDs.length > 0;
    const systems = reachable
      ? systemIDs
          .map((solarSystemID) => sanitizeSolarSystem(
            sourceWorldData.getSolarSystemByID(solarSystemID),
          ))
          .filter(Boolean)
      : [];
    return {
      success: true,
      data: {
        fromSolarSystemID,
        toSolarSystemID,
        reachable,
        jumps: reachable ? Math.max(0, systemIDs.length - 1) : null,
        systemIDs: reachable ? [...systemIDs] : [],
        systems,
      },
    };
  }

  function getSnapshot(characterIDArg, context = {}) {
    const characterID = toPositiveInt(characterIDArg, 0);
    if (!characterID) {
      return {
        success: false,
        errorMsg: "X_COMMAND_CHARACTER_REQUIRED",
        message: "A linked character is required.",
      };
    }
    const session = Object.prototype.hasOwnProperty.call(context, "session")
      ? context.session
      : findSessionByCharacterID(characterID, { indexedOnly: true });
    const authRecord = context.authRecord && typeof context.authRecord === "object"
      ? context.authRecord
      : {};
    const location = getSessionLocation(session);
    const currentSystem = location.solarSystemID > 0
      ? sourceWorldData.getSolarSystemByID(location.solarSystemID)
      : null;
    const hasScopedVisitReader =
      typeof telemetryState.listSolarSystemVisits === "function";
    const visitEntries = hasScopedVisitReader
      ? telemetryState.listSolarSystemVisits(characterID)
      : telemetryState.listSolarSystemVisitRows(characterID);
    const visits = (Array.isArray(visitEntries) ? visitEntries : [])
      .map((entry) => (
        hasScopedVisitReader
          ? sanitizeVisitEntry(entry, sourceWorldData, telemetryState)
          : sanitizeVisitRow(entry, sourceWorldData, telemetryState)
      ))
      .filter(Boolean);

    const contractService = options.contractService || getDefaultContractService();
    const listed = contractService.listForCharacter(characterID);
    if (!listed || listed.success !== true) {
      return listed || {
        success: false,
        errorMsg: "X_COMMAND_UNIVERSE_CONTRACTS_UNAVAILABLE",
        message: "Owned industrial operations are unavailable.",
      };
    }
    const siteCatalog = options.siteCatalog ||
      getDefaultIndustrialMiningSiteCatalog();
    const contracts = (Array.isArray(listed.data && listed.data.contracts)
      ? listed.data.contracts
      : [])
      .filter((contract) => (
        toPositiveInt(contract && contract.ownerCharacterID, 0) === characterID
      ))
      .map((contract) => sanitizeContract(contract, { siteCatalog }))
      .filter((contract) => contract && contract.contractID);

    return {
      success: true,
      data: {
        schemaVersion: 1,
        character: {
          characterID,
          characterName: String(
            session && (session.characterName || session.charname) ||
            authRecord.characterName ||
            `Character ${characterID}`,
          ),
          ...location,
          solarSystemName: String(
            currentSystem && currentSystem.solarSystemName ||
            "",
          ),
        },
        visits,
        industrial: {
          enabled: listed.data && listed.data.enabled === true,
          contracts,
        },
        serverTimeMs: Math.max(0, Math.trunc(Number(now()) || Date.now())),
      },
    };
  }

  return Object.freeze({
    getRoute,
    getSnapshot,
    getTopology,
  });
}

let defaultAdapter = null;
function getDefaultUniverseAdapter() {
  if (!defaultAdapter) {
    defaultAdapter = createUniverseAdapter();
  }
  return defaultAdapter;
}

module.exports = {
  TOPOLOGY_SCHEMA_VERSION,
  buildStaticTopology,
  createUniverseAdapter,
  deepFreeze,
  getDefaultUniverseAdapter,
  sanitizeSolarSystem,
  sanitizeStation,
  sanitizeVisitEntry,
  sanitizeVisitRow,
};
