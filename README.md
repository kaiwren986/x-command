# X Command

X Command is a community dashboard for EveJS. It provides an EVE-style
operations screen, industrial crew controls, and a searchable universe map.

![X Command](public/og.png)

> **Current release:** v0.2.0 includes an installable server-bridge overlay for
> the public X-Eve Living Universe v0.2.2 / EveJS v0.12.3.1 release. It is an
> exact-version overlay: the installer verifies the public baseline before it
> changes anything and keeps a recoverable backup for uninstall.

## Current state

| Area | Status |
| --- | --- |
| Local preview | Works |
| Production web build | Works |
| Standalone bundle for EveJS | Works |
| Automated interface tests | 20 passing |
| Industrial crew UI | Implemented against the documented bridge contract |
| Universe map UI | Implemented against the documented bridge contract |
| Server bridge for Living Universe v0.2.2 | Included as an exact-version installable overlay |
| Native listener smoke test | Passed on `127.0.0.1:26500` |
| Docker wiring | Included; requires rebuilding the local `evejs-local` image |
| Hosted community service | Not provided |

The detailed, evidence-based matrix is in [Project status](docs/STATUS.md).

## Quick start: interface preview

Node.js 22.13.0 or newer is required.

```powershell
npm.cmd ci
npm.cmd run dev
```

With no EveJS character link, the interface intentionally opens in preview
mode with sample data. Preview records are hidden after a real character is
linked so they cannot be mistaken for server activity.

Run the full frontend gate with:

```powershell
npm.cmd run check
```

That command lints the source, performs the production build, runs the 20
contract/rendering tests, and builds the standalone EveJS client into
`dist/evejs-client/`.

## Install the server bridge

Install the public
[X-Eve Living Universe v0.2.2](https://github.com/kaiwren986/evejs-living-universe/releases/tag/v0.2.2)
first, then stop its server and market processes. From this repository run:

```bat
Install-Server-Bridge.bat "C:\path\to\your\LivingUniverse"
```

The installer:

- accepts only the exact public v0.2.2 source baseline;
- backs up every shared file before changing it;
- installs the current static UI, API, auth store, universe and industrial
  adapters, focused verifiers, and `/x` chat wiring;
- enables the loopback listener at `http://127.0.0.1:26500/` for native mode;
- exposes the same listener through Docker without making it a Play launcher
  readiness requirement; and
- runs the three focused server verifiers before reporting success.

Native users can then start the server normally. Docker users must rebuild the
local image once after install:

```powershell
Set-Location "C:\path\to\your\LivingUniverse"
docker compose build init
docker compose up --detach
```

In game, type `/x` to create a short-lived, one-time character link. To remove
the bridge, stop the server and run:

```bat
Uninstall-Server-Bridge.bat "C:\path\to\your\LivingUniverse"
```

Docker users should rebuild `evejs-local` again after uninstall. See
[EveJS integration](docs/INTEGRATION.md) for configuration, security, remote
HTTPS, verification, and exact compatibility details.

## How live mode is intended to work

The current interface is designed to be bundled into the same EveJS server
that exposes its API. In game, the player types `/x`; EveJS returns a
single-use link. The browser exchanges the fragment token for an HttpOnly
session cookie, removes the token from the address bar, and then loads only
that character's allowed data.

The browser deliberately rejects a different API origin. Production HTTPS
and localhost HTTP are accepted; a separately hosted UI calling a different
API domain is not the current supported design.

See [EveJS integration](docs/INTEGRATION.md) for the API contract, security
rules, overlay behavior, and remaining compatibility limits.

## Implemented surfaces

- Operations overview using authoritative industrial state when connected.
- Industrial Crews: server-authored crew packages, commissioning, site
  assignment, travel, mining/hauling orders, cargo collection, pause,
  standby, home, withdraw, destination, and dismissal controls.
- Universe Map: topology, operation snapshot, route inspection, search,
  pan/zoom, selected-system details, and industrial destination orders.
- Connection & Modules: character session state and read-only server module
  manifest.
- Honest preview/unavailable states for modules without a live adapter.

Contracts, mercenary outfits, production, general logistics, and salvage are
visual placeholders only. Industrial hauling is the one live logistics
subset represented by the current contract.

## Repository map

- `app/` - interface, bridge bootstrap, and universe map.
- `evejs-client/` - standalone client entry point used by `build:evejs`.
- `tests/` - rendering, security, industrial, and universe contract tests.
- `bridge/v0.2.2-evejs-v0.12.3.1/` - installable, hash-locked server bridge
  overlay and current static UI bundle.
- `tools/x-command-bridge.mjs` - install, verify, package-integrity, and
  rollback command.
- `server-reference/v0.12.3.1/` - last verified server-side X Command modules
  and verifiers; retained as historical development reference.
- `legacy-server/v0.12.2-patch-series/` - historical patch series; do not
  apply it to v0.12.3.1.
- `docs/` - status, integration, and development guidance.

## Related project

X Command was designed beside
[X-Eve Living Universe](https://github.com/kaiwren986/evejs-living-universe).
That repository remains the supported public Living Universe patch. X Command
is distributed separately so its listener stays optional and does not alter
the Living Universe release or launcher readiness gate.

## License and independence

Original contributions are available under the scoped MIT license in
[LICENSE](LICENSE). EveJS, EVE Online, EVE Image Server content, third-party
data, and trademarks are not relicensed here. This independent project is not
affiliated with or endorsed by CCP Games or any upstream server project.
