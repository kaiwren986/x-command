"use strict";

const path = require("path");
const config = require(path.join(__dirname, "../../config"));
const sessionRegistry = require(path.join(__dirname, "../chat/sessionRegistry"));
const {
  getDockedLocationID,
  isDockedSession,
} = require(path.join(__dirname, "../structure/structureLocation"));
const {
  getDefaultContractService,
} = require(path.join(__dirname, "../industrialHirelings/industrialHirelingContracts"));
const {
  isIndustrialMiningCrewSecurityAllowed,
  listIndustrialMiningCrewPackages,
  resolveIndustrialMiningCrewPackage,
} = require(path.join(__dirname, "../industrialHirelings/industrialMiningCrewCatalog"));
const {
  getDefaultIndustrialHirelingRuntime,
} = require(path.join(__dirname, "../industrialHirelings/industrialHirelingRuntime"));
const {
  getDefaultIndustrialMiningSiteCatalog,
} = require(path.join(__dirname, "../industrialHirelings/industrialHirelingSites"));
const {
  executeIndustrialHirelingCommand,
} = require(path.join(__dirname, "../industrialHirelings/industrialHirelingCommand"));
const {
  formatBookmarkMessage,
  syncContractBookmark,
} = require(path.join(__dirname, "../industrialHirelings/industrialHirelingBookmarkLifecycle"));

function toPositiveInt(value, fallback = 0) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : fallback;
}

function toNonNegativeNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
}

function normalizePositiveIntArray(values) {
  return [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => toPositiveInt(value, 0))
      .filter(Boolean),
  )];
}

function sanitizeCrewPackage(packageDefinition) {
  if (!packageDefinition || typeof packageDefinition !== "object") {
    return null;
  }
  const crewTypeID = String(packageDefinition.crewTypeID || "").trim();
  if (!crewTypeID) return null;
  const memberSlots = (Array.isArray(packageDefinition.memberSlots)
    ? packageDefinition.memberSlots
    : [])
    .map((member) => ({
      slotID: String(member && member.slotID || ""),
      role: String(member && member.role || ""),
      isCrewChief: Boolean(member && member.isCrewChief === true),
      shipTypeID: toPositiveInt(member && member.shipTypeID, 0),
      shipTypeName: String(member && member.shipTypeName || ""),
    }))
    .filter((member) => member.slotID && member.role && member.shipTypeID);
  const pricing = packageDefinition.pricing && typeof packageDefinition.pricing === "object"
    ? packageDefinition.pricing
    : {};
  const security = packageDefinition.security && typeof packageDefinition.security === "object"
    ? packageDefinition.security
    : {};
  const allowedSecurityClasses = [...new Set(
    (Array.isArray(security.allowedSecurityClasses)
      ? security.allowedSecurityClasses
      : [])
      .map((value) => String(value || "").trim().toLowerCase())
      .filter((value) => ["highsec", "lowsec", "nullsec"].includes(value)),
  )];
  return {
    crewTypeID,
    tier: toPositiveInt(packageDefinition.tier, 0),
    tierLabel: String(packageDefinition.tierLabel || ""),
    name: String(packageDefinition.name || crewTypeID),
    composition: String(packageDefinition.composition || ""),
    hullCount: Math.max(
      memberSlots.length,
      toPositiveInt(packageDefinition.hullCount, memberSlots.length),
    ),
    memberSlots,
    pricing: {
      mobilizationFeeISK: toNonNegativeNumber(pricing.mobilizationFeeISK, 0),
      refundableLossEscrowISK: toNonNegativeNumber(pricing.refundableLossEscrowISK, 0),
      activePayrollISKPerHour: toNonNegativeNumber(pricing.activePayrollISKPerHour, 0),
      upfrontISK: toNonNegativeNumber(
        pricing.upfrontISK,
        toNonNegativeNumber(pricing.mobilizationFeeISK, 0) +
          toNonNegativeNumber(pricing.refundableLossEscrowISK, 0),
      ),
    },
    security: {
      allowedSecurityClasses,
      highSecurityAllowed: allowedSecurityClasses.includes("highsec"),
      lowSecurityAllowed: allowedSecurityClasses.includes("lowsec"),
      nullSecurityAllowed: allowedSecurityClasses.includes("nullsec"),
    },
  };
}

