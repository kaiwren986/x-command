import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");
const bridgeRoot = path.join(
  repositoryRoot,
  "bridge",
  "v0.2.2-evejs-v0.12.3.1",
);
const manifestPath = path.join(bridgeRoot, "manifest.json");

function parseArguments(argv) {
  const [command = "help", ...rest] = argv;
  const options = { command, force: false, skipTests: false, target: "" };
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (argument === "--target") {
      options.target = rest[index + 1] || "";
      index += 1;
    } else if (argument === "--force") {
      options.force = true;
    } else if (argument === "--skip-tests") {
      options.skipTests = true;
    } else if (!argument.startsWith("-") && !options.target) {
      options.target = argument;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function relativePath(value) {
  return String(value).replaceAll("/", path.sep);
}

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") return false;
    throw error;
  }
}

async function sha256(filePath) {
  const bytes = await readFile(filePath);
  return createHash("sha256").update(bytes).digest("hex").toUpperCase();
}

async function loadManifest() {
  return JSON.parse(await readFile(manifestPath, "utf8"));
}

function resolveTarget(value) {
  if (!value) {
    throw new Error(
      "A Living Universe install folder is required. Use --target C:\\path\\to\\LivingUniverse.",
    );
  }
  return path.resolve(value);
}

function detectNewline(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function replaceOnce(text, beforeLines, afterLines, label) {
  const newline = detectNewline(text);
  const before = beforeLines.join(newline);
  const after = afterLines.join(newline);
  const first = text.indexOf(before);
  if (first < 0) throw new Error(`Could not locate the ${label} insertion point.`);
  if (text.indexOf(before, first + before.length) >= 0) {
    throw new Error(`The ${label} insertion point is ambiguous.`);
  }
  return `${text.slice(0, first)}${after}${text.slice(first + before.length)}`;
}

const xCommandConfigBlock = [
  "  {",
  '    key: "xCommandEnabled",',
  "    defaultValue: false,",
  '    envVar: "EVEJS_X_COMMAND_ENABLED",',
  '    envType: "boolean",',
  "    description: [",
  '      "Master switch for the optional X Command web bridge.",',
  '      "The bridge is request-driven and never runs work inside the space tick.",',
  "    ],",
  '    validValues: "true or false.",',
  "  },",
  "  {",
  '    key: "xCommandApiBindHost",',
  '    defaultValue: "127.0.0.1",',
  '    envVar: "EVEJS_X_COMMAND_API_BIND_HOST",',
  '    envType: "string",',
  "    description:",
  '      "Bind address for the X Command API. Keep loopback when a VPS reverse proxy provides public HTTPS.",',
  '    validValues: \'Host name or IP string such as "127.0.0.1".\',',
  "  },",
  "  {",
  '    key: "xCommandApiPort",',
  "    defaultValue: 26500,",
  '    envVar: "EVEJS_X_COMMAND_API_PORT",',
  '    envType: "number",',
  "    minValue: 1,",
  "    maxValue: 65535,",
  '    description: "Loopback HTTP port used by the X Command API service.",',
  '    validValues: "Integer TCP port from 1 through 65535.",',
  "  },",
  "  {",
  '    key: "xCommandPublicUrl",',
  '    defaultValue: "",',
  '    envVar: "EVEJS_X_COMMAND_PUBLIC_URL",',
  '    envType: "string",',
  "    description:",
  '      "Public HTTPS URL of the X Command interface placed in the one-click in-game link.",',
  '    validValues: \'Empty or an absolute HTTPS URL such as "https://command.example.com/".\',',
  "  },",
  "  {",
  '    key: "xCommandApiPublicUrl",',
  '    defaultValue: "",',
  '    envVar: "EVEJS_X_COMMAND_API_PUBLIC_URL",',
  '    envType: "string",',
  "    description:",
  '      "Public HTTPS URL of the reverse-proxied X Command API embedded in character links.",',
  '    validValues: \'Empty or an absolute HTTPS URL such as "https://command-api.example.com/".\',',
  "  },",
  "  {",
  '    key: "xCommandAllowedOrigins",',
  '    defaultValue: "",',
  '    envVar: "EVEJS_X_COMMAND_ALLOWED_ORIGINS",',
  '    envType: "string",',
  "    description:",
  '      "Comma-separated browser origins allowed to call the X Command API. The configured interface origin is allowed automatically.",',
  '    validValues: "Empty or a comma-separated list of absolute HTTP(S) origins.",',
  "  },",
  "  {",
  '    key: "xCommandLinkMinutes",',
  "    defaultValue: 5,",
  '    envVar: "EVEJS_X_COMMAND_LINK_MINUTES",',
  '    envType: "number",',
  "    minValue: 1,",
  "    maxValue: 30,",
  "    description:",
  '      "Lifetime of the one-time sign-in link created by /x. Opening it exchanges it for a browser session.",',
  '    validValues: "Integer minutes from 1 through 30.",',
  "  },",
  "  {",
  '    key: "xCommandSessionHours",',
  "    defaultValue: 720,",
  '    envVar: "EVEJS_X_COMMAND_SESSION_HOURS",',
  '    envType: "number",',
  "    minValue: 1,",
  "    maxValue: 8760,",
  "    description:",
  '      "Lifetime of the browser session created after a one-time /x link is opened.",',
  '    validValues: "Integer hours from 1 through 8760.",',
  "  },",
  "  {",
  '    key: "xCommandIndustrialEnabled",',
  "    defaultValue: true,",
  '    envVar: "EVEJS_X_COMMAND_INDUSTRIAL_ENABLED",',
  '    envType: "boolean",',
  "    description:",
  '      "Exposes the industrial hireling adapter through X Command when its own master switches are enabled.",',
  '    validValues: "true or false.",',
  "  },",
];

const transforms = {
  "server/src/config/index.js": (text) => replaceOnce(
    text,
    ["  {", '    key: "liveEventsEnabled",'],
    [...xCommandConfigBlock, "  {", '    key: "liveEventsEnabled",'],
    "configuration",
  ),
  "server/src/services/chat/chatCommands.js": (text) => {
    let output = replaceOnce(
      text,
      [
        "const {",
        "  handleOrcaCommand: executeOrcaCommand,",
      ],
      [
        "const {",
        "  executeXCommandChatCommand,",
        "} = require(path.join(",
        "  __dirname,",
        '  "../xCommand/xCommandChatCommand",',
        "));",
        "const {",
        "  handleOrcaCommand: executeOrcaCommand,",
      ],
      "chat import",
    );
    output = replaceOnce(
      output,
      ['  "hireling",', '  "hirelings",', '  "help",'],
      ['  "hireling",', '  "hirelings",', '  "x",', '  "xcommand",', '  "help",'],
      "chat command allowlist",
    );
    return replaceOnce(
      output,
      [
        '  if (command === "dock") {',
        "    return handleHomeDock(session, chatHub, options);",
        "  }",
      ],
      [
        '  if (command === "x" || command === "xcommand") {',
        "    const result = executeXCommandChatCommand(session, argumentText);",
        "    return handledResult(chatHub, session, options, result.message);",
        "  }",
        "",
        '  if (command === "dock") {',
        "    return handleHomeDock(session, chatHub, options);",
        "  }",
      ],
      "chat dispatch",
    );
  },
  "server/src/gameStore/index.js": (text) => {
    let output = replaceOnce(
      text,
      ['  "industrialHirelingContracts",', '  "xEveRuntime",'],
      ['  "industrialHirelingContracts",', '  "xCommandAuth",', '  "xEveRuntime",'],
      "recoverable table",
    );
    return replaceOnce(
      output,
      ['  "industrialHirelingContracts",', '  "liveEventRuntime",'],
      ['  "industrialHirelingContracts",', '  "xCommandAuth",', '  "liveEventRuntime",'],
      "SQLite table",
    );
  },
  "server/src/gameStore/sqliteStore.js": (text) => replaceOnce(
    text,
    ['  industrialHirelingContracts: ["contracts", "archive"],', '  liveEventRuntime: ["events", "transactions", "archive"],'],
    ['  industrialHirelingContracts: ["contracts", "archive"],', '  xCommandAuth: ["sessions", "characters"],', '  liveEventRuntime: ["events", "transactions", "archive"],'],
    "SQLite row groups",
  ),
  "server/src/gameStore/tableOwnership.js": (text) => replaceOnce(
    text,
    [
      "define([\"corporationBills\"], {",
      '  tier: TIERS.RUNTIME, domain: "service:account", confidence: CONFIDENCE.SCANNER,',
      "});",
    ],
    [
      'define(["xCommandAuth"], {',
      "  tier: TIERS.RUNTIME,",
      '  domain: "service:xCommand",',
      "  confidence: CONFIDENCE.SCANNER,",
      '  note: "Persistent hashed one-click browser sessions for the optional X Command bridge.",',
      "});",
      'define(["corporationBills"], {',
      '  tier: TIERS.RUNTIME, domain: "service:account", confidence: CONFIDENCE.SCANNER,',
      "});",
    ],
    "table ownership",
  ),
  "compose.yaml": (text) => {
    let output = replaceOnce(
      text,
      ["      EVEJS_XMPP_SERVER_BIND_HOST: 0.0.0.0"],
      [
        "      EVEJS_XMPP_SERVER_BIND_HOST: 0.0.0.0",
        '      EVEJS_X_COMMAND_ENABLED: "true"',
        "      EVEJS_X_COMMAND_API_BIND_HOST: 0.0.0.0",
      ],
      "Docker environment",
    );
    return replaceOnce(
      output,
      ['      - "127.0.0.1:26002:26002"'],
      ['      - "127.0.0.1:26002:26002"', '      - "127.0.0.1:26500:26500"'],
      "Docker port",
    );
  },
};

async function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(400);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function requireStoppedServer() {
  const openPorts = [];
  for (const port of [26000, 26500]) {
    if (await isPortOpen(port)) openPorts.push(port);
  }
  if (openPorts.length > 0) {
    throw new Error(
      `Stop the EveJS server before changing the bridge. Listening port(s): ${openPorts.join(", ")}.`,
    );
  }
}

async function writeText(filePath, text) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, text, "utf8");
}

