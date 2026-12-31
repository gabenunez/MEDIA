import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

/** Resolve the source ref for an update while keeping an explicit release tag authoritative. */
export function resolveUpdateTarget(env = process.env) {
  const releaseTag = env.MEDIA_RELEASE_TAG?.trim() || null;
  const ref =
    releaseTag ||
    env.MEDIA_RELEASE_REF?.trim() ||
    env.MEDIA_BRANCH?.trim() ||
    "main";
  return { releaseTag, ref };
}

export const SLOT_NAMES = ["blue", "green"];

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizePublicPrefix(value) {
  const trimmed = String(value ?? "").trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function unquoteYamlValue(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  const comment = value.search(/\s+#/);
  return (comment === -1 ? value : value.slice(0, comment)).trim();
}

/**
 * Read the small subset of config.yaml needed by the control plane without
 * depending on a workspace package being installed in the install root.
 */
export function readConfigFields(configPath) {
  const out = {
    port: 1818,
    host: "0.0.0.0",
    publicPrefix: "",
    dataDir: "./data",
    transcodeCacheDir: "./data/transcode-cache",
  };
  if (!configPath || !fs.existsSync(configPath)) return out;

  let section = "";
  let inServer = false;
  let inTranscoding = false;
  for (const rawLine of fs.readFileSync(configPath, "utf8").split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trimStart().startsWith("#")) continue;
    const indent = rawLine.match(/^\s*/)?.[0].length ?? 0;
    const trimmed = rawLine.trim();
    if (indent === 0) {
      const topPair = trimmed.match(/^([A-Za-z0-9_]+):(?:\s*(.*))?$/);
      if (topPair && topPair[2]) {
        if (topPair[1] === "data_dir") out.dataDir = unquoteYamlValue(topPair[2]);
        if (topPair[1] === "downloads_dir") out.downloadsDir = unquoteYamlValue(topPair[2]);
        section = "";
        inServer = false;
        inTranscoding = false;
        continue;
      }
      section = trimmed.endsWith(":") ? trimmed.slice(0, -1).trim() : "";
      inServer = section === "server";
      inTranscoding = section === "transcoding";
      continue;
    }

    const pair = trimmed.match(/^([A-Za-z0-9_]+):(?:\s*(.*))?$/);
    if (!pair) continue;
    const [, key, rawValue] = pair;
    if (inServer) {
      if (key === "port" && rawValue) {
        const parsed = Number.parseInt(unquoteYamlValue(rawValue), 10);
        if (Number.isFinite(parsed) && parsed > 0) out.port = parsed;
      } else if (key === "host" && rawValue) {
        out.host = unquoteYamlValue(rawValue) || out.host;
      } else if (key === "public_prefix") {
        out.publicPrefix = normalizePublicPrefix(unquoteYamlValue(rawValue));
      }
    }
    if (inTranscoding && key === "cache_dir" && rawValue) {
      out.transcodeCacheDir = unquoteYamlValue(rawValue);
    }
  }

  return out;
}

export function runtimePaths(root) {
  const configPath = [path.join(root, "config.yaml"), path.join(root, "config.yml")].find((file) =>
    fs.existsSync(file),
  );
  const configuredDataDir = configPath
    ? readConfigFields(configPath).dataDir || "./data"
    : "./data";
  const dataDir = path.isAbsolute(configuredDataDir)
    ? configuredDataDir
    : path.resolve(root, configuredDataDir);
  const deployDir = path.join(dataDir, ".deploy");
  const canonicalRoot = (() => {
    try {
      return fs.realpathSync(root);
    } catch {
      return path.resolve(root);
    }
  })();
  const socketHash = crypto
    .createHash("sha256")
    .update(canonicalRoot)
    .digest("hex")
    .slice(0, 12);
  const socketRoot = fs.existsSync("/tmp") ? "/tmp" : os.tmpdir();
  return {
    deployDir,
    stateFile: path.join(deployDir, "active.json"),
    gatewayInfo: path.join(deployDir, "gateway.json"),
    gatewaySocket: path.join(socketRoot, `media-${socketHash}-gw.sock`),
    upgradeLock: path.join(deployDir, "upgrade.lock"),
    slotsDir: path.join(deployDir, "slots"),
    backupsDir: path.join(deployDir, "backups"),
    preflightDir: path.join(deployDir, "preflight"),
    releasesDir: path.join(root, "releases"),
  };
}

export function slotStatusPath(root, slot) {
  return path.join(runtimePaths(root).slotsDir, `${slot}.json`);
}

export function slotLockPath(root, slot) {
  return path.join(runtimePaths(root).slotsDir, `${slot}.lock`);
}

export function resolveReleasePorts(publicPort, env = process.env) {
  const override = Number(env.MEDIA_SLOT_PORT_BASE || "");
  const base = Number.isInteger(override) && override > 0 ? override : publicPort + 10;
  const blue = { apiPort: base, webPort: base + 1 };
  const green = { apiPort: base + 10, webPort: base + 11 };
  const all = [blue.apiPort, blue.webPort, green.apiPort, green.webPort];
  if (
    all.some((port) => !Number.isInteger(port) || port <= 0 || port > 65535) ||
    all.includes(publicPort)
  ) {
    throw new Error(`Invalid internal slot ports for public port ${publicPort}`);
  }
  return { blue, green };
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function errorCode(error) {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "";
}

export function readLockPid(lockDir) {
  const pid = Number(readJson(path.join(lockDir, "pid"), 0));
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

export function acquireLockDir(lockDir, options = {}) {
  const pid = options.pid ?? process.pid;
  const isOwnerAlive = options.isOwnerAlive ?? pidAlive;
  const maxAttempts = options.maxAttempts ?? 5;
  ensureDir(path.dirname(lockDir));

  const nonce = `${pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const stagingDir = `${lockDir}.staging-${nonce}`;
  fs.mkdirSync(stagingDir);
  try {
    fs.writeFileSync(path.join(stagingDir, "pid"), `${pid}\n`, { flag: "wx" });
  } catch (error) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    throw error;
  }

  try {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        fs.renameSync(stagingDir, lockDir);
        return { acquired: true, ownerPid: pid };
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY", "ENOTDIR", "EISDIR"].includes(errorCode(error))) {
          throw error;
        }
      }

      const existingPid = readLockPid(lockDir);
      if (existingPid && existingPid !== pid && isOwnerAlive(existingPid)) {
        return { acquired: false, ownerPid: existingPid };
      }

      const staleDir = `${lockDir}.stale-${nonce}-${attempt}`;
      try {
        fs.renameSync(lockDir, staleDir);
      } catch (error) {
        if (errorCode(error) === "ENOENT") continue;
        throw error;
      }

      const stalePid = readLockPid(staleDir);
      if (stalePid && stalePid !== pid && isOwnerAlive(stalePid)) {
        try {
          fs.renameSync(staleDir, lockDir);
          return { acquired: false, ownerPid: stalePid };
        } catch {
          return { acquired: false, ownerPid: stalePid, displacedLockDir: staleDir };
        }
      }
      fs.rmSync(staleDir, { recursive: true, force: true });
    }
    throw new Error(`Could not acquire lock ${lockDir}`);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

export function releaseLockDir(lockDir, pid = process.pid) {
  try {
    if (readLockPid(lockDir) !== pid) return false;
    const releasedDir = `${lockDir}.released-${pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
    fs.renameSync(lockDir, releasedDir);
    try {
      fs.rmSync(releasedDir, { recursive: true, force: true });
    } catch {
      // The live lock path is already clear; a leftover trash directory is harmless.
    }
    return true;
  } catch {
    return false;
  }
}

export function atomicWriteJson(file, value, mode = 0o644) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode });
  fs.renameSync(tmp, file);
}

