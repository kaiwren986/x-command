# X Command server bridge 0.2.0

This overlay targets exactly:

- X-Eve Living Universe v0.2.2
- EveJS v0.12.3.1
- Windows native or Docker deployment from the public v0.2.2 package

Run the repository-root `Install-Server-Bridge.bat` with the Living Universe
install directory. The Node installer validates SHA-256 fingerprints from
`manifest.json`, backs up every shared file under
`_local/x-command/backups/`, copies the bridge modules and static UI, adds only
the required shared hooks, enables the listener, and runs the focused server
verifiers.

The overlay adds:

- the loopback HTTP listener and same-origin static UI on port 26500;
- one-time `/x` link exchange and HttpOnly session handling;
- character-scoped session, industrial, topology, snapshot, and route APIs;
- `xCommandAuth` game-store persistence;
- `/x`, `/x status`, and `/x reset` chat dispatch; and
- Docker environment and port wiring.

It does not make port 26500 part of `Play.bat` readiness. Game port 26000 and
proxy port 26002 remain sufficient, including when Docker keeps runtime
telemetry inside the container. This prevents X Command from causing a second
native server launch.

For Docker, rebuild `evejs-local` after install so the changed source and
assets enter the image:

```powershell
docker compose build init
docker compose up --detach
```

The uninstall command restores the exact backed-up source and removes only
files owned by this overlay. It refuses a modified installed bridge unless the
operator explicitly supplies `--force` to the Node command.
