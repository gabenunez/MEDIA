#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SLOT_NAMES,
  acquireLockDir,
  atomicWriteJson,
  ensureDir,
  findSlotSupervisorPids,
  getGatewayStatus,
  getLiveSlotStatus,
  getSlotStatus,
  httpStatus,
  isProcessMatching,
  isSlotSupervisorProcess,
  normalizePublicPrefix,
  pidAlive,
  readActiveState,
  readConfigFields,
  readSlotLockPid,
  releaseLockDir,
  reloadGateway,
  resolveConfigDir,
  resolveReleasePorts,
  resolveRuntimeFailoverCooldownMs,
  resolveRuntimeFailoverTimeoutMs,
  runtimePaths,
  sleep,
  startSlotSupervisor,
  writeActiveState,
} from "./lib/release-runtime.mjs";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(process.env.MEDIA_INSTALL_DIR || path.join(path.dirname(__filename), ".."));
const PATHS = runtimePaths(ROOT);
const RUNTIME_LOCK = path.join(PATHS.deployDir, "runtime.lock");

function acquireRuntimeLock() {
  const result = acquireLockDir(RUNTIME_LOCK, {
    isOwnerAlive: (pid) => isProcessMatching(pid, /runtime-supervisor\.mjs/),
  });
  if (!result.acquired && result.ownerPid && result.ownerPid !== process.pid) {
    console.log(`MEDIA! supervisor already running (pid ${result.ownerPid})`);
  }
  return result.acquired;
}

function releaseRuntimeLock() {
  releaseLockDir(RUNTIME_LOCK, process.pid);
}

function readPackageVersion(releaseDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(releaseDir, "package.json"), "utf8"));
    return pkg.version ? `v${pkg.version}` : "";
  } catch {
    return "";
  }
}

function hasReleaseBuild(releaseDir) {
  return Boolean(
    releaseDir &&
      fs.existsSync(path.join(releaseDir, "packages/server/dist/index.js")) &&
      fs.existsSync(path.join(releaseDir, "packages/web/.next/standalone/packages/web/server.js")),
  );
}

function releasePublicPrefix(releaseDir) {
  try {
    const meta = JSON.parse(
      fs.readFileSync(path.join(path.dirname(releaseDir), "release.json"), "utf8"),
    );
    return typeof meta.publicPrefix === "string" ? normalizePublicPrefix(meta.publicPrefix) : null;
  } catch {
    return null;
  }
}

function ensureActiveState(config) {
  const ports = resolveReleasePorts(config.port);
  let state = readActiveState(ROOT);
  if (
    process.env.MEDIA_CONTAINER === "1" ||
    !state?.activeSlot ||
    !state.slots?.[state.activeSlot]
  ) {
    const generation = process.env.MEDIA_CONTAINER === "1" && Number(state?.generation) > 0
      ? Number(state.generation) + 1
      : 1;
    state = {
      generation,
      activeSlot: "blue",
      publicPort: config.port,
      publicPrefix: config.publicPrefix,
      slots: {
        blue: {
          releaseId: `root-${readPackageVersion(ROOT) || "current"}`,
          releaseDir: ROOT,
          apiPort: ports.blue.apiPort,
          webPort: ports.blue.webPort,
          publicPrefix: config.publicPrefix,
        },
      },
      previous: null,
      updatedAt: new Date().toISOString(),
    };
    writeActiveState(ROOT, state);
    return state;
  }

  let changed = false;
  const activeEntry = state.slots?.[state.activeSlot];
  const activePrefix = normalizePublicPrefix(activeEntry?.publicPrefix ?? state.publicPrefix);
  if (state.publicPrefix !== activePrefix) {
    state.publicPrefix = activePrefix;
    changed = true;
  }
  if (activeEntry && activeEntry.publicPrefix === undefined) {
    activeEntry.publicPrefix = activePrefix;
    changed = true;
  }
  if (Number(state.publicPort) !== config.port) {
    state.publicPort = config.port;
    for (const slot of SLOT_NAMES) {
      if (!state.slots?.[slot]) continue;
      state.slots[slot].apiPort = ports[slot].apiPort;
      state.slots[slot].webPort = ports[slot].webPort;
    }
    changed = true;
  }
  for (const slot of SLOT_NAMES) {
    const entry = state.slots?.[slot];
    if (!entry) continue;
    if (!state.slots[slot].apiPort) state.slots[slot].apiPort = ports[slot].apiPort;
    if (!state.slots[slot].webPort) state.slots[slot].webPort = ports[slot].webPort;
  }
  if (changed) {
    state.updatedAt = new Date().toISOString();
    writeActiveState(ROOT, state);
  }
  return state;
}