function sanitizeCrewMember(member) {
  if (!member || typeof member !== "object") return null;
  const memberID = String(member.memberID || "").trim();
  const slotID = String(member.slotID || "").trim();
  if (!memberID || !slotID) return null;
  const runtimeEntityID = toPositiveInt(member.runtimeEntityID, 0);
  return {
    memberID,
    slotID,
    role: String(member.role || ""),
    isCrewChief: Boolean(member.isCrewChief === true),
    pilotName: String(member.pilotName || ""),
    shipName: String(member.shipName || ""),
    shipTypeID: toPositiveInt(member.shipTypeID, 0),
    shipTypeName: String(member.shipTypeName || ""),
    state: String(member.state || (runtimeEntityID > 0 ? "materialized" : "unmaterialized")),
    runtimeEntityID,
  };
}

function getSessionLocation(session) {
  const space = session && session._space || {};
  const dockedLocationID = toPositiveInt(
    session && (session.stationid || session.stationID || session.structureid || session.structureID),
    0,
  );
  return {
    online: Boolean(session),
    docked: dockedLocationID > 0,
    dockedLocationID,
    solarSystemID: toPositiveInt(space.systemID || session && (session.solarsystemid2 || session.solarsystemid), 0),
    shipID: toPositiveInt(space.shipID || session && session.shipid, 0),
  };
}

function getCharacterSession(characterID) {
  return sessionRegistry.findSessionByCharacterID(toPositiveInt(characterID, 0));
}

function resolveContractPhase(contract) {
  const state = String(contract && contract.state || "").trim().toLowerCase();
  const navigationPhase = String(
    contract && contract.navigation && contract.navigation.phase || "",
  ).trim().toLowerCase();
  const order = String(contract && contract.order || "").trim().toLowerCase();
  const role = String(contract && contract.role || "").trim().toLowerCase();
  const cargoStatus = String(contract && contract.cargoStatus || "").trim().toLowerCase();
  if (state && state !== "active") return state;
  if (navigationPhase === "in_transit" || navigationPhase === "blocked") {
    return navigationPhase;
  }
  if (["reserved", "collecting", "in_transit", "recovery_required"].includes(cargoStatus)) {
    return cargoStatus;
  }
  if (toPositiveInt(contract && contract.runtimeFleetID, 0) > 0) {
    return role === "miner" ? "mining" : "collecting";
  }
  if (order === "support_mining" || order === "haul_operation") {
    return "awaiting_deployment";
  }
  if (order === "return_home") return "returning_home";
  if (order === "emergency_withdraw") return "withdrawing";
  return "standby";
}

