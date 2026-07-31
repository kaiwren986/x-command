"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent, WheelEvent } from "react";
import { groupUniverseOperations, normalizeUniverseRoute, normalizeUniverseSnapshot, normalizeUniverseTopology } from "./universe-data.mjs";

type UniverseSystem = {
  systemID: number;
  systemName: string;
  x: number;
  z: number;
  securityStatus: number | null;
  regionID: number | null;
  regionName: string;
};

type UniverseEdge = {
  fromSystemID: number;
  toSystemID: number;
  gateID: number | null;
};

type UniverseStation = {
  stationID: number;
  stationName: string;
  systemID: number;
};

type UniverseTopology = {
  version: string;
  systems: UniverseSystem[];
  edges: UniverseEdge[];
  stations: UniverseStation[];
};

type UniverseAsset = {
  assetID: string;
  contractID: string | null;
  name: string;
  pilotName: string;
  role: string;
  contractKind: string;
  hullCount: number | null;
  state: string;
  systemID: number | null;
  assignedSystemID: number | null;
  assignedSystemName: string;
  assignedSiteID: number | null;
  assignedSiteName: string;
  homeStationID: number | null;
  destinationStationID: number | null;
  destinationSystemID: number | null;
  routeSystemIDs: number[];
  routeIndex: number | null;
  etaAtMs: number | null;
};

type UniverseSnapshot = {
  generatedAtMs: number | null;
  characterSystemID: number | null;
  assets: UniverseAsset[];
};

type UniverseRoute = {
  systemIDs: number[];
  jumps: number;
  fromSystemID: number | null;
  toSystemID: number | null;
};

type UniverseBridge = {
  mode: "preview" | "connecting" | "connected" | "error";
  apiBase: string;
  token: string;
  data: {
    character: {
      online: boolean;
      solarSystemID: number;
    };
  } | null;
};

type UniverseMapProps = {
  bridge: UniverseBridge;
  bridgeBusy: boolean;
  refreshRevision: number;
  notify: (message: string) => void;
  onAction: (action: string, input?: Record<string, unknown>) => Promise<boolean>;
};

type MapPoint = {
  systemID: number;
  x: number;
  y: number;
};

type Projection = {
  points: Map<number, MapPoint>;
  width: number;
  height: number;
};

type Camera = {
  x: number;
  y: number;
  scale: number;
};

type MapFocusRequest = {
  systemID: number;
  revision: number;
};

type UniverseOperation = {
  operationID: string;
  operationKind: "site" | "system" | "transit" | "unassigned";
  name: string;
  systemID: number | null;
  systemName: string;
  destinationSystemID: number | null;
  crews: UniverseAsset[];
};

type Viewport = {
  width: number;
  height: number;
  dpr: number;
};

type UniverseLoadState = "preview" | "loading" | "ready" | "error";
type TravelOrderStage = "idle" | "routing" | "sending";

const MAP_MIN_ZOOM_MULTIPLIER = 0.35;
const MAP_MAX_ZOOM_MULTIPLIER = 2_048;
const MAP_FOCUS_ZOOM_MULTIPLIER = 64;
const MAP_DOUBLE_ZOOM_FACTOR = 4;
const MAP_CONTROL_ZOOM_FACTOR = 1.8;

const demoTopology: UniverseTopology = {
  version: "demo-1",
  systems: [
    { systemID: 99000001, systemName: "Demo Nexus", x: 0, z: 20, securityStatus: 0.9, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000002, systemName: "Demo Foundry", x: 118, z: 55, securityStatus: 0.8, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000003, systemName: "Demo Crossing", x: 228, z: 18, securityStatus: 0.6, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000004, systemName: "Demo Frontier", x: 346, z: 82, securityStatus: 0.4, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000005, systemName: "Demo Reach", x: 458, z: 36, securityStatus: 0.2, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000006, systemName: "Demo Expanse", x: 566, z: 110, securityStatus: -0.1, regionID: 9902, regionName: "Demo Frontier" },
    { systemID: 99000007, systemName: "Demo Haven", x: 152, z: -72, securityStatus: 0.7, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000008, systemName: "Demo Anchorage", x: 314, z: -76, securityStatus: 0.5, regionID: 9901, regionName: "Demo Region" },
    { systemID: 99000009, systemName: "Demo Verge", x: 476, z: -68, securityStatus: 0.1, regionID: 9902, regionName: "Demo Frontier" },
  ],
  edges: [
    [99000001, 99000002], [99000002, 99000003], [99000003, 99000004], [99000004, 99000005],
    [99000005, 99000006], [99000002, 99000007], [99000007, 99000008], [99000008, 99000009],
    [99000009, 99000006], [99000003, 99000008], [99000004, 99000008],
  ].map(([fromSystemID, toSystemID]) => ({ fromSystemID, toSystemID, gateID: null })),
  stations: [
    { stationID: 99100001, stationName: "Demo Nexus Command Station", systemID: 99000001 },
    { stationID: 99100004, stationName: "Demo Frontier Trade Post", systemID: 99000004 },
    { stationID: 99100006, stationName: "Demo Expanse Anchorage", systemID: 99000006 },
    { stationID: 99100008, stationName: "Demo Anchorage Depot", systemID: 99000008 },
  ],
};

const demoSnapshot: UniverseSnapshot = {
  generatedAtMs: null,
  characterSystemID: 99000001,
  assets: [
    {
      assetID: "demo-miner",
      contractID: "demo-miner",
      name: "Demo Venture Crew",
      pilotName: "Sample Crew Alpha",
      role: "miner",
      contractKind: "mining_crew",
      hullCount: 3,
      state: "standby",
      systemID: 99000002,
      assignedSystemID: 99000002,
      assignedSystemName: "Demo Foundry",
      assignedSiteID: 99200002,
      assignedSiteName: "Demo Foundry Belt Operation",
      homeStationID: 99100001,
      destinationStationID: null,
      destinationSystemID: null,
      routeSystemIDs: [],
      routeIndex: null,
      etaAtMs: null,
    },
    {
      assetID: "demo-hauler",
      contractID: "demo-hauler",
      name: "Demo Hauling Crew",
      pilotName: "Sample Crew Beta",
      role: "hauler",
      contractKind: "industrial",
      hullCount: 1,
      state: "working",
      systemID: 99000007,
      assignedSystemID: 99000007,
      assignedSystemName: "Demo Haven",
      assignedSiteID: null,
      assignedSiteName: "",
      homeStationID: 99100001,
      destinationStationID: null,
      destinationSystemID: null,
      routeSystemIDs: [],
      routeIndex: null,
      etaAtMs: null,
    },
  ],
};

