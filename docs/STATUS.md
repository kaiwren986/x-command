# Project status

Last reviewed: 2026-07-31.

## Short version

The frontend is healthy and reproducible. The last v0.12.3.1 server
implementation passed its three focused verifiers on 2026-07-26, but it was
curated out of the public Living Universe package and has not been packaged
as a current overlay. Therefore the repository is ready for interface
development, but it is not yet a zero-friction live-server release.

## Verified now

These checks pass from a clean dependency install:

- `npm run lint`
- `npm test`
- `npm run build:evejs`

`npm test` performs a production vinext build and runs 20 tests covering:

- server rendering and presentation structure;
- site-centric industrial state and complete crew lifecycle controls;
- crew package quotes and commissioning behavior;
- secure one-time link exchange into an HttpOnly browser session;
- same-origin bridge validation and React Strict Mode replay safety;
- 401 handling, logout/forget behavior, refresh, and mutation reconciliation;
- universe topology, snapshot, route, operation grouping, and destination
  commands; and
- accessibility and responsive source contracts.

The preserved v0.12.3.1 integration workspace also recorded passes for:

- `verifyXCommandBridge.js`
- `verifyXCommandLocalUi.js`
- `verifyXCommandUniverse.js`

Those server results establish that the reference code worked in that exact
integration tree. They do not prove compatibility with later public patches.

## Feature matrix

| Screen or behavior | Preview mode | Live adapter contract | Current public server |
| --- | --- | --- | --- |
| Operations | Sample dashboard | Industrial totals and activity | Bridge absent |
| Industrial Crews | Sample miner/hauler | Contracts, packages, sites, cargo, lifecycle controls | Bridge absent |
| Universe Map | Sample topology and route | Topology, owned-operation snapshot, route, destination order | Bridge absent |
| Connection & Modules | Preview flags | Character session and module manifest | Bridge absent |
| Logistics | Sample presentation | Industrial hauler subset only | Bridge absent |
| Contracts | Sample presentation | No adapter | Not implemented |
| Mercenary Outfits | Sample presentation | Deliberately unavailable | Not implemented |
| Production | Sample presentation | No adapter | Not implemented |
| Salvage & Recovery | Sample presentation | No adapter | Not implemented |

When connected, preview records are hidden. An enabled module without exposed
records is shown as unavailable rather than filled with fake live activity.

## Known limitations

1. **No current installer.** The public Living Universe v0.2.2 / EveJS
   v0.12.3.1 tree does not contain the X Command listener, API endpoints,
   static UI service, `/x` command, or auth-store wiring.
2. **Same-origin only.** The browser requires the UI and API to share an
   origin. The older separate `command.example.com` plus
   `command-api.example.com` layout is no longer accepted by the frontend.
3. **No public hosted service.** The original private deployment association
   is intentionally not published. `.openai/hosting.json` contains neutral
   values only.
4. **No site accounts.** Character identity comes from EveJS `/x` links. The
   unused `app/chatgpt-auth.ts` helper remains from the site scaffold but is
   not connected to X Command.
5. **No application database.** X Command does not currently store player
   state in D1 or R2. Unused Drizzle example code was removed before public
   release.
6. **Economy depends on the server.** Crew prices are displayed as quote-only
   when the bridge reports economy disabled. The UI only claims settlement
   when the server reports economy enabled.
7. **Remote ship renders.** Ship portraits use the public EVE Image Server and
   require browser network access.
8. **No Docker packaging or cross-origin proxy recipe is maintained here.**
9. **No post-public-release end-to-end soak.** The frontend and preserved
   server reference have focused verification, but the combined overlay has
   not passed the current public release's clean-install and soak gates.

## Historical material

`legacy-server/v0.12.2-patch-series/` is the former DEVELOPMENT industrial
hireling/X Command series. It is retained to preserve design history and
earlier implementation details. It must not be applied to EveJS v0.12.3.1 or
the public Living Universe release.

## What would make live mode releasable

- Port the reference server modules onto the current public Living Universe
  branch without replacing newer scheduler or startup fixes.
- Wire the shared config, auth table, `/x` chat route, secondary listener, and
  package verifier scripts described in `INTEGRATION.md`.
- Build and embed the current `dist/evejs-client` output.
- Add an installer/rollback manifest that targets an exact public release.
- Pass clean install, first start, second start, Docker/native readiness,
  bridge security, current Living Universe tests, and a sustained runtime
  gate.
