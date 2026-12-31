#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  SLOT_NAMES,
  atomicWriteJson,
  ensureDir,
  findSlotSupervisorPids,
  getConfiguredPaths,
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
  reloadGateway,
  resolveConfigDir,
  resolveReleasePorts,
  resolveUpdateTarget,
  runtimePaths,
  sleep,
  slotLockPath,
  slotStatusPath,
  startSlotSupervisor,
  listLiveOwnerMarkers,
  waitFor,
  writeActiveState,
} from "./lib/release-runtime.mjs";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(process.env.MEDIA_INSTALL_DIR || path.join(path.dirname(__filename), ".."));
const PATHS = runtimePaths(ROOT);
const CONFIG_PATH = path.join(ROOT, "config.yaml");
const UPGRADE_LOCK = PATHS.upgradeLock;

const COMMAND = process.argv[2] || "update";
const RAW_ARGS = process.argv.slice(3);
const FLAGS = parseFlags(RAW_ARGS);

let ownsUpdateLock = false;
let ownsUpgradeLock = false;
let progressStartedAt = null;
let activeReleaseTag = null;
let DROP_PRIVILEGES = null;
const SERVICE_IDENTITY = getServiceIdentity();
DROP_PRIVILEGES = process.getuid?.() === 0 ? SERVICE_IDENTITY : null;
const RUNTIME_HOME = DROP_PRIVILEGES?.home || process.env.HOME || "";
const CONFIG_DIR = resolveConfigDir(RUNTIME_HOME);
const UPDATE_LOCK = path.join(CONFIG_DIR, "updating.lock");
const PROGRESS_FILE = path.join(CONFIG_DIR, "update-progress.json");

function resolveSystemdService() {
  const preferred = "/etc/systemd/system/media.service";
  if (fs.existsSync(preferred)) return preferred;
  try {
    for (const name of fs.readdirSync("/etc/systemd/system").filter((entry) => entry.endsWith(".service"))) {
      const candidate = path.join("/etc/systemd/system", name);
      try {
        const contents = fs.readFileSync(candidate, "utf8");
        if (contents.includes("MEDIA! Media Server") || contents.includes("scripts/start-prod.sh")) {
          return candidate;
        }
      } catch {
        // Ignore unreadable service units and keep scanning.
      }
    }
  } catch {
    // Not running on a systemd host.
  }
  return null;
}

function getServiceIdentity() {
  if (process.getuid?.() !== 0) return null;
  let name = process.env.MEDIA_USER?.trim() || "";
  const service = resolveSystemdService();
  if (!name && service) {
    try {
      const unit = fs.readFileSync(service, "utf8");
      name = unit.match(/^User=(.+)$/m)?.[1]?.trim() || "";
    } catch {
      // ignore
    }
  }
  if (!name || name === "root") return null;
  const uid = Number.parseInt(runCommandCapture("id", ["-u", name]).stdout || "", 10);
  const gid = Number.parseInt(runCommandCapture("id", ["-g", name]).stdout || "", 10);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) return null;
  let home = process.env.HOME || "";
  try {
    const line = fs
      .readFileSync("/etc/passwd", "utf8")
      .split("\n")
      .find((entry) => entry.startsWith(`${name}:`));
    if (line) home = line.split(":")[5] || home;
  } catch {
    // ignore
  }
  return { name, uid, gid, home };
}

function withServiceEnv(env) {
  if (!DROP_PRIVILEGES) return env;
  return {
    ...env,
    HOME: DROP_PRIVILEGES.home || env.HOME,
    USER: DROP_PRIVILEGES.name,
    LOGNAME: DROP_PRIVILEGES.name,
  };
}

function chownPath(target) {
  if (!DROP_PRIVILEGES) return;
  try {
    fs.chownSync(target, DROP_PRIVILEGES.uid, DROP_PRIVILEGES.gid);
  } catch {
    // best effort
  }
}

function chownTree(target) {
  if (!DROP_PRIVILEGES || !fs.existsSync(target)) return;
  const result = runCommandCapture("chown", [
    "-R",
    `${DROP_PRIVILEGES.uid}:${DROP_PRIVILEGES.gid}`,
    target,
  ]);
  if (result.status !== 0) warn(`Could not chown ${target} to ${DROP_PRIVILEGES.name}`);
}

function prepareOwnedRuntimeDirs() {
  if (!DROP_PRIVILEGES) return;
  for (const dir of [
    CONFIG_DIR,
    PATHS.deployDir,
    PATHS.slotsDir,
    PATHS.backupsDir,
    PATHS.preflightDir,
    PATHS.releasesDir,
    path.join(ROOT, "data"),
  ]) {
    ensureDir(dir);
    chownPath(dir);
  }
  chownTree(PATHS.deployDir);
}

function parseFlags(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = args[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function log(message) {
  console.log(message);
}

function warn(message) {
  console.warn(message);
}

function readLockMeta() {
  try {
    const [startedMs, releaseTag, processId] = fs
      .readFileSync(UPDATE_LOCK, "utf8")
      .trim()
      .split("\n");
    return {
      startedMs: /^\d+$/.test(startedMs || "") ? Number(startedMs) : null,
      releaseTag: releaseTag?.trim() || null,
      processId: /^\d+$/.test(processId || "") ? Number(processId) : null,
    };
  } catch {
    return { startedMs: null, releaseTag: null, processId: null };
  }
}

function ensureUpdateLock(releaseTag) {
  ensureDir(CONFIG_DIR);
  const existing = readLockMeta();
  if (fs.existsSync(UPDATE_LOCK)) {
    if (
      existing.processId &&
      existing.processId !== process.pid &&
      isProcessMatching(existing.processId, /release-manager\.mjs|scripts\/update\.sh/)
    ) {
      throw new Error(`An update is already in progress (pid ${existing.processId})`);
    }
    if (existing.processId === process.pid) {
      ownsUpdateLock = true;
      progressStartedAt = existing.startedMs
        ? new Date(existing.startedMs).toISOString()
        : new Date().toISOString();
      return;
    }
  }
  const startedMs = existing.startedMs ?? Date.now();
  fs.writeFileSync(
    UPDATE_LOCK,
    `${startedMs}\n${releaseTag || existing.releaseTag || ""}\n${process.pid}\n`,
  );
  chownPath(UPDATE_LOCK);
  ownsUpdateLock = true;
  progressStartedAt = new Date(startedMs).toISOString();
}

function cleanupUpdateLock() {
  if (!ownsUpdateLock) return;
  const meta = readLockMeta();
  if (meta.processId === process.pid || meta.processId == null) {
    fs.rmSync(UPDATE_LOCK, { force: true });
  }
  ownsUpdateLock = false;
}

function progress(phase, message, releaseTag = null, error = null) {
  if (releaseTag) activeReleaseTag = releaseTag;
  ensureDir(CONFIG_DIR);
  atomicWriteJson(PROGRESS_FILE, {
    phase,
    message,
    releaseTag: activeReleaseTag,
    error,
    startedAt: progressStartedAt,
    updatedAt: new Date().toISOString(),
  });
  chownPath(PROGRESS_FILE);
  console.log(`MEDIA_UPDATE_PROGRESS phase=${phase}`);
}

function stripTerminalCodes(value) {
  return value.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function readFileWindow(filePath, offset = 0, maxBytes = 256 * 1024) {
  try {
    const stats = fs.statSync(filePath);
    if (stats.size <= offset) return "";
    const start = Math.max(offset, stats.size - maxBytes);
    const length = stats.size - start;
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(filePath, "r");
    try {
      fs.readSync(fd, buffer, 0, length, start);
    } finally {
      fs.closeSync(fd);
    }
    return buffer.toString("utf8");
  } catch {
    return "";
  }
}

function currentUpdateLogText() {
  const logPath = path.join(CONFIG_DIR, "update.log");
  const raw = readFileWindow(logPath, 0, 512 * 1024);
  const sessionStart = raw.lastIndexOf("--- Update started ");
  return sessionStart >= 0 ? raw.slice(sessionStart) : raw;
}

function failureReasonFromText(raw, fallback = "") {
  const lines = stripTerminalCodes(raw)
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .filter((line) => !/^MEDIA_UPDATE_PROGRESS phase=/.test(line.trim()))
    .filter((line) => !/^--- Update started /.test(line.trim()));
  if (lines.length === 0) return fallback;

  const errorLine = /^(?:[A-Za-z][A-Za-z0-9]*Error)(?: \[[A-Z0-9_]+\])?:|^ERR_[A-Z0-9_]+|^Error:|Cannot find module|ERR_PNPM|error TS\d+|\bELIFECYCLE\b|\bAPI exited \(|\bfailed with exit code\b/i;
  let anchor = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (errorLine.test(lines[index].trim())) {
      anchor = index;
      break;
    }
  }
  if (anchor < 0) {
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      if (/\b(error|failed|exited|unhealthy|readiness|timed out)\b/i.test(lines[index])) {
        anchor = index;
        break;
      }
    }
  }
  if (anchor < 0) return lines.slice(-12).join("\n") || fallback;

  const picked = lines.slice(Math.max(0, anchor - 4), Math.min(lines.length, anchor + 18));
  for (const line of lines.slice(-5)) {
    if (
      /\b(API exited|slot failed readiness|command failed|ELIFECYCLE|ERR_|failed with exit code)\b/i.test(line) &&
      !picked.includes(line)
    ) {
      picked.push(line);
    }
  }
  const text = picked.join("\n");
  return text.length > 4000 ? text.slice(0, 4000).trimEnd() : text;
}

function acquireUpgradeLock(command) {
  ensureDir(PATHS.deployDir);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.mkdirSync(UPGRADE_LOCK);
      fs.writeFileSync(
        path.join(UPGRADE_LOCK, "pid"),
        `${process.pid}\n${command}\n${new Date().toISOString()}\n`,
      );
      ownsUpgradeLock = true;
      return;
    } catch {
      try {
        const [pid] = fs
          .readFileSync(path.join(UPGRADE_LOCK, "pid"), "utf8")
          .trim()
          .split("\n");
        const existing = Number(pid);
        if (
          Number.isInteger(existing) &&
          existing !== process.pid &&
          isProcessMatching(existing, /release-manager\.mjs/)
        ) {
          throw new Error(`An upgrade is already in progress (pid ${existing})`);
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("An upgrade")) throw err;
      }
      fs.rmSync(UPGRADE_LOCK, { recursive: true, force: true });
    }
  }
  throw new Error("Could not acquire upgrade lock");
}

