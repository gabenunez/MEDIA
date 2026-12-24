import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  gatewayRouteForState,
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
