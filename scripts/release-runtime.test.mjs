import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireLockDir,
  readLockPid,
  readSlotLockPid,
  releaseLockDir,
  slotSupervisorPidsFromProcesses,
  gatewayRouteForState,
  nextSlotHealthState,
  resolveSlotRestartDelayMs,
  resolveRuntimeFailoverCooldownMs,
  resolveRuntimeFailoverTimeoutMs,
  SLOT_HEALTH_CHECK_INTERVAL_MS,
  SLOT_HEALTH_TIMEOUT_MS,
  SLOT_MAX_API_FAILURE_STREAK,
  readActiveState,
  readConfigFields,
  resolveReleasePorts,
  runtimePaths,
  writeActiveState,
} from "./lib/release-runtime.mjs";

const dirs = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("readConfigFields", () => {
  it("reads server, data, and transcode paths without loading workspace deps", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    const file = path.join(dir, "config.yaml");
    fs.writeFileSync(
      file,
      `server:\n  port: 9000\n  host: 127.0.0.1\n  public_prefix: /media/\n\ntranscoding:\n  cache_dir: ./data/custom-cache\n\ndata_dir: ./state\n`,
    );
    expect(readConfigFields(file)).toMatchObject({
      port: 9000,
      host: "127.0.0.1",
      publicPrefix: "/media",
      dataDir: "./state",
      transcodeCacheDir: "./data/custom-cache",
    });
  });
});

describe("orphaned slot cleanup", () => {
  it("finds a slot supervisor even after its status and lock files disappear", () => {
    const root = "/opt/media";
    const entries = [
      { pid: 101, command: `node ${root}/scripts/slot-supervisor.mjs --root ${root} --slot green --api-port 8116` },
      { pid: 102, command: `node ${root}/scripts/slot-supervisor.mjs --root ${root} --slot blue --api-port 8106` },
      { pid: 103, command: `node /opt/other/scripts/slot-supervisor.mjs --root /opt/other --slot green` },
      { pid: 104, command: "node server.js --slot green" },
    ];

    expect(slotSupervisorPidsFromProcesses("green", root, entries)).toEqual([101]);
    expect(slotSupervisorPidsFromProcesses("blue", root, entries)).toEqual([102]);
    expect(slotSupervisorPidsFromProcesses("green", "/opt/other", entries)).toEqual([103]);
  });
});

describe("release lock ownership", () => {
  it("replaces stale and partial lock directories atomically", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-lock-"));
    dirs.push(dir);
    const lockDir = path.join(dir, "blue.lock");

    fs.mkdirSync(lockDir);
    expect(acquireLockDir(lockDir, { isOwnerAlive: () => false })).toEqual({
      acquired: true,
      ownerPid: process.pid,
    });
    expect(readLockPid(lockDir)).toBe(process.pid);
    expect(releaseLockDir(lockDir)).toBe(true);
    expect(fs.existsSync(lockDir)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);

    fs.mkdirSync(lockDir);
    fs.writeFileSync(path.join(lockDir, "pid"), "999999\n");
    expect(acquireLockDir(lockDir, { isOwnerAlive: () => false }).acquired).toBe(true);
    expect(readLockPid(lockDir)).toBe(process.pid);
    expect(releaseLockDir(lockDir)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("does not displace a live owner and only releases its own lock", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-lock-live-"));
    dirs.push(dir);
    const lockDir = path.join(dir, "green.lock");
    fs.mkdirSync(lockDir);
    fs.writeFileSync(path.join(lockDir, "pid"), "4242\n");

    expect(acquireLockDir(lockDir, { isOwnerAlive: () => true })).toEqual({
      acquired: false,
      ownerPid: 4242,
    });
    expect(readLockPid(lockDir)).toBe(4242);
    expect(releaseLockDir(lockDir, process.pid)).toBe(false);
    expect(fs.existsSync(lockDir)).toBe(true);
  });

  it("treats missing or malformed slot lock pid files as stale", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-slot-lock-"));
    dirs.push(dir);
    const lockDir = path.join(dir, "data/.deploy/slots/blue.lock");
    fs.mkdirSync(lockDir, { recursive: true });
    expect(readSlotLockPid(dir, "blue")).toBe(0);
    fs.writeFileSync(path.join(lockDir, "pid"), "not-a-pid\n");
    expect(readSlotLockPid(dir, "blue")).toBe(0);
  });
});