function releaseUpgradeLock() {
  if (!ownsUpgradeLock) return;
  try {
    const [pid] = fs
      .readFileSync(path.join(UPGRADE_LOCK, "pid"), "utf8")
      .trim()
      .split("\n");
    if (Number(pid) === process.pid) fs.rmSync(UPGRADE_LOCK, { recursive: true, force: true });
  } catch {
    // ignore
  }
  ownsUpgradeLock = false;
}

function readPackageVersion(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version || "";
  } catch {
    return "";
  }
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || ROOT,
      env: withServiceEnv(options.env || process.env),
      stdio: options.stdio || "inherit",
      ...(DROP_PRIVILEGES && options.dropPrivileges !== false
        ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid }
        : {}),
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} failed (${signal || code})`));
    });
  });
}

function runCommandCapture(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || ROOT,
    env: withServiceEnv(options.env || process.env),
    encoding: "utf8",
    ...(DROP_PRIVILEGES && options.dropPrivileges === true
      ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid }
      : {}),
  });
}

function copyTree(source, dest, options = {}) {
  const skipAnywhere = new Set([
    ".git",
    ".pnpm-store",
    "node_modules",
    ".next",
    "out",
    ".turbo",
    "coverage",
  ]);
  const skipRoot = new Set([
    "data",
    "releases",
    "downloads",
    ".secrets",
    ".deploy",
    "media",
  ]);
  const skipFiles = new Set([
    "config.yaml",
    "config.yml",
    ".DS_Store",
  ]);
  const shouldSkipFile = (name) => skipFiles.has(name) || name.endsWith(".log");

  const copyDir = (from, to) => {
    ensureDir(to);
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (options.skipRoot && from === source && skipRoot.has(entry.name)) continue;
      if (entry.isDirectory()) {
        if (skipAnywhere.has(entry.name)) continue;
        copyDir(path.join(from, entry.name), path.join(to, entry.name));
        continue;
      }
      if (shouldSkipFile(entry.name)) continue;
      const target = path.join(to, entry.name);
      ensureDir(path.dirname(target));
      if (entry.isSymbolicLink()) {
        const link = fs.readlinkSync(path.join(from, entry.name));
        fs.rmSync(target, { force: true });
        fs.symlinkSync(link, target);
      } else {
        fs.copyFileSync(path.join(from, entry.name), target);
        try {
          fs.chmodSync(target, fs.statSync(path.join(from, entry.name)).mode);
        } catch {
          // best effort
        }
      }
    }
  };

  copyDir(source, dest);
}

async function fetchReleaseSource(appDir, { ref, repo }) {
  ensureDir(appDir);
  chownPath(path.dirname(appDir));
  chownPath(appDir);
  await runCommand("git", ["init", "-q"], { cwd: appDir });
  await runCommand("git", ["remote", "add", "origin", repo], { cwd: appDir });
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  const candidates = [ref, `refs/tags/${ref}`, `refs/heads/${ref}`];
  let fetched = false;
  let lastError = null;
  for (const candidate of [...new Set(candidates)]) {
    try {
      await runCommand("git", ["fetch", "--depth", "1", "origin", candidate], {
        cwd: appDir,
        env,
      });
      fetched = true;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!fetched) throw lastError || new Error(`Could not fetch ${ref}`);
  await runCommand("git", ["checkout", "-q", "--detach", "FETCH_HEAD"], { cwd: appDir, env });
  const sha = runCommandCapture("git", ["rev-parse", "--short=12", "HEAD"], {
    cwd: appDir,
    dropPrivileges: true,
  });
  return {
    commit: sha.status === 0 ? sha.stdout.trim() : "",
    ref,
  };
}

function linkSharedPath(appDir, linkPath, targetPath) {
  if (!fs.existsSync(targetPath)) return;
  if (fs.existsSync(linkPath) || fs.lstatSync(linkPath, { throwIfNoEntry: false })) {
    return;
  }
  ensureDir(path.dirname(linkPath));
  fs.symlinkSync(path.relative(path.dirname(linkPath), targetPath), linkPath);
}

function setupSharedPaths(appDir) {
  for (const name of ["config.yaml", "config.yml"]) {
    const source = path.join(ROOT, name);
    if (fs.existsSync(source)) linkSharedPath(appDir, path.join(appDir, name), source);
  }
  const fields = readConfigFields(CONFIG_PATH);
  const sharedPaths = [fields.dataDir || "./data", fields.transcodeCacheDir, fields.downloadsDir]
    .filter(Boolean)
    .filter((value) => !path.isAbsolute(value))
    .map((value) => value.replace(/^\.\//, "") || "data")
    .sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);
  const linked = new Set();
  for (const relative of sharedPaths) {
    if ([...linked].some((prefix) => relative === prefix || relative.startsWith(`${prefix}${path.sep}`))) {
      continue;
    }
    const target = path.resolve(ROOT, relative);
    const link = path.resolve(appDir, relative);
    if (target === ROOT || target.startsWith(`${ROOT}${path.sep}`)) {
      linkSharedPath(appDir, link, target);
      linked.add(relative);
    }
  }
  const dataTarget = path.join(ROOT, "data");
  ensureDir(dataTarget);
  linkSharedPath(appDir, path.join(appDir, "data"), dataTarget);
  const downloadsTarget = path.join(ROOT, "downloads");
  if (fs.existsSync(downloadsTarget)) {
    linkSharedPath(appDir, path.join(appDir, "downloads"), downloadsTarget);
  }
}

function releaseIdFor(version, commit = "") {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 17);
  const safeVersion = String(version || "dev").replace(/[^A-Za-z0-9._-]+/g, "-");
  const sha = commit ? `-${commit.slice(0, 8)}` : "";
  return `${safeVersion.startsWith("v") ? safeVersion : `v${safeVersion}`}${sha}-${stamp}`;
}

async function buildRelease(appDir, publicPrefix) {
  const pnpm = process.env.PNPM_BIN || "pnpm";
  const env = {
    ...process.env,
    CI: "1",
    TURBO_FORCE: "1",
    PATH: `${path.join(process.env.HOME || "", "node", "bin")}:${process.env.PATH || ""}`,
  };
  if (publicPrefix) env.MEDIA_PUBLIC_PREFIX = publicPrefix;
  else delete env.MEDIA_PUBLIC_PREFIX;
  delete env.MEDIA_INTERNAL_API_URL;
  delete env.MEDIA_INTERNAL_API_PORT;
  delete env.MEDIA_PRERENDER_API_PORT;
  delete env.MEDIA_PRERENDER_BUILD;
  delete env.MEDIA_ACTIVE_STATE_FILE;
  delete env.MEDIA_SLOT;
  delete env.MEDIA_RELEASE_DIR;
  delete env.MEDIA_WEB_INTERNAL_URL;
  delete env.MEDIA_PORT;

  try {
    await runCommand(pnpm, ["install", "--frozen-lockfile"], { cwd: appDir, env });
  } catch {
    await runCommand(pnpm, ["install"], { cwd: appDir, env });
  }
  await runCommand(pnpm, ["--filter", "@media-app/shared", "build"], { cwd: appDir, env });
  await runCommand(pnpm, ["--filter", "@media-app/server", "build"], { cwd: appDir, env });
  await runCommand(process.execPath, ["scripts/with-api-for-build.mjs"], {
    cwd: path.join(appDir, "packages", "web"),
    env,
  });
}

function loadSqlite(appDir) {
  const require = createRequire(path.join(appDir, "packages", "server", "package.json"));
  return require("better-sqlite3");
}

async function backupDatabase(appDir, dbPath, destination) {
  if (!fs.existsSync(dbPath)) return null;
  ensureDir(path.dirname(destination));
  const Database = loadSqlite(appDir);
  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
  } catch {
    db = new Database(dbPath, { fileMustExist: true });
  }
  try {
    await db.backup(destination);
  } finally {
    db.close();
  }
  chownPath(destination);
  return destination;
}

function pruneBackups() {
  ensureDir(PATHS.backupsDir);
  const files = fs
    .readdirSync(PATHS.backupsDir)
    .filter((name) => name.endsWith(".db"))
    .map((name) => ({ name, path: path.join(PATHS.backupsDir, name) }))
    .sort((a, b) => fs.statSync(b.path).mtimeMs - fs.statSync(a.path).mtimeMs);
  for (const file of files.slice(5)) {
    fs.rmSync(file.path, { force: true });
  }
}

function isSqliteDatabase(filePath) {
  try {
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(16);
    const bytes = fs.readSync(fd, header, 0, header.length, 0);
    fs.closeSync(fd);
    return bytes === 16 && header.toString("utf8") === "SQLite format 3\0";
  } catch {
    return false;
  }
}

function findExistingDatabase(dataDir) {
  const preferred = path.join(dataDir, "media.db");
  if (fs.existsSync(preferred)) return preferred;
  try {
    const candidates = fs.readdirSync(dataDir)
      .filter((name) => name.endsWith(".db") && !name.endsWith(".bak"))
      .map((name) => path.join(dataDir, name))
      .filter((file) => fs.statSync(file).isFile() && isSqliteDatabase(file));
    if (candidates.length === 1) return candidates[0];
  } catch {
    // No readable data directory yet.
  }
  return preferred;
}

async function preflightAndBackupDatabase(appDir, releaseId) {
  const { dataDir } = getConfiguredPaths(ROOT);
  const dbPath = findExistingDatabase(dataDir);
  if (!fs.existsSync(dbPath)) return null;

  ensureDir(PATHS.preflightDir);
  const snapshot = path.join(PATHS.preflightDir, `preflight-${releaseId}.db`);
  fs.rmSync(snapshot, { force: true });
  await backupDatabase(appDir, dbPath, snapshot);
  const result = runCommandCapture(process.execPath, ["packages/server/dist/db/migrate.js"], {
    cwd: appDir,
    env: { ...process.env, MEDIA_DB_PATH: snapshot },
    dropPrivileges: true,
  });
  fs.rmSync(snapshot, { force: true });
  fs.rmSync(`${snapshot}-wal`, { force: true });
  fs.rmSync(`${snapshot}-shm`, { force: true });
  if (result.status !== 0) {
    throw new Error(
      `Database migration preflight failed: ${(result.stderr || result.stdout || "").trim().slice(-800)}`,
    );
  }

  const backup = path.join(PATHS.backupsDir, `media-${releaseId}-${Date.now()}.db`);
  await backupDatabase(appDir, dbPath, backup);
  pruneBackups();
  log(`Database backup: ${backup}`);
  return backup;
}

async function createReleaseByFetching({ ref, repo, publicPrefix }) {
  const tempId = `staging-${Date.now()}-${process.pid}`;
  const tempRoot = path.join(PATHS.releasesDir, tempId);
  const tempApp = path.join(tempRoot, "app");
  ensureDir(tempRoot);
  let fetchResult;
  let finalRoot = null;
  try {
    fetchResult = await fetchReleaseSource(tempApp, { ref, repo });
    const version = readPackageVersion(tempApp);
    const id = releaseIdFor(version || "dev", fetchResult.commit);
    finalRoot = path.join(PATHS.releasesDir, id);
    if (fs.existsSync(finalRoot)) fs.rmSync(finalRoot, { recursive: true, force: true });
    fs.renameSync(tempRoot, finalRoot);
    const appDir = path.join(finalRoot, "app");
    chownTree(finalRoot);
    setupSharedPaths(appDir);
    await buildRelease(appDir, publicPrefix);
    await preflightAndBackupDatabase(appDir, id);
    atomicWriteJson(path.join(finalRoot, "release.json"), {
      id,
      version,
      source: repo,
      ref,
      commit: fetchResult.commit,
      publicPrefix,
      createdAt: new Date().toISOString(),
    });
    return { id, releaseRoot: finalRoot, releaseDir: appDir, version, publicPrefix };
  } catch (err) {
    if (finalRoot) fs.rmSync(finalRoot, { recursive: true, force: true });
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw err;
  }
}

async function createReleaseFromLocal({ sourceDir, publicPrefix, label }) {
  const tempId = `staging-${Date.now()}-${process.pid}`;
  const tempRoot = path.join(PATHS.releasesDir, tempId);
  const tempApp = path.join(tempRoot, "app");
  ensureDir(tempRoot);
  let finalRoot = tempRoot;
  try {
    copyTree(sourceDir, tempApp, { skipRoot: true });
    const version = readPackageVersion(tempApp);
    const id = releaseIdFor(version || "dev", "");
    finalRoot = path.join(PATHS.releasesDir, id);
    if (fs.existsSync(finalRoot)) fs.rmSync(finalRoot, { recursive: true, force: true });
    fs.renameSync(tempRoot, finalRoot);
    const appDir = path.join(finalRoot, "app");
    chownTree(finalRoot);
    setupSharedPaths(appDir);
    await buildRelease(appDir, publicPrefix);
    await preflightAndBackupDatabase(appDir, id);
    atomicWriteJson(path.join(finalRoot, "release.json"), {
      id,
      version,
      source: sourceDir,
      ref: label || null,
      commit: null,
      publicPrefix,
      createdAt: new Date().toISOString(),
    });
    return { id, releaseRoot: finalRoot, releaseDir: appDir, version, publicPrefix };
  } catch (err) {
    fs.rmSync(finalRoot, { recursive: true, force: true });
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw err;
  }
}

function slotPorts(_rootState, slot, publicPort) {
  return resolveReleasePorts(publicPort)[slot];
}

function makeLegacyState(publicPort, publicPrefix) {
  const existing = readActiveState(ROOT);
  if (existing?.activeSlot && existing.slots?.[existing.activeSlot]) return existing;
  return {
    generation: 0,
    activeSlot: "blue",
    publicPort,
    publicPrefix,
    slots: {
      blue: {
        releaseId: `legacy-${readPackageVersion(ROOT) || "current"}`,
        releaseDir: ROOT,
        apiPort: publicPort + 1,
        webPort: publicPort + 2,
        publicPrefix,
      },
    },
    previous: null,
    updatedAt: new Date().toISOString(),
  };
}

async function waitForCandidate(
  releaseDir,
  apiPort,
  webPort,
  publicPrefix,
  slot,
  expectedReleaseId = null,
  timeoutMs = 120_000,
) {
  const apiUrl = `http://127.0.0.1:${apiPort}/api/health`;
  const webUrl = `http://127.0.0.1:${webPort}${publicPrefix || ""}/`;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const health = await fetchHealth(apiUrl, 2_000);
    const web = await httpStatus(webUrl);
    const status = getLiveSlotStatus(ROOT, slot);
    const releaseMatches =
      !expectedReleaseId ||
      !health?.releaseId ||
      health.releaseId === expectedReleaseId;
    if (health && releaseMatches && web > 0 && web < 500 && status?.ready) return true;
    if (status?.state === "retrying") return false;
    await sleep(300);
  }
  return false;
}