function spawnGateway(config) {
  const logFile = path.join(resolveConfigDir(), "media.log");
  ensureDir(path.dirname(logFile));
  const logFd = fs.openSync(logFile, "a");
  const child = spawn(process.execPath, [path.join(ROOT, "scripts", "public-gateway.mjs")], {
    cwd: ROOT,
    stdio: ["ignore", logFd, logFd],
    env: {
      ...process.env,
      MEDIA_HOST: process.env.MEDIA_HOST || config.host,
      MEDIA_GATEWAY_PORT: String(config.port),
      MEDIA_ACTIVE_STATE_FILE: PATHS.stateFile,
      MEDIA_GATEWAY_CONTROL_SOCKET: PATHS.gatewaySocket,
      MEDIA_GATEWAY_INFO_FILE: PATHS.gatewayInfo,
      MEDIA_GATEWAY_PARENT_PID: String(process.pid),
    },
  });
  fs.closeSync(logFd);
  return child;
}

function saveGatewayInfo(status, config) {
  atomicWriteJson(PATHS.gatewayInfo, {
    ...status,
    host: config.host,
    publicPort: config.port,
    socketPath: PATHS.gatewaySocket,
    supervisorPid: process.pid,
    startedAt: new Date().toISOString(),
  });
}

const config = readConfigFields(path.join(ROOT, "config.yaml"));
const configuredPort = Number(process.env.MEDIA_PORT || config.port || 1818);
const configuredHost = process.env.MEDIA_HOST || config.host || "0.0.0.0";
const configuredPrefix = normalizePublicPrefix(
  process.env.MEDIA_PUBLIC_PREFIX ?? config.publicPrefix,
);
config.port = configuredPort;
config.host = configuredHost;
config.publicPrefix = configuredPrefix;

if (!acquireRuntimeLock()) process.exit(0);

let shuttingDown = false;
let gatewayChild = null;
let gatewayRestartTimer = null;
let externalGatewayPid = 0;
let trackedSlot = null;
let healthySince = 0;
let unhealthySince = 0;
let failoverInProgress = false;
let lastFailoverAttemptAt = 0;
const SLOT_START_GRACE_MS = 5_000;
const slotStartAttempts = new Map();

function scheduleGatewayRestart(delayMs = 250) {
  if (shuttingDown || gatewayRestartTimer) return;
  gatewayRestartTimer = setTimeout(() => {
    gatewayRestartTimer = null;
    void ensureGateway();
  }, delayMs);
}

async function ensureGateway() {
  if (shuttingDown) return;
  if (gatewayChild && gatewayChild.exitCode === null && !gatewayChild.killed) return;

  const existing = await getGatewayStatus(ROOT);
  if (existing?.ok && pidAlive(existing.pid)) {
    externalGatewayPid = existing.pid;
    return;
  }
  externalGatewayPid = 0;

  gatewayChild = spawnGateway(config);
  gatewayChild.once("error", (err) => {
    gatewayChild = null;
    if (!shuttingDown) {
      console.error("MEDIA! gateway spawn failed — retrying:", err instanceof Error ? err.message : err);
      scheduleGatewayRestart(500);
    }
  });
  gatewayChild.once("exit", (code, signal) => {
    gatewayChild = null;
    if (!shuttingDown) {
      console.error(`MEDIA! gateway exited (${signal || code}) — restarting`);
      scheduleGatewayRestart(250);
    }
  });
}

