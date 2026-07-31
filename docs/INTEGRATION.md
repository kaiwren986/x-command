# EveJS integration

## Supported overlay

X Command v0.2.0 includes an exact-version overlay for public X-Eve Living
Universe v0.2.2 / EveJS v0.12.3.1. Stop the server, then install from the
repository root:

```bat
Install-Server-Bridge.bat "C:\path\to\your\LivingUniverse"
```

The installer rejects an unsupported or locally modified source baseline,
backs up shared files, installs the current bridge and UI, enables native and
Docker loopback use, and runs the three focused bridge verifiers. It can be
run again safely to verify an existing install.

`server-reference/v0.12.3.1/` contains only the original X Command modules and
focused verifiers from the earlier integration workspace. It remains a
historical source reference; use `bridge/v0.2.2-evejs-v0.12.3.1/` for the
current installer.

Do not apply the v0.12.2 archive or manually copy either reference directory
into a play server.

## Intended runtime

The latest design is one same-origin service:

```text
browser
  |
  +-- GET /                         static X Command bundle
  +-- POST /api/v1/auth/exchange    one-time token -> HttpOnly session
  +-- POST /api/v1/auth/logout      revoke browser session
  +-- GET /api/v1/session           character + module + industrial state
  +-- GET /api/v1/industrial        industrial refresh
  +-- POST /api/v1/industrial/action
  +-- GET /api/v1/universe/topology
  +-- GET /api/v1/universe/snapshot
  +-- GET /api/v1/universe/route
```

The reference listener defaults to loopback port 26500. For remote access,
terminate HTTPS in a reverse proxy and route both the static UI and API to
that same origin. The frontend intentionally rejects a different API origin.

## Configuration contract

A port should expose these settings through the normal EveJS configuration
system:

```json
{
  "xCommandEnabled": true,
  "xCommandApiBindHost": "127.0.0.1",
  "xCommandApiPort": 26500,
  "xCommandPublicUrl": "https://command.example.com/",
  "xCommandApiPublicUrl": "https://command.example.com/",
  "xCommandAllowedOrigins": "https://command.example.com",
  "xCommandLinkMinutes": 5,
  "xCommandSessionHours": 720,
  "xCommandIndustrialEnabled": true
}
```

The two public URLs should resolve to the same origin with the current UI.
Local-only development may use `http://127.0.0.1:26500/`.

## Installed shared wiring

The overlay adds only these integration hooks to the public v0.2.2 tree:

1. Register the X Command secondary service so EveJS starts and stops it with
   the rest of the server stack.
2. Add the configuration definitions above without replacing newer Living
   Universe defaults.
3. Register `xCommandAuth` with the game-store index, SQLite store, and table
   ownership map.
4. Route `/x`, `/x status`, and `/x reset` through the chat command service.
5. Install the three focused verifier scripts.
6. Build this repository with `npm run build:evejs` and package the output as
   `server/assets/x-command/`.
7. Add Docker environment and loopback port mapping for 26500.
8. Preserve current public startup/readiness behavior: port 26500 is optional
   unless X Command is enabled, and X Command telemetry must not cause Play to
   start a duplicate server.

For Docker, rebuild the image after install because Compose does not
bind-mount server source into an existing image:

```powershell
docker compose build init
docker compose up --detach
```

The bridge is enabled by `evejs.config.x-eve.local.json` in native mode and
by Compose environment variables in Docker. Port 26500 is never added to the
Play launcher readiness decision; the cross-mode contract remains game port
26000 plus proxy port 26002.

## Security invariants

- One-time link tokens are character-bound, expire quickly, and are stored
  hashed by EveJS.
- The token belongs in the URL fragment, not a referer-visible query string.
- Exchange returns an HttpOnly, SameSite session cookie and the visible URL is
  cleaned immediately.
- Origin validation remains fail-closed.
- API responses are character-scoped and sanitized; never return raw server
  objects, unrelated characters, private inventory internals, or arbitrary
  filesystem data.
- Logout and `/x reset` revoke the associated session.

## Verification and release gate

The current package passes frontend checks, overlay integrity checks, the
three focused server verifiers, clean-copy installation, isolated listener
and HTTP smoke checks, and exact rollback. Before calling the overlay stable,
it should also pass:

- the current Living Universe repository audit and all bundled verifiers;
- the three X Command server verifiers included here;
- this repository's `npm run check`;
- first start, second start, native and Docker readiness checks;
- browser link, expiry, logout, cross-origin rejection, and multi-character
  isolation tests; and
- a sustained runtime soak with the X Command listener enabled.

Until those runtime gates complete, releases containing the overlay remain
marked prerelease even though the installer itself is supported for the exact
v0.2.2 target.
