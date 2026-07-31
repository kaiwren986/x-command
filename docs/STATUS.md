# Project status

Last reviewed: 2026-07-31.

## Short version

The frontend is healthy and reproducible. X Command v0.2.0 now includes an
exact-version server-bridge overlay for public X-Eve Living Universe v0.2.2 /
EveJS v0.12.3.1. A clean-copy install, all three focused bridge verifiers, an
isolated live listener/API/static-UI smoke test, idempotent install, and exact
rollback passed on 2026-07-31.

The overlay is usable for current public development and local testing. It is
still a prerelease because the combined package has not completed a full
native and Docker game-session gate or a sustained post-integration soak.

## Verified now

These checks pass from a clean dependency install:

- `npm run lint`
- `npm test`
- `npm run build:evejs`
- `npm run check:bridge`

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

The v0.2.0 overlay installed over an untouched public v0.2.2 tree and passed:

- `verifyXCommandBridge.js`
- `verifyXCommandLocalUi.js`
- `verifyXCommandUniverse.js`
- JavaScript syntax checks for the patched shared files;
- listener health on `127.0.0.1:26500`;
- static `GET /` with HTTP 200;
- unauthenticated `GET /api/v1/session` rejection with HTTP 401;
- Docker Compose parse and bridge environment/port assertions; and
- uninstall followed by SHA-256 equality for all six restored shared files,
  with zero bridge-owned files remaining.

The isolated runtime smoke used the public source tree without a full game
database, so missing-reference warnings in that test are expected and are not
evidence of a full EveJS startup pass.

## Feature matrix

| Screen or behavior | Preview mode | Live adapter contract | Current public server |
| --- | --- | --- | --- |
| Operations | Sample dashboard | Industrial totals and activity | Available after overlay install |
| Industrial Crews | Sample miner/hauler | Contracts, packages, sites, cargo, lifecycle controls | Available after overlay install |
| Universe Map | Sample topology and route | Topology, owned-operation snapshot, route, destination order | Available after overlay install |
| Connection & Modules | Preview flags | Character session and module manifest | Available after overlay install |
| Logistics | Sample presentation | Industrial hauler subset only | Available after overlay install |
| Contracts | Sample presentation | No adapter | Not implemented |
| Mercenary Outfits | Sample presentation | Deliberately unavailable | Not implemented |
| Production | Sample presentation | No adapter | Not implemented |
| Salvage & Recovery | Sample presentation | No adapter | Not implemented |

When connected, preview records are hidden. An enabled module without exposed
records is shown as unavailable rather than filled with fake live activity.

## Known limitations

1. **Exact target only.** The installer intentionally accepts only the public
   Living Universe v0.2.2 source fingerprints. It refuses modified trees and
   later releases until their shared hooks are reviewed and recorded.
2. **Prerelease runtime coverage.** Focused bridge tests and a live listener
   smoke pass, but the overlay has not yet completed a real-client `/x`
   session, full native/Docker first-and-second-start matrix, or sustained
   combined soak on the public package.
3. **Docker rebuild required.** The overlay patches the host source and
   Compose wiring; an already-built `evejs-local` image must be rebuilt after
   install or uninstall.
4. **Same-origin only.** The browser requires the UI and API to share an
   origin. The older separate `command.example.com` plus
   `command-api.example.com` layout is no longer accepted by the frontend.
5. **No public hosted service.** The original private deployment association
   is intentionally not published. `.openai/hosting.json` contains neutral
   values only.
6. **No site accounts.** Character identity comes from EveJS `/x` links. The
   unused `app/chatgpt-auth.ts` helper remains from the site scaffold but is
   not connected to X Command.
7. **No application database.** X Command does not currently store player
   state in D1 or R2. Unused Drizzle example code was removed before public
   release.
8. **Economy depends on the server.** Crew prices are displayed as quote-only
   when the bridge reports economy disabled. The UI only claims settlement
   when the server reports economy enabled.
9. **Remote ship renders.** Ship portraits use the public EVE Image Server and
   require browser network access.

## Historical material

`legacy-server/v0.12.2-patch-series/` is the former DEVELOPMENT industrial
hireling/X Command series. It is retained to preserve design history and
earlier implementation details. It must not be applied to EveJS v0.12.3.1 or
the public Living Universe release.

## What would promote the overlay from prerelease

- Start an installed public game database natively and in Docker, twice each.
- Complete a real-client `/x` exchange, refresh, logout, reset, expiry, and
  second-character isolation pass.
- Confirm Play still treats game port 26000 plus proxy port 26002 as ready and
  never starts a second native server for a healthy Docker stack.
- Run the current Living Universe verification suite and a sustained runtime
  soak with the optional listener enabled.
