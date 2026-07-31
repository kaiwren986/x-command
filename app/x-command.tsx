"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BridgeAuthorizationError, chooseBridgeLink, createBridgeBootstrap, isCurrentLinkGeneration, loadBridgeSession } from "./bridge-link.mjs";
import UniverseMap from "./universe-map";

type Section =
  | "overview"
  | "industrial"
  | "mercenaries"
  | "production"
  | "logistics"
  | "salvage"
  | "contracts"
  | "universe"
  | "settings";

type NavItem = {
  id: Section;
  label: string;
  short: string;
};

type EntityID = number | string;

type LiveIndustrialSite = {
  siteID: EntityID;
  siteName: string;
  siteType: string;
  systemID: number;
  status?: "assigned" | "unassigned" | string;
  availability?: "available" | "assigned" | string;
  assignedContractID?: string | null;
  assignedContractIDs?: string[];
};

type LiveIndustrialSystem = {
  systemID: number;
  systemName: string;
  securityStatus: number | null;
  securityClass: string | null;
  sites: LiveIndustrialSite[];
};

type LiveContract = {
  contractID: string;
  serial: number;
  role: "miner" | "hauler";
  state: string;
  order: string;
  pilotName: string;
  shipName: string;
  shipTypeID: number;
  cargoStatus: string;
  cargoVolumeM3: number;
  cargoCapacityM3: number;
  expiresAtMs: number;
  displayName?: string;
  phase?: string;
  assignedSiteID?: EntityID | null;
  assignedSiteName?: string | null;
  assignedSystemName?: string | null;
  systemName?: string | null;
  destinationStationID?: number | null;
  homeStationID?: number | null;
};

type LiveCrewPackage = {
  crewTypeID: string;
  tier: number;
  tierLabel: string;
  name: string;
  composition: string;
  hullCount: number;
  pricing: {
    mobilizationFeeISK: number;
    refundableLossEscrowISK: number;
    activePayrollISKPerHour: number;
    upfrontISK: number;
  };
  security: {
    allowedSecurityClasses: string[];
  };
};

type LiveIndustrialState = {
  enabled: boolean;
  crewModeEnabled?: boolean;
  economyEnabled?: boolean;
  crewPackages?: LiveCrewPackage[];
  contracts: LiveContract[];
  systems?: LiveIndustrialSystem[];
};

type LiveBridgeData = {
  character: {
    characterID: number;
    characterName: string;
    online: boolean;
    docked: boolean;
    dockedLocationID: number;
    solarSystemID: number;
    shipID: number;
  };
  modules: { id: string; enabled: boolean; state: string; reason?: string | null }[];
  industrial: LiveIndustrialState | null;
};

type BridgeState = {
  mode: "preview" | "connecting" | "connected" | "error";
  apiBase: string;
  token: string;
  data: LiveBridgeData | null;
  message: string;
};

const bridgeLinkStorageKey = "x-command.link";

function normalizeBridgeApiBase(apiBase: string) {
  const parsed = new URL(apiBase);
  const localHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !localHttp) throw new Error("The EveJS bridge must use HTTPS.");
  if (parsed.username || parsed.password) throw new Error("The EveJS bridge address cannot contain credentials.");
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("The EveJS bridge address must be an origin without a path, query, or fragment.");
  }
  if (typeof window !== "undefined" && parsed.origin !== window.location.origin) {
    throw new Error("This bundled X Command interface must use its own EveJS server.");
  }
  return parsed.origin;
}

const initialBridgeBootstrap = createBridgeBootstrap();

