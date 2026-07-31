"use strict";

const assert = require("assert");
const path = require("path");

const {
  createAuthStore,
  parseToken,
} = require(path.join(__dirname, "../src/services/xCommand/xCommandAuth"));
const {
  parseConfiguredUrl,
} = require(path.join(__dirname, "../src/services/xCommand/xCommandChatCommand"));
const {
  buildModuleManifest,
} = require(path.join(__dirname, "../src/services/xCommand/xCommandRegistry"));
const {
  assignMinerToSite,
  hireIndustrialContract,
  performAction,
  sanitizeCrewPackage,
  sanitizeContract,
} = require(path.join(__dirname, "../src/services/xCommand/xCommandIndustrialAdapter"));
const {
  listIndustrialMiningCrewPackages,
} = require(path.join(
  __dirname,
  "../src/services/industrialHirelings/industrialMiningCrewCatalog",
));
const {
  executeIndustrialHirelingCommand,
} = require(path.join(
  __dirname,
  "../src/services/industrialHirelings/industrialHirelingCommand",
));

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createMemoryRepo() {
  const tables = {};
  function segments(pathArg) {
    return String(pathArg || "/").split("/").filter(Boolean);
  }
  function read(table, pathArg) {
    let value = tables[table];
    for (const segment of segments(pathArg)) {
      value = value && typeof value === "object" ? value[segment] : undefined;
    }
    return { success: true, data: clone(value) };
  }
  function write(table, pathArg, value) {
    if (!tables[table]) tables[table] = {};
    const keys = segments(pathArg);
    let target = tables[table];
    for (const key of keys.slice(0, -1)) {
      if (!target[key] || typeof target[key] !== "object") target[key] = {};
      target = target[key];
    }
    target[keys[keys.length - 1]] = clone(value);
    return { success: true, data: clone(value) };
  }
  function remove(table, pathArg) {
    const keys = segments(pathArg);
    let target = tables[table];
    for (const key of keys.slice(0, -1)) {
      if (!target || typeof target !== "object") return { success: true };
      target = target[key];
    }
    if (target && typeof target === "object") delete target[keys[keys.length - 1]];
    return { success: true };
  }
  return { read, remove, write };
}

function verifyPersistentCharacterLinks() {
  const nowMs = 1_000_000;
  const auth = createAuthStore({
    repo: createMemoryRepo(),
    config: { xCommandSessionHours: 1 },
  });
  const first = auth.issueForCharacter({ characterID: 9001, characterName: "Test Pilot" }, nowMs);
  assert.strictEqual(first.success, true);
  assert.ok(parseToken(first.data.token));
  assert.strictEqual(auth.verify(first.data.token, nowMs + 1000).success, true);
  assert.strictEqual(auth.getCharacterStatus(9001, nowMs + 1000).linked, true);

  const second = auth.issueForCharacter({ characterID: 9001, characterName: "Test Pilot" }, nowMs + 2000);
  assert.strictEqual(second.success, true);
  assert.notStrictEqual(second.data.token, first.data.token);
  assert.strictEqual(auth.verify(first.data.token, nowMs + 3000).success, false);
  assert.strictEqual(auth.verify(second.data.token, nowMs + 3000).success, true);
  assert.strictEqual(auth.verify(`${second.data.token}x`, nowMs + 3000).success, false);
  assert.strictEqual(auth.verify(second.data.token, nowMs + 3_700_000).errorMsg, "X_COMMAND_TOKEN_EXPIRED");
}

function verifyUrlPolicy() {
  const canonical = parseConfiguredUrl("https://COMMAND.example:443/", "ui");
  assert.strictEqual(canonical.success, true);
  assert.strictEqual(canonical.url.toString(), "https://command.example/");
  assert.strictEqual(parseConfiguredUrl("http://127.0.0.1:26500/", "api").success, true);
  assert.strictEqual(parseConfiguredUrl("http://command.example/", "ui").success, false);
  assert.strictEqual(parseConfiguredUrl("https://user:pass@command.example/", "ui").success, false);
  assert.strictEqual(parseConfiguredUrl("https://command.example/app", "ui").success, false);
  assert.strictEqual(parseConfiguredUrl("https://command.example/?mode=map", "ui").success, false);
  assert.strictEqual(parseConfiguredUrl("https://command.example/#map", "ui").success, false);
  assert.strictEqual(parseConfiguredUrl("", "ui").success, false);
}