function normalizeSlotEntry(state, slot) {
  const entry = state?.slots?.[slot];
  if (!entry?.releaseDir) return null;
  const computed = resolveReleasePorts(config.port)[slot];
  return {
    releaseId: entry.releaseId || `release-${slot}`,
    releaseDir: entry.releaseDir,
    apiPort: Number(entry.apiPort) || computed.apiPort,
    webPort: Number(entry.webPort) || computed.webPort,
    publicPrefix: normalizePublicPrefix(entry.publicPrefix ?? state?.publicPrefix ?? config.publicPrefix),
  };
}

function ensureSlotRunning(slot, entry) {
  if (shuttingDown) return;
  const live = getLiveSlotStatus(ROOT, slot);
  if (live || readSlotLockPid(ROOT, slot)) {
    slotStartAttempts.delete(slot);
    return;
  }
  const attemptedAt = slotStartAttempts.get(slot) || 0;
  if (Date.now() - attemptedAt < SLOT_START_GRACE_MS) return;
  const started = startSlotSupervisor(ROOT, {
    slot,
    releaseDir: entry.releaseDir,
    releaseId: entry.releaseId,
    apiPort: Number(entry.apiPort),
    webPort: Number(entry.webPort),
    publicPort: config.port,
    publicPrefix: entry.publicPrefix,
  });
  slotStartAttempts.set(slot, Date.now());
  console.log(`MEDIA! starting ${slot} slot from ${entry.releaseDir} (pid ${started.pid})`);
}

async function waitForSlotReady(slot, entry, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let missingSince = 0;
  while (Date.now() < deadline && !shuttingDown) {
    const status = getLiveSlotStatus(ROOT, slot);
    if (
      status?.ready &&
      status.releaseDir === entry.releaseDir &&
      (await httpStatus(`http://127.0.0.1:${status.apiPort}/api/health`, 1_500)) === 200
    ) {
      return status;
    }
    if (status?.state === "retrying") return null;
    if (!status && !readSlotLockPid(ROOT, slot)) {
      missingSince ||= Date.now();
      if (Date.now() - missingSince > 2_000) return null;
    } else {
      missingSince = 0;
    }
    await sleep(250);
  }
  return null;
}

async function stopSlot(slot) {
  slotStartAttempts.delete(slot);
  const status = getSlotStatus(ROOT, slot);
  const supervisorPids = new Set(
    [
      Number(status?.pid || 0),
      readSlotLockPid(ROOT, slot),
      ...findSlotSupervisorPids(slot, ROOT),
    ].filter(
      (pid) =>
        Number.isInteger(pid) &&
        pid > 0 &&
        isSlotSupervisorProcess(pid, slot),
    ),
  );
  const childPids = [status?.apiPid, status?.webPid]
    .map((value) => Number(value))
    .filter(
      (candidate) =>
        Number.isInteger(candidate) &&
        candidate > 0 &&
        isProcessMatching(
          candidate,
          /packages\/server\/dist\/index\.js|standalone\/packages\/web\/server\.js/,
        ),
    );
  if (supervisorPids.size > 0) {
    for (const supervisorPid of supervisorPids) {
      try {
        process.kill(supervisorPid, "SIGTERM");
      } catch {
        // already gone
      }
    }
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && [...supervisorPids].some((pid) => pidAlive(pid))) {
      await sleep(200);
    }
    for (const supervisorPid of supervisorPids) {
      if (!pidAlive(supervisorPid)) continue;
      try {
        process.kill(supervisorPid, "SIGKILL");
      } catch {
        // already gone
      }
    }
  }
  for (const childPid of childPids) {
    if (!pidAlive(childPid)) continue;
    try {
      process.kill(childPid, "SIGTERM");
    } catch {
      // ignore
    }
  }
  if (childPids.length > 0) {
    await sleep(1_000);
    for (const childPid of childPids) {
      if (!pidAlive(childPid)) continue;
      try {
        process.kill(childPid, "SIGKILL");
      } catch {
        // ignore
      }
    }
  }
}

