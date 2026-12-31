import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { resolveUpdateTarget } from "./lib/release-runtime.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoots = [];

function processesForPath(dir) {
  try {
    return execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })
      .split("\n")
      .filter((line) => line.includes(dir))
      .map((line) => Number(line.trim().split(/\s+/)[0]))
      .filter((pid) => Number.isInteger(pid) && pid > 0 && pid !== process.pid);
  } catch {
    return [];
  }
}

afterEach(async () => {
  for (const dir of tempRoots.splice(0)) {
    const pids = processesForPath(dir);
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already stopped
      }
    }
    if (pids.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      for (const pid of processesForPath(dir)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // already stopped
        }
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function freePort() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const tryListen = () => {
      attempts++;
      const server = http.createServer();
      const port = 20_000 + Math.floor(Math.random() * 25_000);
      server.once("error", () => {
        if (attempts < 20) tryListen();
        else reject(new Error("Could not reserve a test port"));
      });
      server.listen(port, "127.0.0.1", () => {
        server.close(() => resolve(port));
      });
    };
    tryListen();
  });
}

function stubApiSource() {
  return `import fs from "node:fs";
import http from "node:http";
import path from "node:path";
const version = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")).version;
if (fs.existsSync(path.resolve(process.cwd(), ".stub-fail"))) {
  console.error("stub API failed with a deliberate error");
  process.exit(1);
}
const failOnce = path.resolve(process.cwd(), ".stub-fail-once");
if (fs.existsSync(failOnce)) {
  fs.rmSync(failOnce, { force: true });
  console.error("stub API failed once with a deliberate error");
  process.exit(1);
}
const port = Number(process.env.MEDIA_INTERNAL_API_PORT);
const server = http.createServer((req, res) => {
  if (req.url === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      version,
      releaseId: process.env.MEDIA_RELEASE_ID || null,
      slot: process.env.MEDIA_SLOT || null,
    }));
    return;
  }
  res.writeHead(404);
  res.end("not found");
});
server.listen(port, "127.0.0.1");
process.on("SIGTERM", () => server.close(() => process.exit(0)));
`;
}

function stubWebSource() {
  return `import fs from "node:fs";
import http from "node:http";
import path from "node:path";
const version = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")).version;
if (fs.existsSync(path.resolve(process.cwd(), ".stub-fail"))) process.exit(1);
const port = Number(process.env.PORT);
const transientMarker = path.resolve(process.cwd(), ".stub-once");
const server = http.createServer((req, res) => {
  if (fs.existsSync(transientMarker)) {
    fs.rmSync(transientMarker, { force: true });
    res.writeHead(503, { "Content-Type": "text/plain" });
    res.end("transient");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("web:" + version + ":" + req.url);
});
server.listen(port, "127.0.0.1");
process.on("SIGTERM", () => server.close(() => process.exit(0)));
`;
}

function withApiBuildStub() {
  return `import fs from "node:fs";
import path from "node:path";
const webRoot = process.cwd();
const appRoot = path.resolve(webRoot, "../..");
fs.mkdirSync(path.join(appRoot, "packages/server/dist"), { recursive: true });
fs.writeFileSync(path.join(appRoot, "packages/server/dist/index.js"), ${JSON.stringify(stubApiSource())});
const standalone = path.join(appRoot, "packages/web/.next/standalone/packages/web");
fs.mkdirSync(standalone, { recursive: true });
fs.writeFileSync(path.join(standalone, "server.js"), ${JSON.stringify(stubWebSource())});
`;
}