function sanitizeContract(contractArg, options = {}) {
  const contract = contractArg && typeof contractArg === "object" ? contractArg : {};
  const siteCatalog = options.siteCatalog || getDefaultIndustrialMiningSiteCatalog();
  const assignedSiteID = toPositiveInt(contract.assignedSiteID, 0);
  const assignedSystemID = toPositiveInt(contract.assignedSystemID, 0);
  const siteDescription = assignedSiteID > 0
    ? siteCatalog.describeSite(assignedSiteID)
    : null;
  const systemDescription = assignedSystemID > 0
    ? siteCatalog.describeSystem(assignedSystemID)
    : null;
  const serial = toPositiveInt(contract.serial, 0);
  const role = String(contract.role || "");
  const contractKind = String(contract.contractKind || "");
  const isMiningCrew = contractKind === "mining_crew";
  const crewPackage = isMiningCrew
    ? resolveIndustrialMiningCrewPackage(contract.crewTypeID)
    : null;
  const members = isMiningCrew
    ? (Array.isArray(contract.members) ? contract.members : [])
        .map(sanitizeCrewMember)
        .filter(Boolean)
    : [];
  const chief = members.find((member) => member.isCrewChief) || members[0] || null;
  const pilotName = String(
    chief && chief.pilotName ||
    contract.pilotName ||
    contract.identityName ||
    "",
  ).trim();
  const crewName = String(
    contract.crewName ||
    contract.packageName ||
    crewPackage && crewPackage.name ||
    "",
  ).trim();
  const displayName = isMiningCrew
    ? crewName || `Mining Crew${serial > 0 ? ` #${serial}` : ""}`
    : pilotName ||
      `${role === "miner" ? "Miner" : role === "hauler" ? "Hauler" : "Industrial"} Contract${serial > 0 ? ` #${serial}` : ""}`;
  const memberRuntimeIDsByRole = {
    miner: normalizePositiveIntArray(
      members
        .filter((member) => member.role === "miner")
        .map((member) => member.runtimeEntityID),
    ),
    mining_support: normalizePositiveIntArray(
      members
        .filter((member) => member.role === "mining_support")
        .map((member) => member.runtimeEntityID),
    ),
    hauler: normalizePositiveIntArray(
      members
        .filter((member) => member.role === "hauler")
        .map((member) => member.runtimeEntityID),
    ),
  };
  const minerEntityIDs = normalizePositiveIntArray([
    ...(Array.isArray(contract.minerEntityIDs) ? contract.minerEntityIDs : []),
    ...memberRuntimeIDsByRole.miner,
  ]);
  const supportEntityIDs = normalizePositiveIntArray([
    ...(Array.isArray(contract.supportEntityIDs) ? contract.supportEntityIDs : []),
    ...memberRuntimeIDsByRole.mining_support,
  ]);
  const haulerEntityIDs = normalizePositiveIntArray([
    ...(Array.isArray(contract.haulerEntityIDs) ? contract.haulerEntityIDs : []),
    ...memberRuntimeIDsByRole.hauler,
  ]);
  const deployedEntityIDs = normalizePositiveIntArray([
    ...(Array.isArray(contract.runtimeEntityIDs) ? contract.runtimeEntityIDs : []),
    ...minerEntityIDs,
    ...supportEntityIDs,
    ...haulerEntityIDs,
  ]);
  const hullCount = isMiningCrew
    ? Math.max(
        members.length,
        toPositiveInt(contract.hullCount, 0),
        toPositiveInt(crewPackage && crewPackage.hullCount, 0),
      )
    : 1;
  const rawNavigation =
    contract.navigation && typeof contract.navigation === "object"
      ? contract.navigation
      : {};
  const routeSystemIDs = (Array.isArray(rawNavigation.routeSystemIDs)
    ? rawNavigation.routeSystemIDs
    : [])
    .map((value) => toPositiveInt(value, 0))
    .filter(Boolean);
  const legIndex = Math.max(
    0,
    Math.min(
      Math.max(0, routeSystemIDs.length - 1),
      Math.trunc(Number(rawNavigation.legIndex) || 0),
    ),
  );
  const navigationPhase = String(rawNavigation.phase || "docked");
  const nextLegArrivalAtMs = Math.max(0, Number(rawNavigation.arrivalAtMs) || 0);
  const remainingLegs = Math.max(0, routeSystemIDs.length - 1 - legIndex);
  const legDurationMs = Math.max(0, Number(rawNavigation.legDurationMs) || 0);
  const etaAtMs = navigationPhase === "in_transit" && remainingLegs > 0
    ? nextLegArrivalAtMs + (Math.max(0, remainingLegs - 1) * legDurationMs)
    : Math.max(
        nextLegArrivalAtMs,
        Number(rawNavigation.completedAtMs) || 0,
      );
  return {
    contractID: String(contract.contractID || ""),
    serial,
    role,
    contractKind,
    crewTypeID: isMiningCrew ? String(contract.crewTypeID || "") : "",
    crewName: isMiningCrew ? crewName : "",
    crewComposition: isMiningCrew
      ? String(
          contract.composition ||
          crewPackage && crewPackage.composition ||
          "",
        )
      : "",
    crewTier: isMiningCrew
      ? toPositiveInt(contract.tier, toPositiveInt(crewPackage && crewPackage.tier, 0))
      : 0,
    crewTierLabel: isMiningCrew
      ? String(contract.tierLabel || crewPackage && crewPackage.tierLabel || "")
      : "",
    hullCount,
    deployedCount: deployedEntityIDs.length,
    runtimeCounts: {
      total: deployedEntityIDs.length,
      miners: minerEntityIDs.length,
      miningSupport: supportEntityIDs.length,
      haulers: haulerEntityIDs.length,
      expectedTotal: hullCount,
    },
    members,
    state: String(contract.state || ""),
    order: String(contract.order || ""),
    displayName,
    contractName: displayName,
    phase: resolveContractPhase(contract),
    pilotName,
    shipName: String(chief && chief.shipName || contract.shipName || ""),
    shipTypeID: toPositiveInt(
      chief && chief.shipTypeID,
      toPositiveInt(contract.shipTypeID, 0),
    ),
    homeStationID: toPositiveInt(contract.homeStationID, 0),
    destinationStationID: toPositiveInt(contract.destinationStationID, 0),
    currentSystemID: toPositiveInt(
      rawNavigation.currentSystemID,
      toPositiveInt(contract.currentSystemID, assignedSystemID),
    ),
    navigation: {
      currentSystemID: toPositiveInt(
        rawNavigation.currentSystemID,
        toPositiveInt(contract.currentSystemID, assignedSystemID),
      ),
      phase: navigationPhase,
      routeSystemIDs,
      legIndex,
      etaAtMs,
      revision: Math.max(0, Math.trunc(Number(rawNavigation.revision) || 0)),
    },
    assignedSystemID,
    assignedSystemName: String(systemDescription && systemDescription.systemName || ""),
    assignedSiteID,
    assignedSiteName: String(siteDescription && siteDescription.siteName || ""),
    assignedTargetID: toPositiveInt(contract.assignedTargetID, 0),
    runtimeFleetID: toPositiveInt(contract.runtimeFleetID, 0),
    runtimeShipItemID: toPositiveInt(contract.runtimeShipItemID, 0),
    cargoStatus: String(contract.cargoStatus || "empty"),
    cargoVolumeM3: Math.max(0, Number(contract.cargoVolumeM3) || 0),
    cargoCapacityM3: Math.max(0, Number(contract.cargoCapacityM3) || 0),
    expiresAtMs: Math.max(0, Number(contract.expiresAtMs) || 0),
    updatedAtMs: Math.max(0, Number(contract.updatedAtMs) || 0),
  };
}