function fallbackCandidates(state, failedSlot) {
  const candidates = [];
  const seen = new Set();
  const opposite = failedSlot === "blue" ? "green" : "blue";
  const failedEntry = state.slots?.[failedSlot] || null;
  const failedReleaseDir = failedEntry?.releaseDir || null;
  const stagedReleaseRoot = path.resolve(PATHS.releasesDir) + path.sep;
  const activeReleaseIsStaged = Boolean(
    failedReleaseDir && path.resolve(failedReleaseDir).startsWith(stagedReleaseRoot),
  );
  const add = (slotHint, entry, prefixHint, allowRoot = false, allowSameRelease = false) => {
    if (!entry?.releaseDir || !hasReleaseBuild(entry.releaseDir)) return;
    if (!allowRoot && path.resolve(entry.releaseDir) === path.resolve(ROOT)) return;
    if (
      !allowSameRelease &&
      failedReleaseDir &&
      path.resolve(entry.releaseDir) === path.resolve(failedReleaseDir)
    ) {
      return;
    }
    const slot = slotHint && slotHint !== failedSlot && SLOT_NAMES.includes(slotHint)
      ? slotHint
      : opposite;
    const key = `${slot}:${entry.releaseDir}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({
      slot,
      releaseId: entry.releaseId || `fallback-${slot}`,
      releaseDir: entry.releaseDir,
      publicPrefix: normalizePublicPrefix(
        prefixHint ??
          entry.publicPrefix ??
          releasePublicPrefix(entry.releaseDir) ??
          state.publicPrefix ??
          config.publicPrefix,
      ),
    });
  };
  if (activeReleaseIsStaged) {
    // A fresh process in the opposite slot can recover a transient failure of
    // the immutable active release. If that still fails, continue with the
    // older staged releases below. Never fall back to the mutable root checkout.
    add(
      opposite,
      failedEntry,
      failedEntry?.publicPrefix ?? state.publicPrefix ?? config.publicPrefix,
      false,
      true,
    );
  }
  add(
    state.previous?.slot,
    state.previous,
    state.previous?.publicPrefix ?? state.slots?.[state.previous?.slot]?.publicPrefix,
  );
  add(opposite, state.slots?.[opposite], state.slots?.[opposite]?.publicPrefix);
  if (fs.existsSync(PATHS.releasesDir)) {
    try {
      const entries = fs
        .readdirSync(PATHS.releasesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => {
          const root = path.join(PATHS.releasesDir, entry.name);
          return { root, mtime: fs.statSync(root).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      for (const entry of entries) {
        let meta = null;
        try {
          meta = JSON.parse(fs.readFileSync(path.join(entry.root, "release.json"), "utf8"));
        } catch {
          // skip releases without metadata
        }
        if (!meta) continue;
        add(
          opposite,
          {
            releaseId: meta.id || entry.root,
            releaseDir: path.join(entry.root, "app"),
          },
          meta.publicPrefix,
        );
      }
    } catch {
      // release scan is best effort
    }
  }
  if (activeReleaseIsStaged) {
    // Once an installation has moved to versioned releases, never fall back to the
    // mutable root checkout. Its compiled artifacts can lag behind copied source files.
    return candidates;
  }

  // Legacy installations have no versioned active release. Only in that state may the
  // root checkout be tried, and only after every staged release has been considered.
  add(
    state.previous?.slot,
    state.previous,
    state.previous?.publicPrefix ?? state.slots?.[state.previous?.slot]?.publicPrefix,
    true,
  );
  add(
    opposite,
    state.slots?.[opposite],
    state.slots?.[opposite]?.publicPrefix,
    true,
  );
  return candidates;
}

async function attemptFailover(state, failedSlot) {
  if (failoverInProgress || shuttingDown) return false;
  failoverInProgress = true;
  try {
    const candidates = fallbackCandidates(state, failedSlot);
    for (const candidate of candidates) {
      const ports = resolveReleasePorts(config.port)[candidate.slot];
      const entry = {
        releaseId: candidate.releaseId,
        releaseDir: candidate.releaseDir,
        apiPort: ports.apiPort,
        webPort: ports.webPort,
        publicPrefix: candidate.publicPrefix,
      };
      const existing = getLiveSlotStatus(ROOT, candidate.slot);
      if (existing && existing.releaseDir !== entry.releaseDir) {
        await stopSlot(candidate.slot);
      }
      slotStartAttempts.delete(candidate.slot);
      ensureSlotRunning(candidate.slot, entry);
      const ready = await waitForSlotReady(candidate.slot, entry, 20_000);
      if (!ready) {
        await stopSlot(candidate.slot);
        continue;
      }

      const failedEntry = state.slots?.[failedSlot] || {};
      const nextState = {
        ...state,
        generation: (Number(state.generation) || 0) + 1,
        activeSlot: candidate.slot,
        publicPort: config.port,
        publicPrefix: candidate.publicPrefix,
        slots: {
          ...(state.slots || {}),
          [candidate.slot]: entry,
        },
        previous: {
          slot: failedSlot,
          releaseId: failedEntry.releaseId || null,
          releaseDir: failedEntry.releaseDir || null,
          apiPort: failedEntry.apiPort || null,
          webPort: failedEntry.webPort || null,
          publicPrefix: state.publicPrefix || "",
        },
        updatedAt: new Date().toISOString(),
        failoverFrom: failedSlot,
      };
      writeActiveState(ROOT, nextState);
      try {
        await reloadGateway(ROOT);
      } catch {
        await sleep(700);
      }
      console.error(
        `MEDIA! FAILOVER: ${failedSlot} was unhealthy; switched to ${candidate.slot} (${entry.releaseId})`,
      );
      trackedSlot = candidate.slot;
      healthySince = Date.now();
      unhealthySince = 0;
      lastFailoverAttemptAt = Date.now();
      await stopSlot(failedSlot).catch(() => undefined);
      return true;
    }
    return false;
  } finally {
    failoverInProgress = false;
  }
}

async function healthySlotProbe(live, entry) {
  if (!live?.ready || live.releaseDir !== entry.releaseDir) return false;
  if ((await httpStatus(`http://127.0.0.1:${live.apiPort}/api/health`, 5_000)) !== 200) {
    return false;
  }
  const webUrl = `http://127.0.0.1:${live.webPort}${entry.publicPrefix || ""}/`;
  const healthyWeb = (status) => status > 0 && status < 500;
  if (healthyWeb(await httpStatus(webUrl, 5_000))) return true;
  // A single busy render or proxy handoff should not trigger rollback.
  await sleep(300);
  return healthyWeb(await httpStatus(webUrl, 5_000));
}