export function readActiveState(root) {
  return readJson(runtimePaths(root).stateFile, null);
}

export function writeActiveState(root, state) {
  atomicWriteJson(runtimePaths(root).stateFile, state);
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function processCommand(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").trim();
  } catch {
    // procfs is Linux-only; fall back to ps.
  }
  const result = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

export function isProcessMatching(pid, pattern) {
  if (!pidAlive(pid)) return false;
  const command = processCommand(pid);
  return command ? pattern.test(command) : true;
}

export function isSlotSupervisorProcess(pid, slot = "") {
  if (!pidAlive(pid)) return false;
  const command = processCommand(pid);
  if (!command) return true;
  if (!/slot-supervisor\.mjs/.test(command)) return false;
  return slot ? new RegExp(`--slot\\s+${slot}(?:\\s|$)`).test(command) : true;
}

function processListCommands() {
  if (fs.existsSync("/proc")) {
    const entries = [];
    for (const name of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const command = fs
          .readFileSync(`/proc/${name}/cmdline`, "utf8")
          .replace(/\0/g, " ")
          .trim();
        if (command) entries.push({ pid: Number(name), command });
      } catch {
        // The process exited or is not readable by this service user.
      }
    }
    return entries;
  }

  const result = spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" });
  if (result.status !== 0 || !result.stdout) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(\d+)\s+(.+)$/);
      return match ? { pid: Number(match[1]), command: match[2] } : null;
    })
    .filter(Boolean);
}

