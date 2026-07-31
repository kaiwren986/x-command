# Development guide

## Prerequisites

- Node.js 22.13.0 or newer
- npm
- A modern browser
- EveJS only when working on live integration

## Interface workflow

```powershell
npm.cmd ci
npm.cmd run dev
```

The app starts in preview mode without a character link. The main source is
`app/x-command.tsx`; universe normalization and map rendering are split into
`app/universe-data.mjs` and `app/universe-map.tsx`.

Before opening a pull request:

```powershell
npm.cmd run check
```

## Two build targets

`npm run build` produces the vinext/Cloudflare-capable site build.

`npm run build:evejs` produces a static browser bundle under
`dist/evejs-client/`. This is the build intended for EveJS to serve from its
own X Command listener. The directory is generated and is not committed.

## Bridge contract

`app/bridge-link.mjs` owns token exchange and session loading. The browser:

1. reads `xc_api` and `xc_token` from the URL fragment (legacy query values
   are accepted during migration);
2. validates HTTPS, or localhost HTTP, and enforces the current origin;
3. exchanges the one-time token;
4. stores only the API origin in local storage;
5. uses the HttpOnly cookie for later requests; and
6. removes credentials from the visible URL.

Do not weaken the same-origin check or restore long-lived bearer tokens to
local storage. If a future design needs cross-origin hosting, redesign the
cookie, CORS, CSRF, and proxy model together and add tests first.

## UI rules worth preserving

- Never show preview records as if they were authoritative after connection.
- Treat server-reported feature gates and command constraints as authoritative.
- Refresh state after both successful and failed mutations.
- Serialize actions that affect the same contract.
- Keep an accessible text/status equivalent for map and visual state.
- Do not invent locations for contracts whose server state is incomplete.

## Site scaffold

The repository retains vinext and the Cloudflare Worker build from the
original project scaffold. X Command currently uses neither D1 nor R2, and
the unused Drizzle example was removed before publication. The checked-in
`.openai/hosting.json` is intentionally neutral; use your own local deployment
association and never commit its project ID.

## Server work

Read [EveJS integration](INTEGRATION.md) before changing server code. The
installable payload is under `bridge/v0.2.2-evejs-v0.12.3.1/files/`; the
`server-reference/` directory is historical.

When the bridge or frontend bundle changes:

1. run `npm run build:evejs`;
2. replace the packaged `server/assets/x-command/` payload;
3. update every packaged SHA-256 in `manifest.json`;
4. install onto a fresh copy of the exact public v0.2.2 release;
5. run all focused verifiers and listener/API/static-UI smoke tests;
6. uninstall and prove every shared baseline hash is restored; and
7. run `npm run check` before opening the pull request.

Do not relax the baseline hashes to make a modified target install. Add and
test a new versioned overlay when the public Living Universe source changes.