function buildOperationalSystems(contractsArg, locationArg, siteCatalogArg) {
  const contracts = Array.isArray(contractsArg) ? contractsArg : [];
  const location = locationArg && typeof locationArg === "object" ? locationArg : {};
  const siteCatalog = siteCatalogArg || getDefaultIndustrialMiningSiteCatalog();
  const systemIDs = new Set();
  const currentSystemID = toPositiveInt(location.solarSystemID, 0);
  if (currentSystemID > 0) systemIDs.add(currentSystemID);
  const assignedContractIDsBySiteID = new Map();
  for (const contract of contracts) {
    const assignedSystemID = toPositiveInt(contract && contract.assignedSystemID, 0);
    if (assignedSystemID > 0) systemIDs.add(assignedSystemID);
    for (const locationID of [
      contract && contract.homeStationID,
      contract && contract.destinationStationID,
    ]) {
      const stationSystemID = siteCatalog.getSystemIDForLocation(locationID);
      if (stationSystemID > 0) systemIDs.add(stationSystemID);
    }
    const assignedSiteID = toPositiveInt(contract && contract.assignedSiteID, 0);
    const contractID = String(contract && contract.contractID || "").trim();
    if (assignedSiteID > 0 && contractID) {
      if (!assignedContractIDsBySiteID.has(assignedSiteID)) {
        assignedContractIDsBySiteID.set(assignedSiteID, []);
      }
      assignedContractIDsBySiteID.get(assignedSiteID).push(contractID);
    }
  }
  return siteCatalog.surveySystems([...systemIDs], { assignedContractIDsBySiteID });
}

function listForCharacter(characterID, options = {}) {
  const activeConfig = options.config || config;
  const session = options.session || getCharacterSession(characterID);
  const crewModeEnabled = activeConfig.industrialMiningCrewsEnabled === true;
  const economyEnabled = crewModeEnabled &&
    activeConfig.industrialMiningCrewsEconomyEnabled === true;
  const crewPackages = crewModeEnabled
    ? listIndustrialMiningCrewPackages()
        .map(sanitizeCrewPackage)
        .filter(Boolean)
    : [];
  if (
    activeConfig.xCommandIndustrialEnabled === false ||
    activeConfig.livingUniverseEnabled !== true ||
    activeConfig.industrialHirelingsEnabled !== true
  ) {
    return {
      success: true,
      data: {
        enabled: false,
        crewModeEnabled,
        economyEnabled,
        crewPackages,
        contracts: [],
        systems: [],
        location: getSessionLocation(session),
      },
    };
  }
  const service = options.contractService || getDefaultContractService();
  const siteCatalog = options.siteCatalog || getDefaultIndustrialMiningSiteCatalog();
  let reconciliation = null;
  if (session && options.reconcileRuntime !== false) {
    const runtime = options.hirelingRuntime || getDefaultIndustrialHirelingRuntime();
    if (runtime && typeof runtime.reconcileForSession === "function") {
      reconciliation = runtime.reconcileForSession(session, { nowMs: options.nowMs });
    }
  }
  const listed = service.listForCharacter(toPositiveInt(characterID, 0));
  if (!listed || listed.success !== true) {
    return listed || { success: false, errorMsg: "X_COMMAND_INDUSTRIAL_LIST_FAILED" };
  }
  const contracts = listed.data.contracts || [];
  const location = getSessionLocation(session);
  return {
    success: true,
    data: {
      enabled: listed.data.enabled === true,
      crewModeEnabled,
      economyEnabled,
      crewPackages,
      contracts: contracts.map((contract) => sanitizeContract(contract, { siteCatalog })),
      systems: activeConfig.industrialHirelingsRemoteSitesEnabled === true
        ? buildOperationalSystems(contracts, location, siteCatalog)
        : [],
      location,
      reconciliation: reconciliation && reconciliation.success === true
        ? reconciliation.data || null
        : reconciliation
          ? { errorMsg: String(reconciliation.errorMsg || "INDUSTRIAL_HIRELING_RECONCILE_FAILED") }
          : null,
    },
  };
}