async function stopSlot(slot, timeoutMs = 20_000) {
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
    .map((pid) => Number(pid))
    .filter(
      (pid) =>
        Number.isInteger(pid) &&
        pid > 0 &&
        isProcessMatching(pid, /packages\/server\/dist\/index\.js|standalone\/packages\/web\/server\.js/),
    );
  if (supervisorPids.size > 0) {
    for (const supervisorPid of supervisorPids) {
      try {
        process.kill(supervisorPid, "SIGTERM");
      } catch {
        // ignore
      }
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && [...supervisorPids].some((pid) => pidAlive(pid))) {
      await sleep(200);
    }
    for (const supervisorPid of supervisorPids) {
      if (!pidAlive(supervisorPid)) continue;
      try {
        process.kill(supervisorPid, "SIGKILL");
      } catch {
        // ignore
      }
    }
  }
  for (const pid of childPids) {
    if (!pidAlive(pid)) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // ignore
    }
  }
  await sleep(300);
  for (const pid of childPids) {
    if (!pidAlive(pid)) continue;
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // ignore
    }
  }
  fs.rmSync(slotStatusPath(ROOT, slot), { force: true });
  fs.rmSync(slotLockPath(ROOT, slot), { recursive: true, force: true });
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

async function hasStableRuntime() {
  const state = readActiveState(ROOT);
  if (!state?.activeSlot) return false;
  const gateway = await getGatewayStatus(ROOT);
  return Boolean(gateway?.ok);
}