describe("release runtime state", () => {
  it("allocates disjoint loopback ports for blue and green", () => {
    const ports = resolveReleasePorts(8096);
    expect(ports).toEqual({
      blue: { apiPort: 8106, webPort: 8107 },
      green: { apiPort: 8116, webPort: 8117 },
    });
  });

  it("round-trips active state and derives the gateway route", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-state-"));
    dirs.push(dir);
    const state = {
      generation: 7,
      activeSlot: "green",
      publicPrefix: "/media-app",
      slots: { green: { apiPort: 8116, webPort: 8117 } },
    };
    writeActiveState(dir, state);
    expect(readActiveState(dir)).toEqual(state);
    expect(gatewayRouteForState(state)).toEqual({
      slot: "green",
      generation: 7,
      publicPrefix: "/media-app",
      apiPort: 8116,
      webPort: 8117,
    });
  });

  it("places deploy state inside the configured data directory", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-paths-"));
    dirs.push(dir);
    const stateDir = path.join(dir, "state");
    fs.writeFileSync(path.join(dir, "config.yaml"), `server:\n  port: 8096\ndata_dir: ${stateDir}\n`);
    const paths = runtimePaths(dir);
    expect(paths.deployDir).toBe(path.join(stateDir, ".deploy"));
    expect(paths.gatewaySocket.length).toBeLessThan(104);
  });
});

describe("slot API health monitoring", () => {
  it("keeps the API alive through a brief event-loop pause", () => {
    let failures = 0;
    for (let probe = 0; probe < SLOT_MAX_API_FAILURE_STREAK - 1; probe++) {
      const health = nextSlotHealthState(failures, 0);
      failures = health.failures;
      expect(health.restart).toBe(false);
    }
    expect(failures).toBe(SLOT_MAX_API_FAILURE_STREAK - 1);
  });

  it("restarts after sustained failed probes and resets after a success", () => {
    let failures = 0;
    for (let probe = 0; probe < SLOT_MAX_API_FAILURE_STREAK; probe++) {
      const health = nextSlotHealthState(failures, 0);
      failures = health.failures;
      if (probe < SLOT_MAX_API_FAILURE_STREAK - 1) expect(health.restart).toBe(false);
      else expect(health.restart).toBe(true);
    }
    expect(nextSlotHealthState(failures, 200)).toEqual({ failures: 0, restart: false });
  });

  it("lets a same-slot restart recover before runtime failover changes slots", () => {
    const sameSlotRecoveryWindow =
      ((SLOT_MAX_API_FAILURE_STREAK - 1) * (SLOT_HEALTH_CHECK_INTERVAL_MS + SLOT_HEALTH_TIMEOUT_MS)) +
      SLOT_HEALTH_TIMEOUT_MS;
    expect(sameSlotRecoveryWindow).toBeGreaterThanOrEqual(60_000);
    expect(resolveRuntimeFailoverTimeoutMs()).toBeGreaterThan(sameSlotRecoveryWindow);
  });

  it("handles configured failover timing safely", () => {
    expect(resolveRuntimeFailoverTimeoutMs("30")).toBe(30_000);
    expect(resolveRuntimeFailoverTimeoutMs("not-a-number")).toBe(120_000);
    expect(resolveRuntimeFailoverCooldownMs("1")).toBe(5_000);
    expect(resolveRuntimeFailoverCooldownMs("")).toBe(15_000);
    expect(resolveSlotRestartDelayMs("30000")).toBe(30_000);
    expect(resolveSlotRestartDelayMs("100")).toBe(1_000);
    expect(resolveSlotRestartDelayMs("")).toBe(5_000);
  });
});
