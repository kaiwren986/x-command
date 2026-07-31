# Contributing

Contributions are welcome. This repository is a developer handoff, so the
best changes are small, testable, and explicit about compatibility.

## Good first areas

- Add live adapters for Contracts, Production, Salvage, or broader Logistics.
- Improve narrow-screen and keyboard map behavior.
- Remove or replace unused site scaffold code without breaking either build.
- Port the server reference onto the current public Living Universe release.
- Build a clean installer, rollback path, and Docker/native test matrix for
  that overlay.

## Pull requests

1. Fork the repository and create a focused branch.
2. Describe which mode you changed: preview, interface contract, or live
   server integration.
3. Run `npm ci` and `npm run check`.
4. Add or update tests for behavior and security changes.
5. Do not commit tokens, local configuration, game stores, upstream server
   trees, generated bundles, or personal deployment metadata.

For server work, state the exact EveJS and Living Universe versions tested.
Do not call a reference overlay installable until it passes the gate in
`docs/INTEGRATION.md`.