async function writeStubApp(dir, version, includeControlScripts = false) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "media-app", version, private: true }, null, 2),
  );
  if (includeControlScripts) {
    fs.cpSync(path.join(REPO_ROOT, "scripts"), path.join(dir, "scripts"), { recursive: true });
  }
  const webDir = path.join(dir, "packages/web");
  fs.mkdirSync(path.join(webDir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(webDir, "app/media"), { recursive: true });
  fs.writeFileSync(path.join(webDir, "app/media/types.ts"), `export const version = "${version}";\n`);
  fs.writeFileSync(path.join(webDir, "scripts/with-api-for-build.mjs"), withApiBuildStub());
  const runner = await spawnSyncNode(path.join(webDir, "scripts/with-api-for-build.mjs"), webDir);
  if (runner.status !== 0) throw new Error(runner.stderr || "stub build failed");
}

function spawnSyncNode(script, cwd) {
  let stdout = "";
  let stderr = "";
  const result = spawn(process.execPath, [script], { cwd, stdio: ["ignore", "pipe", "pipe"] });
  return new Promise((resolve, reject) => {
    result.stdout.on("data", (chunk) => { stdout += chunk; });
    result.stderr.on("data", (chunk) => { stderr += chunk; });
    result.on("error", reject);
    result.on("exit", (status) => resolve({ status, stdout, stderr }));
  });
}

function runCommand(command, args, env, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`command failed (${code}): ${output}`));
    });
  });
}

async function waitForHealth(
  port,
  timeoutMs = 20_000,
  expectedVersion = null,
  expectedReleaseId = null,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) {
        const body = await res.json();
        if (
          (!expectedVersion || body.version === expectedVersion) &&
          (!expectedReleaseId || body.releaseId === expectedReleaseId)
        ) {
          return body;
        }
      }
    } catch {
      // starting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `runtime did not become healthy (expected version=${expectedVersion ?? "any"}, release=${expectedReleaseId ?? "any"})`,
  );
}

async function waitForExit(child, timeoutMs = 10_000) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function stopPid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  for (let i = 0; i < 40; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // already gone
  }
}

describe("update target resolution", () => {
  it("uses the requested in-app release tag instead of an inherited slot pin", () => {
    expect(resolveUpdateTarget({
      MEDIA_RELEASE_TAG: "v1.1.7-beta.8",
      MEDIA_RELEASE_REF: "v1.1.7-beta.7",
      MEDIA_BRANCH: "main",
    })).toEqual({ releaseTag: "v1.1.7-beta.8", ref: "v1.1.7-beta.8" });
  });

  it("keeps explicit refs for manual deploys and defaults to main", () => {
    expect(resolveUpdateTarget({ MEDIA_RELEASE_REF: "v1.1.7-beta.7" })).toEqual({
      releaseTag: null,
      ref: "v1.1.7-beta.7",
    });
    expect(resolveUpdateTarget({ MEDIA_BRANCH: "beta" })).toEqual({
      releaseTag: null,
      ref: "beta",
    });
    expect(resolveUpdateTarget({})).toEqual({ releaseTag: null, ref: "main" });
  });
});

