# EveJS v0.12.3.1 server reference

This directory preserves the last verified X Command-specific server modules
and focused verification scripts from the v0.12.3.1 integration workspace.

It is **not a complete server, patch, overlay, or installer**. Shared-file
wiring is intentionally omitted to avoid redistributing an upstream EveJS
tree and to prevent these snapshots from replacing newer Living Universe
changes.

The preserved workspace recorded passing results for:

- `verifyXCommandBridge.js`
- `verifyXCommandLocalUi.js`
- `verifyXCommandUniverse.js`

The modules implement secure link/session handling, same-origin static UI and
API serving, the module registry, industrial commands, and universe
topology/snapshot/route adapters. They depend on the Living Universe
industrial services and normal EveJS configuration, game-store, chat, and
secondary-service systems.

Use [the integration guide](../../docs/INTEGRATION.md) as the porting
checklist. Do not copy this directory directly into a play server.