async function validateBaseline(targetRoot, manifest) {
  for (const entry of manifest.sharedFiles) {
    const targetPath = path.join(targetRoot, relativePath(entry.path));
    if (!await exists(targetPath)) throw new Error(`Target file is missing: ${entry.path}`);
    const actual = await sha256(targetPath);
    if (actual !== entry.baselineSha256) {
      throw new Error(
        `${entry.path} does not match the supported Living Universe v0.2.2 baseline. ` +
        `Expected ${entry.baselineSha256}; found ${actual}.`,
      );
    }
  }
  for (const entry of manifest.addedFiles) {
    const targetPath = path.join(targetRoot, relativePath(entry.path));
    if (await exists(targetPath)) {
      throw new Error(`The target already contains bridge file ${entry.path}.`);
    }
  }
}

async function validateInstalledFiles(targetRoot, manifest) {
  const failures = [];
  for (const entry of [...manifest.sharedFiles, ...manifest.addedFiles]) {
    const targetPath = path.join(targetRoot, relativePath(entry.path));
    if (!await exists(targetPath)) {
      failures.push(`${entry.path}: missing`);
      continue;
    }
    const expected = entry.installedSha256 || entry.sha256;
    const actual = await sha256(targetPath);
    if (expected && actual !== expected) {
      failures.push(`${entry.path}: expected ${expected}, found ${actual}`);
    }
  }
  const configPath = path.join(targetRoot, "evejs.config.x-eve.local.json");
  if (!await exists(configPath)) {
    failures.push("evejs.config.x-eve.local.json: missing");
  } else {
    try {
      const config = JSON.parse(await readFile(configPath, "utf8"));
      if (config.xCommandEnabled !== true) {
        failures.push("evejs.config.x-eve.local.json: xCommandEnabled is not true");
      }
    } catch (error) {
      failures.push(`evejs.config.x-eve.local.json: ${error.message}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Bridge verification failed:\n- ${failures.join("\n- ")}`);
  }
}

function runServerVerifiers(targetRoot) {
  const scripts = [
    "server/scripts/verifyXCommandBridge.js",
    "server/scripts/verifyXCommandUniverse.js",
    "server/scripts/verifyXCommandLocalUi.js",
  ];
  for (const script of scripts) {
    const result = spawnSync(process.execPath, [relativePath(script)], {
      cwd: targetRoot,
      encoding: "utf8",
      stdio: "pipe",
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.status !== 0) {
      throw new Error(`${script} failed with exit code ${result.status}.`);
    }
  }
}

async function install(targetRoot, manifest, options) {
  await requireStoppedServer();
  const stateRoot = path.join(targetRoot, "_local", "x-command");
  const statePath = path.join(stateRoot, "install-state.json");
  if (await exists(statePath)) {
    await verify(targetRoot, manifest, options);
    console.log("X Command server bridge is already installed and verified.");
    return;
  }
  await validateBaseline(targetRoot, manifest);

  const installationID = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const backupRoot = path.join(stateRoot, "backups", installationID);
  const localConfigPath = path.join(targetRoot, "evejs.config.x-eve.local.json");
  const originalConfigExists = await exists(localConfigPath);
  const originalConfigText = originalConfigExists
    ? await readFile(localConfigPath, "utf8")
    : null;
  const originalConfig = originalConfigExists
    ? JSON.parse(originalConfigText)
    : {};
  if (!originalConfig || Array.isArray(originalConfig) || typeof originalConfig !== "object") {
    throw new Error("evejs.config.x-eve.local.json must contain a JSON object.");
  }
  const originalConfigHadXCommandEnabled = Object.hasOwn(
    originalConfig,
    "xCommandEnabled",
  );
  const context = {
    added: [],
    backupRoot,
    originalConfigExists,
    originalConfigText,
    shared: [],
  };

  try {
    for (const entry of manifest.sharedFiles) {
      const relative = relativePath(entry.path);
      const targetPath = path.join(targetRoot, relative);
      const backupPath = path.join(backupRoot, relative);
      await mkdir(path.dirname(backupPath), { recursive: true });
      await copyFile(targetPath, backupPath);
      context.shared.push(relative);
      const transformer = transforms[entry.path];
      if (!transformer) throw new Error(`No transformer exists for ${entry.path}.`);
      await writeText(targetPath, transformer(await readFile(targetPath, "utf8")));
    }

    if (originalConfigExists) {
      await copyFile(
        localConfigPath,
        path.join(backupRoot, "evejs.config.x-eve.local.json"),
      );
    }

    for (const entry of manifest.addedFiles) {
      const relative = relativePath(entry.path);
      const sourcePath = path.join(bridgeRoot, "files", relative);
      const targetPath = path.join(targetRoot, relative);
      await mkdir(path.dirname(targetPath), { recursive: true });
      await copyFile(sourcePath, targetPath);
      context.added.push(relative);
    }

    const localConfig = { ...originalConfig };
    localConfig.xCommandEnabled = true;
    await writeText(localConfigPath, `${JSON.stringify(localConfig, null, 2)}\n`);

    await validateInstalledFiles(targetRoot, manifest);
    if (!options.skipTests) runServerVerifiers(targetRoot);

    const state = {
      schemaVersion: 1,
      overlayVersion: manifest.overlayVersion,
      targetRelease: manifest.targetRelease,
      installedAt: new Date().toISOString(),
      backupDirectory: path.relative(targetRoot, backupRoot).replaceAll(path.sep, "/"),
      originalConfigExists,
      originalConfigHadXCommandEnabled,
      originalXCommandEnabled: originalConfigHadXCommandEnabled
        ? originalConfig.xCommandEnabled
        : null,
    };
    await mkdir(stateRoot, { recursive: true });
    await writeText(statePath, `${JSON.stringify(state, null, 2)}\n`);
    console.log(`X Command server bridge ${manifest.overlayVersion} installed successfully.`);
    console.log("Native and Docker startup now expose the same-origin bridge at http://127.0.0.1:26500/.");
  } catch (error) {
    for (const relative of context.added.reverse()) {
      await rm(path.join(targetRoot, relative), { force: true });
    }
    for (const relative of context.shared.reverse()) {
      await copyFile(path.join(backupRoot, relative), path.join(targetRoot, relative));
    }
    if (context.originalConfigExists) {
      await writeText(localConfigPath, context.originalConfigText);
    } else {
      await rm(localConfigPath, { force: true });
    }
    throw error;
  }
}

async function verify(targetRoot, manifest, options) {
  await validateInstalledFiles(targetRoot, manifest);
  if (!options.skipTests) runServerVerifiers(targetRoot);
  console.log(`X Command server bridge ${manifest.overlayVersion} verification passed.`);
}

async function uninstall(targetRoot, manifest, options) {
  await requireStoppedServer();
  const stateRoot = path.join(targetRoot, "_local", "x-command");
  const statePath = path.join(stateRoot, "install-state.json");
  if (!await exists(statePath)) {
    console.log("X Command server bridge is not installed; nothing to remove.");
    return;
  }
  const state = JSON.parse(await readFile(statePath, "utf8"));
  const backupRoot = path.join(targetRoot, relativePath(state.backupDirectory));

  if (!options.force) await validateInstalledFiles(targetRoot, manifest);
  const localConfigPath = path.join(targetRoot, "evejs.config.x-eve.local.json");
  let localConfig = {};
  if (await exists(localConfigPath)) {
    localConfig = JSON.parse(await readFile(localConfigPath, "utf8"));
    if (!localConfig || Array.isArray(localConfig) || typeof localConfig !== "object") {
      throw new Error("evejs.config.x-eve.local.json must contain a JSON object.");
    }
  }
  if (state.originalConfigHadXCommandEnabled) {
    localConfig.xCommandEnabled = state.originalXCommandEnabled;
  } else {
    delete localConfig.xCommandEnabled;
  }

  for (const entry of manifest.sharedFiles) {
    const relative = relativePath(entry.path);
    const backupPath = path.join(backupRoot, relative);
    if (!await exists(backupPath)) throw new Error(`Backup is missing: ${entry.path}`);
    await copyFile(backupPath, path.join(targetRoot, relative));
  }
  for (const entry of manifest.addedFiles) {
    await rm(path.join(targetRoot, relativePath(entry.path)), { force: true });
  }

  if (!state.originalConfigExists && Object.keys(localConfig).length === 0) {
    await rm(localConfigPath, { force: true });
  } else {
    await writeText(localConfigPath, `${JSON.stringify(localConfig, null, 2)}\n`);
  }
  const receipt = {
    ...state,
    uninstalledAt: new Date().toISOString(),
  };
  await writeText(
    path.join(stateRoot, "last-uninstall.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  );
  await rm(statePath, { force: true });
  console.log("X Command server bridge removed. The original v0.2.2 files were restored.");
}

async function checkPackage(manifest) {
  const failures = [];
  const listedPaths = new Set();
  for (const entry of [...manifest.sharedFiles, ...manifest.addedFiles]) {
    const normalized = String(entry.path || "").replaceAll("\\", "/");
    if (
      !normalized ||
      path.posix.isAbsolute(normalized) ||
      normalized.split("/").includes("..")
    ) {
      failures.push(`unsafe manifest path: ${entry.path}`);
    }
    if (listedPaths.has(normalized)) failures.push(`duplicate manifest path: ${entry.path}`);
    listedPaths.add(normalized);
  }
  const sharedPaths = new Set(Object.keys(transforms));
  for (const entry of manifest.sharedFiles) {
    if (!transforms[entry.path]) failures.push(`missing transformer: ${entry.path}`);
    sharedPaths.delete(entry.path);
    if (!/^[A-F0-9]{64}$/.test(entry.baselineSha256 || "")) {
      failures.push(`invalid baseline hash: ${entry.path}`);
    }
    if (!/^[A-F0-9]{64}$/.test(entry.installedSha256 || "")) {
      failures.push(`invalid installed hash: ${entry.path}`);
    }
  }
  for (const extra of sharedPaths) failures.push(`unlisted transformer: ${extra}`);
  for (const entry of manifest.addedFiles) {
    const sourcePath = path.join(bridgeRoot, "files", relativePath(entry.path));
    if (!await exists(sourcePath)) {
      failures.push(`missing packaged file: ${entry.path}`);
      continue;
    }
    const actual = await sha256(sourcePath);
    if (actual !== entry.sha256) failures.push(`hash mismatch: ${entry.path}`);
  }
  if (failures.length > 0) {
    throw new Error(`Bridge package check failed:\n- ${failures.join("\n- ")}`);
  }
  console.log(`X Command bridge package ${manifest.overlayVersion} integrity check passed.`);
}

function printHelp() {
  console.log("X Command server bridge for X-Eve Living Universe v0.2.2 / EveJS v0.12.3.1");
  console.log("");
  console.log("Usage:");
  console.log("  node tools/x-command-bridge.mjs install --target C:\\path\\to\\LivingUniverse");
  console.log("  node tools/x-command-bridge.mjs verify --target C:\\path\\to\\LivingUniverse");
  console.log("  node tools/x-command-bridge.mjs uninstall --target C:\\path\\to\\LivingUniverse");
  console.log("  node tools/x-command-bridge.mjs check-package");
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const manifest = await loadManifest();
  if (options.command === "help" || options.command === "--help") {
    printHelp();
    return;
  }
  if (options.command === "check-package") {
    await checkPackage(manifest);
    return;
  }
  const targetRoot = resolveTarget(options.target);
  if (options.command === "install") await install(targetRoot, manifest, options);
  else if (options.command === "verify") await verify(targetRoot, manifest, options);
  else if (options.command === "uninstall") await uninstall(targetRoot, manifest, options);
  else throw new Error(`Unknown command: ${options.command}`);
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exitCode = 1;
});