describe("release manager blue/green flow", () => {
  it("elects one slot supervisor when starts race over an empty stale lock", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-stale-slot-lock-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    fs.mkdirSync(home, { recursive: true });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const apiPort = publicPort + 100;
    const webPort = publicPort + 101;
    const lockDir = path.join(install, "data/.deploy/slots/blue.lock");
    fs.mkdirSync(lockDir, { recursive: true });
    const env = {
      ...process.env,
      HOME: home,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
    };
    const args = [
      path.join(install, "scripts/slot-supervisor.mjs"),
      "--root", install,
      "--slot", "blue",
      "--release-dir", install,
      "--api-port", String(apiPort),
      "--web-port", String(webPort),
      "--public-port", String(publicPort),
      "--public-prefix", "",
      "--release-id", "stale-lock-test",
    ];
    let output = "";
    const spawnSupervisor = () => {
      const child = spawn(process.execPath, args, {
        cwd: install,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk) => { output += chunk; });
      child.stderr.on("data", (chunk) => { output += chunk; });
      return child;
    };
    const supervisors = [spawnSupervisor(), spawnSupervisor()];

    try {
      const health = await waitForHealth(apiPort, 15_000, "1.0.0");
      expect(health.slot).toBe("blue");
      await Promise.race(supervisors.map((child) => waitForExit(child, 5_000)));
      const exited = supervisors.filter((child) => child.exitCode !== null);
      expect(exited).toHaveLength(1);
      expect(exited[0].exitCode).toBe(0);
      const active = supervisors.find((child) => child.exitCode === null);
      expect(active).toBeTruthy();
      expect(Number(fs.readFileSync(path.join(lockDir, "pid"), "utf8").trim())).toBe(active.pid);
      expect(output).not.toContain("ENOENT");
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- slot supervisors ---\n${output}`);
    } finally {
      for (const child of supervisors) {
        if (child.exitCode === null) child.kill("SIGTERM");
      }
      await Promise.all(supervisors.map((child) => waitForExit(child)));
    }
  }, 20_000);

  it("promotes, drains, syncs, and rolls back without replacing the gateway", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-e2e-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });

    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const baseEnv = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
      MEDIA_DRAIN_TIMEOUT_SECONDS: "2",
    };

    let runtime = spawn(
      process.execPath,
      [path.join(install, "scripts/runtime-supervisor.mjs")],
      { cwd: install, env: baseEnv, stdio: ["ignore", "pipe", "pipe"] },
    );
    let runtimeOutput = "";
    runtime.stdout.on("data", (chunk) => { runtimeOutput += chunk; });
    runtime.stderr.on("data", (chunk) => { runtimeOutput += chunk; });

    try {
      expect((await waitForHealth(publicPort)).version).toBe("1.0.0");
      const initialStatus = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          baseEnv,
          install,
        ),
      );
      const gatewayPid = initialStatus.gateway.pid;

      const source2 = path.join(install, "source-2");
      await writeStubApp(source2, "2.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...baseEnv, MEDIA_RELEASE_SOURCE_DIR: source2 },
        install,
      );
      expect((await waitForHealth(publicPort)).version).toBe("2.0.0");
      const status2 = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          baseEnv,
          install,
        ),
      );
      expect(status2.gateway.pid).toBe(gatewayPid);
      expect(status2.state.activeSlot).toBe("green");
      expect(status2.slots.blue).toBeNull();
      expect(JSON.parse(fs.readFileSync(path.join(install, "package.json"), "utf8")).version).toBe(
        "2.0.0",
      );
      expect(
        fs.readFileSync(path.join(install, "packages/web/app/media/types.ts"), "utf8"),
      ).toContain('"2.0.0"');

      const source3 = path.join(install, "source-3");
      await writeStubApp(source3, "3.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...baseEnv, MEDIA_RELEASE_SOURCE_DIR: source3 },
        install,
      );
      expect((await waitForHealth(publicPort)).version).toBe("3.0.0");

      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "rollback"],
        baseEnv,
        install,
      );
      expect((await waitForHealth(publicPort)).version).toBe("2.0.0");
      const rolledBack = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          baseEnv,
          install,
        ),
      );
      expect(rolledBack.gateway.pid).toBe(gatewayPid);

      runtime.kill("SIGTERM");
      await waitForExit(runtime);
      runtime = spawn(
        process.execPath,
        [path.join(install, "scripts/runtime-supervisor.mjs")],
        { cwd: install, env: baseEnv, stdio: ["ignore", "pipe", "pipe"] },
      );
      runtime.stdout.on("data", (chunk) => { runtimeOutput += chunk; });
      runtime.stderr.on("data", (chunk) => { runtimeOutput += chunk; });
      expect((await waitForHealth(publicPort)).version).toBe("2.0.0");

      const cold = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          baseEnv,
          install,
        ),
      );
      const activeSlot = cold.state.activeSlot;
      const firstSlotPid = cold.slots[activeSlot].pid;
      process.kill(firstSlotPid, "SIGKILL");
      await waitForHealth(publicPort, 15_000, "2.0.0");
      let replacementPid = 0;
      for (let i = 0; i < 60; i++) {
        const current = JSON.parse(
          await runCommand(
            process.execPath,
            [path.join(install, "scripts/release-manager.mjs"), "status"],
            baseEnv,
            install,
          ),
        );
        const candidatePid = current.slots[activeSlot]?.pid;
        if (candidatePid && candidatePid !== firstSlotPid) {
          replacementPid = candidatePid;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(replacementPid).toBeGreaterThan(0);
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- runtime ---\n${runtimeOutput}`);
    } finally {
      runtime.kill("SIGTERM");
      await waitForExit(runtime);
    }
  }, 40_000);

  it("adopts the stable gateway from a legacy listener without rebuilding the live tree", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-bootstrap-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });

    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const legacyServer = spawn(
      process.execPath,
      [
        "-e",
        `const http=require("node:http"); const s=http.createServer((q,r)=>{r.writeHead(200);r.end("legacy")}); s.listen(Number(process.argv[1]),"127.0.0.1"); process.on("SIGTERM",()=>s.close(()=>process.exit(0)));`,
        String(publicPort),
      ],
      { stdio: "ignore" },
    );
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${publicPort}/`)).ok) break;
      } catch {
        // starting
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
      MEDIA_DRAIN_TIMEOUT_SECONDS: "2",
    };

    const source = path.join(install, "source");
    await writeStubApp(source, "2.0.0", true);
    try {
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source },
        install,
      );
      expect((await waitForHealth(publicPort)).version).toBe("2.0.0");
      const status = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(status.state.activeSlot).toBe("green");
      expect(status.gateway.pid).toBeTypeOf("number");
      expect(JSON.parse(fs.readFileSync(path.join(install, "package.json"), "utf8")).version).toBe(
        "2.0.0",
      );

      const source3 = path.join(install, "source-3");
      await writeStubApp(source3, "3.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source3 },
        install,
      );
      expect((await waitForHealth(publicPort)).version).toBe("3.0.0");
      const status3 = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(status3.state.activeSlot).toBe("blue");
      expect(status3.state.slots.blue.apiPort).toBe(publicPort + 100);
    } finally {
      if (legacyServer.exitCode === null) legacyServer.kill("SIGKILL");
      const runtimePid = Number(
        (() => {
          try {
            return fs.readFileSync(path.join(home, ".config/media-app/media.pid"), "utf8");
          } catch {
            return "0";
          }
        })(),
      );
      if (Number.isInteger(runtimePid) && runtimePid > 0) {
        try {
          process.kill(runtimePid, "SIGTERM");
        } catch {
          // already stopped
        }
        for (let i = 0; i < 40; i++) {
          try {
            process.kill(runtimePid, 0);
          } catch {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    }
  }, 30_000);

  it("leaves the legacy server online when the candidate fails health checks", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-bad-candidate-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const legacyServer = spawn(
      process.execPath,
      [
        "-e",
        `const http=require("node:http"); const s=http.createServer((q,r)=>{r.writeHead(200);r.end("legacy")}); s.listen(Number(process.argv[1]),"127.0.0.1");`,
        String(publicPort),
      ],
      { stdio: "ignore" },
    );
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${publicPort}/`)).ok) break;
      } catch {
        // starting
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const source = path.join(install, "source");
    await writeStubApp(source, "2.0.0", true);
    fs.writeFileSync(path.join(source, ".stub-fail"), "");
    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
    };

    try {
      let failure = null;
      try {
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "update"],
          { ...env, MEDIA_RELEASE_SOURCE_DIR: source },
          install,
        );
      } catch (err) {
        failure = err;
      }
      expect(failure).toBeInstanceOf(Error);
      expect(failure.message).toContain("stub API failed with a deliberate error");
      expect(failure.message).toContain("API exited (1)");
      const saved = JSON.parse(
        fs.readFileSync(path.join(home, ".config", "media-app", "update-progress.json"), "utf8"),
      );
      expect(saved.phase).toBe("failed");
      expect(saved.error).toContain("stub API failed with a deliberate error");
      expect(saved.error).toContain("API exited (1)");
      expect(await (await fetch(`http://127.0.0.1:${publicPort}/`)).text()).toBe("legacy");
    } finally {
      if (legacyServer.exitCode === null) legacyServer.kill("SIGKILL");
    }
  }, 20_000);

  it("retries an unhealthy versioned release, then rolls back to the previous staged release without using root", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-failover-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
      MEDIA_DRAIN_TIMEOUT_SECONDS: "1",
      MEDIA_FAILOVER_TIMEOUT_SECONDS: "5",
      MEDIA_FAILOVER_COOLDOWN_SECONDS: "5",
      MEDIA_SLOT_RESTART_DELAY_MS: "30000",
    };
    const runtime = spawn(
      process.execPath,
      [path.join(install, "scripts/runtime-supervisor.mjs")],
      { cwd: install, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    runtime.stdout.on("data", (chunk) => { output += chunk; });
    runtime.stderr.on("data", (chunk) => { output += chunk; });

    try {
      await waitForHealth(publicPort, 20_000, "1.0.0");
      const source = path.join(install, "source");
      await writeStubApp(source, "2.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source },
        install,
      );
      await waitForHealth(publicPort, 20_000, "2.0.0");
      const before = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      const transientMarker = path.join(before.state.slots.green.releaseDir, ".stub-once");
      fs.writeFileSync(transientMarker, "");
      for (let attempt = 0; attempt < 100 && fs.existsSync(transientMarker); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(fs.existsSync(transientMarker)).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      expect((await waitForHealth(publicPort, 5_000, "2.0.0")).version).toBe("2.0.0");

      fs.writeFileSync(path.join(before.state.slots.green.releaseDir, ".stub-fail-once"), "");
      await stopPid(before.slots.green.pid);
      const activeReleaseId = before.state.slots.green.releaseId;
      await waitForHealth(publicPort, 20_000, null, activeReleaseId);
      const after = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(after.state.activeSlot).toBe("blue");
      expect(after.state.slots.blue.releaseId).toBe(activeReleaseId);
      expect(after.state.slots.blue.releaseDir).toBe(before.state.slots.green.releaseDir);
      expect(after.state.slots.blue.releaseDir).not.toBe(install);
      expect(after.gateway.pid).toBe(before.gateway.pid);

      // Publish one more version, then make it fail persistently. Retrying the
      // active release once is not enough in that case; the supervisor must roll
      // back to the previous immutable staged release and still avoid root.
      const previousStaged = after.state.slots[after.state.activeSlot];
      const source3 = path.join(install, "source-3");
      await writeStubApp(source3, "3.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source3 },
        install,
      );
      await waitForHealth(publicPort, 20_000, "3.0.0");
      const current = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      const failedSlot = current.state.activeSlot;
      const failedEntry = current.state.slots[failedSlot];
      const failedLive = current.slots[failedSlot];
      expect(failedEntry.releaseDir).not.toBe(install);
      expect(failedEntry.releaseDir).not.toBe(previousStaged.releaseDir);
      expect(failedLive.pid).toBeTypeOf("number");
      fs.writeFileSync(path.join(failedEntry.releaseDir, ".stub-fail"), "");
      await stopPid(failedLive.pid);

      await waitForHealth(publicPort, 20_000, "2.0.0", previousStaged.releaseId);
      const rolledBack = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      const activeAfterRollback = rolledBack.state.slots[rolledBack.state.activeSlot];
      expect(rolledBack.state.activeSlot).not.toBe(failedSlot);
      expect(activeAfterRollback.releaseId).toBe(previousStaged.releaseId);
      expect(activeAfterRollback.releaseDir).toBe(previousStaged.releaseDir);
      expect(activeAfterRollback.releaseDir).not.toBe(install);
      expect(activeAfterRollback.releaseDir).not.toBe(failedEntry.releaseDir);
      expect(rolledBack.gateway.pid).toBe(after.gateway.pid);
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- runtime ---\n${output}`);
    } finally {
      runtime.kill("SIGTERM");
      await waitForExit(runtime);
    }
  }, 45_000);

  it("brings the candidate online through the emergency gateway if supervision cannot start", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-emergency-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );

    const publicPort = await freePort();
    const legacyServer = spawn(
      process.execPath,
      [
        "-e",
        `const http=require("node:http"); const s=http.createServer((q,r)=>{r.writeHead(200);r.end("legacy")}); s.listen(Number(process.argv[1]),"127.0.0.1");`,
        String(publicPort),
      ],
      { stdio: "ignore" },
    );
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${publicPort}/`)).ok) break;
      } catch {
        // starting
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const source = path.join(install, "source");
    await writeStubApp(source, "2.0.0", true);
    fs.writeFileSync(path.join(source, "scripts/start-prod.sh"), "#!/usr/bin/env bash\nexit 1\n");
    fs.writeFileSync(path.join(source, "scripts/runtime-supervisor.mjs"), "process.exit(1);\n");
    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
      MEDIA_RUNTIME_START_TIMEOUT_SECONDS: "2",
      MEDIA_GATEWAY_FALLBACK_TIMEOUT_SECONDS: "8",
      MEDIA_LEGACY_RESTORE_TIMEOUT_SECONDS: "2",
      MEDIA_DRAIN_TIMEOUT_SECONDS: "1",
    };

    try {
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source },
        install,
      );
      expect((await waitForHealth(publicPort, 10_000, "2.0.0")).version).toBe("2.0.0");
      const status = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(status.gateway.pid).toBeTypeOf("number");
      await stopPid(status.gateway.pid);
      await stopPid(status.slots.green.pid);
    } catch (err) {
      const mediaLog = (() => {
        try { return fs.readFileSync(path.join(home, ".config/media-app/media.log"), "utf8"); }
        catch { return ""; }
      })();
      const slotLog = (() => {
        try { return fs.readFileSync(path.join(home, ".config/media-app/slot-green.log"), "utf8"); }
        catch { return ""; }
      })();
      throw new Error(`${err instanceof Error ? err.message : err}\n--- media ---\n${mediaLog}\n--- slot ---\n${slotLog}`);
    } finally {
      if (legacyServer.exitCode === null) legacyServer.kill("SIGKILL");
    }
  }, 30_000);

  it("restarts the runtime automatically when launched through the service loop", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-service-loop-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );
    const publicPort = await freePort();
    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
    };
    const service = spawn(
      "/bin/bash",
      [path.join(install, "scripts/start-prod.sh")],
      { cwd: install, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    service.stdout.on("data", (chunk) => { output += chunk; });
    service.stderr.on("data", (chunk) => { output += chunk; });
    let duplicate = null;
    try {
      await waitForHealth(publicPort, 20_000, "1.0.0");
      duplicate = spawn(
        "/bin/bash",
        [path.join(install, "scripts/start-prod.sh")],
        { cwd: install, env, stdio: "ignore" },
      );
      await waitForExit(duplicate, 5_000);
      expect(duplicate.exitCode).toBe(0);

      const lockFile = path.join(install, "data/.deploy/runtime.lock/pid");
      const firstPid = Number(fs.readFileSync(lockFile, "utf8").trim());
      process.kill(firstPid, "SIGKILL");
      let secondPid = 0;
      for (let i = 0; i < 80; i++) {
        try {
          const candidate = Number(fs.readFileSync(lockFile, "utf8").trim());
          if (candidate && candidate !== firstPid) {
            process.kill(candidate, 0);
            secondPid = candidate;
            break;
          }
        } catch {
          // restarting
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(secondPid).toBeGreaterThan(0);
      await waitForHealth(publicPort, 10_000, "1.0.0");
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : err}\n--- service ---\n${output}`);
    } finally {
      if (duplicate && duplicate.exitCode === null) duplicate.kill("SIGKILL");
      service.kill("SIGTERM");
      await waitForExit(service);
      const runtimePid = (() => {
        try {
          return Number(fs.readFileSync(path.join(install, "data/.deploy/runtime.lock/pid"), "utf8"));
        } catch {
          return 0;
        }
      })();
      await stopPid(runtimePid);
    }
  }, 25_000);

  it("keeps each slot's public prefix through rebuild, promotion, and rollback", async () => {
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "media-release-prefix-"));
    tempRoots.push(install);
    const home = path.join(install, "home");
    const fakeBin = path.join(install, "bin");
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    const fakePnpm = path.join(fakeBin, "pnpm");
    fs.writeFileSync(fakePnpm, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    await writeStubApp(install, "1.0.0", true);
    fs.mkdirSync(path.join(install, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(install, "config.yaml"),
      "server:\n  port: 8096\n  host: 127.0.0.1\n\ndata_dir: ./data\n",
    );
    const publicPort = await freePort();
    const env = {
      ...process.env,
      HOME: home,
      PATH: `${fakeBin}:${process.env.PATH}`,
      PNPM_BIN: fakePnpm,
      MEDIA_INSTALL_DIR: install,
      MEDIA_PORT: String(publicPort),
      MEDIA_SLOT_PORT_BASE: String(publicPort + 100),
      MEDIA_DRAIN_TIMEOUT_SECONDS: "1",
    };
    const runtime = spawn(
      process.execPath,
      [path.join(install, "scripts/runtime-supervisor.mjs")],
      { cwd: install, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    try {
      await waitForHealth(publicPort, 20_000, "1.0.0");
      const source = path.join(install, "source");
      await writeStubApp(source, "2.0.0", true);
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "update"],
        { ...env, MEDIA_RELEASE_SOURCE_DIR: source },
        install,
      );
      await waitForHealth(publicPort, 20_000, "2.0.0");
      const before = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      const gatewayPid = before.gateway.pid;

      fs.writeFileSync(
        path.join(install, "config.yaml"),
        "server:\n  port: 8096\n  host: 127.0.0.1\n  public_prefix: /media-app\n\ndata_dir: ./data\n",
      );
      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "restart", "--rebuild"],
        env,
        install,
      );
      expect((await waitForHealth(publicPort, 20_000, "2.0.0")).version).toBe("2.0.0");
      const prefixed = await fetch(`http://127.0.0.1:${publicPort}/`, { redirect: "manual" });
      expect(prefixed.status).toBe(302);
      expect(prefixed.headers.get("location")).toBe("/media-app/");
      const prefixedStatus = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(prefixedStatus.state.publicPrefix).toBe("/media-app");
      expect(prefixedStatus.gateway.pid).toBe(gatewayPid);

      await runCommand(
        process.execPath,
        [path.join(install, "scripts/release-manager.mjs"), "rollback"],
        env,
        install,
      );
      await waitForHealth(publicPort, 20_000, "2.0.0");
      const rolledBack = await fetch(`http://127.0.0.1:${publicPort}/`, { redirect: "manual" });
      expect(rolledBack.status).toBe(200);
      const rolledBackStatus = JSON.parse(
        await runCommand(
          process.execPath,
          [path.join(install, "scripts/release-manager.mjs"), "status"],
          env,
          install,
        ),
      );
      expect(rolledBackStatus.state.publicPrefix).toBe("");
      expect(rolledBackStatus.gateway.pid).toBe(gatewayPid);
    } finally {
      runtime.kill("SIGTERM");
      await waitForExit(runtime);
    }
  }, 30_000);
});