function createCommandID() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `xc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Command",
    items: [
      { id: "overview", label: "Operations", short: "OP" },
      { id: "contracts", label: "Contracts", short: "CT" },
      { id: "universe", label: "Universe map", short: "UM" },
    ],
  },
  {
    label: "Assets",
    items: [
      { id: "industrial", label: "Industrial Crews", short: "IN" },
      { id: "mercenaries", label: "Mercenary Outfits", short: "MC" },
      { id: "production", label: "Production", short: "PR" },
      { id: "logistics", label: "Logistics", short: "LG" },
      { id: "salvage", label: "Salvage & Recovery", short: "SR" },
    ],
  },
  {
    label: "System",
    items: [{ id: "settings", label: "Connection & Modules", short: "CM" }],
  },
];

const shipImages = {
  retriever: "https://images.evetech.net/types/17478/render?size=512",
  miasmos: "https://images.evetech.net/types/656/render?size=512",
  venture: "https://images.evetech.net/types/32880/render?size=512",
  porpoise: "https://images.evetech.net/types/42244/render?size=512",
  rorqual: "https://images.evetech.net/types/28352/render?size=512",
  catalyst: "https://images.evetech.net/types/16240/render?size=512",
  moa: "https://images.evetech.net/types/623/render?size=512",
};

const contractRows = [
  { name: "Kaalakiota mineral request", type: "Supply", place: "Uitra VI", reward: "6.8M ISK", time: "05:42:18" },
  { name: "Wiyrkomi priority haul", type: "Logistics", place: "Jita IV", reward: "3.2M ISK", time: "02:16:04" },
  { name: "Unregistered battlefield claim", type: "Salvage", place: "Ahtulaima", reward: "Claim rights", time: "00:48:31" },
];

function Metric({ label, value, detail, tone = "blue" }: { label: string; value: string; detail: string; tone?: "blue" | "green" | "amber" }) {
  return (
    <div className={`metric metric-${tone}`}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}

function StatusPill({ children, tone = "green" }: { children: React.ReactNode; tone?: "green" | "blue" | "amber" | "muted" }) {
  return <span className={`status-pill status-${tone}`}><i />{children}</span>;
}

function Progress({ value, tone = "blue" }: { value: number; tone?: "blue" | "green" | "amber" }) {
  return (
    <div className="progress" role="progressbar" aria-label="Cargo capacity used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <span className={`progress-${tone}`} style={{ width: `${value}%` }} />
    </div>
  );
}

function ShipPortrait({ src, name, className = "" }: { src: string; name: string; className?: string }) {
  return (
    <div className={`ship-portrait ${className}`}>
      {src ? <>
        <img src={src} alt={`${name} ship render`} />
      </> : <span className="ship-image-unavailable" role="img" aria-label={`No ship render reported for ${name}`}>NO SHIP RENDER</span>}
      <span className="image-fade" />
      <span className="ship-name">{name}</span>
    </div>
  );
}

function ModuleHeader({ copy, actions }: { copy?: string; actions?: React.ReactNode }) {
  return (
    <header className="module-header">
      {copy && <p className="module-copy">{copy}</p>}
      {actions && <div className="header-actions">{actions}</div>}
    </header>
  );
}

function BridgeBanner({ bridge }: { bridge: BridgeState }) {
  if (bridge.mode === "connected") return null;
  if (bridge.mode === "connecting") {
    return <div className="bridge-banner" role="status"><StatusPill tone="blue">Connecting</StatusPill><span>Verifying the one-click character link…</span></div>;
  }
  if (bridge.mode === "error") {
    return <div className="bridge-banner bridge-error" role="alert"><StatusPill tone="amber">Link needed</StatusPill><span>{bridge.message}</span></div>;
  }
  return <div className="bridge-banner" role="note"><StatusPill tone="muted">Interface preview</StatusPill><span>Sample data only. Once the server bridge is installed, type /x in game to link the active character.</span></div>;
}

function Overview({ onNavigate, notify, bridge }: { onNavigate: (section: Section) => void; notify: (message: string) => void; bridge: BridgeState }) {
  const isConnected = bridge.mode === "connected";
  const industrialState = isConnected ? bridge.data?.industrial ?? null : null;
  const industrialEnabled = Boolean(industrialState?.enabled);
  const liveContracts = isConnected ? industrialState?.contracts ?? [] : null;
  const miner = liveContracts?.find((contract) => contract.role === "miner") ?? null;
  const hauler = liveContracts?.find((contract) => contract.role === "hauler") ?? null;
  const liveCargo = liveContracts?.reduce((sum, contract) => sum + contract.cargoVolumeM3, 0) ?? 0;
  const liveCapacity = liveContracts?.reduce((sum, contract) => sum + contract.cargoCapacityM3, 0) ?? 0;
  const liveCargoPercent = liveCapacity > 0 ? Math.min(100, Math.round((liveCargo / liveCapacity) * 100)) : 0;
  return (
    <div className="screen">
      <ModuleHeader
        copy="Review owned crews and issue server-backed orders."
      />

      <BridgeBanner bridge={bridge} />

      <section className="metric-grid">
        {isConnected ? <>
          <Metric label="Active crews" value={industrialState ? `${liveContracts?.length ?? 0}` : "—"} detail={industrialState ? "reported by EveJS" : "industrial state unavailable"} tone="green" />
          <Metric label="Cargo custody" value={industrialState ? `${liveCargo.toLocaleString()} m³` : "—"} detail={industrialState ? `${liveCapacity.toLocaleString()} m³ total capacity` : "industrial state unavailable"} />
        </> : <>
          <Metric label="Liquid assets" value="68.4M" detail="demo ISK available to command" />
          <Metric label="Active crews" value="2 / 3" detail="demo crew capacity" tone="green" />
          <Metric label="Ore throughput" value="1,248" detail="demo m³ per hour" />
          <Metric label="Physical budget" value="7 / 48" detail="demo Living Universe entities" tone="amber" />
        </>}
      </section>

      <section className="overview-grid" style={isConnected ? { gridTemplateColumns: "1fr" } : undefined}>
        <article className="panel active-operation">
          <div className="panel-topline">
            <div>
              {(isConnected ? !industrialState || !industrialEnabled : true) && (
                <p className="eyebrow">{isConnected ? !industrialState ? "Industrial state unavailable" : "Industrial module disabled" : "Demo operation · OP-0417"}</p>
              )}
              <h2>{isConnected ? !industrialState ? "No industrial telemetry reported" : !industrialEnabled ? "Industrial hirelings are disabled" : liveContracts?.length ? `${liveContracts.length}-ship industrial wing` : "No crew currently contracted" : "Uitra extraction wing"}</h2>
            </div>
            {isConnected && (!industrialState || !industrialEnabled) && <StatusPill tone="amber">{!industrialState ? "Unavailable" : "Disabled"}</StatusPill>}
          </div>
          <div className="wing-visual">
            <ShipPortrait src={miner?.shipTypeID ? `https://images.evetech.net/types/${miner.shipTypeID}/render?size=512` : isConnected ? "" : shipImages.retriever} name={miner?.shipName || miner?.displayName || (isConnected ? industrialState ? "No miner contracted" : "Miner not reported" : "Quiet Resolve")} />
            <div className="link-line">{!isConnected && <span>DEMO 12.4 km</span>}</div>
            <ShipPortrait src={hauler?.shipTypeID ? `https://images.evetech.net/types/${hauler.shipTypeID}/render?size=512` : isConnected ? "" : shipImages.miasmos} name={hauler?.shipName || hauler?.displayName || (isConnected ? industrialState ? "No hauler contracted" : "Hauler not reported" : "Long Carry")} />
          </div>
          <div className="operation-readout">
            <div><span>Miner order</span><strong>{miner?.order || (isConnected ? industrialState ? "No miner" : "Not reported" : "Uitra VI · Asteroid Belt 1")}</strong></div>
            <div><span>Hauler order</span><strong>{hauler?.order || (isConnected ? industrialState ? "No hauler" : "Not reported" : "State War Academy")}</strong></div>
          </div>
          <div className="cargo-line">
            <div><span>Combined custody</span><strong>{isConnected ? industrialState ? `${liveCargo.toLocaleString()} / ${liveCapacity.toLocaleString()} m³` : "Not reported" : "DEMO 41,860 / 58,000 m³"}</strong></div>
            <Progress value={isConnected ? industrialState ? liveCargoPercent : 0 : 72} tone="green" />
          </div>
          <div className="button-row">
            <button className="button primary" onClick={() => onNavigate("industrial")}>Manage crews</button>
            {!isConnected && <button className="button danger" onClick={() => notify("[DEMO] Both sample ships would be recalled after their current safe action.")}>Demo recall</button>}
          </div>
        </article>

        {!isConnected && <aside className="panel signal-feed">
          <div className="panel-topline">
            <div><p className="eyebrow">Demo feed</p><h2>Universe signals</h2></div>
            <button className="text-button" onClick={() => onNavigate("universe")}>View demo feed</button>
          </div>
          <div className="signal-list">
            <button onClick={() => onNavigate("universe")}>
              <span className="signal-icon amber">!</span>
              <span><strong>Demo industrial signature</strong><small>Sample Rorqual-led operation · 2 demo jumps</small></span>
              <time>DEMO</time>
            </button>
            <button onClick={() => onNavigate("salvage")}>
              <span className="signal-icon blue">SR</span>
              <span><strong>Battle aftermath detected</strong><small>Claim window closes in 48 minutes</small></span>
              <time>4m</time>
            </button>
            <button onClick={() => onNavigate("contracts")}>
              <span className="signal-icon green">C</span>
              <span><strong>New logistics contract</strong><small>Wiyrkomi · 3.2M ISK</small></span>
              <time>11m</time>
            </button>
          </div>
        </aside>}
      </section>

      {!isConnected && <section className="panel contract-strip">
        <div className="panel-topline">
          <div><p className="eyebrow">Demo work</p><h2>Contract exchange</h2></div>
          <button className="text-button" onClick={() => onNavigate("contracts")}>All demo contracts</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Contract</th><th>Class</th><th>Location</th><th>Reward</th><th>Expires</th></tr></thead>
            <tbody>{contractRows.map((row) => <tr key={row.name}><td><button className="table-link" onClick={() => onNavigate("contracts")}><span className="row-marker" />{row.name}</button></td><td>{row.type}</td><td>{row.place}</td><td className="isk">{row.reward}</td><td className="mono">{row.time}</td></tr>)}</tbody>
          </table>
        </div>
      </section>}
    </div>
  );
}

const previewIndustrialState: LiveIndustrialState = {
  enabled: true,
  crewModeEnabled: true,
  economyEnabled: false,
  crewPackages: [
    {
      crewTypeID: "venture_crew",
      tier: 1,
      tierLabel: "Tier I",
      name: "Venture Crew",
      composition: "3 Ventures, 1 Miasmos ore hauler",
      hullCount: 4,
      pricing: {
        mobilizationFeeISK: 5_000_000,
        refundableLossEscrowISK: 2_500_000,
        activePayrollISKPerHour: 250_000,
        upfrontISK: 7_500_000,
      },
      security: {
        allowedSecurityClasses: ["highsec", "lowsec", "nullsec"],
      },
    },
    {
      crewTypeID: "barge_crew",
      tier: 2,
      tierLabel: "Tier II",
      name: "Barge Crew",
      composition: "3 Retrievers, 1 Porpoise, 1 Miasmos ore hauler",
      hullCount: 5,
      pricing: {
        mobilizationFeeISK: 55_000_000,
        refundableLossEscrowISK: 155_000_000,
        activePayrollISKPerHour: 1_500_000,
        upfrontISK: 210_000_000,
      },
      security: {
        allowedSecurityClasses: ["highsec", "lowsec", "nullsec"],
      },
    },
  ],
  systems: [
    {
      systemID: 99000001,
      systemName: "Demo System Alpha",
      securityStatus: 0.8,
      securityClass: "highsec",
      sites: [
        { siteID: 99000101, siteName: "Demo Asteroid Belt 1", siteType: "asteroid_belt", systemID: 99000001, status: "assigned", availability: "assigned", assignedContractID: "demo-miner", assignedContractIDs: ["demo-miner"] },
        { siteID: 99000102, siteName: "Demo Asteroid Belt 2", siteType: "asteroid_belt", systemID: 99000001, status: "unassigned", availability: "available", assignedContractID: null, assignedContractIDs: [] },
      ],
    },
    {
      systemID: 99000002,
      systemName: "Demo System Beta",
      securityStatus: 0.5,
      securityClass: "highsec",
      sites: [
        { siteID: 99000201, siteName: "Demo Asteroid Belt 1", siteType: "asteroid_belt", systemID: 99000002, status: "unassigned", availability: "available", assignedContractID: null, assignedContractIDs: [] },
      ],
    },
  ],
  contracts: [
    {
      contractID: "demo-miner",
      serial: 17,
      role: "miner",
      state: "active",
      order: "mine",
      pilotName: "Demo Crew Alpha",
      shipName: "Sample Retriever",
      displayName: "Sample Retriever",
      shipTypeID: 17478,
      cargoStatus: "custody",
      cargoVolumeM3: 14800,
      cargoCapacityM3: 27500,
      expiresAtMs: 0,
      phase: "extracting",
      assignedSiteID: 99000101,
      assignedSiteName: "Demo Asteroid Belt 1",
      assignedSystemName: "Demo System Alpha",
    },
    {
      contractID: "demo-hauler",
      serial: 18,
      role: "hauler",
      state: "active",
      order: "haul",
      pilotName: "Demo Crew Beta",
      shipName: "Sample Miasmos",
      displayName: "Sample Miasmos",
      shipTypeID: 656,
      cargoStatus: "custody",
      cargoVolumeM3: 7600,
      cargoCapacityM3: 42000,
      expiresAtMs: 0,
      phase: "collecting",
      assignedSiteID: null,
      assignedSiteName: null,
      assignedSystemName: null,
    },
  ],
};