const SIMPLE_ACTIONS = Object.freeze({
  pause: "pause",
  resume: "resume",
  dismiss: "dismiss",
});
const ORDERS = new Set(["mine", "haul", "standby", "home", "withdraw"]);

function runCommand(characterID, commandText, options = {}) {
  const session = options.session || getCharacterSession(characterID);
  if (!session) {
    return { success: false, errorMsg: "X_COMMAND_CHARACTER_OFFLINE", message: "Log this character into EveJS before issuing an order." };
  }
  const result = executeIndustrialHirelingCommand(session, commandText, options);
  if (!result || result.success !== true) {
    return {
      success: false,
      errorMsg: "X_COMMAND_INDUSTRIAL_ORDER_REJECTED",
      message: String(result && result.message || "The order was rejected by EveJS."),
    };
  }
  return {
    success: true,
    message: String(result.message || "Order accepted."),
    data: listForCharacter(characterID, { ...options, session }).data,
  };
}

function hireIndustrialContract(characterID, input = {}, options = {}) {
  const activeConfig = options.config || config;
  const session = options.session || getCharacterSession(characterID);
  if (!session) {
    return {
      success: false,
      errorMsg: "X_COMMAND_CHARACTER_OFFLINE",
      message: "Log this character into EveJS before hiring an industrial crew.",
    };
  }
  if (!isDockedSession(session)) {
    return {
      success: false,
      errorMsg: "X_COMMAND_HIRING_REQUIRES_DOCKING",
      message: "Dock the linked character before hiring an industrial crew.",
    };
  }
  const service = options.contractService || getDefaultContractService();
  const runtime = options.hirelingRuntime || getDefaultIndustrialHirelingRuntime();
  const requestedCrewTypeID = String(input.crewTypeID || "").trim().toLowerCase();
  const crewPackage = requestedCrewTypeID
    ? resolveIndustrialMiningCrewPackage(requestedCrewTypeID)
    : null;
  const requestedRole = String(input.role || "").trim().toLowerCase();
  const crewModeEnabled = activeConfig.industrialMiningCrewsEnabled === true;
  const legacyHiringDisabled =
    crewModeEnabled &&
    activeConfig.industrialMiningCrewsLegacyHiringEnabled === false;
  if (requestedCrewTypeID && !crewPackage) {
    return {
      success: false,
      errorMsg: "X_COMMAND_CREW_PACKAGE_INVALID",
      message: "Choose a valid complete mining crew tier.",
    };
  }
  if (crewPackage && !crewModeEnabled) {
    return {
      success: false,
      errorMsg: "X_COMMAND_MINING_CREWS_DISABLED",
      message: "Complete mining crews are disabled on this server.",
    };
  }
  if (!crewPackage && !["miner", "hauler"].includes(requestedRole)) {
    return {
      success: false,
      errorMsg: "X_COMMAND_CREW_PACKAGE_REQUIRED",
      message: crewModeEnabled
        ? "Choose a complete mining crew tier."
        : "Choose miner or hauler.",
    };
  }
  if (!crewPackage && legacyHiringDisabled) {
    return {
      success: false,
      errorMsg: "X_COMMAND_LEGACY_HIRING_DISABLED",
      message: "Individual miner and hauler hires are disabled. Choose a complete crew tier.",
    };
  }
  const normalizedCharacterID = toPositiveInt(characterID, 0);
  const result = service.hire({
    ownerCharacterID: normalizedCharacterID,
    ownerCorporationID: toPositiveInt(session.corporationID, 0),
    ownerAllianceID: toPositiveInt(
      session.allianceID || session.allianceid,
      0,
    ),
    ownerWarFactionID: toPositiveInt(
      session.warFactionID || session.warfactionid,
      0,
    ),
    homeStationID: getDockedLocationID(session),
    currentSystemID: getSessionLocation(session).solarSystemID,
    commandID: input.commandID,
    ...(crewPackage
      ? { crewTypeID: crewPackage.crewTypeID }
      : { role: requestedRole }),
  }, options.nowMs);
  if (!result || result.success !== true) {
    const errorMsg = String(result && result.errorMsg || "INDUSTRIAL_HIRELING_HIRE_FAILED");
    const messages = {
      INDUSTRIAL_MINING_CREWS_DISABLED:
        "Complete mining crews are disabled on this server.",
      INDUSTRIAL_MINING_CREW_PACKAGE_NOT_FOUND:
        "Choose a valid complete mining crew tier.",
      INDUSTRIAL_HIRELING_LEGACY_HIRING_DISABLED:
        "Individual miner and hauler hires are disabled. Choose a complete crew tier.",
      INDUSTRIAL_HIRELING_CONTRACT_LIMIT_REACHED:
        "This character already has the maximum number of active industrial contracts.",
      INDUSTRIAL_HIRELING_HIRE_COMMAND_ID_INVALID:
        "The hire command identifier is invalid. Refresh X Command and try again.",
      INDUSTRIAL_HIRELING_HIRE_COMMAND_CONFLICT:
        "That hire command was already used for a different crew request. Refresh X Command and try again.",
    };
    return {
      success: false,
      errorMsg: "X_COMMAND_INDUSTRIAL_HIRE_REJECTED",
      message: messages[errorMsg] || `The industrial contract was rejected (${errorMsg}).`,
    };
  }
  let presenceResult = null;
  if (
    ["active", "paused"].includes(String(result.data && result.data.state || "")) &&
    runtime &&
    typeof runtime.reconcileContractPresence === "function"
  ) {
    presenceResult = runtime.reconcileContractPresence(result.data, {
      nowMs: options.nowMs,
    });
    if (
      presenceResult &&
      presenceResult.success === true &&
      presenceResult.data &&
      presenceResult.data.contract
    ) {
      result.data = presenceResult.data.contract;
    }
  }
  const hiredName = crewPackage
    ? `${crewPackage.name}: ${crewPackage.composition}`
    : `${requestedRole} contract`;
  const listed = listForCharacter(normalizedCharacterID, {
    ...options,
    session,
    contractService: service,
  });
  return {
    success: true,
    message: result.replayed === true
      ? `${hiredName} commissioning was already processed; no duplicate contract was created.`
      : `${hiredName} commissioned at station ${getDockedLocationID(session)}.` +
        (
          presenceResult && presenceResult.success !== true
            ? " Pilot presence will retry automatically."
            : ""
        ),
    data: listed && listed.success === true ? listed.data : null,
  };
}