function verifyModuleGates() {
  const connected = buildModuleManifest({
    xCommandEnabled: true,
    xCommandIndustrialEnabled: true,
    livingUniverseEnabled: true,
    industrialHirelingsEnabled: true,
  });
  const industrial = connected.find((entry) => entry.id === "industrial");
  const logistics = connected.find((entry) => entry.id === "logistics");
  const universe = connected.find((entry) => entry.id === "universe");
  const mercenaries = connected.find((entry) => entry.id === "mercenaries");
  assert.strictEqual(industrial.state, "connected");
  assert.strictEqual(logistics.state, "partial");
  assert.strictEqual(universe.state, "connected");
  assert.strictEqual(universe.capability, "map_read");
  assert.strictEqual(mercenaries.state, "planned");

  const disabled = buildModuleManifest({ xCommandEnabled: false });
  assert.strictEqual(disabled.find((entry) => entry.id === "industrial").enabled, false);
}

function verifyContractSanitizer() {
  const safe = sanitizeContract({
    contractID: "industrial-hireling-00000001",
    serial: 1,
    role: "miner",
    state: "active",
    order: "support_mining",
    pilotName: "Sela Tori",
    shipName: "Quiet Resolve",
    shipTypeID: 17478,
    tokenHash: "must-not-leak",
  });
  assert.strictEqual(safe.shipTypeID, 17478);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(safe, "tokenHash"), false);
}

function makeIndustrialConfig(overrides = {}) {
  return {
    xCommandIndustrialEnabled: true,
    livingUniverseEnabled: true,
    industrialHirelingsEnabled: true,
    industrialHirelingsRemoteSitesEnabled: true,
    industrialHirelingsOperationBookmarksEnabled: false,
    industrialMiningCrewsEnabled: true,
    industrialMiningCrewsLegacyHiringEnabled: false,
    industrialMiningCrewsEconomyEnabled: false,
    ...overrides,
  };
}

function makeSiteCatalog(securityStatus = 0.9) {
  return {
    describeSite() {
      return null;
    },
    describeSystem() {
      return null;
    },
    getSystemIDForLocation() {
      return 0;
    },
    surveySystems() {
      return [];
    },
    validateSite(siteID) {
      return {
        success: true,
        data: {
          siteDescription: {
            siteID,
            siteName: `Test Belt ${siteID}`,
            systemID: 30000142,
          },
          systemDescription: {
            systemID: 30000142,
            systemName: "Test System",
            securityStatus,
            securityClass: securityStatus >= 0.5 ? "highsec" : "lowsec",
          },
        },
      };
    },
  };
}

function makeCrewContract(overrides = {}) {
  return {
    schemaVersion: 2,
    contractKind: "mining_crew",
    contractID: "industrial-hireling-00000017",
    serial: 17,
    ownerCharacterID: 9001,
    role: "miner",
    state: "active",
    order: "support_mining",
    crewTypeID: "barge_crew",
    tier: 2,
    tierLabel: "II",
    crewName: "Barge Crew #0017",
    packageName: "Barge Crew",
    composition: "3 Retrievers, 1 Porpoise, 1 Miasmos ore hauler",
    homeStationID: 60003760,
    destinationStationID: 60003760,
    runtimeFleetID: 71,
    runtimeEntityIDs: [101, 102, 103, 104, 105],
    minerEntityIDs: [101, 102, 103],
    supportEntityIDs: [104],
    haulerEntityIDs: [105],
    members: [
      {
        memberID: "industrial-hireling-00000017:miner-01",
        slotID: "miner-01",
        role: "miner",
        isCrewChief: false,
        pilotName: "Miner One",
        pilotActorID: "must-not-leak",
        shipName: "Measured Yield",
        shipTypeID: 17478,
        shipTypeName: "Retriever",
        profileID: "must-not-leak",
        state: "materialized",
        runtimeEntityID: 101,
      },
      {
        memberID: "industrial-hireling-00000017:support-01",
        slotID: "support-01",
        role: "mining_support",
        isCrewChief: true,
        pilotName: "Crew Chief",
        shipName: "Deep Chorus",
        shipTypeID: 42244,
        shipTypeName: "Porpoise",
        state: "materialized",
        runtimeEntityID: 104,
      },
    ],
    expiresAtMs: 2_000_000,
    updatedAtMs: 1_000_000,
    ...overrides,
  };
}

