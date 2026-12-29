import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { GITHUB_REPO, compareVersions, isNewerVersion, normalizeVersion } from "@media-app/shared";
import { resolveConfigDir } from "../utils/paths.js";
import { isContainerInstall } from "../utils/container.js";

export { isContainerInstall } from "../utils/container.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_UPDATE_FEED_URL = "https://www.projectmedia.app/api/update-feed/";

function updateFeedUrl(): string {
  return process.env.MEDIA_UPDATE_FEED_URL?.trim() || DEFAULT_UPDATE_FEED_URL;
}
const CHECK_CACHE_MS = 15 * 60 * 1000;
const REMOTE_FETCH_TIMEOUT_MS = 8_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = REMOTE_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface UpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  latestReleaseName: string | null;
  latestIsPrerelease: boolean;
  includeBetaReleases: boolean;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  updateSupported: boolean;
  updateInProgress: boolean;
  /** True when running inside the Docker image (update via `docker pull`). */
  container: boolean;
  installDir: string;
  updateProgress: UpdateProgress | null;
  updateCheckWarning: string | null;
}

export type UpdatePhase =
  | "preparing"
  | "downloading"
  | "building"
  | "restarting"
  | "complete"
  | "failed"
  | "unknown";

export type UpdateStepStatus = "pending" | "active" | "complete" | "failed";

export interface UpdateStep {
  id: UpdatePhase;
  label: string;
  status: UpdateStepStatus;
}

export interface UpdateProgress {
  phase: UpdatePhase;
  message: string;
  /** Detailed, copyable failure reason when phase is failed. */
  error: string | null;
  releaseTag: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  elapsedMs: number;
  steps: UpdateStep[];
  logTail: string[];
}

export interface UpdateRelease {
  tag_name: string;
  name: string;
  html_url: string;
  body?: string | null;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
}

let cachedCheck: { at: number; status: UpdateStatus } | null = null;

function findInstallDirFrom(startDir: string): string | null {
  let dir = startDir;

  for (let i = 0; i < 8; i++) {
    const updateScript = path.join(dir, "scripts/update.sh");
    const pkgPath = path.join(dir, "package.json");

    if (fs.existsSync(updateScript)) {
      return dir;
    }

    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { name?: string };
        if (pkg.name === "media-app" && fs.existsSync(updateScript)) {
          return dir;
        }
      } catch {
        // keep walking
      }
    }

    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return null;
}

let cachedInstallDir: { key: string; value: string } | null = null;
let cachedVersion: { key: string; value: string } | null = null;

export function detectInstallDir(): string {
  const explicit = process.env.MEDIA_INSTALL_DIR?.trim();
  if (explicit) return explicit;

  const cacheKey = `${process.cwd()}\0${__dirname}`;
  if (cachedInstallDir?.key === cacheKey) return cachedInstallDir.value;

  const fromCwd = findInstallDirFrom(process.cwd());
  let resolved = fromCwd;
  if (!resolved) resolved = findInstallDirFrom(__dirname);
  if (!resolved && fs.existsSync("/opt/media-app/scripts/update.sh")) {
    resolved = "/opt/media-app";
  }
  cachedInstallDir = { key: cacheKey, value: resolved ?? process.cwd() };
  return cachedInstallDir.value;
}

export function getCurrentVersion(installDir = detectInstallDir()): string {
  const candidates = [process.env.MEDIA_RELEASE_DIR?.trim(), installDir].filter(Boolean) as string[];
  const cacheKey = candidates.join("\0");
  if (cachedVersion?.key === cacheKey) return cachedVersion.value;

  for (const dir of candidates) {
    try {
      const pkgPath = path.join(dir, "package.json");
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
      if (pkg.version?.trim()) {
        cachedVersion = { key: cacheKey, value: normalizeVersion(pkg.version) };
        return cachedVersion.value;
      }
    } catch {
      // try the next candidate
    }
  }

  cachedVersion = { key: cacheKey, value: "0.0.0" };
  return cachedVersion.value;
}

