# EveJS integration

## Compatibility warning

The current public X-Eve Living Universe v0.2.2 release does not include X
Command. Do not copy the reference files over a play server and do not apply
the v0.12.2 patch archive to v0.12.3.1.

`server-reference/v0.12.3.1/` contains only the original X Command modules and
focused verifiers from the last known-good v0.12.3.1 integration workspace.
It omits complete upstream/shared files and is not runnable by itself. It is a
porting reference for a future overlay.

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

## Required shared wiring

A complete port needs more than the files under `server-reference/`:

1. Register the X Command secondary service so EveJS starts and stops it with
   the rest of the server stack.
2. Add the configuration definitions above without replacing newer Living
   Universe defaults.
3. Register `xCommandAuth` with the game-store index, SQLite store, and table
   ownership map.
4. Route `/x`, `/x status`, and `/x reset` through the chat command service.
5. Add verifier scripts to `server/package.json`.
6. Build this repository with `npm run build:evejs` and package the output as
   `server/assets/x-command/`.
7. Preserve current public startup/readiness behavior: port 26500 is optional
   unless X Command is enabled, and X Command telemetry must not cause Play to
   start a duplicate server.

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

## Porting gate

At minimum, a future overlay should pass:

- the current Living Universe repository audit and all bundled verifiers;
- the three X Command server verifiers included here;
- this repository's `npm run check`;
- a clean baseline installation and rollback test;
- first start, second start, native and Docker readiness checks;
- browser link, expiry, logout, cross-origin rejection, and multi-character
  isolation tests; and
- a sustained runtime soak with the X Command listener enabled.

Only after that should the overlay be described as compatible or installable.