function entityKey(value: EntityID | null | undefined) {
  return value === null || value === undefined ? "" : String(value);
}

function readableToken(value: string | null | undefined, fallback = "Not reported") {
  if (!value) return fallback;
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatISK(value: number | null | undefined) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return "Not reported";
  return `${Math.round(numeric).toLocaleString("en-US")} ISK`;
}

function formatSecurityClasses(values: string[] | null | undefined) {
  const labels: Record<string, string> = {
    highsec: "High security",
    lowsec: "Low security",
    nullsec: "Null security",
  };
  const normalized = [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => String(value || "").trim().toLowerCase())
      .filter(Boolean),
  )];
  return normalized.length
    ? normalized.map((value) => labels[value] || readableToken(value)).join(" · ")
    : "Not reported";
}

function contractStatusTone(status: string): "green" | "blue" | "amber" | "muted" {
  const normalized = status.toLowerCase();
  if (!normalized) return "muted";
  if (/(recovery|required|failed|error|stranded|paused)/.test(normalized)) return "amber";
  if (/(transit|returning|withdrawing|standby)/.test(normalized)) return "blue";
  if (/(active|mining|extracting|collecting|hauling)/.test(normalized)) return "green";
  return "muted";
}

function formatExpiry(expiresAtMs: number, demo: boolean) {
  if (demo) return "Demo contract window";
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return "Not reported";
  return `${new Date(expiresAtMs).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function contractLocation(contract: LiveContract) {
  const system = contract.assignedSystemName || contract.systemName || "";
  const site = contract.assignedSiteName || "";
  if (site && system) return `${site} / ${system}`;
  return site || system || "Unassigned";
}

function CrewCard({ ship, pilot, role, image, cargoVolume, cargoCapacity, status, details, children }: {
  ship: string;
  pilot: string;
  role: string;
  image: string;
  cargoVolume: number;
  cargoCapacity: number;
  status: string;
  details: { label: string; value: string }[];
  children: React.ReactNode;
}) {
  const cargo = cargoCapacity > 0 ? Math.min(100, Math.max(0, Math.round((cargoVolume / cargoCapacity) * 100))) : 0;
  return (
    <article className="panel crew-card">
      <ShipPortrait src={image} name={ship} className="crew-portrait" />
      <div className="crew-body">
        <div className="panel-topline compact">
          <div><p className="eyebrow">{role}</p><h2>{ship}</h2><p className="pilot-name">Crew chief - {pilot || "Not reported"}</p></div>
          <StatusPill tone={contractStatusTone(status)}>{readableToken(status)}</StatusPill>
        </div>
        <div className="crew-stats">
          {details.map((detail) => <div key={detail.label}><span>{detail.label}</span><strong>{detail.value}</strong></div>)}
        </div>
        <div className="cargo-line">
          <div><span>Cargo custody</span><strong>{cargoVolume.toLocaleString()} / {cargoCapacity.toLocaleString()} m3</strong></div>
          <Progress value={cargo} tone={cargo > 75 ? "amber" : "green"} />
        </div>
        <div className="button-row crew-actions">{children}</div>
      </div>
    </article>
  );
}

function Industrial({ notify, bridge, onAction, bridgeBusy }: { notify: (message: string) => void; bridge: BridgeState; onAction: (action: string, input?: Record<string, unknown>) => Promise<boolean>; bridgeBusy: boolean }) {
  const [selectedSystemKey, setSelectedSystemKey] = useState("");
  const [selectedMinerKey, setSelectedMinerKey] = useState("");
  const [selectedHaulerKey, setSelectedHaulerKey] = useState("");
  const [selectedCrewTypeID, setSelectedCrewTypeID] = useState("");
  const [destinations, setDestinations] = useState<Record<string, { value: string; snapshot: string }>>({});
  const [pendingKey, setPendingKey] = useState("");
  const isConnected = bridge.mode === "connected";
  const isPreview = bridge.mode === "preview";
  const isOnline = isPreview || Boolean(bridge.data?.character.online);
  const isDocked = isPreview || Boolean(bridge.data?.character.docked);
  const industrial = isConnected ? bridge.data?.industrial ?? null : isPreview ? previewIndustrialState : null;
  const industrialModule = bridge.data?.modules.find((module) => module.id === "industrial") ?? null;
  const moduleExplicitlyDisabled = isConnected && (industrial?.enabled === false || industrialModule?.enabled === false);
  const contracts = industrial?.contracts ?? [];
  const systems = industrial?.systems ?? [];
  const crewModeEnabled = industrial?.crewModeEnabled === true;
  const economyEnabled = industrial?.economyEnabled === true;
  const crewPackages = industrial?.crewPackages ?? [];
  const selectedCrewPackage = crewPackages.find((crewPackage) => crewPackage.crewTypeID === selectedCrewTypeID) ?? crewPackages[0] ?? null;
  const miners = contracts.filter((contract) => contract.role === "miner");
  const haulers = contracts.filter((contract) => contract.role === "hauler");
  const assignableMiners = miners.filter((contract) => contract.state.toLowerCase() === "active");
  const activeContracts = contracts.filter((contract) => contract.state.toLowerCase() === "active");
  const selectedSystem = systems.find((system) => entityKey(system.systemID) === selectedSystemKey) ?? systems[0] ?? null;
  const selectedMiner = assignableMiners.find((contract) => contract.contractID === selectedMinerKey) ?? assignableMiners[0] ?? null;
  const selectedHauler = haulers.find((contract) => contract.contractID === selectedHaulerKey) ?? haulers[0] ?? null;
  const destinationSnapshot = selectedHauler ? `${selectedHauler.destinationStationID ?? ""}:${selectedHauler.homeStationID ?? ""}:${bridge.data?.character.dockedLocationID ?? ""}` : "";
  const committedDestination = selectedHauler ? destinations[selectedHauler.contractID] : null;
  const authoritativeDestination = selectedHauler?.destinationStationID && selectedHauler.destinationStationID === selectedHauler.homeStationID
    ? "home"
    : selectedHauler?.destinationStationID && selectedHauler.destinationStationID === bridge.data?.character.dockedLocationID
      ? "current"
      : "";
  const selectedDestination = committedDestination?.snapshot === destinationSnapshot ? committedDestination.value : authoritativeDestination;
  const commandBlockReason = isPreview
    ? ""
    : !isConnected
      ? "Link an active EveJS character before issuing industrial orders."
      : moduleExplicitlyDisabled
        ? "Industrial hirelings are disabled in the server configuration."
        : !industrial
          ? "Industrial state is not available from the EveJS bridge."
        : !isOnline
          ? "The linked character is offline. Industrial status is read only until that character is online."
          : "";
  const hireBlockReason = commandBlockReason || (!isDocked ? "Dock the linked character before hiring a crew." : "");
  const pendingReason = pendingKey || bridgeBusy ? "Wait for the current command or server refresh to finish." : "";

  const issue = async (key: string, action: string, input: Record<string, unknown>, demoMessage: string) => {
    if (isPreview) {
      notify(`[DEMO] ${demoMessage}`);
      return true;
    }
    if (commandBlockReason) {
      notify(commandBlockReason);
      return false;
    }
    setPendingKey(key);
    try {
      return await onAction(action, input);
    } finally {
      setPendingKey("");
    }
  };

  const assignMiner = async (site: LiveIndustrialSite) => {
    if (!selectedMiner) {
      notify(isPreview ? "[DEMO] Hire a miner before assigning a site." : "Hire a miner before assigning a site.");
      return;
    }
    await issue(
      `assign-${entityKey(site.siteID)}`,
      "assign_site",
      { selector: selectedMiner.contractID, siteID: site.siteID },
      `${selectedMiner.shipName || selectedMiner.displayName} would be assigned to ${site.siteName}.`,
    );
  };

  const setLiveDestination = async (value: string) => {
    if (!value) return;
    if (!selectedHauler) {
      notify(isPreview ? "[DEMO] Hire a hauler before setting a destination." : "Hire a hauler before setting a destination.");
      return;
    }
    if (value === "current" && !isDocked) {
      notify("Dock the linked character before selecting the current station as a destination.");
      return;
    }
    const committed = await issue(
      `destination-${selectedHauler.contractID}`,
      "destination",
      { selector: selectedHauler.contractID, destination: value },
      `${selectedHauler.shipName || selectedHauler.displayName} would deliver to the ${value === "home" ? "home station" : "current station"}.`,
    );
    if (committed) {
      setDestinations((current) => ({ ...current, [selectedHauler.contractID]: { value, snapshot: destinationSnapshot } }));
    }
  };

  const standbyAll = async () => {
    if (isPreview) {
      notify("[DEMO] Every sample crew would enter standby in sequence.");
      return;
    }
    for (const contract of activeContracts) {
      const completed = await issue(`standby-${contract.contractID}`, "order", { selector: contract.contractID, order: "standby" }, `${contract.shipName || contract.displayName} would stand by.`);
      if (!completed) break;
    }
  };

  const dismissContract = async (contract: LiveContract) => {
    const name = contract.shipName || contract.displayName || `Contract #${contract.serial}`;
    if (!isPreview && !window.confirm(`Dismiss ${name}? The contract will end and the crew will leave your command.`)) return;
    await issue(`dismiss-${contract.contractID}`, "dismiss", { selector: contract.contractID }, `${name} would be dismissed.`);
  };

  const commissionCrew = async () => {
    if (!selectedCrewPackage) {
      notify("EveJS did not report a complete crew package to commission.");
      return;
    }
    await issue(
      `hire-${selectedCrewPackage.crewTypeID}`,
      "hire",
      { crewTypeID: selectedCrewPackage.crewTypeID },
      `${selectedCrewPackage.name} would be commissioned${economyEnabled ? " with server-settled pricing" : " without an ISK charge while crew economy is disabled"}.`,
    );
  };

  const systemAssignmentCount = (system: LiveIndustrialSystem) => {
    const siteKeys = new Set(system.sites.map((site) => entityKey(site.siteID)));
    return miners.filter((contract) => siteKeys.has(entityKey(contract.assignedSiteID))).length;
  };

  const assignedMinersForSite = (site: LiveIndustrialSite) => {
    const contractIDs = new Set([...(site.assignedContractIDs ?? []), ...(site.assignedContractID ? [site.assignedContractID] : [])]);
    return miners.filter((contract) => contractIDs.has(contract.contractID) || entityKey(contract.assignedSiteID) === entityKey(site.siteID));
  };

  const actionsDisabled = Boolean(pendingKey) || bridgeBusy || Boolean(commandBlockReason);
  const hiringDisabled = Boolean(pendingKey) || bridgeBusy || Boolean(hireBlockReason);
  const headerActions = industrial && !crewModeEnabled ? <>
    <button className="button ghost" disabled={hiringDisabled} title={pendingReason || hireBlockReason || "Hire a mining crew"} onClick={() => void issue("hire-miner", "hire", { role: "miner" }, "A miner contract would be opened.")}>Hire miner</button>
    <button className="button primary" disabled={hiringDisabled} title={pendingReason || hireBlockReason || "Hire a hauling crew"} onClick={() => void issue("hire-hauler", "hire", { role: "hauler" }, "A hauler contract would be opened.")}>Hire hauler</button>
  </> : null;

  return (
    <div className="screen" aria-busy={Boolean(pendingKey) || bridgeBusy}>
      <ModuleHeader
        copy="Assign mining sites and issue crew orders."
        actions={headerActions}
      />
      <BridgeBanner bridge={bridge} />
      {!isPreview && (commandBlockReason || !isDocked) && <div className="action-constraint" role="status"><strong>{commandBlockReason ? "Industrial commands unavailable" : "Hiring requires docking"}</strong><span>{commandBlockReason || "Remote crew orders remain available, but hiring and the Current station destination require the linked character to be docked."}</span></div>}

      {industrial ? <>
        {crewModeEnabled && <section className="panel crew-commission-panel" aria-labelledby="crew-commission-title">
          <div className="crew-commission-topline">
            <div className="crew-commission-intro">
              <span className="command-label">Commissioning</span>
              <strong id="crew-commission-title">Complete mining crew</strong>
              <small>Choose one server-authored crew package. Its ships, doctrine, security limits, and quote stay together.</small>
            </div>
            <label htmlFor="crew-package-select">
              <span>Crew package</span>
              <select
                id="crew-package-select"
                value={selectedCrewPackage?.crewTypeID ?? ""}
                disabled={!crewPackages.length || Boolean(pendingKey)}
                onChange={(event) => setSelectedCrewTypeID(event.target.value)}
              >
                {!crewPackages.length && <option value="">No crew packages reported</option>}
                {crewPackages.map((crewPackage) => (
                  <option key={crewPackage.crewTypeID} value={crewPackage.crewTypeID}>
                    {crewPackage.name}{crewPackage.tierLabel ? ` · ${crewPackage.tierLabel}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button primary"
              disabled={!selectedCrewPackage || hiringDisabled}
              title={pendingReason || hireBlockReason || (economyEnabled ? "Commission this complete crew using the displayed server pricing" : "Commission this complete crew; the displayed quote is not charged while crew economy is disabled")}
              onClick={() => void commissionCrew()}
            >
              Commission crew
            </button>
          </div>
          {selectedCrewPackage ? <>
            <dl className="crew-package-facts">
              <div><dt>Tier</dt><dd>{selectedCrewPackage.tierLabel || (selectedCrewPackage.tier > 0 ? `Tier ${selectedCrewPackage.tier}` : "Not reported")}</dd></div>
              <div><dt>Composition</dt><dd>{selectedCrewPackage.composition || "Not reported"}</dd></div>
              <div><dt>Hull count</dt><dd>{selectedCrewPackage.hullCount > 0 ? selectedCrewPackage.hullCount.toLocaleString("en-US") : "Not reported"}</dd></div>
              <div><dt>Allowed space</dt><dd>{formatSecurityClasses(selectedCrewPackage.security?.allowedSecurityClasses)}</dd></div>
              <div><dt>Mobilization</dt><dd>{formatISK(selectedCrewPackage.pricing?.mobilizationFeeISK)}</dd></div>
              <div><dt>Refundable loss escrow</dt><dd>{formatISK(selectedCrewPackage.pricing?.refundableLossEscrowISK)}</dd></div>
              <div><dt>Payroll / hour</dt><dd>{formatISK(selectedCrewPackage.pricing?.activePayrollISKPerHour)}</dd></div>
              <div className="crew-package-total"><dt>Upfront total</dt><dd>{formatISK(selectedCrewPackage.pricing?.upfrontISK)}</dd></div>
            </dl>
            <p className={`crew-pricing-note ${economyEnabled ? "pricing-active" : "pricing-quoted"}`}>
              <strong>{economyEnabled ? "Pricing active" : "Quote only — not charged"}</strong>
              <span>{economyEnabled ? "EveJS will settle the displayed costs when the crew is commissioned." : "Crew economy is disabled on this server. These authored prices are shown for planning, but commissioning does not charge ISK."}</span>
            </p>
          </> : <div className="crew-package-empty">EveJS has not reported any complete crew packages.</div>}
        </section>}

        <div className="command-band industrial-command-band">
          <div><span className="command-label">Bulk controls</span><strong>Hauler delivery</strong><small>Set one delivery destination or stand down active crews.</small></div>
          <label htmlFor="hauler-select"><span>Hauler</span><select id="hauler-select" value={selectedHauler?.contractID ?? ""} disabled={!haulers.length || Boolean(pendingKey)} onChange={(event) => setSelectedHaulerKey(event.target.value)}><option value="" disabled>No hauler contracted</option>{haulers.map((contract) => <option key={contract.contractID} value={contract.contractID}>{contract.shipName || contract.displayName || `Contract #${contract.serial}`}</option>)}</select></label>
          <label htmlFor="hauler-destination"><span>Delivery destination</span><select id="hauler-destination" value={selectedDestination} title={pendingReason || commandBlockReason || "Set this hauler's delivery destination"} disabled={!selectedHauler || actionsDisabled} onChange={(event) => void setLiveDestination(event.target.value)}><option value="">Choose destination</option><option value="home">Home station</option><option value="current" disabled={!isDocked}>Current station{!isDocked ? " (dock first)" : ""}</option></select><small className="destination-readout">Server destination: {selectedHauler?.destinationStationID || "not reported"}</small></label>
          <button className="button ghost" disabled={!activeContracts.length || actionsDisabled} title={pendingReason || commandBlockReason || (!activeContracts.length ? "No active crew can accept a standby order" : "Place each active crew on standby in sequence")} onClick={() => void standbyAll()}>Standby active</button>
        </div>

        <section className="industrial-operations" aria-labelledby="site-command-title">
          <aside className="panel system-browser">
            <div className="panel-topline"><div><p className="eyebrow">Operational systems</p><h2>Select a system</h2></div></div>
            {systems.length ? <nav className="system-list" aria-label="Systems with industrial mining sites">
              {systems.map((system) => {
                const selected = selectedSystem?.systemID === system.systemID;
                const security = system.securityStatus === null || system.securityStatus === undefined ? "Security not reported" : `${system.securityStatus.toFixed(1)}${system.securityClass ? ` ${system.securityClass}` : ""}`;
                const assignmentCount = systemAssignmentCount(system);
                return <button key={system.systemID} className={selected ? "selected" : ""} aria-pressed={selected} onClick={() => setSelectedSystemKey(entityKey(system.systemID))}>
                  <span><strong>{system.systemName || `System ${system.systemID}`}</strong><small>{security}</small></span>
                  <span className="system-count"><strong>{system.sites.length}</strong><small>site{system.sites.length === 1 ? "" : "s"}</small></span>
                  <span className="system-count"><strong>{assignmentCount}</strong><small>miner{assignmentCount === 1 ? "" : "s"}</small></span>
                </button>;
              })}
            </nav> : <div className="telemetry-empty"><strong>No mining systems reported</strong><span>EveJS has not returned any charted industrial sites for this character.</span></div>}
          </aside>

          <div className="panel site-command-panel">
            <div className="site-command-heading">
              <div><p className="eyebrow">Site command</p><h2 id="site-command-title">{selectedSystem?.systemName || "No system selected"}</h2><p>{selectedSystem ? `${selectedSystem.sites.length} charted mining site${selectedSystem.sites.length === 1 ? "" : "s"}` : "Select an operational system to inspect its sites."}</p></div>
              <label htmlFor="miner-select"><span>Active miner to assign or move</span><select id="miner-select" value={selectedMiner?.contractID ?? ""} disabled={!assignableMiners.length || Boolean(pendingKey)} onChange={(event) => setSelectedMinerKey(event.target.value)}><option value="" disabled>{miners.length ? "Resume a miner before assignment" : "No miner contracted"}</option>{assignableMiners.map((contract) => <option key={contract.contractID} value={contract.contractID}>{contract.shipName || contract.displayName || `Contract #${contract.serial}`}</option>)}</select></label>
            </div>
            {selectedSystem?.sites.length ? <div className="site-list">
              {selectedSystem.sites.map((site) => {
                const assignedMiners = assignedMinersForSite(site);
                const selectedAlreadyAssigned = Boolean(selectedMiner && assignedMiners.some((contract) => contract.contractID === selectedMiner.contractID));
                const selectedMinerHasSite = Boolean(selectedMiner?.assignedSiteID);
                const assigned = assignedMiners.length > 0 || site.availability === "assigned" || site.status === "assigned";
                const assignedLabel = assignedMiners.length
                  ? assignedMiners.map((contract) => contract.shipName || contract.displayName || `Contract #${contract.serial}`).join(", ")
                  : assigned ? "Assigned contract - details unavailable" : "No miner assigned";
                return <article className={`site-row ${assigned ? "site-assigned" : "site-available"}`} key={entityKey(site.siteID)}>
                  <span className="site-marker" aria-hidden="true">{assigned ? "IN" : "--"}</span>
                  <div className="site-identity"><span>{readableToken(site.siteType, "Mining site")}</span><strong>{site.siteName || `Site ${site.siteID}`}</strong><small>Site ID {site.siteID}</small></div>
                  <div className="site-assignment"><span>Assigned miner</span><strong>{assignedLabel}</strong></div>
                  <StatusPill tone={assigned ? "blue" : "green"}>{assigned ? "Assigned" : "Available"}</StatusPill>
                  <button className="button primary" disabled={!selectedMiner || selectedAlreadyAssigned || actionsDisabled} title={pendingReason || commandBlockReason || (!selectedMiner ? "Hire a miner before assigning a site" : selectedAlreadyAssigned ? "This miner is already assigned here" : "Assign the selected miner to this site")} onClick={() => void assignMiner(site)}>{selectedAlreadyAssigned ? "Assigned here" : selectedMinerHasSite ? "Move miner here" : "Assign miner"}</button>
                </article>;
              })}
            </div> : <div className="telemetry-empty site-empty"><strong>No charted sites in this system</strong><span>There is currently nowhere in this system that EveJS can assign a mining crew.</span></div>}
          </div>
        </section>

        <section className="crew-roster" aria-labelledby="crew-roster-title">
          <div className="section-heading"><div><h2 id="crew-roster-title">Crew roster</h2></div><span>{contracts.length} reported</span></div>
          {contracts.length ? <div className="crew-grid">
            {contracts.map((contract) => {
              const name = contract.shipName || contract.displayName || `Contract #${contract.serial}`;
              const phase = contract.phase || contract.state || contract.order || "";
              const contractState = contract.state.toLowerCase();
              const activeContract = contractState === "active";
              const paused = contractState === "paused";
              const canTogglePause = activeContract || paused;
              const image = contract.shipTypeID ? `https://images.evetech.net/types/${contract.shipTypeID}/render?size=512` : "";
              const controlReason = pendingReason || commandBlockReason || (!activeContract ? "Resume this contract before issuing work orders." : "");
              return <CrewCard
                key={contract.contractID}
                ship={name}
                pilot={contract.pilotName}
                role={`${contract.role === "miner" ? "Mining" : "Hauling"} contract - #${contract.serial}`}
                image={image}
                cargoVolume={contract.cargoVolumeM3}
                cargoCapacity={contract.cargoCapacityM3}
                status={phase}
                details={[
                  { label: "Assignment", value: isPreview ? `Demo - ${contractLocation(contract)}` : contractLocation(contract) },
                  { label: "Order", value: readableToken(contract.order) },
                  { label: "Expires", value: formatExpiry(contract.expiresAtMs, isPreview) },
                ]}
              >
                {!activeContract && <span className="crew-control-note" role="status">Work orders are unavailable while this contract is {readableToken(contract.state)}.{paused ? " Resume it to issue mining, hauling, standby, home, or withdraw orders." : ""}</span>}
                <button className="button primary" disabled={actionsDisabled || !activeContract || (contract.role === "miner" && !contract.assignedSiteID)} title={controlReason || (contract.role === "miner" && !contract.assignedSiteID ? "Assign this miner to a site before starting work" : "Start this crew's assigned work")} onClick={() => void issue(`work-${contract.contractID}`, "order", { selector: contract.contractID, order: contract.role === "miner" ? "mine" : "haul" }, `${name} would begin its work order.`)}>{contract.role === "miner" ? "Mine assigned site" : "Collect cargo"}</button>
                <button className="button ghost" disabled={actionsDisabled || !canTogglePause} title={pendingReason || commandBlockReason || (!canTogglePause ? "This contract cannot be paused or resumed in its current state." : `${paused ? "Resume" : "Pause"} this contract`)} onClick={() => void issue(`pause-${contract.contractID}`, paused ? "resume" : "pause", { selector: contract.contractID }, `${name} would ${paused ? "resume" : "pause"}.`)}>{paused ? "Resume" : "Pause"}</button>
                <button className="button ghost" disabled={actionsDisabled || !activeContract} title={controlReason || "Place this crew on standby"} onClick={() => void issue(`standby-${contract.contractID}`, "order", { selector: contract.contractID, order: "standby" }, `${name} would stand by.`)}>Standby</button>
                <button className="button ghost" disabled={actionsDisabled || !activeContract} title={controlReason || "Order this crew home"} onClick={() => void issue(`home-${contract.contractID}`, "order", { selector: contract.contractID, order: "home" }, `${name} would return home.`)}>Return home</button>
                <button className="button ghost" disabled={actionsDisabled || !activeContract} title={controlReason || "Withdraw this crew safely"} onClick={() => void issue(`withdraw-${contract.contractID}`, "order", { selector: contract.contractID, order: "withdraw" }, `${name} would withdraw safely.`)}>Withdraw</button>
                <button className="button danger" disabled={actionsDisabled} title={pendingReason || commandBlockReason || "End this crew contract"} onClick={() => void dismissContract(contract)}>Dismiss contract</button>
              </CrewCard>;
            })}
          </div> : <section className="panel empty-state"><p className="eyebrow">No active contracts</p><h2>Hire a miner or hauler while docked.</h2><p>EveJS will report the new contract here. A miner does not begin work until you assign it to a site above.</p></section>}
        </section>

      </> : <section className="panel empty-state telemetry-state"><p className="eyebrow">Industrial telemetry unavailable</p><h2>{bridge.mode === "connecting" ? "Connecting to EveJS" : moduleExplicitlyDisabled ? "Industrial hirelings are disabled" : "No industrial data is available"}</h2><p>{bridge.mode === "error" ? "Use a fresh /x link from the active character, then reopen this screen." : moduleExplicitlyDisabled ? (industrialModule?.reason || "Enable the industrial hirelings module in the server configuration before issuing orders.") : "The bridge has not returned industrial state for this character."}</p></section>}
    </div>
  );
}

const moduleData: Record<Exclude<Section, "overview" | "industrial" | "settings" | "universe">, { eyebrow: string; title: string; copy: string; art: string; state: string; cards: { title: string; meta: string; detail: string; action: string }[] }> = {
  mercenaries: {
    eyebrow: "Asset command · Security division",
    title: "Mercenary outfits",
    copy: "Contract armed escorts and strike teams where server rules allow them. High-security combat remains locked until its balance rules are proven.",
    art: shipImages.moa,
    state: "0.0 PILOT PROGRAM",
    cards: [
      { title: "Frontier escort", meta: "0.0 and low-security only", detail: "A defensive cruiser follows a designated industrial wing and engages legal aggressors.", action: "Review doctrine" },
      { title: "Strike contract", meta: "Not yet connected", detail: "Issue an objective rather than micromanaging combat. Losses and ammunition remain real.", action: "View specification" },
      { title: "Garrison retainer", meta: "Living Universe", detail: "Hire a patrol to protect a player-operated industrial site within the shared NPC budget.", action: "View specification" },
    ],
  },
  production: {
    eyebrow: "Asset command · Industry network",
    title: "Production control",
    copy: "Plan manufacturing chains against real station supply, stockpiles, blueprints, and market demand. EveJS owns every material movement and completed job.",
    art: shipImages.porpoise,
    state: "4 QUEUED JOBS",
    cards: [
      { title: "Retriever hull program", meta: "42% complete · 1h 18m", detail: "Uitra VI production line · all minerals reserved in station custody.", action: "Inspect job" },
      { title: "Strip Miner I batch", meta: "Queued · position 2", detail: "Twelve modules for the Kestrel Reach industrial reserve.", action: "Inspect job" },
      { title: "Supply shortfall", meta: "Needs 18,400 Tritanium", detail: "Create a mining order, buy order, or logistics contract from the same requirement.", action: "Source materials" },
    ],
  },
  logistics: {
    eyebrow: "Asset command · Logistics network",
    title: "Logistics orders",
    copy: "Move cargo through simple destinations and priorities. Orders are intentionally broad so the stock EVE client stays the flight interface.",
    art: shipImages.miasmos,
    state: "1 ACTIVE ROUTE",
    cards: [
      { title: "Uitra mineral shuttle", meta: "Long Carry · active", detail: "Collect from assigned wing, deliver at 80% capacity, repeat until recalled.", action: "Manage route" },
      { title: "Station resupply", meta: "Available", detail: "Create an auditable station-to-station delivery order using owned stock.", action: "Create order" },
      { title: "Emergency recovery", meta: "Safe-state protocol", detail: "Separated ships stand down; cargo custody survives disconnects, docking, and jumps.", action: "View policy" },
    ],
  },
  salvage: {
    eyebrow: "Asset command · Recovery office",
    title: "Salvage & recovery",
    copy: "Discover simulated battle aftermaths, claim recovery rights, and turn temporary scenes into visible expeditions without leaving wrecks forever.",
    art: shipImages.catalyst,
    state: "1 CLAIM AVAILABLE",
    cards: [
      { title: "Ahtulaima aftermath", meta: "Claim expires in 48m", detail: "Medium battlefield · 14 wreck signatures · probable Guristas involvement.", action: "Claim site" },
      { title: "Recovery crew", meta: "No crew contracted", detail: "A future civilian salvage team can work a claimed field within the physical entity budget.", action: "Review contract" },
      { title: "Cleanup policy", meta: "Automatic", detail: "Unclaimed scenes abstract after 25 minutes; claimed sites persist only while meaningfully active.", action: "View policy" },
    ],
  },
  contracts: {
    eyebrow: "Capsuleer exchange",
    title: "Contracts & opportunities",
    copy: "A single board for hireling agreements, station requests, production work, salvage claims, and procedural offers generated by the living universe.",
    art: shipImages.venture,
    state: "3 AVAILABLE",
    cards: contractRows.map((row) => ({ title: row.name, meta: `${row.type} · ${row.place}`, detail: `Reward: ${row.reward} · offer expires in ${row.time}.`, action: "Review offer" })),
  },
};

function FeatureModule({ section, bridge }: { section: keyof typeof moduleData; bridge: BridgeState }) {
  const data = moduleData[section];
  const isPreview = bridge.mode === "preview";
  const liveModule = bridge.data?.modules.find((module) => module.id === section) ?? null;
  return (
    <div className="screen">
      <ModuleHeader copy={data.copy} />
      <BridgeBanner bridge={bridge} />
      {isPreview ? <>
      <section className="feature-grid">
        {data.cards.map((card, index) => (
          <article className="panel feature-card" key={card.title}>
            <div className="card-index">0{index + 1}</div>
            <p className="eyebrow">{card.meta}</p>
            <h2>{card.title}</h2>
            <p>{card.detail}</p>
          </article>
        ))}
      </section>
      </> : <section className="panel empty-state telemetry-state"><p className="eyebrow">Authoritative adapter status</p><h2>{liveModule?.enabled ? "No live records are exposed for this module" : "This module is not available"}</h2><p>{liveModule?.reason || (liveModule?.enabled ? "The server reports this module as enabled, but its live records and controls are not connected to X Command yet." : "Sample cards are hidden while a character is linked so they cannot be mistaken for live EveJS activity.")}</p></section>}
    </div>
  );
}

function Settings({ notify, bridge, bridgeBusy, onResetLink }: { notify: (message: string) => void; bridge: BridgeState; bridgeBusy: boolean; onResetLink: () => Promise<void> }) {
  const isPreview = bridge.mode === "preview";
  const canForgetLink = bridge.mode === "connected" || Boolean(bridge.token);
  const forgetDisabled = canForgetLink && bridgeBusy;
  const connectionName = bridge.mode === "connected" ? (bridge.data?.character.characterName || "Unreported character") : isPreview ? "Astra Vale (Demo)" : "No linked character";
  const previewEnabledModules = new Set(["industrial", "universe", "logistics"]);
  const rows = [
    ["industrial", "Industrial crews", "Mining and hauling hireling contracts"],
    ["universe", "Living Universe", "Background events and physical scene promotion"],
    ["production", "Production control", "Manufacturing and supply-chain command"],
    ["logistics", "Logistics orders", "Cargo routes and station deliveries"],
    ["salvage", "Salvage claims", "Battle aftermath discovery and cleanup"],
    ["mercenaries", "Mercenary outfits", "Armed hirelings outside high security"],
  ] as const;
  return (
    <div className="screen">
      <ModuleHeader copy="Review the server features available to this character." />
      <BridgeBanner bridge={bridge} />
      <section className="settings-layout">
        <div className="panel toggle-panel">
          <div className="panel-topline"><div><h2>Module availability</h2></div></div>
          {isPreview ? rows.map(([id, label, detail]) => (
            <div className="module-status-row" key={id}><span><strong>{label}</strong><small>{detail}</small></span><StatusPill tone={previewEnabledModules.has(id) ? "blue" : "muted"}>{previewEnabledModules.has(id) ? "Enabled" : "Disabled"}</StatusPill></div>
          )) : bridge.mode === "connected" ? rows.map(([id, label, detail]) => {
            const moduleState = bridge.data?.modules.find((entry) => entry.id === id) ?? null;
            return <div className="module-status-row" key={id}><span><strong>{label}</strong><small>{moduleState?.reason || detail}</small></span><StatusPill tone={moduleState?.enabled ? "green" : "muted"}>{moduleState ? (moduleState.enabled ? readableToken(moduleState.state, "Enabled") : "Disabled") : "Not reported"}</StatusPill></div>;
          }) : <div className="telemetry-empty"><strong>Module manifest unavailable</strong><span>Use a valid /x character link to inspect server feature gates.</span></div>}
        </div>
        <aside className="panel connection-panel">
          <h2>Character link</h2>
          <strong>{connectionName}</strong><small>{bridge.mode === "connected" ? "Character session" : isPreview ? "Interface preview" : "Link unavailable"}</small>
          <button className="button ghost" disabled={forgetDisabled} aria-disabled={forgetDisabled} title={forgetDisabled ? "Wait for the current server request to finish before forgetting this link" : canForgetLink ? "Forget this browser's saved character link" : "Learn how to link a character"} onClick={() => canForgetLink ? void onResetLink() : notify("Type /x in game after the bridge patch is installed.")}>{canForgetLink ? "Forget saved link" : "How to link"}</button>
        </aside>
      </section>
    </div>
  );
}

export default function XCommand() {
  const [active, setActive] = useState<Section>("overview");
  const [toast, setToast] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [bridge, setBridge] = useState<BridgeState>({ mode: "preview", apiBase: "", token: "", data: null, message: "" });
  const [refreshing, setRefreshing] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const linkGeneration = useRef(0);
  const sessionRequestGeneration = useRef(0);
  const mutationRequestGeneration = useRef(0);
  const refreshInFlight = useRef(false);
  const mutationInFlight = useRef(false);
  const activeLabel = useMemo(() => navGroups.flatMap((group) => group.items).find((item) => item.id === active)?.label ?? "Operations", [active]);
  const liveIndustrialCount = bridge.mode === "connected" ? bridge.data?.industrial?.contracts.length ?? 0 : 0;
  const linkedOnline = bridge.mode === "connected" && Boolean(bridge.data?.character.online);
  const topSystem = bridge.mode === "connected" ? (bridge.data?.character.solarSystemID || "Unavailable") : bridge.mode === "preview" ? "Preview" : "Unavailable";
  const displayedCharacterName = bridge.mode === "connected" ? (bridge.data?.character.characterName || "Unreported character") : bridge.mode === "preview" ? "Astra Vale" : "No linked character";
  const bridgeBusy = refreshing || mutating;
  const shellStatus = bridge.mode === "connected"
    ? { label: linkedOnline ? "Online" : "Offline", detail: `System ${topSystem}`, tone: linkedOnline ? "online" : "offline" }
    : bridge.mode === "connecting"
      ? { label: "Connecting", detail: "EveJS bridge", tone: "connecting" }
      : bridge.mode === "error"
        ? { label: "Not linked", detail: "Use /x in game", tone: "offline" }
        : { label: "Preview", detail: "No active character", tone: "preview" };

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 6_000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const expireBridgeLink = useCallback((message: string) => {
    linkGeneration.current += 1;
    sessionRequestGeneration.current += 1;
    mutationRequestGeneration.current += 1;
    refreshInFlight.current = false;
    mutationInFlight.current = false;
    setRefreshing(false);
    setMutating(false);
    window.localStorage.removeItem(bridgeLinkStorageKey);
    window.localStorage.removeItem("x-command.api");
    window.localStorage.removeItem("x-command.token");
    initialBridgeBootstrap.clear();
    setBridge({ mode: "error", apiBase: "", token: "", data: null, message });
    setToast(message);
  }, []);

  const connectBridge = useCallback(async (apiBase: string, token: string, bootstrap = false) => {
    const normalizedApiBase = normalizeBridgeApiBase(apiBase);
    const activeLinkGeneration = ++linkGeneration.current;
    const requestGeneration = ++sessionRequestGeneration.current;
    const sessionToken = bootstrap ? "" : token;
    setBridge({ mode: "connecting", apiBase: normalizedApiBase, token: sessionToken, data: null, message: "" });
    try {
      const data = bootstrap
        ? await initialBridgeBootstrap.load(normalizedApiBase, token)
        : await loadBridgeSession(normalizedApiBase, token);
      if (requestGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return;
      setBridge({ mode: "connected", apiBase: normalizedApiBase, token: sessionToken, data, message: "" });
      setToast(`Linked to ${data.character.characterName}.`);
    } catch (error) {
      if (requestGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return;
      const message = error instanceof Error ? error.message : "The EveJS bridge could not be reached.";
      if (error instanceof BridgeAuthorizationError) {
        expireBridgeLink(`${message} Use /x in game to create a fresh link.`);
      } else {
        setBridge({ mode: "error", apiBase: normalizedApiBase, token: sessionToken, data: null, message });
      }
    }
  }, [expireBridgeLink]);

  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const fragmentParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const incomingApi = fragmentParams.get("xc_api") || queryParams.get("xc_api") || "";
    const incomingToken = fragmentParams.get("xc_token") || queryParams.get("xc_token") || "";
    let storedLink: { apiBase: string; token: string } | null = null;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(bridgeLinkStorageKey) || "null") as { apiBase?: unknown; token?: unknown } | null;
      if (parsed && typeof parsed.apiBase === "string" && parsed.apiBase) {
        storedLink = {
          apiBase: parsed.apiBase,
          token: typeof parsed.token === "string" ? parsed.token : "",
        };
      }
    } catch {
      window.localStorage.removeItem(bridgeLinkStorageKey);
    }
    const legacyApi = window.localStorage.getItem("x-command.api") || "";
    const legacyToken = window.localStorage.getItem("x-command.token") || "";
    const candidate = chooseBridgeLink(incomingApi, incomingToken, storedLink, legacyApi, legacyToken) as { apiBase: string; token: string } | null;
    window.localStorage.removeItem("x-command.api");
    window.localStorage.removeItem("x-command.token");
    if (
      queryParams.has("xc_api") ||
      queryParams.has("xc_token") ||
      fragmentParams.has("xc_api") ||
      fragmentParams.has("xc_token")
    ) {
      queryParams.delete("xc_api");
      queryParams.delete("xc_token");
      fragmentParams.delete("xc_api");
      fragmentParams.delete("xc_token");
      const cleanQuery = queryParams.toString();
      const cleanFragment = fragmentParams.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${cleanFragment ? `#${cleanFragment}` : ""}`,
      );
    }
    try {
      if (candidate) {
        const apiBase = normalizeBridgeApiBase(candidate.apiBase);
        window.localStorage.setItem(bridgeLinkStorageKey, JSON.stringify({ apiBase }));
        queueMicrotask(() => {
          void connectBridge(apiBase, candidate.token, true);
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The EveJS bridge address is invalid.";
      window.localStorage.removeItem(bridgeLinkStorageKey);
      queueMicrotask(() => {
        setBridge({ mode: "error", apiBase: "", token: "", data: null, message });
      });
    }
  }, [connectBridge, expireBridgeLink]);

  const refreshBridge = useCallback(async (announce = true, internal = false): Promise<"ok" | "unauthorized" | "failed"> => {
    if (bridge.mode !== "connected") {
      if (announce) setToast("Link a character before refreshing EveJS data.");
      return "failed";
    }
    if (refreshInFlight.current) {
      if (announce) setToast("A server refresh is already in progress.");
      return "failed";
    }
    if (mutationInFlight.current && !internal) {
      if (announce) setToast("Wait for the current industrial command to finish before refreshing.");
      return "failed";
    }
    const activeLinkGeneration = linkGeneration.current;
    const requestGeneration = ++sessionRequestGeneration.current;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      const data = await loadBridgeSession(bridge.apiBase, bridge.token);
      if (requestGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return "failed";
      setBridge((current) => current.mode === "connected" ? { ...current, data, message: "" } : current);
      if (announce) setToast(`Refreshed EveJS state for ${data.character.characterName}.`);
      return "ok";
    } catch (error) {
      if (requestGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return "failed";
      const message = error instanceof Error ? error.message : "The EveJS bridge could not be refreshed.";
      if (error instanceof BridgeAuthorizationError) {
        expireBridgeLink(`${message} Use /x in game to create a fresh link.`);
        return "unauthorized";
      }
      if (announce) setToast(message);
      return "failed";
    } finally {
      if (requestGeneration === sessionRequestGeneration.current && isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) {
        refreshInFlight.current = false;
        setRefreshing(false);
      }
    }
  }, [bridge, expireBridgeLink]);

  const refreshCurrentBridge = useCallback(async () => (await refreshBridge(true)) === "ok", [refreshBridge]);
  const refreshEverything = useCallback(async () => {
    const refreshed = await refreshCurrentBridge();
    if (refreshed) setRefreshRevision((current) => current + 1);
  }, [refreshCurrentBridge]);

  const runIndustrialAction = useCallback(async (action: string, input: Record<string, unknown> = {}) => {
    if (bridge.mode !== "connected") {
      setToast("This is preview data. Install the bridge and type /x in game before issuing real orders.");
      return false;
    }
    if (refreshInFlight.current || mutationInFlight.current) {
      setToast("Wait for the current server request to finish before issuing another command.");
      return false;
    }
    mutationInFlight.current = true;
    setMutating(true);
    const activeLinkGeneration = linkGeneration.current;
    const bridgeGeneration = sessionRequestGeneration.current;
    const mutationGeneration = ++mutationRequestGeneration.current;
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (bridge.token) headers.authorization = `Bearer ${bridge.token}`;
      const commandID = typeof input.commandID === "string" && input.commandID
        ? input.commandID
        : createCommandID();
      const response = await fetch(`${bridge.apiBase}/api/v1/industrial/action`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action, ...input, commandID }),
        credentials: "include",
      });
      const payload = await response.json().catch(() => ({})) as { success?: boolean; message?: string; data?: LiveBridgeData["industrial"]; error?: { message?: string } };
      if (bridgeGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return false;
      if (response.status === 401) {
        expireBridgeLink(`${payload.error?.message || "This character link has expired."} Use /x in game to create a fresh link.`);
        return false;
      }
      if (!response.ok || payload.success !== true || !payload.data) {
        throw new Error(payload.error?.message || "EveJS rejected the order.");
      }
      setBridge((current) => current.data ? { ...current, data: { ...current.data, industrial: payload.data || null } } : current);
      const message = payload.message || "EveJS accepted the order.";
      const refreshed = await refreshBridge(false, true);
      if (!isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return false;
      if (refreshed === "unauthorized") return false;
      setToast(refreshed === "ok" ? message : `${message} The follow-up refresh failed; use Refresh in the top bar before issuing another order.`);
      return true;
    } catch (error) {
      if (bridgeGeneration !== sessionRequestGeneration.current || !isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return false;
      const message = error instanceof Error ? error.message : "The order could not be sent to EveJS.";
      const refreshed = await refreshBridge(false, true);
      if (!isCurrentLinkGeneration(activeLinkGeneration, linkGeneration.current)) return false;
      if (refreshed === "unauthorized") return false;
      setToast(refreshed === "ok" ? `${message} EveJS state was refreshed.` : `${message} The follow-up refresh also failed.`);
      return false;
    } finally {
      if (mutationGeneration === mutationRequestGeneration.current) {
        mutationInFlight.current = false;
        setMutating(false);
      }
    }
  }, [bridge, expireBridgeLink, refreshBridge]);

  const forgetBridge = async () => {
    if (!bridge.apiBase || bridgeBusy) return;
    setMutating(true);
    try {
      const headers: Record<string, string> = {};
      if (bridge.token) headers.authorization = `Bearer ${bridge.token}`;
      const response = await fetch(`${bridge.apiBase}/api/v1/auth/logout`, {
        method: "POST",
        headers,
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
        throw new Error(payload.error?.message || "EveJS could not clear this browser session.");
      }
      linkGeneration.current += 1;
      sessionRequestGeneration.current += 1;
      mutationRequestGeneration.current += 1;
      refreshInFlight.current = false;
      mutationInFlight.current = false;
      setRefreshing(false);
      window.localStorage.removeItem(bridgeLinkStorageKey);
      window.localStorage.removeItem("x-command.api");
      window.localStorage.removeItem("x-command.token");
      initialBridgeBootstrap.clear();
      setBridge({ mode: "preview", apiBase: "", token: "", data: null, message: "" });
      setToast("This browser session was cleared. Use /x in game for another one.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "EveJS could not clear this browser session.");
    } finally {
      setMutating(false);
    }
  };

  const navigate = (section: Section) => {
    setActive(section);
    setNavOpen(false);
  };

  return (
    <main className="app-shell">
      <div className="space-backdrop" />
      <aside id="x-command-navigation" className={`sidebar ${navOpen ? "open" : ""}`}>
        <div className="brand"><div className="brand-mark"><span>X</span></div><div><strong>X COMMAND</strong><small>CAPSULEER OPERATIONS</small></div></div>
        <nav aria-label="X Command modules">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p>{group.label}</p>
              {group.items.map((item) => {
                const badge = item.id === "industrial" && liveIndustrialCount > 0 ? String(liveIndustrialCount) : "";
                return <button key={item.id} className={active === item.id ? "active" : ""} aria-current={active === item.id ? "page" : undefined} onClick={() => navigate(item.id)}><span className="nav-icon">{item.short}</span><span>{item.label}</span>{badge && <em aria-label={`${badge} active industrial crews`}>{badge}</em>}</button>;
              })}
            </div>
          ))}
        </nav>
        <footer className={`sidebar-footer sidebar-status connection-${shellStatus.tone}`} aria-live="polite">
          <i aria-hidden="true" />
          <span><strong>{shellStatus.label}</strong><small>{shellStatus.detail}</small></span>
        </footer>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Toggle navigation" aria-expanded={navOpen} aria-controls="x-command-navigation" onClick={() => setNavOpen((current) => !current)}>MENU</button>
          <h1 className="chrome-title">{activeLabel}</h1>
          <div className="chrome-actions">
            <button
              type="button"
              className="button ghost chrome-refresh"
              disabled={bridge.mode !== "connected" || bridgeBusy}
              aria-busy={refreshing}
              title={bridge.mode !== "connected" ? "Link a character to refresh EveJS data" : bridgeBusy ? "Wait for the current EveJS request to finish" : "Refresh all live X Command data"}
              onClick={() => void refreshEverything()}
            >
              Refresh
            </button>
            <div className="top-status"><div className="pilot-chip"><span className="avatar">{displayedCharacterName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span><span><strong>{displayedCharacterName}</strong></span></div></div>
          </div>
        </header>
        <div className="content-scroller">
          {active === "overview" && <Overview onNavigate={navigate} notify={setToast} bridge={bridge} />}
          {active === "industrial" && <Industrial notify={setToast} bridge={bridge} onAction={runIndustrialAction} bridgeBusy={bridgeBusy} />}
          {active === "universe" && <UniverseMap notify={setToast} bridge={bridge} bridgeBusy={bridgeBusy} refreshRevision={refreshRevision} onAction={runIndustrialAction} />}
          {active === "settings" && <Settings notify={setToast} bridge={bridge} bridgeBusy={bridgeBusy} onResetLink={forgetBridge} />}
          {active !== "overview" && active !== "industrial" && active !== "universe" && active !== "settings" && <FeatureModule section={active} bridge={bridge} />}
        </div>
        {toast && <div className="toast" key={toast} role="status" aria-live="polite" aria-atomic="true"><span className="toast-mark">X</span><div><strong>X COMMAND</strong><p>{toast}</p><button type="button" className="text-button" aria-label="Dismiss notification" onClick={() => setToast("")}>Dismiss</button></div></div>}
      </section>
      {navOpen && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
    </main>
  );
}