const getConfigDir = resolveConfigDir;

function getUpdateLogPath(): string {
  return path.join(getConfigDir(), "update.log");
}

function getUpdateProgressPath(): string {
  return path.join(getConfigDir(), "update-progress.json");
}

function stripAnsi(value: string): string {
  return value.replace(/\x1B\[[0-9;]*m/g, "");
}

const UPDATE_STEP_ORDER: UpdatePhase[] = [
  "preparing",
  "downloading",
  "building",
  "restarting",
];

const UPDATE_STEP_LABELS: Record<UpdatePhase, string> = {
  preparing: "Prepare update",
  downloading: "Download release",
  building: "Build application",
  restarting: "Promote release",
  complete: "Complete",
  failed: "Failed",
  unknown: "Working",
};

const UPDATE_PHASE_RANK: Record<UpdatePhase, number> = {
  failed: -2,
  unknown: -1,
  preparing: 0,
  downloading: 1,
  building: 2,
  restarting: 3,
  complete: 4,
};

function maxUpdatePhase(a: UpdatePhase, b: UpdatePhase): UpdatePhase {
  if (a === "failed" || b === "failed") return "failed";
  return UPDATE_PHASE_RANK[a] >= UPDATE_PHASE_RANK[b] ? a : b;
}

function buildUpdateSteps(phase: UpdatePhase): UpdateStep[] {
  if (phase === "complete") {
    return UPDATE_STEP_ORDER.map((id) => ({
      id,
      label: UPDATE_STEP_LABELS[id],
      status: "complete" as const,
    }));
  }

  if (phase === "failed") {
    const activeIndex = UPDATE_STEP_ORDER.length - 1;
    return UPDATE_STEP_ORDER.map((id, index) => ({
      id,
      label: UPDATE_STEP_LABELS[id],
      status:
        index < activeIndex
          ? ("complete" as const)
          : index === activeIndex
            ? ("failed" as const)
            : ("pending" as const),
    }));
  }

  const activeIndex =
    phase === "unknown"
      ? 0
      : Math.max(0, UPDATE_STEP_ORDER.indexOf(phase));

  return UPDATE_STEP_ORDER.map((id, index) => ({
    id,
    label: UPDATE_STEP_LABELS[id],
    status:
      index < activeIndex
        ? ("complete" as const)
        : index === activeIndex
          ? ("active" as const)
          : ("pending" as const),
  }));
}

const LOG_PHASE_PATTERNS: { phase: UpdatePhase; pattern: RegExp }[] = [
  { phase: "failed", pattern: /Update failed|media_progress "failed"|✗ Update failed/i },
  { phase: "complete", pattern: /Update complete|Update finished|upgraded to/i },
  {
    phase: "restarting",
    pattern:
      /\[4\] Restarting|Restarting via|Restarting media-app service|Restarting MEDIA! process|Stopping MEDIA!/i,
  },
  {
    phase: "building",
    pattern:
      /\[3\] Building|Installing dependencies and building|pnpm install|pnpm build|Tasks:\s+\d+ successful|Compiled successfully|next build|@media-app\/.*:build/i,
  },
  {
    phase: "downloading",
    pattern:
      /\[2\] Downloading|Checking out release|Fetching release|Pulling latest|Synced release|Synced latest|git fetch|git reset --hard|HEAD is now at/i,
  },
  { phase: "preparing", pattern: /\[1\] Checking install|Preparing update/i },
];

function readSessionStartedAt(): string | null {
  const logPath = getUpdateLogPath();
  if (!fs.existsSync(logPath)) return null;

  try {
    const raw = fs.readFileSync(logPath, "utf8");
    const lines = raw.split("\n").map((line) => stripAnsi(line).trim());

    for (let i = lines.length - 1; i >= 0; i--) {
      const match = lines[i].match(/^--- Update started (.+?) \(/);
      if (match?.[1]) {
        const parsed = Date.parse(match[1]);
        if (Number.isFinite(parsed)) {
          return new Date(parsed).toISOString();
        }
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function inferPhaseFromLog(lines: string[]): UpdatePhase {
  // Authoritative progress markers emitted by scripts/update.sh
  for (let i = lines.length - 1; i >= 0; i--) {
    const marker = lines[i].match(/MEDIA_UPDATE_PROGRESS phase=(\w+)/i);
    if (marker?.[1]) {
      const phase = marker[1].toLowerCase() as UpdatePhase;
      if (phase in UPDATE_STEP_LABELS) return phase;
    }
  }

  // Fall back to step output in the current session log tail.
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    for (const { phase, pattern } of LOG_PHASE_PATTERNS) {
      if (pattern.test(line)) return phase;
    }
  }
  return "unknown";
}

function resolveUpdatePhase(filePhase: UpdatePhase, logLines: string[]): UpdatePhase {
  const logPhase = inferPhaseFromLog(logLines);
  return maxUpdatePhase(filePhase, logPhase);
}

function readLogTail(maxLines = 40): string[] {
  const logPath = getUpdateLogPath();
  if (!fs.existsSync(logPath)) return [];

  try {
    const raw = fs.readFileSync(logPath, "utf8");
    const allLines = raw
      .split("\n")
      .map((line) => stripAnsi(line).trim())
      .filter(Boolean);

    let sessionStart = 0;
    for (let i = allLines.length - 1; i >= 0; i--) {
      if (allLines[i].startsWith("--- Update started")) {
        sessionStart = i + 1;
        break;
      }
    }

    return allLines
      .slice(sessionStart)
      .filter(
        (line) =>
          !/^━+$/.test(line) &&
          line !== "MEDIA! — Update" &&
          line !== "Pull latest, rebuild, and restart",
      )
      .slice(-maxLines);
  } catch {
    return [];
  }
}

function readLockMeta(): {
  startedAt: string | null;
  releaseTag: string | null;
  processId: number | null;
} {
  const lockPath = getUpdateLockPath();
  if (!fs.existsSync(lockPath)) {
    return { startedAt: null, releaseTag: null, processId: null };
  }

  try {
    const [startedMs, releaseTag, processIdRaw] = fs
      .readFileSync(lockPath, "utf8")
      .trim()
      .split("\n");
    const startedAt = startedMs && /^\d+$/.test(startedMs)
      ? new Date(Number(startedMs)).toISOString()
      : null;
    const processId = processIdRaw && /^\d+$/.test(processIdRaw)
      ? Number(processIdRaw)
      : null;
    return { startedAt, releaseTag: releaseTag?.trim() || null, processId };
  } catch {
    return { startedAt: null, releaseTag: null, processId: null };
  }
}

function writeUpdateProgress(
  phase: UpdatePhase,
  message: string,
  releaseTag: string | null,
  startedAt?: string | null,
): void {
  const configDir = getConfigDir();
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(
    getUpdateProgressPath(),
    JSON.stringify({
      phase,
      message,
      releaseTag,
      startedAt: startedAt ?? readLockMeta().startedAt ?? readSessionStartedAt(),
      updatedAt: new Date().toISOString(),
    }),
  );
}

interface StoredUpdateProgress {
  phase?: UpdatePhase;
  message?: string;
  error?: string | null;
  releaseTag?: string | null;
  updatedAt?: string;
  startedAt?: string;
}

function readStoredUpdateProgress(): StoredUpdateProgress | null {
  const progressPath = getUpdateProgressPath();
  if (!fs.existsSync(progressPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(progressPath, "utf8")) as StoredUpdateProgress;
  } catch {
    return null;
  }
}

export function getUpdateProgress(): UpdateProgress | null {
  const updateInProgress = isUpdateInProgress();
  const stored = readStoredUpdateProgress();
  if (!updateInProgress && stored?.phase !== "failed") return null;

  const logTail = readLogTail();
  const { startedAt: lockStartedAt, releaseTag: lockTag } = readLockMeta();
  const sessionStartedAt = readSessionStartedAt();

  let phase: UpdatePhase = stored?.phase ?? "unknown";
  let message = stored?.message?.trim() || "Update in progress...";
  let error = stored?.error?.trim() || null;
  let releaseTag = stored?.releaseTag || lockTag;
  const updatedAt = stored?.updatedAt ?? null;
  const progressStartedAt = stored?.startedAt ?? null;

  if (updateInProgress) {
    phase = resolveUpdatePhase(phase, logTail);

    // The lock file stays until the update script exits; never show "complete"
    // while it is still held, even if stale log lines were misread.
    if (phase === "complete") {
      phase = "restarting";
    }

    if (stored?.message?.trim() && stored.phase === phase) {
      message = stored.message.trim();
    } else if (
      message === "Update in progress..." ||
      message === "Starting update..." ||
      stored?.phase !== phase
    ) {
      message = UPDATE_STEP_LABELS[phase] ?? message;
    }
  } else {
    phase = "failed";
    if (!error) {
      error = message.replace(/^Update failed:\s*/i, "").trim() ||
        "The update failed before reporting a reason.";
    }
  }

  const startedAt = lockStartedAt ?? sessionStartedAt ?? progressStartedAt;
  const startedMs = startedAt ? Date.parse(startedAt) : null;
  const finishedMs = phase === "failed" && updatedAt ? Date.parse(updatedAt) : Date.now();
  const elapsedMs =
    startedMs != null && Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? Math.max(0, finishedMs - startedMs)
      : 0;

  return {
    phase,
    message,
    error,
    releaseTag,
    startedAt,
    updatedAt,
    elapsedMs,
    steps: buildUpdateSteps(phase),
    logTail,
  };
}

function getUpdateLockPath(): string {
  return path.join(getConfigDir(), "updating.lock");
}

export function isUpdateInProgress(): boolean {
  const lockPath = getUpdateLockPath();
  if (!fs.existsSync(lockPath)) return false;

  const { startedAt, processId } = readLockMeta();
  if (processId == null || !startedAt) {
    // Legacy locks predate PID tracking. Only recover one that is clearly
    // stuck in the restart phase; normal downloads/builds may run longer.
    const ageMs = Date.now() - new Date(startedAt ?? 0).getTime();
    let phase = "";
    try {
      phase = JSON.parse(fs.readFileSync(getUpdateProgressPath(), "utf8")).phase ?? "";
    } catch {
      // Treat missing progress as unknown, not as a stale restart.
    }
    if (phase === "restarting" && Number.isFinite(ageMs) && ageMs > 10 * 60 * 1000) {
      try {
        fs.unlinkSync(lockPath);
        fs.rmSync(getUpdateProgressPath(), { force: true });
      } catch {
        // Another process may be cleaning it up.
      }
      return false;
    }
    return true;
  }

  let processAlive = true;
  try {
    process.kill(processId, 0);
  } catch {
    processAlive = false;
  }

  if (processAlive) return true;

  // A detached updater can die while the server is down, leaving its lock
  // behind. Clear only after its recorded process is gone so a live update is
  // never interrupted by polling.
  try {
    fs.unlinkSync(lockPath);
    fs.rmSync(getUpdateProgressPath(), { force: true });
  } catch {
    // Another process may be cleaning it up.
  }
  return false;
}

function isUpdateSupported(installDir: string): boolean {
  // In-app self-update rewrites the working tree. Inside a container that is
  // discarded on the next image pull, so updates happen via `docker pull`.
  if (isContainerInstall()) return false;
  const updateScript = path.join(installDir, "scripts/update.sh");
  return fs.existsSync(updateScript) && fs.existsSync(installDir);
}

function releaseVersion(release: UpdateRelease): string | null {
  const tag = release.tag_name?.trim();
  if (!tag) return null;
  const version = normalizeVersion(tag);
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) ? version : null;
}

export function selectLatestRelease(
  releases: readonly UpdateRelease[],
  includeBetaReleases = false,
): UpdateRelease | null {
  let latest: { release: UpdateRelease; version: string } | null = null;

  for (const release of releases) {
    if (!release || release.draft || (release.prerelease && !includeBetaReleases)) continue;
    const version = releaseVersion(release);
    if (!version) continue;
    if (!latest || compareVersions(version, latest.version) > 0) {
      latest = { release, version };
    }
  }

  return latest?.release ?? null;
}

async function fetchLatestReleaseFromWebsite(
  includeBetaReleases = false,
): Promise<UpdateRelease | null> {
  const res = await fetchWithTimeout(updateFeedUrl(), {
    headers: {
      Accept: "application/json",
      "User-Agent": `MEDIA/${getCurrentVersion()}`,
    },
  });

  if (res.status === 404) return null;

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    const detail = body?.error ?? body?.message ?? `HTTP ${res.status}`;
    throw new Error(`Update feed error: ${detail}`);
  }

  const payload = (await res.json().catch(() => null)) as {
    version?: unknown;
    releases?: unknown;
  } | null;
  if (!payload || payload.version !== 1 || !Array.isArray(payload.releases)) {
    throw new Error("Update feed returned invalid data");
  }
  return selectLatestRelease(payload.releases as UpdateRelease[], includeBetaReleases);
}

export async function checkForUpdates(
  force = false,
  options: { includeBetaReleases?: boolean } = {},
): Promise<UpdateStatus> {
  const includeBetaReleases = options.includeBetaReleases === true;
  const installDir = detectInstallDir();
  const currentVersion = getCurrentVersion(installDir);
  const updateSupported = isUpdateSupported(installDir);
  const updateInProgress = isUpdateInProgress();

  const finalize = (
    partial: Omit<UpdateStatus, "updateProgress">,
  ): UpdateStatus => ({
    ...partial,
    updateProgress: getUpdateProgress(),
  });

  if (
    !force &&
    !updateInProgress &&
    cachedCheck &&
    Date.now() - cachedCheck.at < CHECK_CACHE_MS &&
    cachedCheck.status.currentVersion === currentVersion &&
    cachedCheck.status.includeBetaReleases === includeBetaReleases
  ) {
    return finalize({
      ...cachedCheck.status,
      updateInProgress,
      updateSupported,
      container: isContainerInstall(),
      updateCheckWarning: cachedCheck.status.updateCheckWarning ?? null,
    });
  }

  let latestVersion: string | null = null;
  let latestReleaseName: string | null = null;
  let latestIsPrerelease = false;
  let releaseUrl: string | null = null;
  let releaseNotes: string | null = null;
  let publishedAt: string | null = null;
  let updateAvailable = false;
  let updateCheckWarning: string | null = null;

  try {
    const release = await fetchLatestReleaseFromWebsite(includeBetaReleases);
    if (release) {
      latestVersion = normalizeVersion(release.tag_name);
      latestReleaseName = release.name || release.tag_name;
      latestIsPrerelease = release.prerelease;
      releaseUrl = release.html_url;
      releaseNotes = release.body?.trim() || null;
      publishedAt = release.published_at;
      updateAvailable = isNewerVersion(latestVersion, currentVersion);
    }
  } catch (err) {
    updateCheckWarning =
      err instanceof Error ? err.message : "Update check failed";
  }

  const status = finalize({
    currentVersion,
    latestVersion,
    latestReleaseName,
    latestIsPrerelease,
    includeBetaReleases,
    updateAvailable,
    releaseUrl,
    releaseNotes,
    publishedAt,
    updateSupported,
    updateInProgress,
    container: isContainerInstall(),
    installDir,
    updateCheckWarning,
  });

  cachedCheck = { at: Date.now(), status: { ...status, updateProgress: null } };
  return status;
}

export function dismissUpdateFailure(): boolean {
  if (isUpdateInProgress()) return false;
  const stored = readStoredUpdateProgress();
  if (stored?.phase !== "failed") return false;
  fs.rmSync(getUpdateProgressPath(), { force: true });
  cachedCheck = null;
  return true;
}

export function normalizeReleaseTag(releaseTag: string): string {
  const trimmed = releaseTag.trim();
  const version = normalizeVersion(trimmed.replace(/^v/i, ""));
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error("Invalid release tag");
  }
  return `v${version}`;
}

/** Validate in-app apply, resolving the newest allowed release when no tag is supplied. */
export async function prepareUpdateApply(
  requestedTag?: string | null,
  includeBetaReleases = false,
): Promise<{
  releaseTag: string;
  installDir: string;
  currentVersion: string;
}> {
  if (isUpdateInProgress()) {
    throw new Error("An update is already in progress");
  }

  const installDir = detectInstallDir();
  if (!isUpdateSupported(installDir)) {
    throw new Error("In-app updates are not supported on this install");
  }

  const currentVersion = getCurrentVersion(installDir);
  let releaseTag = requestedTag?.trim() || null;

  if (!releaseTag) {
    let release: UpdateRelease | null = null;
    try {
      release = await fetchLatestReleaseFromWebsite(includeBetaReleases);
    } catch {
      throw new Error("Could not check for releases");
    }
    if (!release) {
      throw new Error("No release available to install");
    }
    releaseTag = release.tag_name;
  }

  releaseTag = normalizeReleaseTag(releaseTag);
  const targetVersion = normalizeVersion(releaseTag.slice(1));

  if (!isNewerVersion(targetVersion, currentVersion)) {
    throw new Error("You are already on the latest release");
  }

  return { releaseTag, installDir, currentVersion };
}

export function triggerUpdate(releaseTag: string, installDir = detectInstallDir()): void {
  if (isUpdateInProgress()) {
    throw new Error("An update is already in progress");
  }

  const updateScript = path.join(installDir, "scripts/update.sh");
  if (!fs.existsSync(updateScript)) {
    throw new Error("Update script not found on this server");
  }

  const configDir = getConfigDir();
  fs.mkdirSync(configDir, { recursive: true });
  const logPath = path.join(configDir, "update.log");
  const startedMs = Date.now();
  fs.writeFileSync(getUpdateLockPath(), `${startedMs}\n${releaseTag}\n`);
  fs.appendFileSync(logPath, `\n--- Update started ${new Date(startedMs).toISOString()} (${releaseTag}) ---\n`);
  writeUpdateProgress("preparing", "Starting update...", releaseTag, new Date(startedMs).toISOString());

  const logFd = fs.openSync(logPath, "a");

  const home = os.homedir();
  const nodeBin = path.join(home, "node", "bin");
  const pathEnv = fs.existsSync(nodeBin)
    ? `${nodeBin}:${process.env.PATH ?? ""}`
    : process.env.PATH;

  const child = spawn("bash", [updateScript], {
    cwd: installDir,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: {
      ...process.env,
      MEDIA_NONINTERACTIVE: "1",
      MEDIA_RELEASE_TAG: releaseTag,
      MEDIA_RELEASE_REF: releaseTag,
      MEDIA_INSTALL_DIR: installDir,
      MEDIA_REPO: `https://github.com/${GITHUB_REPO}.git`,
      GIT_TERMINAL_PROMPT: "0",
      HOME: home,
      PATH: pathEnv,
    },
  });

  child.unref();
  // Record the detached updater so a failed restart cannot leave a permanent
  // "restarting" state after the updater exits.
  fs.appendFileSync(getUpdateLockPath(), `${child.pid ?? ""}\n`);
  fs.closeSync(logFd);
}
