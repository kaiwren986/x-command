function objectOrNull(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function arrayOrEmpty(value) {
  return Array.isArray(value) ? value : [];
}

function firstFiniteNumber(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function firstPositiveNumber(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function firstText(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function unwrapEnvelope(payload) {
  let value = payload;
  for (let depth = 0; depth < 3; depth += 1) {
    const record = objectOrNull(value);
    if (!record) break;
    if (record.success === false) {
      throw new Error(firstText(record.error?.message, record.message, "EveJS rejected the Universe request."));
    }
    if (!objectOrNull(record.data)) break;
    value = record.data;
  }
  return objectOrNull(value) || {};
}

function normalizeRouteIDs(value) {
  return arrayOrEmpty(value)
    .map((entry) => {
      const record = objectOrNull(entry);
      return firstFiniteNumber(record?.systemID, record?.solarSystemID, record?.id, entry);
    })
    .filter((entry) => entry !== null);
}

/**
 * Normalize the deliberately small public topology contract while accepting
 * common EveJS field aliases during the bridge prototype.
 */
export function normalizeUniverseTopology(payload) {
  const envelope = unwrapEnvelope(payload);
  const root = objectOrNull(envelope.topology) || envelope;
  const systemsSource = [
    ...arrayOrEmpty(root.systems),
    ...arrayOrEmpty(root.solarSystems),
    ...arrayOrEmpty(root.nodes),
  ];
  const systemByID = new Map();

  for (const entry of systemsSource) {
    const system = objectOrNull(entry);
    if (!system) continue;
    const position = objectOrNull(system.position) || objectOrNull(system.coordinates) || {};
    const systemID = firstFiniteNumber(system.systemID, system.solarSystemID, system.id);
    const x = firstFiniteNumber(system.x, position.x);
    const z = firstFiniteNumber(system.z, position.z, system.mapY, system.y, position.y);
    if (systemID === null || x === null || z === null) continue;
    systemByID.set(systemID, {
      systemID,
      systemName: firstText(system.systemName, system.solarSystemName, system.name, `System ${systemID}`),
      x,
      z,
      securityStatus: firstFiniteNumber(system.securityStatus, system.security, system.securityLevel),
      regionID: firstFiniteNumber(system.regionID, system.region?.regionID, system.region?.id),
      regionName: firstText(system.regionName, system.region?.regionName, system.region?.name),
    });
  }

  const edgesSource = [
    ...arrayOrEmpty(root.edges),
    ...arrayOrEmpty(root.connections),
    ...arrayOrEmpty(root.stargates),
    ...arrayOrEmpty(root.links),
  ];
  const edgeByKey = new Map();
  for (const entry of edgesSource) {
    const edge = objectOrNull(entry);
    if (!edge) continue;
    const destination = objectOrNull(edge.destination) || {};
    const fromSystemID = firstFiniteNumber(
      edge.fromSystemID,
      edge.fromSolarSystemID,
      edge.sourceSystemID,
      edge.solarSystemID,
      edge.from,
      edge.a,
      objectOrNull(edge.source)?.systemID,
      objectOrNull(edge.source)?.solarSystemID,
    );
    const toSystemID = firstFiniteNumber(
      edge.toSystemID,
      edge.toSolarSystemID,
      edge.destinationSolarSystemID,
      edge.destinationSystemID,
      edge.to,
      edge.b,
      edge.target,
      destination.systemID,
      destination.solarSystemID,
    );
    if (fromSystemID === null || toSystemID === null || fromSystemID === toSystemID) continue;
    if (!systemByID.has(fromSystemID) || !systemByID.has(toSystemID)) continue;
    const low = Math.min(fromSystemID, toSystemID);
    const high = Math.max(fromSystemID, toSystemID);
    const key = `${low}:${high}`;
    edgeByKey.set(key, {
      fromSystemID: low,
      toSystemID: high,
      gateID: firstFiniteNumber(edge.gateID, edge.stargateID, edge.fromStargateID, edge.itemID, edge.id),
    });
  }

  const stationsSource = [
    ...arrayOrEmpty(root.stations),
    ...arrayOrEmpty(root.destinations),
  ];
  const stationByID = new Map();
  for (const entry of stationsSource) {
    const station = objectOrNull(entry);
    if (!station) continue;
    const stationID = firstFiniteNumber(station.stationID, station.itemID, station.locationID, station.id);
    const systemID = firstFiniteNumber(station.systemID, station.solarSystemID, station.location?.systemID, station.location?.solarSystemID);
    if (stationID === null || systemID === null || !systemByID.has(systemID)) continue;
    stationByID.set(stationID, {
      stationID,
      stationName: firstText(station.stationName, station.itemName, station.name, `Station ${stationID}`),
      systemID,
    });
  }

  const systems = [...systemByID.values()];
  const edges = [...edgeByKey.values()];
  const stations = [...stationByID.values()];
  if (!systems.length) throw new Error("The EveJS topology response did not contain any drawable solar systems.");

  return {
    version: firstText(root.version, root.topologyVersion, root.generatedAtMs, "unversioned"),
    systems,
    edges,
    stations,
  };
}

/**
 * Convert the character-filtered snapshot into map assets. Contracts without a
 * precise system remain in the accessible roster but are never plotted.
 */
export function normalizeUniverseSnapshot(payload) {
  const envelope = unwrapEnvelope(payload);
  const root = objectOrNull(envelope.snapshot) || envelope;
  const character = objectOrNull(root.character) || {};
  const industrial = objectOrNull(root.industrial) || {};
  const source = arrayOrEmpty(root.assets).length
    ? arrayOrEmpty(root.assets)
    : arrayOrEmpty(root.contracts).length
      ? arrayOrEmpty(root.contracts)
      : arrayOrEmpty(industrial.contracts);

  const assets = source.map((entry, index) => {
    const asset = objectOrNull(entry) || {};
    const location = objectOrNull(asset.location) || {};
    const navigation = objectOrNull(asset.navigation) || {};
    const assignment = objectOrNull(asset.assignment) || {};
    const contractID = firstText(asset.contractID, asset.contractId);
    const assetID = firstText(asset.assetID, asset.shipID, contractID, `asset-${index + 1}`);
    const role = firstText(asset.role, asset.assetType, "operation");
    const crewName = firstText(
      asset.crewName,
      asset.displayName,
      asset.contractName,
      asset.pilotName,
      asset.name,
      `${role.replace(/[_-]+/g, " ")} crew ${index + 1}`,
    );
    return {
      assetID,
      contractID: contractID || null,
      name: crewName,
      pilotName: firstText(asset.pilotName),
      role,
      contractKind: firstText(asset.contractKind),
      hullCount: firstFiniteNumber(asset.hullCount),
      state: firstText(asset.phase, asset.state, asset.order, navigation.phase, "unknown"),
      systemID: firstPositiveNumber(
        asset.systemID,
        asset.solarSystemID,
        asset.currentSystemID,
        location.systemID,
        location.solarSystemID,
        navigation.currentSystemID,
        navigation.systemID,
      ),
      assignedSystemID: firstPositiveNumber(
        asset.assignedSystemID,
        assignment.systemID,
        assignment.solarSystemID,
        asset.site?.systemID,
      ),
      assignedSystemName: firstText(asset.assignedSystemName, assignment.systemName, asset.site?.systemName),
      assignedSiteID: firstPositiveNumber(asset.assignedSiteID, assignment.siteID, assignment.assignedSiteID, asset.site?.siteID, asset.site?.id),
      assignedSiteName: firstText(asset.assignedSiteName, assignment.siteName, assignment.assignedSiteName, asset.site?.siteName, asset.site?.name),
      homeStationID: firstPositiveNumber(asset.homeStationID, navigation.homeStationID),
      destinationStationID: firstPositiveNumber(asset.destinationStationID, navigation.destinationStationID),
      destinationSystemID: firstPositiveNumber(asset.destinationSystemID, navigation.destinationSystemID),
      routeSystemIDs: normalizeRouteIDs(asset.routeSystemIDs || asset.route || navigation.systemIDs || navigation.routeSystemIDs),
      routeIndex: firstFiniteNumber(asset.routeIndex, navigation.routeIndex, navigation.legIndex),
      etaAtMs: firstFiniteNumber(asset.etaAtMs, navigation.etaAtMs, navigation.arrivalAtMs),
    };
  });

  return {
    generatedAtMs: firstFiniteNumber(root.generatedAtMs, root.capturedAtMs, root.updatedAtMs),
    characterSystemID: firstPositiveNumber(
      root.characterSystemID,
      root.solarSystemID,
      character.solarSystemID,
      character.systemID,
    ),
    assets,
  };
}

/**
 * Keep the command hierarchy at operation -> crew. A sanitized contract is a
 * crew, even when EveJS also reports its individual members or chief's ship.
 */
export function groupUniverseOperations(assetsArg) {
  const assets = arrayOrEmpty(assetsArg);
  const operationsByID = new Map();

  for (const assetArg of assets) {
    const asset = objectOrNull(assetArg);
    if (!asset) continue;
    const assignedSiteID = firstPositiveNumber(asset.assignedSiteID);
    const assignedSystemID = firstPositiveNumber(asset.assignedSystemID);
    const currentSystemID = firstPositiveNumber(asset.systemID);
    const destinationSystemID = firstPositiveNumber(asset.destinationSystemID);
    const inTransit = destinationSystemID !== null
      && currentSystemID !== null
      && currentSystemID !== destinationSystemID;
    const operationID = assignedSiteID !== null
      ? `site:${assignedSiteID}`
      : assignedSystemID !== null
        ? `system:${assignedSystemID}`
        : inTransit
          ? `transit:${destinationSystemID}`
          : currentSystemID !== null
            ? `system:${currentSystemID}`
            : "unassigned";
    const operationKind = assignedSiteID !== null
      ? "site"
      : inTransit
        ? "transit"
        : operationID === "unassigned"
          ? "unassigned"
          : "system";
    // Assignment answers "what operation is this crew attached to"; current
    // system answers "where is it now." Keep the operation grouping stable
    // while plotting a traveling crew at the system it has actually reached.
    const operationSystemID = currentSystemID ?? assignedSystemID;
    const fallbackSystemName = firstText(
      asset.assignedSystemName,
      operationSystemID === null ? "" : `System ${operationSystemID}`,
    );
    const name = assignedSiteID !== null
      ? firstText(asset.assignedSiteName, `Industrial site ${assignedSiteID}`)
      : inTransit
        ? `Transit to System ${destinationSystemID}`
        : operationSystemID !== null
        ? `${fallbackSystemName} operation`
        : "Unassigned crews";
    const existing = operationsByID.get(operationID);
    if (existing) {
      existing.crews.push(asset);
      if (existing.systemID === null && operationSystemID !== null) existing.systemID = operationSystemID;
      if (!existing.systemName && fallbackSystemName) existing.systemName = fallbackSystemName;
      continue;
    }
    operationsByID.set(operationID, {
      operationID,
      operationKind,
      name,
      systemID: operationSystemID,
      systemName: fallbackSystemName,
      destinationSystemID: inTransit ? destinationSystemID : null,
      crews: [asset],
    });
  }

  return [...operationsByID.values()]
    .map((operation) => ({
      ...operation,
      crews: [...operation.crews].sort((left, right) => firstText(left.name).localeCompare(firstText(right.name))),
    }))
    .sort((left, right) => (
      firstText(left.systemName).localeCompare(firstText(right.systemName)) ||
      left.name.localeCompare(right.name)
    ));
}

export function normalizeUniverseRoute(payload) {
  const envelope = unwrapEnvelope(payload);
  const root = objectOrNull(envelope.route) || envelope;
  const systemIDs = normalizeRouteIDs(root.systemIDs || root.path || root.systems || root.route);
  if (!systemIDs.length) throw new Error("EveJS returned an empty route.");
  return {
    systemIDs,
    jumps: firstFiniteNumber(root.jumps, root.jumpCount) ?? Math.max(0, systemIDs.length - 1),
    fromSystemID: firstFiniteNumber(root.fromSystemID, root.from, systemIDs[0]),
    toSystemID: firstFiniteNumber(root.toSystemID, root.to, systemIDs[systemIDs.length - 1]),
  };
}
