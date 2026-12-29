#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  atomicWriteJson,
  ensureDir,
  httpStatus,
  isProcessMatching,
  isSlotSupervisorProcess,
  normalizePublicPrefix,
  nextSlotHealthState,
  pidAlive,
  readConfigFields,
  resolveConfigDir,
  resolveSlotRestartDelayMs,
  runtimePaths,
  sleep,
  slotLockPath,
  slotStatusPath,
  SLOT_HEALTH_CHECK_INTERVAL_MS,
  SLOT_HEALTH_TIMEOUT_MS,
} from "./lib/release-runtime.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    out[name] = argv[i + 1] ?? "";
    i++;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(
  args.root || process.env.MEDIA_INSTALL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
);
const SLOT = args.slot || process.env.MEDIA_SLOT || "";
const RELEASE_DIR = path.resolve(args.releaseDir || "");
const API_PORT = Number(args.apiPort);
const WEB_PORT = Number(args.webPort);
const PUBLIC_PORT = Number(args.publicPort);
const PUBLIC_PREFIX = normalizePublicPrefix(args.publicPrefix || readConfigFields(path.join(ROOT, "config.yaml")).publicPrefix);
const RELEASE_ID = args.releaseId || process.env.MEDIA_RELEASE_ID || "";
const RESTART_DELAY_MS = resolveSlotRestartDelayMs(process.env.MEDIA_SLOT_RESTART_DELAY_MS);
const PATHS = runtimePaths(ROOT);
const STATUS_FILE = slotStatusPath(ROOT, SLOT);
const LOCK_DIR = slotLockPath(ROOT, SLOT);

if (!SLOT || !RELEASE_DIR || !Number.isInteger(API_PORT) || !Number.isInteger(WEB_PORT)) {
  console.error("slot-supervisor: missing required arguments");
  process.exit(2);
}

if (!fs.existsSync(path.join(RELEASE_DIR, "packages/server/dist/index.js"))) {
  console.error(`slot-supervisor: API build missing in ${RELEASE_DIR}`);
  process.exit(1);
}
if (!fs.existsSync(path.join(RELEASE_DIR, "packages/web/.next/standalone/packages/web/server.js"))) {
  console.error(`slot-supervisor: web build missing in ${RELEASE_DIR}`);
  process.exit(1);
}

function acquireSlotLock() {
  ensureDir(PATHS.slotsDir);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.mkdirSync(LOCK_DIR);
      fs.writeFileSync(path.join(LOCK_DIR, "pid"), `${process.pid}\n`);
      return true;
    } catch {
      const existing = Number(fs.readFileSync(path.join(LOCK_DIR, "pid"), "utf8").trim());
      if (
        Number.isInteger(existing) &&
        existing !== process.pid &&
        isSlotSupervisorProcess(existing, SLOT)
      ) {
        console.log(`MEDIA! ${SLOT} slot already running (pid ${existing})`);
        return false;
      }
      fs.rmSync(LOCK_DIR, { recursive: true, force: true });
    }
  }
  throw new Error(`Could not acquire ${SLOT} slot lock`);
}

if (!acquireSlotLock()) process.exit(0);

const previousStatus = (() => {
  try {
    return JSON.parse(fs.readFileSync(STATUS_FILE, "utf8"));
  } catch {
    return null;
  }
})();

function releaseSlotLock() {
  try {
    const owner = Number(fs.readFileSync(path.join(LOCK_DIR, "pid"), "utf8").trim());
    if (owner === process.pid) fs.rmSync(LOCK_DIR, { recursive: true, force: true });
  } catch {
    // already gone
  }
}

function readVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(RELEASE_DIR, "package.json"), "utf8")).version || "";
  } catch {
    return "";
  }
}

let apiChild = null;
let webChild = null;
let stopping = false;
let restartTimer = null;
let status = {
  slot: SLOT,
  pid: process.pid,
  apiPid: null,
  webPid: null,
  apiPort: API_PORT,
  webPort: WEB_PORT,
  publicPort: PUBLIC_PORT,
  publicPrefix: PUBLIC_PREFIX,
  releaseDir: RELEASE_DIR,
  releaseId: RELEASE_ID || null,
  version: readVersion(),
  state: "starting",
  ready: false,
  startedAt: new Date().toISOString(),
};