export function slotSupervisorPidsFromProcesses(slot, root, entries) {
  if (!slot) return [];
  const expectedRoot = root ? path.resolve(root) : "";
  const slotPattern = new RegExp(`--slot\\s+${slot}(?:\\s|$)`);
  const pids = [];
  for (const entry of entries) {
    if (entry.pid === process.pid || !slotPattern.test(entry.command)) continue;
    if (!/slot-supervisor\.mjs/.test(entry.command)) continue;
    if (expectedRoot) {
      const rootMatch = entry.command.match(/--root\s+(.+?)(?=\s+--|$)/);
      if (!rootMatch || path.resolve(rootMatch[1].trim()) !== expectedRoot) continue;
    }
    pids.push(entry.pid);
  }
  return [...new Set(pids)];
}

/** Find orphaned slot supervisors even when their status and lock files vanished. */
export function findSlotSupervisorPids(slot, root = "") {
  return slotSupervisorPidsFromProcesses(slot, root, processListCommands());
}

export function socketJsonRequest(socketPath, method, requestPath, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath, path: requestPath, method, timeout: timeoutMs },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(body || "{}"));
          } catch (err) {
            reject(new Error(`Invalid control response: ${err instanceof Error ? err.message : err}`));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Control request timed out")));
    req.on("error", reject);
    req.end();
  });
}

export async function getGatewayStatus(root) {
  const { gatewaySocket } = runtimePaths(root);
  if (!fs.existsSync(gatewaySocket)) return null;
  try {
    return await socketJsonRequest(gatewaySocket, "GET", "/status", 1200);
  } catch {
    return null;
  }
}

export async function reloadGateway(root) {
  return socketJsonRequest(runtimePaths(root).gatewaySocket, "POST", "/reload", 2500);
}

export function gatewayRouteForState(state) {
  if (!state || !state.activeSlot) return null;
  const slot = state.slots?.[state.activeSlot];
  if (!slot) return null;
  const apiPort = Number(slot.apiPort);
  const webPort = Number(slot.webPort);
  if (!Number.isInteger(apiPort) || apiPort <= 0 || !Number.isInteger(webPort) || webPort <= 0) {
    return null;
  }
  return {
    slot: state.activeSlot,
    generation: Number(state.generation) || 0,
    publicPrefix: normalizePublicPrefix(slot.publicPrefix ?? state.publicPrefix),
    apiPort,
    webPort,
  };
}

export const SLOT_HEALTH_CHECK_INTERVAL_MS = 5_000;
export const SLOT_HEALTH_TIMEOUT_MS = 5_000;
export const SLOT_MAX_API_FAILURE_STREAK = 10;
export const DEFAULT_SLOT_RESTART_DELAY_MS = 5_000;
export const DEFAULT_RUNTIME_FAILOVER_TIMEOUT_SECONDS = 120;
export const DEFAULT_RUNTIME_FAILOVER_COOLDOWN_SECONDS = 15;

export function resolveSlotRestartDelayMs(configuredMs) {
  const parsed = Number(configuredMs);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(1_000, parsed)
    : DEFAULT_SLOT_RESTART_DELAY_MS;
}

export function resolveRuntimeFailoverTimeoutMs(configuredSeconds) {
  const parsed = Number(configuredSeconds);
  const seconds = Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_RUNTIME_FAILOVER_TIMEOUT_SECONDS;
  return Math.max(5, seconds) * 1000;
}

export function resolveRuntimeFailoverCooldownMs(configuredSeconds) {
  const parsed = Number(configuredSeconds);
  const seconds = Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_RUNTIME_FAILOVER_COOLDOWN_SECONDS;
  return Math.max(5, seconds) * 1000;
}

export function nextSlotHealthState(previousFailures, status, limit = SLOT_MAX_API_FAILURE_STREAK) {
  if (status === 200) return { failures: 0, restart: false };
  const failures = Math.max(0, Number(previousFailures) || 0) + 1;
  return { failures, restart: failures >= limit };
}