async function superviseSlots() {
  if (shuttingDown || failoverInProgress) return;
  const state = readActiveState(ROOT);
  const slot = state?.activeSlot;
  const entry = normalizeSlotEntry(state, slot);
  if (!slot || !entry) return;

  if (trackedSlot !== slot) {
    trackedSlot = slot;
    healthySince = 0;
    unhealthySince = 0;
  }

  const existingLive = getLiveSlotStatus(ROOT, slot);
  if (
    existingLive &&
    (existingLive.releaseDir !== entry.releaseDir ||
      normalizePublicPrefix(existingLive.publicPrefix) !== entry.publicPrefix)
  ) {
    await stopSlot(slot);
  }
  ensureSlotRunning(slot, entry);
  const live = getLiveSlotStatus(ROOT, slot);
  const healthy = await healthySlotProbe(live, entry);

  const now = Date.now();
  if (healthy) {
    healthySince ||= now;
    unhealthySince = 0;
    return;
  }

  if (healthySince) {
    healthySince = 0;
    unhealthySince = now;
  }
  unhealthySince ||= now;

  const timeoutMs = resolveRuntimeFailoverTimeoutMs(process.env.MEDIA_FAILOVER_TIMEOUT_SECONDS);
  const cooldownMs = resolveRuntimeFailoverCooldownMs(process.env.MEDIA_FAILOVER_COOLDOWN_SECONDS);
  if (
    now - unhealthySince >= timeoutMs &&
    now - lastFailoverAttemptAt >= cooldownMs
  ) {
    lastFailoverAttemptAt = now;
    const switched = await attemptFailover(state, slot);
    if (!switched) {
      console.error(`MEDIA! no healthy fallback release is available for ${slot}`);
    }
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`MEDIA! runtime stopping (${signal})`);
  if (gatewayRestartTimer) clearTimeout(gatewayRestartTimer);
  const gatewayPids = new Set();
  if (gatewayChild?.pid) gatewayPids.add(gatewayChild.pid);
  if (externalGatewayPid) gatewayPids.add(externalGatewayPid);
  const gatewayInfo = (() => {
    try {
      return JSON.parse(fs.readFileSync(PATHS.gatewayInfo, "utf8"));
    } catch {
      return null;
    }
  })();
  if (gatewayInfo?.pid && isProcessMatching(gatewayInfo.pid, /public-gateway\.mjs/)) {
    gatewayPids.add(gatewayInfo.pid);
  }
  for (const pid of gatewayPids) {
    if (!isProcessMatching(pid, /public-gateway\.mjs/)) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  if (gatewayPids.size > 0) {
    await Promise.race([
      new Promise((resolve) => {
        const check = setInterval(() => {
          if ([...gatewayPids].every((pid) => !pidAlive(pid))) {
            clearInterval(check);
            resolve();
          }
        }, 100);
        setTimeout(() => {
          clearInterval(check);
          resolve();
        }, 2_000);
      }),
      sleep(2_200),
    ]);
  }
  await Promise.all(SLOT_NAMES.map((slot) => stopSlot(slot)));
  try {
    fs.rmSync(PATHS.gatewaySocket, { force: true });
    fs.rmSync(PATHS.gatewayInfo, { force: true });
  } catch {
    // ignore
  }
  releaseRuntimeLock();
  process.exit(0);
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
process.on("exit", releaseRuntimeLock);
process.on("uncaughtException", (err) => {
  console.error("MEDIA! runtime uncaught exception:", err instanceof Error ? err.stack : err);
});
process.on("unhandledRejection", (err) => {
  console.error("MEDIA! runtime unhandled rejection:", err instanceof Error ? err.stack : err);
});

const state = ensureActiveState(config);
void ensureGateway();
void superviseSlots();

function pruneLogs() {
  const script = path.join(ROOT, "scripts", "prune-logs.mjs");
  if (!fs.existsSync(script)) return;
  const configDir = resolveConfigDir();
  const retentionDays = process.env.MEDIA_LOG_RETENTION_DAYS || "7";
  const maxMb = Number.parseFloat(process.env.MEDIA_LOG_MAX_MB || "20");
  const maxBytes = Number.isFinite(maxMb) && maxMb > 0
    ? String(Math.floor(maxMb * 1024 * 1024))
    : "0";
  for (const name of ["media.log", "slot-blue.log", "slot-green.log", "update.log"]) {
    const file = path.join(configDir, name);
    if (!fs.existsSync(file)) continue;
    const child = spawn(process.execPath, [script, file, retentionDays, maxBytes], {
      cwd: ROOT,
      stdio: "ignore",
    });
    child.unref();
  }
}

pruneLogs();
const logPruneTimer = setInterval(pruneLogs, 24 * 60 * 60 * 1000);
logPruneTimer.unref();

let supervisionInProgress = false;
const timer = setInterval(async () => {
  if (shuttingDown || supervisionInProgress) return;
  supervisionInProgress = true;
  try {
    await ensureGateway();
    await superviseSlots();
    const status = await getGatewayStatus(ROOT);
    if (status?.ok) saveGatewayInfo(status, config);
  } catch (err) {
    console.error(
      "MEDIA! runtime supervision tick failed:",
      err instanceof Error ? err.stack : err,
    );
  } finally {
    supervisionInProgress = false;
  }
}, 1_000);

console.log(
  `MEDIA! runtime ready on :${config.port}${config.publicPrefix ? ` (${config.publicPrefix}/)` : ""} ` +
    `active=${state.activeSlot}`,
);