function verifyCrewPayloadSanitizers() {
  const catalog = listIndustrialMiningCrewPackages().map(sanitizeCrewPackage);
  assert.strictEqual(catalog.length, 6);
  assert.strictEqual(catalog[0].crewTypeID, "venture_crew");
  assert.strictEqual(catalog[0].hullCount, 4);
  assert.strictEqual(catalog[1].memberSlots.some((member) => member.shipTypeName === "Porpoise"), true);
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(catalog[0].memberSlots[0], "profileID"),
    false,
  );
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(catalog[0].memberSlots[0], "loadoutID"),
    false,
  );

  const safe = sanitizeContract(makeCrewContract(), {
    siteCatalog: makeSiteCatalog(),
  });
  assert.strictEqual(safe.contractKind, "mining_crew");
  assert.strictEqual(safe.crewTypeID, "barge_crew");
  assert.strictEqual(safe.crewTierLabel, "II");
  assert.strictEqual(safe.hullCount, 5);
  assert.strictEqual(safe.deployedCount, 5);
  assert.deepStrictEqual(safe.runtimeCounts, {
    total: 5,
    miners: 3,
    miningSupport: 1,
    haulers: 1,
    expectedTotal: 5,
  });
  assert.strictEqual(safe.members.length, 2);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(safe.members[0], "pilotActorID"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(safe.members[0], "profileID"), false);
}

function verifyCrewHireAction() {
  const session = {
    characterID: 9001,
    corporationID: 1000123,
    allianceID: 99001234,
    warFactionID: 500001,
    stationid: 60003760,
    _space: { systemID: 30000142 },
  };
  const contracts = [];
  let hiredInput = null;
  const contractService = {
    hire(input) {
      hiredInput = clone(input);
      const contract = makeCrewContract({
        runtimeFleetID: 0,
        runtimeEntityIDs: [],
        minerEntityIDs: [],
        supportEntityIDs: [],
        haulerEntityIDs: [],
        members: makeCrewContract().members.map((member) => ({
          ...member,
          state: "unmaterialized",
          runtimeEntityID: 0,
        })),
      });
      contracts.push(contract);
      return { success: true, data: clone(contract) };
    },
    listForCharacter() {
      return { success: true, data: { enabled: true, contracts: clone(contracts) } };
    },
  };
  const result = performAction(
    9001,
    "hire",
    {
      crewTypeID: "barge_crew",
      commandID: "xc-hire-bridge-1",
    },
    {
      config: makeIndustrialConfig(),
      session,
      contractService,
      siteCatalog: makeSiteCatalog(),
      reconcileRuntime: false,
    },
  );
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(hiredInput, {
    ownerCharacterID: 9001,
    ownerCorporationID: 1000123,
    ownerAllianceID: 99001234,
    ownerWarFactionID: 500001,
    homeStationID: 60003760,
    currentSystemID: 30000142,
    commandID: "xc-hire-bridge-1",
    crewTypeID: "barge_crew",
  });
  assert.strictEqual(result.data.crewModeEnabled, true);
  assert.strictEqual(result.data.economyEnabled, false);
  assert.strictEqual(result.data.crewPackages.length, 6);
  assert.strictEqual(result.data.contracts[0].crewTypeID, "barge_crew");
}

function verifyCrewHireReplayMessage() {
  const contract = makeCrewContract({
    runtimeFleetID: 0,
    runtimeEntityIDs: [],
    minerEntityIDs: [],
    supportEntityIDs: [],
    haulerEntityIDs: [],
  });
  let hiredInput = null;
  const result = hireIndustrialContract(
    9001,
    {
      crewTypeID: "venture_crew",
      commandID: "xc-hire-replay-message-1",
    },
    {
      config: makeIndustrialConfig(),
      session: {
        characterID: 9001,
        corporationID: 1000123,
        stationid: 60003760,
      },
      contractService: {
        hire(input) {
          hiredInput = clone(input);
          return {
            success: true,
            replayed: true,
            data: clone(contract),
          };
        },
        listForCharacter() {
          return {
            success: true,
            data: {
              enabled: true,
              contracts: [clone(contract)],
            },
          };
        },
      },
      siteCatalog: makeSiteCatalog(),
      reconcileRuntime: false,
    },
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(hiredInput.commandID, "xc-hire-replay-message-1");
  assert.match(result.message, /already processed/);
  assert.match(result.message, /no duplicate contract/);
}

function verifyCrewSecurityRestriction() {
  let standDownCount = 0;
  let assignmentCount = 0;
  const restrictedContract = makeCrewContract({
    crewTypeID: "rorqual_industrial_division",
    tier: 6,
    tierLabel: "VI",
    crewName: "Rorqual Industrial Division #0017",
  });
  const result = assignMinerToSite(
    9001,
    restrictedContract.contractID,
    { siteID: 401 },
    {
      config: makeIndustrialConfig(),
      session: { characterID: 9001, _space: { systemID: 30000142 } },
      siteCatalog: makeSiteCatalog(0.9),
      contractService: {
        listForCharacter() {
          return {
            success: true,
            data: { enabled: true, contracts: [clone(restrictedContract)] },
          };
        },
        assignSite() {
          assignmentCount += 1;
          return { success: false, errorMsg: "unexpected" };
        },
      },
      hirelingRuntime: {
        standDown() {
          standDownCount += 1;
          return { success: true };
        },
      },
    },
  );
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.errorMsg, "X_COMMAND_CREW_SECURITY_RESTRICTED");
  assert.strictEqual(standDownCount, 0);
  assert.strictEqual(assignmentCount, 0);
}