async function reloadAndVerifyGateway(expectedState) {
  let gateway = await getGatewayStatus(ROOT);
  try {
    await reloadGateway(ROOT);
    gateway = await getGatewayStatus(ROOT);
  } catch {
    await sleep(800);
    gateway = await getGatewayStatus(ROOT);
  }
  if (
    !gateway?.ok ||
    gateway.activeSlot !== expectedState.activeSlot ||
    (Number(expectedState.generation) > 0 &&
      Number(gateway.generation) !== Number(expectedState.generation))
  ) {
    throw new Error("Gateway did not switch to the candidate release");
  }
  return gateway;
}

async function fetchHealth(url, timeoutMs = 3_000) {
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    return body && body.ok === true ? body : null;
  } catch {
    return null;
  }
}

async function waitForPublicHealth(
  publicPort,
  publicPrefix,
  timeoutMs = 90_000,
  expectedReleaseId = null,
) {
  const apiUrl = `http://127.0.0.1:${publicPort}/api/health`;
  const webUrl = `http://127.0.0.1:${publicPort}${publicPrefix || ""}/`;
  return waitFor(async () => {
    const health = await fetchHealth(apiUrl, 3_000);
    if (!health) return false;
    if (
      expectedReleaseId &&
      health.releaseId &&
      health.releaseId !== expectedReleaseId
    ) {
      return false;
    }
    const web = await httpStatus(webUrl);
    return web > 0 && web < 500;
  }, timeoutMs, 300);
}

function copyDirectoryAtomic(sourceDir, targetDir) {
  ensureDir(targetDir);
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const source = path.join(sourceDir, entry.name);
    const target = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryAtomic(source, target);
    } else if (entry.isFile()) {
      copyFileAtomic(source, target);
    }
  }
}

function snapshotLegacyControl() {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 17);
  const backupDir = path.join(PATHS.deployDir, "legacy-scripts", stamp);
  copyDirectoryAtomic(path.join(ROOT, "scripts"), backupDir);
  return backupDir;
}

function restoreLegacyControl(backupDir) {
  if (!backupDir || !fs.existsSync(backupDir)) {
    throw new Error("Legacy control-script backup is missing");
  }
  copyDirectoryAtomic(backupDir, path.join(ROOT, "scripts"));
}

function syncControlScriptsFromRelease(releaseDir) {
  const source = path.join(releaseDir, "scripts");
  copyDirectoryAtomic(source, path.join(ROOT, "scripts"));
  for (const relative of [
    "runtime-supervisor.mjs",
    "slot-supervisor.mjs",
    "public-gateway.mjs",
    "release-manager.mjs",
    "lib/release-runtime.mjs",
  ]) {
    const file = path.join(ROOT, "scripts", relative);
    if (!fs.existsSync(file)) throw new Error(`Missing control script: ${relative}`);
    const check = runCommandCapture(process.execPath, ["--check", file]);
    if (check.status !== 0) {
      throw new Error(`Invalid control script ${relative}: ${(check.stderr || "").trim().slice(-400)}`);
    }
  }
}

async function killPid(pid, pattern, timeoutMs = 5_000) {
  if (!isProcessMatching(pid, pattern)) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && pidAlive(pid)) await sleep(100);
  if (pidAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
}

function runtimeSupervisorPid() {
  try {
    const pid = Number(
      fs.readFileSync(path.join(PATHS.deployDir, "runtime.lock", "pid"), "utf8").trim(),
    );
    return isProcessMatching(pid, /runtime-supervisor\.mjs/) ? pid : 0;
  } catch {
    return 0;
  }
}

async function stopNewRuntimeProcesses(preserveGateway = false, stopSystemd = true) {
  if (stopSystemd && usesSystemd()) runSystemctl("stop");
  const runtimeLockPid = Number(
    (() => {
      try {
        return fs.readFileSync(path.join(PATHS.deployDir, "runtime.lock", "pid"), "utf8");
      } catch {
        return "0";
      }
    })(),
  );
  await killPid(runtimeLockPid, /runtime-supervisor\.mjs/);
  const servicePid = Number(
    (() => {
      try {
        return fs.readFileSync(path.join(CONFIG_DIR, "media.pid"), "utf8");
      } catch {
        return "0";
      }
    })(),
  );
  await killPid(servicePid, /scripts\/start-prod\.sh|runtime-supervisor\.mjs/);
  if (!preserveGateway) {
    const gateway = readJsonFile(PATHS.gatewayInfo);
    if (gateway?.pid) await killPid(Number(gateway.pid), /public-gateway\.mjs/);
    fs.rmSync(PATHS.gatewaySocket, { force: true });
    fs.rmSync(PATHS.gatewayInfo, { force: true });
  }
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

async function startLegacyFallback(publicPort, publicPrefix, backupDir, restoreState = null) {
  writeActiveState(ROOT, restoreState || makeLegacyState(publicPort, publicPrefix));
  await stopNewRuntimeProcesses();
  restoreLegacyControl(backupDir);
  ensureDir(CONFIG_DIR);
  const logFile = path.join(CONFIG_DIR, "media.log");
  const logFd = fs.openSync(logFile, "a");
  const child = spawn("/bin/bash", [path.join(ROOT, "scripts", "start-prod.sh")], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: withServiceEnv({ ...process.env, MEDIA_INSTALL_DIR: ROOT }),
    ...(DROP_PRIVILEGES ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid } : {}),
  });
  child.unref();
  fs.closeSync(logFd);
  chownPath(logFile);
  fs.writeFileSync(path.join(CONFIG_DIR, "media.pid"), `${child.pid}\n`);
  return waitForPublicHealth(
    publicPort,
    publicPrefix,
    Number(process.env.MEDIA_LEGACY_RESTORE_TIMEOUT_SECONDS || 20) * 1000,
  );
}

