"use strict";

const path = require("path");
const config = require(path.join(__dirname, "../../config"));

const MODULES = Object.freeze([
  { id: "overview", label: "Operations", capability: "summary" },
  { id: "contracts", label: "Contracts", capability: "planned" },
  { id: "universe", label: "Universe Intel", capability: "planned" },
  { id: "industrial", label: "Industrial Crews", capability: "control" },
  { id: "mercenaries", label: "Mercenary Outfits", capability: "planned" },
  { id: "production", label: "Production", capability: "planned" },
  { id: "logistics", label: "Logistics", capability: "partial" },
  { id: "salvage", label: "Salvage & Recovery", capability: "planned" },
  { id: "settings", label: "Configuration", capability: "read_only" },
]);

function buildModuleManifest(sourceConfig = config) {
  const bridgeEnabled = sourceConfig.xCommandEnabled === true;
  const industrialEnabled = bridgeEnabled &&
    sourceConfig.xCommandIndustrialEnabled !== false &&
    sourceConfig.livingUniverseEnabled === true &&
    sourceConfig.industrialHirelingsEnabled === true;
  return MODULES.map((module) => {
    if (module.id === "industrial") {
      return {
        ...module,
        enabled: industrialEnabled,
        state: industrialEnabled ? "connected" : "disabled",
        reason: industrialEnabled
          ? null
          : "Requires X Command, Living Universe, and Industrial Hirelings master switches.",
      };
    }
    if (module.id === "logistics") {
      return {
        ...module,
        enabled: industrialEnabled,
        state: industrialEnabled ? "partial" : "disabled",
        reason: industrialEnabled
          ? "Industrial hauler orders are connected; general logistics contracts are not yet implemented."
          : "Industrial hauling is disabled.",
      };
    }
    if (module.id === "universe") {
      return {
        ...module,
        capability: "map_read",
        enabled: bridgeEnabled,
        state: bridgeEnabled ? "connected" : "disabled",
        reason: bridgeEnabled
          ? "Character-scoped topology, routing, visits, and owned industrial operations are available."
          : "X Command is disabled.",
      };
    }
    if (["overview", "settings"].includes(module.id)) {
      return { ...module, enabled: bridgeEnabled, state: bridgeEnabled ? "connected" : "disabled", reason: null };
    }
    return {
      ...module,
      enabled: false,
      state: "planned",
      reason: "The interface is reserved; no authoritative EveJS adapter is installed yet.",
    };
  });
}

module.exports = {
  MODULES,
  buildModuleManifest,
};