function writeStatus(patch = {}) {
  status = { ...status, ...patch, updatedAt: new Date().toISOString() };
  atomicWriteJson(STATUS_FILE, status);
}

writeStatus();

const configDir = ensureDir(resolveConfigDir());
const logPath = path.join(configDir, `slot-${SLOT}.log`);
const logFd = fs.openSync(logPath, "a");

const token = crypto.randomBytes(32).toString("hex");
const cleanEnv = { ...process.env };
for (const key of [
  "MEDIA_PRERENDER_BUILD",
  "MEDIA_PRERENDER_API_PORT",
  "MEDIA_WEB_UPSTREAM_PORT",
  "MEDIA_API_UPSTREAM_PORT",
  "MEDIA_API_ONLY",
  "MEDIA_INTERNAL_API_PORT",
  "MEDIA_INTERNAL_API_URL",
  "MEDIA_RUNTIME_API_PORT",
  "MEDIA_WEB_INTERNAL_URL",
  "MEDIA_ACTIVE_STATE_FILE",
  "MEDIA_SLOT",
  "MEDIA_RELEASE_DIR",
  "NEXT_PUBLIC_BASE_PATH",
]) {
  delete cleanEnv[key];
}

const commonEnv = {
  ...cleanEnv,
  PATH: `${path.join(process.env.HOME || "", "node", "bin")}:${process.env.PATH || ""}`,
  MEDIA_INTERNAL_TOKEN: token,
  MEDIA_ACTIVE_STATE_FILE: PATHS.stateFile,
  MEDIA_SLOT: SLOT,
  MEDIA_INSTALL_DIR: ROOT,
  MEDIA_RELEASE_DIR: RELEASE_DIR,
  MEDIA_RELEASE_ID: RELEASE_ID,
  MEDIA_PUBLIC_PREFIX: PUBLIC_PREFIX,
  MEDIA_PORT: String(PUBLIC_PORT),
};

function startApi() {
  apiChild = spawn(process.execPath, ["packages/server/dist/index.js"], {
    cwd: RELEASE_DIR,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: {
      ...commonEnv,
      MEDIA_API_ONLY: "1",
      MEDIA_INTERNAL_API_PORT: String(API_PORT),
      MEDIA_WEB_INTERNAL_URL: `http://127.0.0.1:${WEB_PORT}`,
    },
  });
  apiChild.once("exit", (code, signal) => {
    if (!stopping) console.error(`MEDIA! ${SLOT} API exited (${signal || code})`);
  });
}

function startWeb() {
  webChild = spawn(
    process.execPath,
    ["packages/web/.next/standalone/packages/web/server.js"],
    {
      cwd: RELEASE_DIR,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: {
        ...commonEnv,
        HOSTNAME: "127.0.0.1",
        PORT: String(WEB_PORT),
        MEDIA_INTERNAL_API_URL: `http://127.0.0.1:${API_PORT}`,
        MEDIA_INTERNAL_API_PORT: String(API_PORT),
        MEDIA_RUNTIME_API_PORT: String(API_PORT),
        MEDIA_WEB_INTERNAL_URL: `http://127.0.0.1:${WEB_PORT}`,
        NEXT_PUBLIC_BASE_PATH: PUBLIC_PREFIX,
      },
    },
  );
  webChild.once("exit", (code, signal) => {
    if (!stopping) console.error(`MEDIA! ${SLOT} web exited (${signal || code})`);
  });
}

function signalGroup(child, signal) {
  if (!child?.pid || !pidAlive(child.pid)) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

async function stopChildren() {
  const children = [webChild, apiChild].filter(Boolean);
  for (const child of children) signalGroup(child, "SIGTERM");
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline && children.some((child) => child.pid && pidAlive(child.pid))) {
    await sleep(200);
  }
  for (const child of children) {
    if (child.pid && pidAlive(child.pid)) signalGroup(child, "SIGKILL");
  }
  apiChild = null;
  webChild = null;
}