async function startDirectGatewayFallback(
  publicPort,
  publicPrefix,
  expectedReleaseId,
  gatewayScript = path.join(ROOT, "scripts", "public-gateway.mjs"),
) {
  ensureDir(CONFIG_DIR);
  const logFile = path.join(CONFIG_DIR, "media.log");
  const logFd = fs.openSync(logFile, "a");
  const child = spawn(process.execPath, [gatewayScript], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: withServiceEnv({
      ...process.env,
      MEDIA_INSTALL_DIR: ROOT,
      MEDIA_HOST: process.env.MEDIA_HOST || readConfigFields(CONFIG_PATH).host,
      MEDIA_GATEWAY_PORT: String(publicPort),
      MEDIA_ACTIVE_STATE_FILE: PATHS.stateFile,
      MEDIA_GATEWAY_CONTROL_SOCKET: PATHS.gatewaySocket,
      MEDIA_GATEWAY_INFO_FILE: PATHS.gatewayInfo,
    }),
    ...(DROP_PRIVILEGES ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid } : {}),
  });
  child.unref();
  fs.closeSync(logFd);
  chownPath(logFile);
  const healthy = await waitForPublicHealth(
    publicPort,
    publicPrefix,
    Number(process.env.MEDIA_GATEWAY_FALLBACK_TIMEOUT_SECONDS || 20) * 1000,
    expectedReleaseId,
  );
  if (!healthy && child.pid) {
    await killPid(child.pid, /public-gateway\.mjs/, 2_000);
  }
  return healthy;
}

async function launchEmergencyGateway(release, state) {
  const staleRuntimePid = Number(
    (() => {
      try {
        return fs.readFileSync(path.join(PATHS.deployDir, "runtime.lock", "pid"), "utf8");
      } catch {
        return "0";
      }
    })(),
  );
  await killPid(staleRuntimePid, /runtime-supervisor\.mjs/);
  const staleGateway = readJsonFile(PATHS.gatewayInfo);
  if (staleGateway?.pid) await killPid(Number(staleGateway.pid), /public-gateway\.mjs/);
  fs.rmSync(PATHS.gatewaySocket, { force: true });
  fs.rmSync(PATHS.gatewayInfo, { force: true });
  ensureDir(CONFIG_DIR);
  const logFile = path.join(CONFIG_DIR, "media.log");
  const logFd = fs.openSync(logFile, "a");
  const child = spawn(
    process.execPath,
    [path.join(release.releaseDir, "scripts", "public-gateway.mjs")],
    {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: withServiceEnv({
        ...process.env,
        MEDIA_INSTALL_DIR: ROOT,
        MEDIA_HOST: process.env.MEDIA_HOST || readConfigFields(CONFIG_PATH).host,
        MEDIA_GATEWAY_PORT: String(state.publicPort),
        MEDIA_ACTIVE_STATE_FILE: PATHS.stateFile,
        MEDIA_GATEWAY_CONTROL_SOCKET: PATHS.gatewaySocket,
        MEDIA_GATEWAY_INFO_FILE: PATHS.gatewayInfo,
      }),
      ...(DROP_PRIVILEGES ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid } : {}),
    },
  );
  child.unref();
  fs.closeSync(logFd);
  chownPath(logFile);
  const ready = await waitFor(
    async () => {
      const status = await getGatewayStatus(ROOT);
      return Boolean(status?.ok && status.activeSlot === state.activeSlot);
    },
    5_000,
    150,
  ).catch(() => false);
  if (!ready) {
    if (child.pid) await killPid(child.pid, /public-gateway\.mjs/, 1_500);
    return 0;
  }
  return child.pid;
}

function listenerPids(port) {
  const pids = new Set();
  for (const lsof of ["/usr/sbin/lsof", "lsof"]) {
    const result = runCommandCapture(lsof, ["-tiTCP:" + port, "-sTCP:LISTEN"]);
    if (result.status === 0) {
      for (const line of result.stdout.split(/\s+/)) {
        const pid = Number(line);
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
      if (pids.size > 0) return [...pids];
    }
  }

  for (const ss of ["/usr/bin/ss", "ss"]) {
    const result = runCommandCapture(ss, ["-ltnp"]);
    if (result.status !== 0) continue;
    for (const line of result.stdout.split("\n")) {
      if (!new RegExp(`[:.]${port}\\s`).test(line)) continue;
      for (const match of line.matchAll(/pid=(\d+)/g)) {
        const pid = Number(match[1]);
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
    }
    if (pids.size > 0) return [...pids];
  }

  if (process.platform === "linux") {
    for (const pid of listenerPidsFromProc(port)) pids.add(pid);
  }
  return [...pids];
}

function listenerPidsFromProc(port) {
  const inodes = new Set();
  const hexPort = port.toString(16).toUpperCase().padStart(4, "0");
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let content = "";
    try {
      content = fs.readFileSync(table, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10 || fields[3] !== "0A") continue;
      const localPort = fields[1]?.split(":").at(-1)?.toUpperCase();
      if (localPort === hexPort && /^\d+$/.test(fields[9])) inodes.add(fields[9]);
    }
  }
  if (inodes.size === 0) return [];

  const pids = [];
  let entries = [];
  try {
    entries = fs.readdirSync("/proc");
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const fdDir = `/proc/${entry}/fd`;
    let fds = [];
    try {
      fds = fs.readdirSync(fdDir);
    } catch {
      continue;
    }
    for (const fd of fds) {
      try {
        const target = fs.readlinkSync(path.join(fdDir, fd));
        const match = target.match(/^socket:\[(\d+)\]$/);
        if (match && inodes.has(match[1])) {
          pids.push(Number(entry));
          break;
        }
      } catch {
        // fd closed while scanning
      }
    }
  }
  return pids;
}

function usesSystemd() {
  return Boolean(resolveSystemdService());
}

function runSystemctl(action) {
  const service = resolveSystemdService();
  if (!service) return false;
  const unit = path.basename(service);
  const direct = runCommandCapture("systemctl", [action, unit]);
  if (direct.status === 0) return true;
  if (process.getuid?.() !== 0) {
    const sudo = runCommandCapture("sudo", ["-n", "systemctl", action, unit]);
    if (sudo.status === 0) return true;
  }
  return false;
}

async function stopLegacyStack(publicPort) {
  if (usesSystemd() && runSystemctl("stop")) {
    // systemd waited for the old unit to stop.
    return;
  }

  // Capture the legacy process set before the replacement gateway can bind.
  // Re-scanning listeners after cutover would otherwise kill our new gateway.
  const pidCandidates = new Set();
  for (const file of [
    path.join(CONFIG_DIR, "media.pid"),
    path.join(process.env.HOME || "", ".config", "media-app", "media.pid"),
    path.join(ROOT, "data", ".start-prod.lock", "pid"),
  ]) {
    try {
      const pid = Number(fs.readFileSync(file, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0) pidCandidates.add(pid);
    } catch {
      // ignore
    }
  }
  for (const port of [publicPort, publicPort + 1, publicPort + 2]) {
    for (const pid of listenerPids(port)) pidCandidates.add(pid);
  }
  for (const pid of pidCandidates) {
    if (!pidAlive(pid) || pid === process.pid) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // ignore
    }
  }
  const deadline = Date.now() + 10_000;
  while (
    Date.now() < deadline &&
    [...pidCandidates].some((pid) => pidAlive(pid) && pid !== process.pid)
  ) {
    await sleep(200);
  }
  for (const pid of pidCandidates) {
    if (!pidAlive(pid) || pid === process.pid) continue;
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // ignore
    }
  }
}