function verifyLegacyFallbackAndRejection() {
  const session = { characterID: 9001, stationid: 60003760 };
  let legacyHireCount = 0;
  const legacyContract = {
    contractID: "industrial-hireling-00000001",
    serial: 1,
    ownerCharacterID: 9001,
    role: "miner",
    state: "active",
    order: "standby",
    homeStationID: 60003760,
    destinationStationID: 60003760,
  };
  const service = {
    hire(input) {
      legacyHireCount += 1;
      assert.strictEqual(input.role, "miner");
      return { success: true, data: clone(legacyContract) };
    },
    listForCharacter() {
      return { success: true, data: { enabled: true, contracts: [clone(legacyContract)] } };
    },
  };
  const allowed = hireIndustrialContract(
    9001,
    { role: "miner" },
    {
      config: makeIndustrialConfig({
        industrialMiningCrewsLegacyHiringEnabled: true,
      }),
      session,
      contractService: service,
      siteCatalog: makeSiteCatalog(),
      reconcileRuntime: false,
    },
  );
  assert.strictEqual(allowed.success, true);
  assert.strictEqual(legacyHireCount, 1);

  const rejected = hireIndustrialContract(
    9001,
    { role: "miner" },
    {
      config: makeIndustrialConfig({
        industrialMiningCrewsLegacyHiringEnabled: false,
      }),
      session,
      contractService: service,
    },
  );
  assert.strictEqual(rejected.success, false);
  assert.strictEqual(rejected.errorMsg, "X_COMMAND_LEGACY_HIRING_DISABLED");
  assert.strictEqual(legacyHireCount, 1);
}

function verifyCrewChatCommand() {
  let hiredInput = null;
  const service = {
    getMiningCrewFeatureState() {
      return { crewModeEnabled: true, enabled: true };
    },
    hire(input) {
      hiredInput = clone(input);
      return {
        success: true,
        data: makeCrewContract({
          homeStationID: input.homeStationID,
          runtimeFleetID: 0,
          runtimeEntityIDs: [],
        }),
      };
    },
  };
  const session = {
    characterID: 9001,
    corporationID: 1000123,
    stationid: 60003760,
  };
  const config = makeIndustrialConfig();
  const hired = executeIndustrialHirelingCommand(
    session,
    "hire crew barge_crew",
    {
      config,
      contractService: service,
      hirelingRuntime: {},
      nowMs: 1_000_000,
    },
  );
  assert.strictEqual(hired.success, true);
  assert.strictEqual(hiredInput.crewTypeID, "barge_crew");
  assert.match(hired.message, /3 Retrievers, 1 Porpoise, 1 Miasmos/);

  const rejected = executeIndustrialHirelingCommand(
    session,
    "hire miner",
    {
      config,
      contractService: service,
      hirelingRuntime: {},
      nowMs: 1_000_000,
    },
  );
  assert.strictEqual(rejected.success, false);
  assert.match(rejected.message, /Individual pilot hiring is disabled/);
}

verifyPersistentCharacterLinks();
verifyUrlPolicy();
verifyModuleGates();
verifyContractSanitizer();
verifyCrewPayloadSanitizers();
verifyCrewHireAction();
verifyCrewHireReplayMessage();
verifyCrewSecurityRestriction();
verifyLegacyFallbackAndRejection();
verifyCrewChatCommand();

console.log("X Command bridge verification passed.");