let orphansCleaned = false;
async function cleanupOrphanChildren() {
  if (orphansCleaned) return;
  orphansCleaned = true;
  if (!previousStatus || previousStatus.releaseDir !== RELEASE_DIR) return;
  const pids = [previousStatus.apiPid, previousStatus.webPid]
    .map((value) => Number(value))
    .filter(
      (pid) =>
        Number.isInteger(pid) &&
        pid > 0 &&
        pid !== process.pid &&
        isProcessMatching(
          pid,
          /packages\/server\/dist\/index\.js|standalone\/packages\/web\/server\.js/,
        ),
    );
  if (pids.length === 0) return;
  for (const pid of pids) {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already gone
      }
    }
  }
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline && pids.some((pid) => pidAlive(pid))) await sleep(100);
  for (const pid of pids) {
    if (!pidAlive(pid)) continue;
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
  }
}

async function waitForSlotReady() {
  const apiUrl = `http://127.0.0.1:${API_PORT}/api/health`;
  const webUrl = `http://127.0.0.1:${WEB_PORT}${PUBLIC_PREFIX || ""}/`;
  const deadline = Date.now() + 90_000;
  let apiOk = false;
  let webOk = false;
  while (Date.now() < deadline && !stopping) {
    if (!apiOk) apiOk = (await httpStatus(apiUrl)) === 200;
    if (!webOk) {
      const result = await httpStatus(webUrl);
      webOk = result > 0 && result < 500;
    }
    if (
      apiChild?.exitCode != null ||
      apiChild?.signalCode != null ||
      webChild?.exitCode != null ||
      webChild?.signalCode != null
    ) {
      return false;
    }
    if (apiOk && webOk && apiChild && webChild) return true;
    await sleep(250);
  }
  return false;
}

async function runGeneration() {
  if (stopping) return;
  await cleanupOrphanChildren();
  writeStatus({ state: "starting", ready: false, apiPid: null, webPid: null });
  startApi();
  writeStatus({ apiPid: apiChild.pid });
  startWeb();
  writeStatus({ webPid: webChild.pid });

  const ready = await waitForSlotReady();
  if (stopping) return;
  if (!ready) {
    console.error(
      `MEDIA! ${SLOT} slot failed readiness checks — retrying in ${Math.round(RESTART_DELAY_MS / 1000)}s`,
    );
    await stopChildren();
    if (!stopping) {
      writeStatus({ state: "retrying", ready: false });
      restartTimer = setTimeout(() => void runGeneration(), RESTART_DELAY_MS);
    }
    return;
  }

  writeStatus({
    state: "running",
    ready: true,
    apiPid: apiChild?.pid ?? null,
    webPid: webChild?.pid ?? null,
  });
  console.log(`MEDIA! ${SLOT} slot ready (api :${API_PORT}, web :${WEB_PORT})`);

  let apiFailures = 0;
  let monitorTimer = null;
  const scheduleHealthCheck = () => {
    if (stopping) return;
    monitorTimer = setTimeout(() => void checkHealth(), SLOT_HEALTH_CHECK_INTERVAL_MS);
    monitorTimer.unref?.();
  };
  const checkHealth = async () => {
    monitorTimer = null;
    if (stopping) return;
    if (!apiChild || !webChild || !pidAlive(apiChild.pid) || !pidAlive(webChild.pid)) {
      if (!stopping) {
        console.error(`MEDIA! ${SLOT} child exited — restarting slot`);
        await stopChildren();
        void runGeneration();
      }
      return;
    }
    const status = await httpStatus(
      `http://127.0.0.1:${API_PORT}/api/health`,
      SLOT_HEALTH_TIMEOUT_MS,
    );
    if (stopping) return;
    const health = nextSlotHealthState(apiFailures, status);
    apiFailures = health.failures;
    if (health.restart) {
      console.error(`MEDIA! ${SLOT} API stopped responding — restarting slot`);
      await stopChildren();
      void runGeneration();
      return;
    }
    scheduleHealthCheck();
  };
  scheduleHealthCheck();
}

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  if (restartTimer) clearTimeout(restartTimer);
  writeStatus({ state: "stopping", ready: false });
  console.log(`MEDIA! ${SLOT} slot stopping (${signal})`);
  await stopChildren();
  try {
    fs.closeSync(logFd);
  } catch {
    // ignore
  }
  fs.rmSync(STATUS_FILE, { force: true });
  releaseSlotLock();
  process.exit(0);
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGHUP", () => {
  // Reloading the runtime state is handled by the app; keep the slot alive.
});
process.on("exit", releaseSlotLock);

void runGeneration();