function securityColor(security: number | null, alpha = 1) {
  if (security === null) return `rgba(126, 148, 155, ${alpha})`;
  if (security >= 0.5) return `rgba(87, 215, 239, ${alpha})`;
  if (security > 0) return `rgba(229, 178, 87, ${alpha})`;
  return `rgba(224, 105, 105, ${alpha})`;
}

function readableToken(value: string, fallback = "Unknown") {
  if (!value) return fallback;
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function projectSystems(systems: UniverseSystem[]): Projection {
  if (!systems.length) return { points: new Map(), width: 1, height: 1 };
  const minX = Math.min(...systems.map((system) => system.x));
  const maxX = Math.max(...systems.map((system) => system.x));
  const minZ = Math.min(...systems.map((system) => system.z));
  const maxZ = Math.max(...systems.map((system) => system.z));
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const longest = Math.max(spanX, spanZ);
  const width = (spanX / longest) * 1_000;
  const height = (spanZ / longest) * 1_000;
  const points = new Map<number, MapPoint>();
  for (const system of systems) {
    points.set(system.systemID, {
      systemID: system.systemID,
      x: ((system.x - minX) / spanX) * width,
      y: (1 - (system.z - minZ) / spanZ) * height,
    });
  }
  return { points, width, height };
}

function fitCamera(projection: Projection, viewport: Viewport): Camera {
  const padding = 58;
  const width = Math.max(1, viewport.width - padding * 2);
  const height = Math.max(1, viewport.height - padding * 2);
  const scale = Math.max(0.01, Math.min(width / projection.width, height / projection.height));
  return {
    scale,
    x: (viewport.width - projection.width * scale) / 2,
    y: (viewport.height - projection.height * scale) / 2,
  };
}

function routeFromDemoGraph(topology: UniverseTopology, fromSystemID: number, toSystemID: number): UniverseRoute | null {
  if (fromSystemID === toSystemID) return { systemIDs: [fromSystemID], jumps: 0, fromSystemID, toSystemID };
  const neighbours = new Map<number, number[]>();
  for (const edge of topology.edges) {
    neighbours.set(edge.fromSystemID, [...(neighbours.get(edge.fromSystemID) || []), edge.toSystemID]);
    neighbours.set(edge.toSystemID, [...(neighbours.get(edge.toSystemID) || []), edge.fromSystemID]);
  }
  const queue = [fromSystemID];
  const previous = new Map<number, number | null>([[fromSystemID, null]]);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const next of neighbours.get(current) || []) {
      if (previous.has(next)) continue;
      previous.set(next, current);
      if (next === toSystemID) {
        const path = [next];
        let step: number | null = current;
        while (step !== null) {
          path.push(step);
          step = previous.get(step) ?? null;
        }
        path.reverse();
        return { systemIDs: path, jumps: path.length - 1, fromSystemID, toSystemID };
      }
      queue.push(next);
    }
  }
  return null;
}