function writeStartupScript() {
  const startupDir = path.join(RUNTIME_HOME, ".startup");
  if (!fs.existsSync(startupDir)) return;
  let startup = path.join(startupDir, "media");
  if (!fs.existsSync(startup)) {
    try {
      const existing = fs.readdirSync(startupDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(startupDir, entry.name))
        .find((file) => {
          try {
            const contents = fs.readFileSync(file, "utf8");
            return contents.includes("MEDIA_STARTUP_") || contents.includes("scripts/start-prod.sh");
          } catch {
            return false;
          }
        });
      if (!existing) return;
      startup = existing;
    } catch {
      return;
    }
  }
  ensureDir(startupDir);
  const content = `#!/usr/bin/env bash
# MEDIA_STARTUP_V3 — stable runtime supervisor seedbox boot.
set -euo pipefail
export PATH="\${HOME}/node/bin:\${PATH:-}"
INSTALL="${ROOT}"
PID_FILE="\${HOME}/.config/media-app/media.pid"
LOG_FILE="\${HOME}/.config/media-app/media.log"
mkdir -p "\${HOME}/.config/media-app"
old_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
if [[ -n "$old_pid" ]] && kill -0 "$old_pid" 2>/dev/null; then
  exit 0
fi
cd "$INSTALL"
nohup bash scripts/start-prod.sh >> "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
`;
  fs.writeFileSync(startup, content, { mode: 0o755 });
  chownPath(startup);
}

async function startStableRuntime(
  publicPort,
  publicPrefix,
  expectedReleaseId = null,
  healthTimeoutMs = 20_000,
  options = {},
) {
  writeStartupScript();
  const waitForHealthyRuntime = async (timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (
        runtimeSupervisorPid() &&
        (await waitForPublicHealth(publicPort, publicPrefix, 1_200, expectedReleaseId))
      ) {
        return true;
      }
      await sleep(200);
    }
    return false;
  };
  if (usesSystemd()) {
    if (runSystemctl("start")) {
      if (await waitForHealthyRuntime(Math.min(healthTimeoutMs, 15_000))) {
        return true;
      }
      await stopNewRuntimeProcesses(options.preserveGateway === true);
    }
  }

  const waitSpawned = async (pid) => {
    const deadline = Date.now() + healthTimeoutMs;
    while (Date.now() < deadline) {
      if (!pidAlive(pid)) return false;
      if (
        runtimeSupervisorPid() &&
        (await waitForPublicHealth(publicPort, publicPrefix, 1_200, expectedReleaseId))
      ) {
        return true;
      }
      await sleep(200);
    }
    return false;
  };

  const spawnProcess = (command, args, pidFile = null) => {
    ensureDir(CONFIG_DIR);
    const logFile = path.join(CONFIG_DIR, "media.log");
    ensureDir(path.dirname(logFile));
    const logFd = fs.openSync(logFile, "a");
    const child = spawn(command, args, {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: withServiceEnv({ ...process.env, MEDIA_INSTALL_DIR: ROOT }),
      ...(DROP_PRIVILEGES
        ? { uid: DROP_PRIVILEGES.uid, gid: DROP_PRIVILEGES.gid }
        : {}),
    });
    child.unref();
    fs.closeSync(logFd);
    chownPath(logFile);
    if (pidFile) fs.writeFileSync(pidFile, `${child.pid}\n`);
    return child.pid;
  };

  const servicePid = spawnProcess(
    "/bin/bash",
    [path.join(ROOT, "scripts", "start-prod.sh")],
    path.join(CONFIG_DIR, "media.pid"),
  );
  if (await waitSpawned(servicePid)) return true;
  await stopNewRuntimeProcesses(options.preserveGateway === true);

  const runtimePid = spawnProcess(process.execPath, [
    path.join(ROOT, "scripts", "runtime-supervisor.mjs"),
  ], path.join(CONFIG_DIR, "media.pid"));
  if (await waitSpawned(runtimePid)) return true;
  await stopNewRuntimeProcesses(options.preserveGateway === true);
  return false;
}

