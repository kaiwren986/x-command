# Contributing

Contributions are welcome. This repository is a developer handoff, so the
best changes are small, testable, and explicit about compatibility.

## Good first areas

- Add live adapters for Contracts, Production, Salvage, or broader Logistics.
- Improve narrow-screen and keyboard map behavior.
- Remove or replace unused site scaffold code without breaking either build.
- Extend the current bridge with adapters for preview-only modules.
- Add the remaining Docker/native first-start, second-start, real-client, and
  sustained-soak automation.
- Prepare a new hash-locked overlay when Living Universe publishes a later
  release.

## Pull requests

1. Fork the repository and create a focused branch.
2. Describe which mode you changed: preview, interface contract, or live
   server integration.
3. Run `npm ci` and `npm run check`.
4. Add or update tests for behavior and security changes.
5. Do not commit tokens, local configuration, game stores, upstream server
   trees, or personal deployment metadata. The one generated artifact that is
   intentional is the versioned static UI under the bridge payload.

For server work, state the exact EveJS and Living Universe versions tested.
For bridge changes, update the manifest hashes and repeat the clean install,
focused verification, listener smoke, and exact rollback gate described in
`docs/INTEGRATION.md`.