function assignMinerToSite(characterID, selector, input = {}, options = {}) {
  const activeConfig = options.config || config;
  if (activeConfig.xCommandIndustrialEnabled === false) {
    return {
      success: false,
      errorMsg: "X_COMMAND_INDUSTRIAL_DISABLED",
      message: "Industrial controls are disabled in X Command on this server.",
    };
  }
  if (activeConfig.industrialHirelingsRemoteSitesEnabled !== true) {
    return {
      success: false,
      errorMsg: "X_COMMAND_REMOTE_SITES_DISABLED",
      message: "Remote industrial site assignments are disabled on this server.",
    };
  }
  const session = options.session || getCharacterSession(characterID);
  if (!session) {
    return {
      success: false,
      errorMsg: "X_COMMAND_CHARACTER_OFFLINE",
      message: "Log this character into EveJS before issuing an order.",
    };
  }
  const siteID = toPositiveInt(input.siteID || input.assignedSiteID, 0);
  if (!siteID) {
    return {
      success: false,
      errorMsg: "X_COMMAND_SITE_REQUIRED",
      message: "Choose a valid mining site.",
    };
  }
  const service = options.contractService || getDefaultContractService();
  const runtime = options.hirelingRuntime || getDefaultIndustrialHirelingRuntime();
  const listed = service.listForCharacter(toPositiveInt(characterID, 0));
  if (!listed || listed.success !== true) {
    return listed || { success: false, errorMsg: "X_COMMAND_INDUSTRIAL_LIST_FAILED" };
  }
  const contract = (listed.data.contracts || []).find((entry) => (
    String(entry && entry.contractID || "") === selector
  ));
  if (!contract) {
    return {
      success: false,
      errorMsg: "X_COMMAND_CONTRACT_REQUIRED",
      message: "Choose a valid hireling contract.",
    };
  }
  const isMiningCrew = String(contract.contractKind || "") === "mining_crew";
  const isLegacyMiner =
    !isMiningCrew &&
    String(contract.role || "") === "miner";
  if (!isMiningCrew && !isLegacyMiner) {
    return {
      success: false,
      errorMsg: "X_COMMAND_SITE_REQUIRES_MINER",
      message: "Only a mining crew or legacy miner contract can be assigned to an asteroid belt.",
    };
  }
  const siteCatalog = options.siteCatalog || getDefaultIndustrialMiningSiteCatalog();
  const validation = siteCatalog.validateSite(siteID, 0);
  if (!validation || validation.success !== true) {
    return {
      success: false,
      errorMsg: "X_COMMAND_SITE_INVALID",
      message: "That asteroid belt is not available in the EveJS universe data.",
    };
  }
  if (isMiningCrew) {
    const crewPackage = resolveIndustrialMiningCrewPackage(contract.crewTypeID);
    if (!crewPackage) {
      return {
        success: false,
        errorMsg: "X_COMMAND_CREW_PACKAGE_INVALID",
        message: "This crew contract refers to a mining package that is no longer available.",
      };
    }
    const systemDescription = validation.data && validation.data.systemDescription;
    if (
      !isIndustrialMiningCrewSecurityAllowed(
        crewPackage.crewTypeID,
        systemDescription,
      )
    ) {
      const allowed = crewPackage.security.allowedSecurityClasses.join(", ");
      return {
        success: false,
        errorMsg: "X_COMMAND_CREW_SECURITY_RESTRICTED",
        message:
          `${crewPackage.name} cannot deploy in this system's security class. ` +
          `Allowed: ${allowed || "none"}.`,
      };
    }
  }
  const assignmentInput = {
    ownerCharacterID: toPositiveInt(characterID, 0),
    contractID: selector,
    assignedSiteID: siteID,
    commandID: input.commandID,
  };
  let assigned = service.assignSite(assignmentInput, options.nowMs);
  if (
    assigned &&
    assigned.success !== true &&
    assigned.errorMsg === "INDUSTRIAL_HIRELING_SITE_REASSIGN_REQUIRES_STAND_DOWN"
  ) {
    const standDown = runtime.standDown(session, contract, { nowMs: options.nowMs });
    if (!standDown || standDown.success !== true) {
      return {
        success: false,
        errorMsg: "X_COMMAND_SITE_REASSIGN_FAILED",
        message: "The current mining operation could not be stood down safely.",
      };
    }
    assigned = service.assignSite(assignmentInput, options.nowMs);
  }
  if (!assigned || assigned.success !== true) {
    if (String(assigned && assigned.errorMsg || "") === "INDUSTRIAL_MINING_CREW_SECURITY_RESTRICTED") {
      return {
        success: false,
        errorMsg: "X_COMMAND_CREW_SECURITY_RESTRICTED",
        message: "That crew tier is not permitted in the selected system's security class.",
      };
    }
    return {
      success: false,
      errorMsg: "X_COMMAND_SITE_ASSIGNMENT_REJECTED",
      message: `The mining site assignment was rejected (${String(assigned && assigned.errorMsg || "unknown error")}).`,
    };
  }
  if (assigned.replayed === true) {
    return {
      success: true,
      message: "That site-assignment command was already processed; the current assignment is unchanged.",
      data: listForCharacter(characterID, {
        ...options,
        session,
        contractService: service,
        siteCatalog,
      }).data,
    };
  }
  const bookmarkResult = syncContractBookmark(assigned.data, {
    bookmarkService: options.bookmarkService,
    config: activeConfig,
  });
  const bookmarkMessage = formatBookmarkMessage(bookmarkResult);
  const materialized = runtime.applyOrder(session, assigned.data, { nowMs: options.nowMs });
  if (!materialized || materialized.success !== true) {
    return {
      success: false,
      errorMsg: "X_COMMAND_SITE_DEPLOYMENT_FAILED",
      message:
        `The belt assignment was saved, but the miner could not deploy (${String(materialized && materialized.errorMsg || "unknown error")}).` +
        (bookmarkMessage ? ` ${bookmarkMessage}` : ""),
      data: listForCharacter(characterID, {
        ...options,
        session,
        contractService: service,
        siteCatalog,
      }).data,
    };
  }
  const siteName = String(
    validation.data && validation.data.siteDescription && validation.data.siteDescription.siteName ||
    `site ${siteID}`,
  );
  const stateChanged = Boolean(materialized.data && materialized.data.stateChanged === true);
  const deferred = Boolean(materialized.data && materialized.data.deferred === true);
  let deploymentMessage = "";
  if (stateChanged) {
    deploymentMessage = String(
      materialized.data && materialized.data.message ||
      "The contract changed state before deployment; no replacement ship was deployed.",
    );
  } else if (deferred) {
    deploymentMessage =
      `${String(
        assigned.data.crewName ||
        assigned.data.pilotName ||
        assigned.data.contractID,
      )} is assigned to ${siteName}. ` +
      `The ${isMiningCrew ? "complete crew" : "mining ship"} will deploy when a capsuleer enters that system.`;
  } else {
    deploymentMessage =
      `${String(
        assigned.data.crewName ||
        assigned.data.pilotName ||
        assigned.data.contractID,
      )} is deployed at ${siteName}.`;
  }
  return {
    success: true,
    message: deploymentMessage + (bookmarkMessage ? ` ${bookmarkMessage}` : ""),
    data: listForCharacter(characterID, {
      ...options,
      session,
      contractService: service,
      siteCatalog,
    }).data,
  };
}

