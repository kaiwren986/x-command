# Changelog

## 0.2.0 - 2026-07-31

- Adds an installable, SHA-256-locked server bridge for public X-Eve Living
  Universe v0.2.2 / EveJS v0.12.3.1.
- Installs the current same-origin UI and API listener, secure `/x` link and
  session flow, industrial and universe adapters, auth persistence, and chat
  wiring.
- Enables native loopback use and Docker port/environment wiring while
  preserving the game-port-plus-proxy Play readiness contract.
- Adds idempotent verification, automatic failure rollback, and an uninstall
  path that restores the exact public baseline.
- Records focused server, live listener/static/API, package-integrity, and
  clean install/rollback results; the release remains prerelease pending the
  full native/Docker real-client and sustained-soak gate.

## 0.1.0 - 2026-07-31

Initial public developer handoff.

- Publishes the responsive X Command browser interface and standalone EveJS
  client build.
- Includes contract tests for secure character linking, industrial crew
  controls, and the universe map.
- Includes the last verified v0.12.3.1 X Command server modules as a
  non-installable development reference.
- Archives the earlier v0.12.2 industrial-hireling patch series for history.
- Documents exactly what works, what is preview-only, and what still needs to
  be integrated into the current public Living Universe release.