async function requestUniverseJson(apiBase: string, token: string, path: string, signal?: AbortSignal) {
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${apiBase}${path}`, {
    method: "GET",
    headers,
    credentials: "include",
    cache: "no-store",
    signal,
  });
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string }; message?: string };
  if (!response.ok) {
    throw new Error(payload.error?.message || payload.message || `EveJS returned ${response.status} for the Universe request.`);
  }
  return payload;
}

function assetSystemID(asset: UniverseAsset | null, snapshot: UniverseSnapshot, stationsByID: Map<number, UniverseStation>) {
  if (!asset) return snapshot.characterSystemID;
  return asset.systemID
    ?? asset.assignedSystemID
    ?? (asset.homeStationID !== null ? stationsByID.get(asset.homeStationID)?.systemID ?? null : null)
    ?? snapshot.characterSystemID;
}

function MapCanvas({
  topology,
  snapshot,
  operations,
  route,
  selectedSystemID,
  selectedAssetID,
  selectedOperationID,
  focusRequest,
  demo,
  onSelectSystem,
}: {
  topology: UniverseTopology;
  snapshot: UniverseSnapshot;
  operations: UniverseOperation[];
  route: UniverseRoute | null;
  selectedSystemID: number | null;
  selectedAssetID: string | null;
  selectedOperationID: string | null;
  focusRequest: MapFocusRequest | null;
  demo: boolean;
  onSelectSystem: (systemID: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef({ active: false, pointerID: -1, x: 0, y: 0, moved: false });
  const lastTapRef = useRef({ at: 0, x: 0, y: 0 });
  const [viewport, setViewport] = useState<Viewport>({ width: 1, height: 1, dpr: 1 });
  const drawableSystemIDs = useMemo(() => {
    const ids = new Set<number>();
    for (const edge of topology.edges) {
      ids.add(edge.fromSystemID);
      ids.add(edge.toSystemID);
    }
    return ids;
  }, [topology.edges]);
  const drawableSystems = useMemo(
    () => topology.systems.filter((system) => drawableSystemIDs.has(system.systemID)),
    [drawableSystemIDs, topology.systems],
  );
  const projection = useMemo(() => projectSystems(drawableSystems), [drawableSystems]);
  const systemByID = useMemo(() => new Map(topology.systems.map((system) => [system.systemID, system])), [topology.systems]);
  const [camera, setCamera] = useState<Camera>(() => fitCamera(projection, viewport));
  const fittedCamera = useMemo(() => fitCamera(projection, viewport), [projection, viewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(1, Math.round(entry.contentRect.width));
      const height = Math.max(1, Math.round(entry.contentRect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      setViewport({ width, height, dpr });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setCamera(fittedCamera);
  }, [fittedCamera, topology.version]);

  const resetView = useCallback(() => setCamera(fittedCamera), [fittedCamera]);

  const clampScale = useCallback((scale: number) => (
    Math.max(
      fittedCamera.scale * MAP_MIN_ZOOM_MULTIPLIER,
      Math.min(fittedCamera.scale * MAP_MAX_ZOOM_MULTIPLIER, scale),
    )
  ), [fittedCamera.scale]);

  const centerWorldPoint = useCallback((worldX: number, worldY: number) => {
    setCamera((current) => {
      const scale = clampScale(Math.max(
        current.scale * MAP_DOUBLE_ZOOM_FACTOR,
        fittedCamera.scale * MAP_FOCUS_ZOOM_MULTIPLIER,
      ));
      return {
        scale,
        x: viewport.width / 2 - worldX * scale,
        y: viewport.height / 2 - worldY * scale,
      };
    });
  }, [clampScale, fittedCamera.scale, viewport.height, viewport.width]);

  const focusSystem = useCallback((systemID: number) => {
    const point = projection.points.get(systemID);
    if (!point) return;
    centerWorldPoint(point.x, point.y);
  }, [centerWorldPoint, projection.points]);

  useEffect(() => {
    if (focusRequest) focusSystem(focusRequest.systemID);
  }, [focusRequest, focusSystem]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewport.width <= 1 || viewport.height <= 1) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const { dpr, width, height } = viewport;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    const toScreen = (point: MapPoint) => ({ x: point.x * camera.scale + camera.x, y: point.y * camera.scale + camera.y });
    const visible = (point: { x: number; y: number }, margin = 20) => (
      point.x >= -margin && point.y >= -margin && point.x <= width + margin && point.y <= height + margin
    );

    context.save();
    context.lineWidth = 0.65;
    context.strokeStyle = "rgba(103, 150, 161, 0.17)";
    context.beginPath();
    for (const edge of topology.edges) {
      const from = projection.points.get(edge.fromSystemID);
      const to = projection.points.get(edge.toSystemID);
      if (!from || !to) continue;
      const a = toScreen(from);
      const b = toScreen(to);
      if (!visible(a, 80) && !visible(b, 80)) continue;
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
    }
    context.stroke();

    if (route?.systemIDs.length) {
      context.lineJoin = "round";
      context.lineCap = "round";
      context.lineWidth = 5;
      context.strokeStyle = "rgba(36, 166, 193, 0.18)";
      context.beginPath();
      route.systemIDs.forEach((systemID, index) => {
        const point = projection.points.get(systemID);
        if (!point) return;
        const screen = toScreen(point);
        if (index === 0) context.moveTo(screen.x, screen.y);
        else context.lineTo(screen.x, screen.y);
      });
      context.stroke();
      context.lineWidth = 1.7;
      context.strokeStyle = "rgba(119, 232, 210, 0.92)";
      context.stroke();
    }

    const operationSystemIDs = new Set(operations.map((operation) => operation.systemID).filter((id): id is number => id !== null));
    for (const system of drawableSystems) {
      const point = projection.points.get(system.systemID);
      if (!point) continue;
      const screen = toScreen(point);
      if (!visible(screen)) continue;
      const special = system.systemID === selectedSystemID
        || system.systemID === snapshot.characterSystemID
        || operationSystemIDs.has(system.systemID);
      const radius = special ? 3.3 : camera.scale > fittedCamera.scale * 4 ? 2 : 1.25;
      context.beginPath();
      context.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
      context.fillStyle = securityColor(system.securityStatus, special ? 0.95 : 0.72);
      context.fill();
    }

    if (snapshot.characterSystemID !== null) {
      const point = projection.points.get(snapshot.characterSystemID);
      if (point) {
        const screen = toScreen(point);
        context.beginPath();
        context.arc(screen.x, screen.y, 7.5, 0, Math.PI * 2);
        context.strokeStyle = "rgba(236, 249, 251, 0.82)";
        context.lineWidth = 1;
        context.stroke();
      }
    }

    const operationsBySystem = new Map<number, UniverseOperation[]>();
    for (const operation of operations) {
      if (operation.systemID === null) continue;
      operationsBySystem.set(operation.systemID, [...(operationsBySystem.get(operation.systemID) || []), operation]);
    }
    for (const [systemID, systemOperations] of operationsBySystem) {
      const point = projection.points.get(systemID);
      if (!point) continue;
      const screen = toScreen(point);
      systemOperations.slice(0, 5).forEach((operation, index) => {
        const offsetX = 9 + index * 6;
        const selected = operation.operationID === selectedOperationID
          || operation.crews.some((crew) => crew.assetID === selectedAssetID);
        context.beginPath();
        context.moveTo(screen.x + offsetX, screen.y - 5);
        context.lineTo(screen.x + offsetX + 4, screen.y + 3);
        context.lineTo(screen.x + offsetX - 4, screen.y + 3);
        context.closePath();
        context.fillStyle = selected ? "rgba(118, 235, 183, 1)" : "rgba(118, 235, 183, 0.7)";
        context.fill();
      });
      if (systemOperations.length > 5) {
        context.font = "600 8px ui-monospace, SFMono-Regular, Menlo, monospace";
        context.fillStyle = "rgba(118, 235, 183, 0.8)";
        context.fillText(`+${systemOperations.length - 5}`, screen.x + 40, screen.y + 3);
      }
    }

    if (selectedSystemID !== null) {
      const point = projection.points.get(selectedSystemID);
      if (point) {
        const screen = toScreen(point);
        context.beginPath();
        context.arc(screen.x, screen.y, 10, 0, Math.PI * 2);
        context.strokeStyle = "rgba(115, 224, 244, 0.95)";
        context.lineWidth = 1.25;
        context.stroke();
        context.beginPath();
        context.moveTo(screen.x - 14, screen.y);
        context.lineTo(screen.x - 8, screen.y);
        context.moveTo(screen.x + 8, screen.y);
        context.lineTo(screen.x + 14, screen.y);
        context.stroke();
      }
    }

    const priorityLabels = new Set<number>([
      ...(selectedSystemID === null ? [] : [selectedSystemID]),
      ...(snapshot.characterSystemID === null ? [] : [snapshot.characterSystemID]),
      ...operationsBySystem.keys(),
    ]);
    const drawLabel = (systemID: number, strong: boolean) => {
      const point = projection.points.get(systemID);
      const system = systemByID.get(systemID);
      if (!point || !system) return false;
      const screen = toScreen(point);
      if (!visible(screen, 70)) return false;
      context.font = `${strong ? 600 : 500} ${strong ? 10 : 8}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      context.fillStyle = strong ? "rgba(216, 239, 244, 0.96)" : "rgba(127, 159, 168, 0.74)";
      context.fillText(system.systemName, screen.x + 7, screen.y - 7);
      return true;
    };
    for (const systemID of priorityLabels) drawLabel(systemID, true);
    if (camera.scale > fittedCamera.scale * 5) {
      let labels = 0;
      for (const system of drawableSystems) {
        if (priorityLabels.has(system.systemID)) continue;
        if (drawLabel(system.systemID, false)) labels += 1;
        if (labels >= 220) break;
      }
    }

    if (demo) {
      context.font = "700 34px ui-monospace, SFMono-Regular, Menlo, monospace";
      context.textAlign = "center";
      context.fillStyle = "rgba(100, 216, 238, 0.055)";
      context.fillText("DEMO TOPOLOGY", width / 2, height - 34);
      context.textAlign = "start";
    }
    context.restore();
  }, [camera, demo, drawableSystems, fittedCamera.scale, operations, projection.points, route, selectedAssetID, selectedOperationID, selectedSystemID, snapshot, systemByID, topology, viewport]);

  const zoomAt = useCallback((x: number, y: number, factor: number) => {
    setCamera((current) => {
      const scale = clampScale(current.scale * factor);
      const worldX = (x - current.x) / current.scale;
      const worldY = (y - current.y) / current.scale;
      return { scale, x: x - worldX * scale, y: y - worldY * scale };
    });
  }, [clampScale]);

  const nearestSystemAt = useCallback((x: number, y: number, radius = 16) => {
    let nearestID: number | null = null;
    let nearestDistance = radius;
    for (const point of projection.points.values()) {
      const screenX = point.x * camera.scale + camera.x;
      const screenY = point.y * camera.scale + camera.y;
      const distance = Math.hypot(screenX - x, screenY - y);
      if (distance < nearestDistance) {
        nearestID = point.systemID;
        nearestDistance = distance;
      }
    }
    return nearestID;
  }, [camera, projection.points]);

  const canvasPointFromClient = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const selectNearest = useCallback((clientX: number, clientY: number) => {
    const canvasPoint = canvasPointFromClient(clientX, clientY);
    if (!canvasPoint) return;
    const nearestID = nearestSystemAt(canvasPoint.x, canvasPoint.y);
    if (nearestID !== null) onSelectSystem(nearestID);
  }, [canvasPointFromClient, nearestSystemAt, onSelectSystem]);

  const deepFocusAt = useCallback((clientX: number, clientY: number) => {
    const canvasPoint = canvasPointFromClient(clientX, clientY);
    if (!canvasPoint) return;
    const nearestID = nearestSystemAt(canvasPoint.x, canvasPoint.y, 22);
    if (nearestID !== null) {
      onSelectSystem(nearestID);
      focusSystem(nearestID);
      return;
    }
    centerWorldPoint(
      (canvasPoint.x - camera.x) / camera.scale,
      (canvasPoint.y - camera.y) / camera.scale,
    );
  }, [camera, canvasPointFromClient, centerWorldPoint, focusSystem, nearestSystemAt, onSelectSystem]);

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { active: true, pointerID: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerID !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setCamera((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerID !== event.pointerId) return;
    if (!drag.moved) {
      selectNearest(event.clientX, event.clientY);
      if (event.pointerType === "touch") {
        const now = Date.now();
        const lastTap = lastTapRef.current;
        if (now - lastTap.at <= 350 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 24) {
          deepFocusAt(event.clientX, event.clientY);
          lastTapRef.current = { at: 0, x: 0, y: 0 };
        } else {
          lastTapRef.current = { at: now, x: event.clientX, y: event.clientY };
        }
      }
    }
    drag.active = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleDoubleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    deepFocusAt(event.clientX, event.clientY);
  };

  const handleWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * 0.0025));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomAt(viewport.width / 2, viewport.height / 2, MAP_CONTROL_ZOOM_FACTOR);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomAt(viewport.width / 2, viewport.height / 2, 1 / MAP_CONTROL_ZOOM_FACTOR);
    } else if (event.key === "0" || event.key.toLowerCase() === "f" || event.key === "Home") {
      event.preventDefault();
      resetView();
    } else if (event.key === "Enter" && selectedSystemID !== null) {
      event.preventDefault();
      focusSystem(selectedSystemID);
    } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const distance = event.shiftKey ? 135 : 45;
      const dx = event.key === "ArrowLeft" ? distance : event.key === "ArrowRight" ? -distance : 0;
      const dy = event.key === "ArrowUp" ? distance : event.key === "ArrowDown" ? -distance : 0;
      setCamera((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    }
  };

  return (
    <div className="universe-map-stage">
      <canvas
        ref={canvasRef}
        className="universe-canvas"
        tabIndex={0}
        role="img"
        aria-label={`Interactive connected stargate map with ${drawableSystems.length.toLocaleString()} systems. Drag to pan, use the mouse wheel or plus and minus keys to zoom, and select a system by clicking its node. Double-click or double-tap an area to zoom deeply and center it. Press Enter to focus the selected destination and F to fit the empire. A searchable system list follows the map.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { dragRef.current.active = false; }}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
      />
      <div className="universe-map-controls" aria-label="Map controls">
        <button type="button" aria-label="Zoom in" onClick={() => zoomAt(viewport.width / 2, viewport.height / 2, MAP_CONTROL_ZOOM_FACTOR)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomAt(viewport.width / 2, viewport.height / 2, 1 / MAP_CONTROL_ZOOM_FACTOR)}>−</button>
        <button type="button" aria-label="Fit all systems" onClick={resetView}>FIT</button>
      </div>
      <div className="universe-map-legend" aria-hidden="true">
        <span><i className="legend-high" />High security</span>
        <span><i className="legend-low" />Low security</span>
        <span><i className="legend-null" />Null security</span>
        <span><i className="legend-owned" />Owned operation</span>
      </div>
    </div>
  );
}

function UniverseStatusPill({ children, tone }: { children: React.ReactNode; tone: "green" | "blue" | "amber" | "muted" }) {
  return <span className={`status-pill status-${tone}`}><i />{children}</span>;
}

export default function UniverseMap({ bridge, bridgeBusy, refreshRevision, notify, onAction }: UniverseMapProps) {
  const preview = bridge.mode === "preview";
  const [loadState, setLoadState] = useState<UniverseLoadState>(preview ? "preview" : "loading");
  const [topology, setTopology] = useState<UniverseTopology | null>(preview ? demoTopology : null);
  const [snapshot, setSnapshot] = useState<UniverseSnapshot>(preview ? demoSnapshot : { generatedAtMs: null, characterSystemID: null, assets: [] });
  const [loadMessage, setLoadMessage] = useState("");
  const [search, setSearch] = useState("");
  const [selectedSystemID, setSelectedSystemID] = useState<number | null>(preview ? 99000004 : null);
  const [selectedAssetID, setSelectedAssetID] = useState<string | null>(preview ? "demo-miner" : null);
  const [selectedOperationID, setSelectedOperationID] = useState<string | null>(preview ? "site:99200002" : null);
  const [mapFocusRequest, setMapFocusRequest] = useState<MapFocusRequest | null>(null);
  const [selectedStationID, setSelectedStationID] = useState<number | null>(preview ? 99100004 : null);
  const [route, setRoute] = useState<UniverseRoute | null>(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [orderStage, setOrderStage] = useState<TravelOrderStage>("idle");
  const snapshotRequestRef = useRef(0);
  const routeRequestRef = useRef(0);
  const mapFocusRevisionRef = useRef(0);
  const orderInFlightRef = useRef(false);
  const travelSelectionRef = useRef("");
  const orderBusy = orderStage !== "idle";

  const loadSnapshot = useCallback(async (signal?: AbortSignal) => {
    if (bridge.mode !== "connected") return null;
    const requestID = ++snapshotRequestRef.current;
    const payload = await requestUniverseJson(bridge.apiBase, bridge.token, "/api/v1/universe/snapshot", signal);
    if (requestID !== snapshotRequestRef.current) return null;
    const normalized = normalizeUniverseSnapshot(payload) as UniverseSnapshot;
    setSnapshot(normalized);
    return normalized;
  }, [bridge.apiBase, bridge.mode, bridge.token]);

  useEffect(() => {
    if (bridge.mode === "preview") {
      snapshotRequestRef.current += 1;
      setTopology(demoTopology);
      setSnapshot(demoSnapshot);
      setLoadState("preview");
      setLoadMessage("");
      setSelectedSystemID((current) => current && demoTopology.systems.some((system) => system.systemID === current) ? current : 99000004);
      setSelectedAssetID((current) => current && demoSnapshot.assets.some((asset) => asset.assetID === current) ? current : "demo-miner");
      setSelectedOperationID("site:99200002");
      return;
    }
    if (bridge.mode !== "connected") {
      snapshotRequestRef.current += 1;
      setTopology(null);
      setSnapshot({ generatedAtMs: null, characterSystemID: bridge.data?.character.solarSystemID || null, assets: [] });
      setLoadState(bridge.mode === "error" ? "error" : "loading");
      setLoadMessage(bridge.mode === "error" ? "Use a fresh /x link from the active EveJS character." : "Waiting for the character link.");
      return;
    }

    const controller = new AbortController();
    let polling = false;
    setLoadState("loading");
    setLoadMessage("Loading the stargate topology and character-authorized operations.");
    setRoute(null);
    setRouteError("");
    void (async () => {
      const [topologyResult, snapshotResult] = await Promise.allSettled([
        requestUniverseJson(bridge.apiBase, bridge.token, "/api/v1/universe/topology", controller.signal),
        loadSnapshot(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (topologyResult.status === "rejected") {
        setTopology(null);
        setLoadState("error");
        setLoadMessage(topologyResult.reason instanceof Error ? topologyResult.reason.message : "The Universe topology could not be loaded.");
        return;
      }
      try {
        const normalizedTopology = normalizeUniverseTopology(topologyResult.value) as UniverseTopology;
        setTopology(normalizedTopology);
        setLoadState("ready");
        if (snapshotResult.status === "rejected") {
          setLoadMessage(snapshotResult.reason instanceof Error ? `Map loaded; owned-operation telemetry is unavailable: ${snapshotResult.reason.message}` : "Map loaded; owned-operation telemetry is unavailable.");
        } else {
          setLoadMessage("");
        }
      } catch (error) {
        setTopology(null);
        setLoadState("error");
        setLoadMessage(error instanceof Error ? error.message : "The Universe topology was not usable.");
      }
    })();

    const interval = window.setInterval(() => {
      if (polling || controller.signal.aborted) return;
      polling = true;
      void loadSnapshot(controller.signal)
        .catch((error) => {
          if (!controller.signal.aborted) setLoadMessage(error instanceof Error ? `Live crew update delayed: ${error.message}` : "Live crew update delayed.");
        })
        .finally(() => { polling = false; });
    }, 10_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [bridge.apiBase, bridge.data?.character.solarSystemID, bridge.mode, bridge.token, loadSnapshot, refreshRevision]);

  const systemByID = useMemo(() => new Map((topology?.systems || []).map((system) => [system.systemID, system])), [topology]);
  const stationByID = useMemo(() => new Map((topology?.stations || []).map((station) => [station.stationID, station])), [topology]);
  const operations = useMemo(() => (
    (groupUniverseOperations(snapshot.assets) as UniverseOperation[]).map((operation) => {
      const systemName = operation.systemID === null
        ? operation.systemName
        : systemByID.get(operation.systemID)?.systemName || operation.systemName;
      const destinationName = operation.destinationSystemID === null
        ? ""
        : systemByID.get(operation.destinationSystemID)?.systemName || `System ${operation.destinationSystemID}`;
      return {
        ...operation,
        systemName,
        name: operation.operationKind === "transit"
          ? `Transit to ${destinationName}`
          : operation.operationKind === "system" && systemName
            ? `${systemName} operation`
            : operation.name,
      };
    })
  ), [snapshot.assets, systemByID]);
  const connectedSystemIDs = useMemo(() => {
    const ids = new Set<number>();
    for (const edge of topology?.edges || []) {
      ids.add(edge.fromSystemID);
      ids.add(edge.toSystemID);
    }
    return ids;
  }, [topology]);
  const connectedSystemCount = connectedSystemIDs.size;
  const stationsBySystem = useMemo(() => {
    const result = new Map<number, UniverseStation[]>();
    for (const station of topology?.stations || []) {
      result.set(station.systemID, [...(result.get(station.systemID) || []), station]);
    }
    for (const stations of result.values()) stations.sort((a, b) => a.stationName.localeCompare(b.stationName));
    return result;
  }, [topology]);
  const selectedSystem = selectedSystemID === null ? null : systemByID.get(selectedSystemID) || null;
  const selectedAsset = snapshot.assets.find((asset) => asset.assetID === selectedAssetID) || null;
  const selectedStation = selectedStationID === null ? null : stationByID.get(selectedStationID) || null;
  const routeSourceSystemID = assetSystemID(selectedAsset, snapshot, stationByID);
  const routeSourceSystem = routeSourceSystemID === null ? null : systemByID.get(routeSourceSystemID) || null;
  const travelSelectionKey = `${selectedAssetID || ""}|${routeSourceSystemID ?? ""}|${selectedSystemID ?? ""}|${selectedStationID ?? ""}`;

  useEffect(() => {
    travelSelectionRef.current = travelSelectionKey;
  }, [travelSelectionKey]);

  useEffect(() => {
    setSelectedAssetID((current) => current && snapshot.assets.some((asset) => asset.assetID === current) ? current : null);
  }, [snapshot.assets]);

  useEffect(() => {
    setSelectedOperationID((current) => {
      if (current && operations.some((operation) => operation.operationID === current)) return current;
      if (!selectedAssetID) return null;
      return operations.find((operation) => operation.crews.some((crew) => crew.assetID === selectedAssetID))?.operationID ?? null;
    });
  }, [operations, selectedAssetID]);

  useEffect(() => {
    if (selectedSystemID === null) {
      setSelectedStationID(null);
      return;
    }
    const stations = stationsBySystem.get(selectedSystemID) || [];
    setSelectedStationID((current) => current && stations.some((station) => station.stationID === current) ? current : stations[0]?.stationID ?? null);
  }, [selectedSystemID, stationsBySystem]);

  useEffect(() => {
    routeRequestRef.current += 1;
    setRoute(null);
    setRouteError("");
  }, [routeSourceSystemID, selectedSystemID]);

  useEffect(() => {
    if (selectedSystemID !== null && systemByID.has(selectedSystemID) && connectedSystemIDs.has(selectedSystemID)) return;
    const fallback = snapshot.characterSystemID && systemByID.has(snapshot.characterSystemID) && connectedSystemIDs.has(snapshot.characterSystemID)
      ? snapshot.characterSystemID
      : topology?.systems.find((system) => connectedSystemIDs.has(system.systemID))?.systemID ?? null;
    setSelectedSystemID(fallback);
  }, [connectedSystemIDs, selectedSystemID, snapshot.characterSystemID, systemByID, topology]);

  const query = search.trim().toLocaleLowerCase();
  const matchingSystems = useMemo(() => {
    const systems = (topology?.systems || []).filter((system) => connectedSystemIDs.has(system.systemID));
    if (query) {
      return systems
        .filter((system) => system.systemName.toLocaleLowerCase().includes(query) || String(system.systemID).includes(query))
        .sort((a, b) => a.systemName.localeCompare(b.systemName))
        .slice(0, 100);
    }
    const priority = new Set<number>([
      ...(selectedSystemID === null ? [] : [selectedSystemID]),
      ...(snapshot.characterSystemID === null ? [] : [snapshot.characterSystemID]),
      ...snapshot.assets.map((asset) => asset.systemID).filter((id): id is number => id !== null),
    ]);
    const important = systems.filter((system) => priority.has(system.systemID));
    const remainder = systems.filter((system) => !priority.has(system.systemID)).sort((a, b) => a.systemName.localeCompare(b.systemName));
    return [...important, ...remainder].slice(0, 60);
  }, [connectedSystemIDs, query, selectedSystemID, snapshot.assets, snapshot.characterSystemID, topology]);

  const selectSystem = useCallback((systemID: number) => {
    setSelectedSystemID(systemID);
  }, []);

  const openOperation = useCallback((operation: UniverseOperation) => {
    setSelectedOperationID(operation.operationID);
    setSelectedAssetID((current) => current && operation.crews.some((crew) => crew.assetID === current) ? current : null);
  }, []);

  const focusOperation = useCallback((operation: UniverseOperation) => {
    if (operation.systemID === null) return;
    mapFocusRevisionRef.current += 1;
    setMapFocusRequest({ systemID: operation.systemID, revision: mapFocusRevisionRef.current });
  }, []);

  const selectCrew = useCallback((operation: UniverseOperation, crew: UniverseAsset) => {
    setSelectedOperationID(operation.operationID);
    setSelectedAssetID(crew.assetID);
  }, []);

  const calculateRoute = useCallback(async (fromSystemID: number, toSystemID: number) => {
    if (!topology) throw new Error("The stargate topology is not available.");
    let calculated: UniverseRoute;
    if (preview) {
      const demoRoute = routeFromDemoGraph(topology, fromSystemID, toSystemID);
      if (!demoRoute) throw new Error("No demo stargate route connects these systems.");
      calculated = demoRoute;
    } else {
      if (bridge.mode !== "connected") throw new Error("Link the active EveJS character before requesting a route.");
      const payload = await requestUniverseJson(
        bridge.apiBase,
        bridge.token,
        `/api/v1/universe/route?from=${encodeURIComponent(fromSystemID)}&to=${encodeURIComponent(toSystemID)}`,
      );
      calculated = normalizeUniverseRoute(payload) as UniverseRoute;
    }
    if (calculated.fromSystemID !== fromSystemID || calculated.toSystemID !== toSystemID) {
      throw new Error("EveJS returned a route for a different origin or destination. Try the order again.");
    }
    return calculated;
  }, [bridge.apiBase, bridge.mode, bridge.token, preview, topology]);

  const previewRoute = async () => {
    if (!selectedSystem || routeSourceSystemID === null || routeBusy || orderBusy) return;
    const requestID = ++routeRequestRef.current;
    setRouteBusy(true);
    setRouteError("");
    try {
      const calculated = await calculateRoute(routeSourceSystemID, selectedSystem.systemID);
      if (requestID !== routeRequestRef.current) return;
      setRoute(calculated);
    } catch (error) {
      if (requestID !== routeRequestRef.current) return;
      setRoute(null);
      setRouteError(error instanceof Error ? error.message : "The route could not be calculated.");
    } finally {
      if (requestID === routeRequestRef.current) setRouteBusy(false);
    }
  };

  const routeMatchesSelection = Boolean(
    route
    && selectedSystem
    && routeSourceSystemID !== null
    && route.fromSystemID === routeSourceSystemID
    && route.toSystemID === selectedSystem.systemID,
  );
  const commandBlockReason = !selectedAsset
    ? "Open an owned operation and select a crew."
    : routeSourceSystemID === null
      ? "The selected crew does not have a reported navigation origin."
      : !selectedSystem
        ? "Select a destination system."
    : !selectedStation
      ? "This system has no station destination available."
      : preview
        ? ""
        : bridge.mode !== "connected"
      ? "Link the active EveJS character before issuing an order."
      : !bridge.data?.character.online
        ? "The linked character must be online before issuing a crew order."
        : !selectedAsset?.contractID
          ? "The selected crew does not have a command contract."
          : "";

  const issueTravelOrder = async () => {
    if (!selectedAsset || !selectedStation || !selectedSystem || routeSourceSystemID === null) return;
    if (commandBlockReason || bridgeBusy || routeBusy || orderInFlightRef.current) {
      notify(commandBlockReason || "Wait for the current EveJS request to finish.");
      return;
    }
    const capturedSelectionKey = travelSelectionKey;
    const capturedAsset = selectedAsset;
    const capturedStation = selectedStation;
    const capturedSystemID = selectedSystem.systemID;
    const capturedOriginID = routeSourceSystemID;
    let commandRoute = routeMatchesSelection ? route : null;
    orderInFlightRef.current = true;
    setRouteError("");
    try {
      if (!commandRoute) {
        setOrderStage("routing");
        const requestID = ++routeRequestRef.current;
        const calculated = await calculateRoute(capturedOriginID, capturedSystemID);
        if (travelSelectionRef.current !== capturedSelectionKey) {
          throw new Error("The crew or destination changed while the route was being checked. Review the selection and try again.");
        }
        if (requestID === routeRequestRef.current) setRoute(calculated);
        commandRoute = calculated;
      }
      if (preview) {
        notify(`[DEMO] ${capturedAsset.name} would travel ${commandRoute.jumps} jump${commandRoute.jumps === 1 ? "" : "s"} to ${capturedStation.stationName}. No EveJS command was sent.`);
        return;
      }
      setOrderStage("sending");
      const accepted = await onAction("destination", {
        selector: capturedAsset.contractID,
        destination: String(capturedStation.stationID),
      });
      if (accepted) {
        await loadSnapshot().catch(() => null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The travel route could not be checked.";
      setRouteError(message);
      notify(message);
    } finally {
      orderInFlightRef.current = false;
      setOrderStage("idle");
    }
  };

  const selectedStations = selectedSystemID === null ? [] : stationsBySystem.get(selectedSystemID) || [];
  const routeNames = route?.systemIDs.map((systemID) => systemByID.get(systemID)?.systemName || `System ${systemID}`) || [];

  return (
    <div className="screen universe-screen">
      {preview ? (
        <div className="demo-disclosure universe-disclosure" role="note">
          <strong>DEMO TOPOLOGY</strong>
          <span>Every name, route, station, and crew on this map is sample data. Demo orders never contact EveJS.</span>
        </div>
      ) : loadState === "ready" && loadMessage ? (
        <div className="universe-live-disclosure universe-disclosure-error" role="status">
          <span>{loadMessage}</span>
        </div>
      ) : null}

      {topology ? (
        <>
          <section className="universe-command-grid" aria-label="Universe navigation command">
            <article className="panel universe-map-panel">
              <div className="universe-map-heading">
                <div>
                  <h2>{preview ? "Sample map" : "New Eden"}</h2>
                  <p>{connectedSystemCount.toLocaleString()} systems &middot; {topology.edges.length.toLocaleString()} stargate lanes</p>
                </div>
              </div>
              <MapCanvas
                topology={topology}
                snapshot={snapshot}
                operations={operations}
                route={route}
                selectedSystemID={selectedSystemID}
                selectedAssetID={selectedAssetID}
                selectedOperationID={selectedOperationID}
                focusRequest={mapFocusRequest}
                demo={preview}
                onSelectSystem={selectSystem}
              />
            </article>

            <aside className="universe-command-rail">
              <section className="panel universe-asset-panel" aria-labelledby="owned-operations-title">
                <div className="panel-topline">
                  <h2 id="owned-operations-title">Owned operations</h2>
                  <span className="universe-count">{operations.length}</span>
                </div>
                {operations.length ? (
                  <div className="universe-asset-list universe-operation-tree" role="tree" aria-label="Owned operations and their crews">
                    {operations.map((operation) => {
                      const expanded = operation.operationID === selectedOperationID;
                      const crewCountLabel = `${operation.crews.length} crew${operation.crews.length === 1 ? "" : "s"}`;
                      return (
                        <div className={`universe-operation-node ${expanded ? "expanded" : ""}`} key={operation.operationID}>
                          <button
                            type="button"
                            className={`universe-operation-button ${expanded ? "selected" : ""}`}
                            role="treeitem"
                            aria-expanded={expanded}
                            aria-selected={expanded}
                            onClick={() => openOperation(operation)}
                            onDoubleClick={() => focusOperation(operation)}
                            onKeyDown={(event) => {
                              if (event.key !== "Enter") return;
                              event.preventDefault();
                              openOperation(operation);
                              focusOperation(operation);
                            }}
                            title={operation.systemID === null ? "Open this operation" : "Open this operation; double-click to center it on the map"}
                          >
                            <span className="operation-marker" aria-hidden="true">◆</span>
                            <span><strong>{operation.name}</strong><small>{operation.systemName || "Location not assigned"} · {crewCountLabel}</small></span>
                            <em aria-hidden="true">{expanded ? "▾" : "›"}</em>
                          </button>
                          {expanded && (
                            <div className="universe-crew-tree" role="group" aria-label={`Crews assigned to ${operation.name}`}>
                              {operation.crews.map((crew) => {
                                const selected = crew.assetID === selectedAssetID;
                                const hulls = crew.hullCount && crew.hullCount > 0
                                  ? `${crew.hullCount} hull${crew.hullCount === 1 ? "" : "s"}`
                                  : `${readableToken(crew.role)} crew`;
                                return (
                                  <button
                                    type="button"
                                    key={crew.assetID}
                                    role="treeitem"
                                    aria-selected={selected}
                                    className={`universe-crew-button ${selected ? "selected" : ""}`}
                                    onClick={() => selectCrew(operation, crew)}
                                  >
                                    <span className="crew-branch-marker" aria-hidden="true">└</span>
                                    <span><strong>{crew.name}</strong><small>{readableToken(crew.state)} · {hulls}</small></span>
                                    <em>{readableToken(crew.role)} crew</em>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="universe-empty"><strong>No owned operations reported</strong><span>The map will not invent markers for contracts EveJS did not return.</span></div>
                )}
              </section>

              <section className="panel universe-target-panel" aria-labelledby="selected-system-title">
                <div className="panel-topline">
                  <div><p className="eyebrow">Selected destination</p><h2 id="selected-system-title">{selectedSystem?.systemName || "No system selected"}</h2></div>
                  {selectedSystem && <UniverseStatusPill tone={selectedSystem.securityStatus === null ? "muted" : selectedSystem.securityStatus >= 0.5 ? "blue" : selectedSystem.securityStatus > 0 ? "amber" : "muted"}>{selectedSystem.securityStatus === null ? "Unknown" : selectedSystem.securityStatus.toFixed(1)}</UniverseStatusPill>}
                </div>
                {selectedSystem ? (
                  <>
                    <dl className="universe-system-facts">
                      <div><dt>System ID</dt><dd>{selectedSystem.systemID}</dd></div>
                      <div><dt>Region</dt><dd>{selectedSystem.regionName || selectedSystem.regionID || "Not reported"}</dd></div>
                      <div><dt>Route origin</dt><dd>{routeSourceSystem?.systemName || "Crew location not reported"}</dd></div>
                    </dl>
                    <label className="universe-station-select" htmlFor="universe-station">
                      <span>Destination station</span>
                      <select id="universe-station" value={selectedStationID ?? ""} disabled={!selectedStations.length || routeBusy || orderBusy} onChange={(event) => setSelectedStationID(Number(event.target.value) || null)}>
                        {!selectedStations.length && <option value="">No station in this system</option>}
                        {selectedStations.map((station) => <option key={station.stationID} value={station.stationID}>{station.stationName}</option>)}
                      </select>
                    </label>
                    <div className="universe-route-actions">
                      <button className="button ghost" disabled={routeBusy || orderBusy || routeSourceSystemID === null} onClick={() => void previewRoute()}>{routeBusy ? "Calculating…" : "Inspect route"}</button>
                      <button
                        className="button primary"
                        disabled={Boolean(commandBlockReason) || bridgeBusy || routeBusy || orderBusy}
                        title={commandBlockReason || (routeMatchesSelection ? "Send this station destination to the selected crew" : "Check the server route, then send this destination")}
                        onClick={() => void issueTravelOrder()}
                      >
                        {orderStage === "routing" ? "Checking route…" : orderStage === "sending" ? "Sending order…" : preview ? "Demo travel order" : "Issue travel order"}
                      </button>
                    </div>
                    {commandBlockReason ? (
                      <p className="universe-route-guidance universe-route-guidance-blocked" role="status">{commandBlockReason}</p>
                    ) : null}
                    {routeError && <p className="universe-route-error" role="alert">{routeError}</p>}
                  </>
                ) : (
                  <div className="universe-empty"><strong>Select a solar system</strong><span>Use the map or searchable list to choose a destination.</span></div>
                )}
              </section>
            </aside>
          </section>

          <section className="universe-lower-grid">
            <article className="panel universe-route-panel" aria-labelledby="route-preview-title">
              <div className="panel-topline">
                <div><p className="eyebrow">Server route</p><h2 id="route-preview-title">{route ? `${route.jumps} jump${route.jumps === 1 ? "" : "s"}` : "No route previewed"}</h2></div>
                {route && <UniverseStatusPill tone="green">Calculated</UniverseStatusPill>}
              </div>
              {route ? (
                <ol className="universe-route-steps" aria-label="Route systems">
                  {routeNames.map((name, index) => <li key={`${route.systemIDs[index]}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><strong>{name}</strong>{index === 0 ? <em>Origin</em> : index === routeNames.length - 1 ? <em>Destination</em> : null}</li>)}
                </ol>
              ) : (
                <div className="universe-empty"><span>Select a crew and destination to inspect its route.</span></div>
              )}
            </article>

            <article className="panel universe-system-browser" aria-labelledby="system-browser-title">
              <div className="panel-topline">
                <h2 id="system-browser-title">Find a system</h2>
                {query && <span className="universe-count">{matchingSystems.length}</span>}
              </div>
              <form className="universe-search" onSubmit={(event) => {
                event.preventDefault();
                if (matchingSystems[0]) selectSystem(matchingSystems[0].systemID);
              }}>
                <label htmlFor="universe-system-search">Search system name or ID</label>
                <div><input id="universe-system-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search New Eden" autoComplete="off" /></div>
              </form>
              {query && <p className="universe-result-note">Showing up to 100 matches across {connectedSystemCount.toLocaleString()} systems.</p>}
              <div className="universe-system-list" role="listbox" aria-label="Searchable solar systems">
                {matchingSystems.map((system) => {
                  const selected = system.systemID === selectedSystemID;
                  const stations = stationsBySystem.get(system.systemID)?.length || 0;
                  return (
                    <button key={system.systemID} role="option" aria-selected={selected} className={selected ? "selected" : ""} onClick={() => selectSystem(system.systemID)}>
                      <i style={{ backgroundColor: securityColor(system.securityStatus) }} aria-hidden="true" />
                      <span><strong>{system.systemName}</strong><small>{system.regionName || `Region ${system.regionID || "not reported"}`} · {stations} station{stations === 1 ? "" : "s"}</small></span>
                      <em>{system.securityStatus === null ? "—" : system.securityStatus.toFixed(1)}</em>
                    </button>
                  );
                })}
                {!matchingSystems.length && <div className="universe-empty"><strong>No matching systems</strong><span>Try part of the name or the numeric system ID.</span></div>}
              </div>
            </article>
          </section>
        </>
      ) : (
        <section className="panel empty-state telemetry-state universe-load-state" aria-live="polite">
          <p className="eyebrow">{loadState === "error" ? "Universe adapter unavailable" : "Establishing map projection"}</p>
          <h2>{loadState === "error" ? "The empire map could not be opened" : "Loading the stargate topology"}</h2>
          <p>{loadMessage || "X Command is waiting for the EveJS topology endpoint."}</p>
        </section>
      )}
    </div>
  );
}