function performAction(characterID, action, input = {}, options = {}) {
  const activeConfig = options.config || config;
  if (
    activeConfig.xCommandIndustrialEnabled === false ||
    activeConfig.livingUniverseEnabled !== true ||
    activeConfig.industrialHirelingsEnabled !== true
  ) {
    return {
      success: false,
      errorMsg: "X_COMMAND_INDUSTRIAL_DISABLED",
      message: "Industrial controls are disabled in X Command on this server.",
    };
  }
  const normalizedAction = String(action || "").trim().toLowerCase();
  if (normalizedAction === "hire") {
    return hireIndustrialContract(characterID, input, options);
  }
  const selector = String(input.selector || input.contractID || "").trim();
  if (!selector || !/^[A-Za-z0-9_-]{1,96}$/.test(selector)) {
    return { success: false, errorMsg: "X_COMMAND_CONTRACT_REQUIRED", message: "Choose a valid hireling contract." };
  }
  if (normalizedAction === "assign_site") {
    return assignMinerToSite(characterID, selector, input, options);
  }
  if (normalizedAction === "order") {
    const order = String(input.order || "").trim().toLowerCase();
    if (!ORDERS.has(order)) {
      return { success: false, errorMsg: "X_COMMAND_ORDER_INVALID", message: "Choose mine, haul, standby, home, or withdraw." };
    }
    return runCommand(characterID, `order ${selector} ${order}`, options);
  }
  if (normalizedAction === "destination") {
    const destination = String(input.destination || "").trim().toLowerCase();
    if (!/^(home|current|[1-9][0-9]{0,17})$/.test(destination)) {
      return { success: false, errorMsg: "X_COMMAND_DESTINATION_INVALID", message: "Choose home, current, or a station ID." };
    }
    return runCommand(
      characterID,
      `destination ${selector} ${destination}`,
      {
        ...options,
        commandID: input.commandID,
      },
    );
  }
  if (SIMPLE_ACTIONS[normalizedAction]) {
    return runCommand(characterID, `${SIMPLE_ACTIONS[normalizedAction]} ${selector}`, options);
  }
  return { success: false, errorMsg: "X_COMMAND_ACTION_INVALID", message: "That industrial action is not available." };
}

module.exports = {
  assignMinerToSite,
  buildOperationalSystems,
  getCharacterSession,
  getSessionLocation,
  hireIndustrialContract,
  listForCharacter,
  performAction,
  resolveContractPhase,
  sanitizeCrewMember,
  sanitizeCrewPackage,
  sanitizeContract,
};