export async function httpStatus(url, timeoutMs = 3000) {
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.status;
  } catch {
    return 0;
  }
}

export async function waitFor(predicate, timeoutMs, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      if (await predicate()) return true;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  if (lastError) throw lastError;
  return false;
}

export function getSlotStatus(root, slot) {
  return readJson(slotStatusPath(root, slot), null);
}

export function getLiveSlotStatus(root, slot) {
  const status = getSlotStatus(root, slot);
  if (!status?.pid || !isSlotSupervisorProcess(status.pid, slot)) return null;
  return status;
}

function resolveConfigPath(value, root, configPath) {
  if (!value) return "";
  const base = configPath ? path.dirname(configPath) : root;
  return path.isAbsolute(value) ? value : path.resolve(base, value);
}

export function getConfiguredPaths(root, configPath = path.join(root, "config.yaml")) {
  const config = readConfigFields(configPath);
  return {
    config,
    dataDir: resolveConfigPath(config.dataDir || "./data", root, configPath),
    transcodeCacheDir: resolveConfigPath(
      config.transcodeCacheDir || "./data/transcode-cache",
      root,
      configPath,
    ),
  };
}

export function resolveConfigDir(home = process.env.HOME || "") {
  const configRoot = path.join(home, ".config");
  const mediaApp = path.join(configRoot, "media-app");
  if (fs.existsSync(mediaApp)) return mediaApp;

  try {
    const existing = fs.readdirSync(configRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "media-app")
      .map((entry) => path.join(configRoot, entry.name))
      .find((dir) =>
        fs.existsSync(path.join(dir, "update-progress.json")) ||
        fs.existsSync(path.join(dir, "updating.lock")) ||
        fs.existsSync(path.join(dir, "restart.log")),
      );
    if (existing) return existing;
  } catch {
    // Fall through to the current directory when ~/.config is unavailable.
  }

  return mediaApp;
}

export function readSlotLockPid(root, slot) {
  const lockDir = slotLockPath(root, slot);
  const pid = readLockPid(lockDir);
  return Number.isInteger(pid) && pid > 0 && isSlotSupervisorProcess(pid, slot) ? pid : 0;
}

export function startSlotSupervisor(root, options) {
  const paths = runtimePaths(root);
  ensureDir(paths.slotsDir);
  const configDir = ensureDir(
    resolveConfigDir(options.identity?.home || process.env.HOME || ""),
  );
  const logFile = options.logFile || path.join(configDir, `slot-${options.slot}.log`);
  ensureDir(path.dirname(logFile));
  const logFd = fs.openSync(logFile, "a");
  if (options.identity) {
    try {
      fs.chownSync(logFile, options.identity.uid, options.identity.gid);
    } catch {
      // best effort
    }
  }
  const args = [
    options.supervisorScript || path.join(root, "scripts", "slot-supervisor.mjs"),
    "--root",
    root,
    "--slot",
    options.slot,
    "--release-dir",
    options.releaseDir,
    "--api-port",
    String(options.apiPort),
    "--web-port",
    String(options.webPort),
    "--public-port",
    String(options.publicPort),
    "--public-prefix",
    options.publicPrefix || "",
    "--release-id",
    options.releaseId || "",
  ];
  const child = spawn(process.execPath, args, {
    cwd: root,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: {
      ...process.env,
      ...(options.identity
        ? {
            HOME: options.identity.home || process.env.HOME,
            USER: options.identity.name,
            LOGNAME: options.identity.name,
          }
        : {}),
      ...(options.env || {}),
    },
    ...(options.identity
      ? { uid: options.identity.uid, gid: options.identity.gid }
      : {}),
  });
  fs.closeSync(logFd);
  child.unref();
  return { pid: child.pid, logFile };
}

function readOwnerMarker(file) {
  const owner = readJson(file, null);
  if (!owner || !Number.isFinite(Number(owner.pid))) return null;
  return { ...owner, pid: Number(owner.pid) };
}

export function listLiveOwnerMarkers(root, slot) {
  const { transcodeCacheDir } = getConfiguredPaths(root);
  const roots = [transcodeCacheDir, path.join(transcodeCacheDir, "offline")];
  const live = [];
  for (const dir of roots) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const marker = readOwnerMarker(path.join(dir, entry.name, ".owner.json"));
      if (!marker || marker.slot !== slot || !pidAlive(marker.pid)) continue;
      live.push({ markerPath: path.join(dir, entry.name, ".owner.json"), ...marker });
    }
  }
  return live;
}