function copyFileAtomic(source, target) {
  ensureDir(path.dirname(target));
  const stat = fs.statSync(source);
  const tmp = `${target}.media-tmp-${process.pid}-${Date.now()}`;
  fs.copyFileSync(source, tmp);
  try {
    fs.chmodSync(tmp, stat.mode);
  } catch {
    // best effort
  }
  chownPath(tmp);
  fs.renameSync(tmp, target);
  if (DROP_PRIVILEGES) {
    let dir = path.dirname(target);
    while (dir.startsWith(ROOT)) {
      chownPath(dir);
      if (dir === ROOT) break;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
}

function collectSyncFiles(dir, base, skipAnywhere, skipRoot, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = path.relative(base, path.join(dir, entry.name));
    const parts = relative.split(path.sep);
    if (entry.isDirectory()) {
      if (skipAnywhere.has(entry.name)) continue;
      if (parts.length === 1 && skipRoot.has(entry.name)) continue;
      collectSyncFiles(path.join(dir, entry.name), base, skipAnywhere, skipRoot, out);
    } else if (entry.isFile()) {
      out.push(relative);
    }
  }
  return out;
}

function syncRootFromRelease(releaseDir) {
  const skipAnywhere = new Set([
    ".git",
    ".pnpm-store",
    "node_modules",
    "dist",
    ".next",
    "out",
    ".turbo",
    "coverage",
  ]);
  const skipRoot = new Set([
    "data",
    "releases",
    "downloads",
    ".deploy",
    ".secrets",
    "media",
  ]);
  for (const relative of collectSyncFiles(releaseDir, releaseDir, skipAnywhere, skipRoot)) {
    const parts = relative.split(path.sep);
    if (parts.some((part) => skipAnywhere.has(part))) continue;
    if (skipRoot.has(parts[0])) continue;
    const name = parts.at(-1);
    if (!name || name === ".DS_Store" || name.endsWith(".log")) continue;
    if (parts.length === 1 && (name === "config.yaml" || name === "config.yml")) continue;
    copyFileAtomic(path.join(releaseDir, relative), path.join(ROOT, relative));
  }
}

async function waitForDrain(previousSlot, timeoutMs) {
  if (!previousSlot) return true;
  const deadline = Date.now() + timeoutMs;
  let lastNotice = 0;
  while (Date.now() < deadline) {
    const gateway = await getGatewayStatus(ROOT);
    const requests = Number(gateway?.activeRequests?.[previousSlot] || 0);
    const markers = listLiveOwnerMarkers(ROOT, previousSlot);
    if (requests === 0 && markers.length === 0) return true;
    if (Date.now() - lastNotice > 15_000) {
      lastNotice = Date.now();
      log(
        `Waiting for ${previousSlot} slot drain (${requests} request(s), ${markers.length} active stream(s))...`,
      );
    }
    await sleep(500);
  }
  warn(`Drain timeout reached for ${previousSlot}; retiring it gracefully`);
  return false;
}

function pruneReleases(activeReleaseDir, previousReleaseDir) {
  const keepCount = Number(process.env.MEDIA_KEEP_RELEASES || 4);
  if (!fs.existsSync(PATHS.releasesDir)) return;
  const keep = new Set([activeReleaseDir, previousReleaseDir].filter(Boolean));
  const entries = fs
    .readdirSync(PATHS.releasesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => {
      const root = path.join(PATHS.releasesDir, entry.name);
      const app = path.join(root, "app");
      return { root, app, mtime: fs.statSync(root).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  let kept = 0;
  for (const entry of entries) {
    if (keep.has(entry.app) || kept < keepCount) {
      kept++;
      continue;
    }
    fs.rmSync(entry.root, { recursive: true, force: true });
  }
}

function cleanupFailedRelease(release) {
  if (!release?.releaseRoot || release.cleanupOnFailure === false) return;
  fs.rmSync(release.releaseRoot, { recursive: true, force: true });
}

async function promoteFromLegacy({
  release,
  nextState,
  workingState,
  publicPort,
  publicPrefix,
  candidateSlot,
  oldSlot,
  backupDir,
  syncRoot,
}) {
  writeActiveState(ROOT, nextState);

  // Start the managed gateway before cutting the legacy server over. It keeps
  // retrying the public port, so even a crash after legacy stop still recovers
  // onto the health-checked candidate slot as soon as the port is released.
  const emergencyGatewayPid = await launchEmergencyGateway(release, nextState);
  if (!emergencyGatewayPid) {
    throw new Error("Could not prepare the managed gateway before cutover");
  }

  await stopLegacyStack(publicPort);

  let online = await waitForPublicHealth(publicPort, publicPrefix, 15_000, release.id).catch(
    () => false,
  );
  if (!online) {
    await stopNewRuntimeProcesses();
    let legacyRestored = false;
    try {
      legacyRestored = await startLegacyFallback(
        publicPort,
        workingState.publicPrefix || publicPrefix,
        backupDir,
        workingState,
      );
    } catch (err) {
      warn(`Legacy restore failed: ${err instanceof Error ? err.message : err}`);
    }
    if (legacyRestored) {
      await stopSlot(candidateSlot).catch(() => undefined);
      cleanupFailedRelease(release);
      const error = new Error("New gateway did not start; previous server restored");
      error.bootstrapRecovered = true;
      throw error;
    }

    await stopNewRuntimeProcesses();
    writeActiveState(ROOT, nextState);
    const retryPid = await launchEmergencyGateway(release, nextState);
    if (retryPid) {
      online = await waitForPublicHealth(publicPort, publicPrefix, 10_000, release.id).catch(
        () => false,
      );
    }
    if (!online) {
      const error = new Error("New gateway and previous server both failed to start");
      error.bootstrapRecovered = true;
      throw error;
    }
  }

  let supervised = false;
  try {
    supervised = await startStableRuntime(
      publicPort,
      publicPrefix,
      release.id,
      Number(process.env.MEDIA_RUNTIME_START_TIMEOUT_SECONDS || 20) * 1000,
      { preserveGateway: true },
    );
  } catch (err) {
    warn(`Runtime supervision start failed: ${err instanceof Error ? err.message : err}`);
  }
  const directGatewayOnly = !supervised;

  if (directGatewayOnly) {
    warn(
      "Runtime supervision failed to start; the candidate is online through the emergency gateway. Restoring previous control scripts for reboot safety.",
    );
    try {
      restoreLegacyControl(backupDir);
    } catch (err) {
      warn(`Could not restore previous control scripts: ${err instanceof Error ? err.message : err}`);
    }
    await stopSlot(oldSlot);
    return true;
  }

  if (!(await waitForPublicHealth(publicPort, publicPrefix, 3_000, release.id).catch(() => false))) {
    warn("Runtime supervision started, but public health verification was lost.");
  }

  if (syncRoot !== false) {
    try {
      syncRootFromRelease(release.releaseDir);
    } catch (err) {
      warn(`Release is live, but syncing the install source failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  await stopSlot(oldSlot);
  return true;
}

async function promoteRelease(release, options = {}) {
  const publicPort = Number(process.env.MEDIA_PORT || readConfigFields(CONFIG_PATH).port || 1818);
  const publicPrefix = normalizePublicPrefix(
    release.publicPrefix ??
      process.env.MEDIA_PUBLIC_PREFIX ??
      readConfigFields(CONFIG_PATH).publicPrefix,
  );
  const stable = await hasStableRuntime();
  let workingState = readActiveState(ROOT);
  if (!workingState) workingState = makeLegacyState(publicPort, publicPrefix);

  const oldSlot = workingState.activeSlot;
  const candidateSlot = SLOT_NAMES.includes(oldSlot)
    ? (oldSlot === "blue" ? "green" : "blue")
    : "green";
  if (!SLOT_NAMES.includes(candidateSlot)) throw new Error(`Invalid slot ${candidateSlot}`);

  await stopSlot(candidateSlot);
  const ports = slotPorts(workingState, candidateSlot, publicPort);
  const beforeActivation = cloneState(workingState);
  const previousSlotPrefix = normalizePublicPrefix(
    workingState.slots?.[oldSlot]?.publicPrefix ?? workingState.publicPrefix,
  );
  beforeActivation.slots = {
    ...(beforeActivation.slots || {}),
    [oldSlot]: {
      ...(beforeActivation.slots?.[oldSlot] || {}),
      publicPrefix: previousSlotPrefix,
    },
    [candidateSlot]: {
      releaseId: release.id,
      releaseDir: release.releaseDir,
      apiPort: ports.apiPort,
      webPort: ports.webPort,
      publicPrefix,
    },
  };
  writeActiveState(ROOT, beforeActivation);

  log(`Starting ${candidateSlot} slot for ${release.id}...`);
  let ready = false;
  const candidateLog = path.join(CONFIG_DIR, `slot-${candidateSlot}.log`);
  const candidateLogOffset = fs.existsSync(candidateLog) ? fs.statSync(candidateLog).size : 0;
  let candidateLogFile = candidateLog;
  try {
    const started = startSlotSupervisor(ROOT, {
      slot: candidateSlot,
      releaseDir: release.releaseDir,
      releaseId: release.id,
      apiPort: ports.apiPort,
      webPort: ports.webPort,
      publicPort,
      publicPrefix,
      supervisorScript: path.join(release.releaseDir, "scripts", "slot-supervisor.mjs"),
      identity: DROP_PRIVILEGES,
    });
    candidateLogFile = started.logFile || candidateLog;
    ready = await waitForCandidate(
      release.releaseDir,
      ports.apiPort,
      ports.webPort,
      publicPrefix,
      candidateSlot,
      release.id,
    );
  } catch (err) {
    const base = err instanceof Error ? err.message : String(err);
    const detail = failureReasonFromText(readFileWindow(candidateLogFile, candidateLogOffset));
    await stopSlot(candidateSlot).catch(() => undefined);
    writeActiveState(ROOT, workingState);
    cleanupFailedRelease(release);
    throw new Error(detail ? `${base}\n\n${detail}` : base);
  }
  if (!ready) {
    const detail = failureReasonFromText(readFileWindow(candidateLogFile, candidateLogOffset));
    await stopSlot(candidateSlot);
    writeActiveState(ROOT, workingState);
    cleanupFailedRelease(release);
    throw new Error(
      detail
        ? `Candidate release did not pass health checks\n\n${detail}`
        : "Candidate release did not pass health checks: the candidate API or web server did not become healthy before the timeout",
    );
  }

  const oldEntry = workingState.slots?.[oldSlot] || {
    releaseId: `legacy-${readPackageVersion(ROOT) || "current"}`,
    releaseDir: ROOT,
    apiPort: publicPort + 1,
    webPort: publicPort + 2,
  };
  const nextState = {
    ...beforeActivation,
    generation: (Number(workingState.generation) || 0) + 1,
    activeSlot: candidateSlot,
    publicPort,
    publicPrefix,
    slots: {
      ...beforeActivation.slots,
      [candidateSlot]: {
        releaseId: release.id,
        releaseDir: release.releaseDir,
        apiPort: ports.apiPort,
        webPort: ports.webPort,
        publicPrefix,
      },
    },
    previous: {
      slot: oldSlot,
      releaseId: oldEntry.releaseId || null,
      releaseDir: oldEntry.releaseDir || null,
      apiPort: oldEntry.apiPort || null,
      webPort: oldEntry.webPort || null,
      publicPrefix: workingState.publicPrefix || "",
    },
    updatedAt: new Date().toISOString(),
  };

  let switched = false;
  let oldRetired = false;
  let legacyControlBackup = null;
  try {
    if (stable) {
      writeActiveState(ROOT, nextState);
      await reloadAndVerifyGateway(nextState);
      const publicHealthy = await waitForPublicHealth(
        publicPort,
        publicPrefix,
        30_000,
        release.id,
      );
      if (!publicHealthy) throw new Error("Public health check failed after promotion");
      switched = true;
      if (options.syncRoot !== false) {
        try {
          syncRootFromRelease(release.releaseDir);
        } catch (err) {
          warn(`Release is live, but syncing the install source failed: ${err instanceof Error ? err.message : err}`);
        }
      }
      await waitForDrain(oldSlot, Number(process.env.MEDIA_DRAIN_TIMEOUT_SECONDS || 120) * 1000);
      await stopSlot(oldSlot);
      oldRetired = true;
    } else {
      legacyControlBackup = snapshotLegacyControl();
      syncControlScriptsFromRelease(release.releaseDir);
      await promoteFromLegacy({
        release,
        nextState,
        workingState,
        publicPort,
        publicPrefix,
        candidateSlot,
        oldSlot,
        backupDir: legacyControlBackup,
        syncRoot: options.syncRoot,
      });
      switched = true;
      oldRetired = true;
    }
  } catch (err) {
    if (err && typeof err === "object" && err.bootstrapRecovered) {
      throw err;
    }
    if (switched) {
      warn(`Post-promotion failure: ${err instanceof Error ? err.message : err}`);
    } else if (stable) {
      writeActiveState(ROOT, workingState);
      await reloadGateway(ROOT).catch(() => null);
      await stopSlot(candidateSlot);
      cleanupFailedRelease(release);
    } else {
      const oldOnline = await waitFor(
        async () => {
          const health = await fetchHealth(`http://127.0.0.1:${publicPort}/api/health`, 1_500);
          if (!health || health.releaseId === release.id) return false;
          const web = await httpStatus(
            `http://127.0.0.1:${publicPort}${workingState.publicPrefix || publicPrefix}/`,
            1_500,
          );
          return web > 0 && web < 500;
        },
        2_000,
        200,
      ).catch(() => false);
      const candidateAlreadyOnline = await waitForPublicHealth(
        publicPort,
        publicPrefix,
        1_500,
        release.id,
      ).catch(() => false);
      if (oldOnline) {
        writeActiveState(ROOT, workingState);
        await stopNewRuntimeProcesses(false, false).catch(() => undefined);
        if (legacyControlBackup) {
          try {
            restoreLegacyControl(legacyControlBackup);
          } catch {
            // best effort
          }
        }
        await stopSlot(candidateSlot).catch(() => undefined);
        cleanupFailedRelease(release);
      } else if (candidateAlreadyOnline) {
        warn("Runtime supervision failed, but the candidate release remains online through the emergency gateway.");
        if (legacyControlBackup) {
          try {
            restoreLegacyControl(legacyControlBackup);
          } catch {
            // best effort
          }
        }
        await stopSlot(oldSlot).catch(() => undefined);
      } else {
        writeActiveState(ROOT, nextState);
        const candidateOnline = await startDirectGatewayFallback(
          publicPort,
          publicPrefix,
          release.id,
        ).catch(() => false);
        if (candidateOnline) {
          warn("Runtime supervision failed, but the candidate release was brought online directly.");
          if (legacyControlBackup) {
            try {
              restoreLegacyControl(legacyControlBackup);
            } catch {
              // best effort
            }
          }
          await stopSlot(oldSlot).catch(() => undefined);
        } else {
          warn(`Bootstrap promotion did not finish cleanly: ${err instanceof Error ? err.message : err}`);
          warn("The new runtime state and candidate slot were kept so the release can be recovered.");
        }
      }
    }
    throw err;
  }

  pruneReleases(release.releaseDir, oldEntry.releaseDir);
  return { nextState, previousSlot: oldSlot, oldRetired };
}

async function updateCommand() {
  const { releaseTag, ref } = resolveUpdateTarget(process.env);
  const repo = process.env.MEDIA_REPO?.trim() || "https://github.com/gabenunez/MEDIA.git";
  const sourceDir = process.env.MEDIA_RELEASE_SOURCE_DIR?.trim() || "";
  const publicPrefix = normalizePublicPrefix(readConfigFields(CONFIG_PATH).publicPrefix);

  ensureUpdateLock(releaseTag);
  acquireUpgradeLock("update");
  progress("preparing", "Preparing zero-downtime update...", releaseTag);
  log(`Updating MEDIA! at ${ROOT}`);
  log(`Target: ${sourceDir || `${ref} (${repo})`}`);

  progress("downloading", `Fetching ${releaseTag || ref}...`, releaseTag);
  let release;
  if (sourceDir) {
    progress("building", "Building release from local source...", releaseTag);
    release = await createReleaseFromLocal({ sourceDir, publicPrefix, label: ref });
  } else {
    progress("building", "Fetching and building release...", releaseTag);
    release = await createReleaseByFetching({ ref, repo, publicPrefix });
  }

  progress(
    "restarting",
    "Promoting release — traffic will stay online...",
    releaseTag || `v${release.version}`,
  );
  const result = await promoteRelease(release);
  const versionLabel = `v${release.version || result.nextState.slots?.[result.nextState.activeSlot]?.releaseId || "unknown"}`;
  progress("complete", `Update complete — upgraded to ${versionLabel}`, releaseTag || versionLabel);
  log("Update complete");
  log(`Before slot: ${result.previousSlot}`);
  log(`After release: ${release.id}`);
}

async function resolveActiveReleaseDir() {
  const state = readActiveState(ROOT);
  const active = state?.slots?.[state.activeSlot];
  return active?.releaseDir && fs.existsSync(active.releaseDir) ? active.releaseDir : ROOT;
}

async function restartCommand() {
  if (FLAGS.help) {
    console.log("Usage: restart-prod.sh [--rebuild]");
    return;
  }
  acquireUpgradeLock("restart");
  const publicPort = Number(process.env.MEDIA_PORT || readConfigFields(CONFIG_PATH).port || 1818);
  const publicPrefix = normalizePublicPrefix(
    process.env.MEDIA_PUBLIC_PREFIX ?? readConfigFields(CONFIG_PATH).publicPrefix,
  );
  const sourceDir = await resolveActiveReleaseDir();
  let release;
  if (FLAGS.rebuild) {
    log("Building a fresh release for the updated configuration...");
    release = await createReleaseFromLocal({ sourceDir, publicPrefix, label: "restart" });
  } else {
    const state = readActiveState(ROOT);
    const active = state?.slots?.[state.activeSlot];
    release = {
      id: active?.releaseId || `root-${readPackageVersion(sourceDir) || "current"}`,
      releaseRoot: sourceDir,
      releaseDir: sourceDir,
      version: readPackageVersion(sourceDir),
      publicPrefix,
      cleanupOnFailure: false,
    };
  }
  await promoteRelease(release, { syncRoot: Boolean(FLAGS.rebuild) });
  log("Restart complete");
}

async function rollbackCommand() {
  acquireUpgradeLock("rollback");
  const state = readActiveState(ROOT);
  const target = state?.previous;
  if (!target?.releaseDir || !fs.existsSync(target.releaseDir)) {
    throw new Error("No previous built release is available to roll back to");
  }
  if (!target.releaseDir.startsWith(path.join(PATHS.releasesDir, ""))) {
    throw new Error("The previous release predates staged releases and cannot be rolled back automatically");
  }
  const release = {
    id: target.releaseId || path.basename(path.dirname(target.releaseDir)),
    releaseRoot: path.dirname(target.releaseDir),
    releaseDir: target.releaseDir,
    version: readPackageVersion(target.releaseDir),
    publicPrefix:
      readJsonFile(path.join(path.dirname(target.releaseDir), "release.json"))?.publicPrefix ??
      target.publicPrefix,
    cleanupOnFailure: false,
  };
  log(`Rolling back to ${release.id}...`);
  await promoteRelease(release, { syncRoot: true });
  log("Rollback complete");
}

async function statusCommand() {
  const state = readActiveState(ROOT);
  const payload = {
    installDir: ROOT,
    state,
    gateway: await getGatewayStatus(ROOT),
    slots: Object.fromEntries(
      SLOT_NAMES.map((slot) => [slot, getSlotStatus(ROOT, slot)]),
    ),
  };
  console.log(JSON.stringify(payload, null, 2));
}

async function main() {
  prepareOwnedRuntimeDirs();
  if (COMMAND === "status") {
    await statusCommand();
    return;
  }
  if (COMMAND === "update") await updateCommand();
  else if (COMMAND === "restart") await restartCommand();
  else if (COMMAND === "rollback") await rollbackCommand();
  else {
    console.error(`Unknown release-manager command: ${COMMAND}`);
    process.exitCode = 2;
  }
}

main()
  .catch((err) => {
    const baseMessage = err instanceof Error ? err.message : String(err);
    let reason = baseMessage;
    if (!baseMessage.includes("Candidate release did not pass health checks")) {
      const logDetail = failureReasonFromText(currentUpdateLogText());
      if (logDetail && !reason.includes(logDetail)) {
        reason = `${reason}\n\nRecent update log:\n${logDetail}`;
      }
    }
    console.error(`Update failed: ${reason}`);
    if (COMMAND === "update") {
      try {
        const summary = reason.split("\n").find((line) => line.trim())?.trim() || "Unknown error";
        progress("failed", `Update failed: ${summary}`, activeReleaseTag, reason);
      } catch {
        // ignore
      }
    }
    process.exitCode = 1;
  })
  .finally(() => {
    cleanupUpdateLock();
    releaseUpgradeLock();
  });
