# Archived v0.12.2 patch series

This is the former DEVELOPMENT industrial-hireling and X Command patch series
for an exact EveJS v0.12.2-era baseline. It is retained as design and
implementation history.

Do not apply these patches to EveJS v0.12.3.1 or to a current X-Eve Living
Universe installation. Later server code changed, the public Living Universe
patch has newer startup and scheduler fixes, and the current browser app uses
a newer same-origin auth and universe API contract.

`0007-x-command-web-bridge.patch` contains the original bridge, while later
patches extend its industrial adapter. The full numeric order is required to
understand that historical implementation. `SHA256SUMS` records the patch
file checksums. The explanatory local path comment in
`BASELINE-SHA256.txt` was sanitized for publication; its baseline file hashes
are unchanged.

For current work, start with `server-reference/v0.12.3.1/` and follow
`docs/INTEGRATION.md` from the repository root.
