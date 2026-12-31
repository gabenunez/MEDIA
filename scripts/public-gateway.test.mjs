import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  apiRequestHeaders,
  createGateway,
  normalizePublicPrefix,
  resolveRoute,
} from "./public-gateway.mjs";

describe("running the gateway script", () => {
  it("starts listening when launched through a symlinked install dir", async () => {
    const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gateway-link-"));
    const linkedDir = path.join(tmp, "scripts");
    fs.symlinkSync(scriptsDir, linkedDir, "dir");

    const child = spawn(process.execPath, [path.join(linkedDir, "public-gateway.mjs")], {
      env: {
        ...process.env,
        MEDIA_HOST: "127.0.0.1",
        MEDIA_GATEWAY_PORT: "0",
        MEDIA_WEB_UPSTREAM_PORT: "1",
        MEDIA_PUBLIC_PREFIX: "/media-app",
      },
    });
    try {
      const output = await new Promise((resolve, reject) => {
        let text = "";
        const timer = setTimeout(() => reject(new Error(`no listen line: ${text}`)), 5000);
        child.stdout.on("data", (chunk) => {
          text += chunk;
          if (text.includes("gateway on")) {
            clearTimeout(timer);
            resolve(text);
          }
        });
        child.on("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`gateway exited early (${code}): ${text}`));
        });
      });
      expect(output).toContain("MEDIA! gateway on");
    } finally {
      child.kill();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

const withPrefix = { publicPrefix: "/media-app", apiEnabled: true };

describe("gateway socket policy", () => {
  it("bounds request headers while allowing long-lived streamed responses", () => {
    const server = createGateway({ webPort: 1, apiPort: 0 });
    expect(server.headersTimeout).toBe(60_000);
    expect(server.requestTimeout).toBe(0);
    expect(server.timeout).toBe(0);
  });
});

describe("normalizePublicPrefix", () => {
  it("normalizes slashes and empty values", () => {
    expect(normalizePublicPrefix("media-app/")).toBe("/media-app");
    expect(normalizePublicPrefix("/media-app")).toBe("/media-app");
    expect(normalizePublicPrefix("/")).toBe("");
    expect(normalizePublicPrefix(undefined)).toBe("");
  });
});

describe("resolveRoute", () => {
  it("redirects the origin root into the prefix, keeping the query", () => {
    expect(resolveRoute("/?a=1", withPrefix)).toEqual({
      kind: "redirect",
      location: "/media-app/?a=1",
    });
  });

  it("sends prefixed API calls to Fastify without the prefix", () => {
    expect(resolveRoute("/media-app/api/stream/12?type=movie&castToken=a%2Bb", withPrefix)).toEqual({
      kind: "api",
      path: "/api/stream/12?type=movie&castToken=a%2Bb",
    });
    expect(resolveRoute("/media-app/api", withPrefix)).toEqual({ kind: "api", path: "/api" });
  });

  it("keeps unprefixed /api reachable for Android TV pairing", () => {
    expect(resolveRoute("/api/auth/status", withPrefix)).toEqual({
      kind: "api",
      path: "/api/auth/status",
    });
  });

  it("leaves pages, Next assets, and look-alike paths on Next", () => {
    for (const url of [
      "/media-app/",
      "/media-app/media/12/",
      "/media-app/_next/image?url=%2Fapi%2Fimages%2Fa.jpg&w=640&q=75",
      "/media-app/internal/revalidate/",
      "/media-app/apix",
      "/media-app/api-docs",
      "/apix",
      "/other/api/health",
    ]) {
      expect(resolveRoute(url, withPrefix)).toEqual({ kind: "web", path: url });
    }
  });

  it("keeps the old all-to-Next behavior when no API port is configured", () => {
    expect(resolveRoute("/media-app/api/health", { publicPrefix: "/media-app" })).toEqual({
      kind: "web",
      path: "/media-app/api/health",
    });
  });
});

describe("apiRequestHeaders", () => {
  const req = (headers, socket = { remoteAddress: "192.168.1.20" }) => ({ headers, socket });

  it("fills forwarded headers for direct LAN clients", () => {
    const out = apiRequestHeaders(req({ host: "10.0.0.8:8096", connection: "keep-alive" }));
    expect(out["x-forwarded-host"]).toBe("10.0.0.8:8096");
    expect(out["x-forwarded-proto"]).toBe("http");
    expect(out["x-forwarded-for"]).toBe("192.168.1.20");
    expect(out.connection).toBeUndefined();
  });

  it("drops spoofed forwarding headers from direct clients", () => {
    const out = apiRequestHeaders(
      req(
        {
          host: "10.0.0.8:8096",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "https",
          "x-forwarded-for": "198.51.100.99",
          forwarded: "for=198.51.100.99;proto=https",
        },
        { remoteAddress: "192.168.1.20", encrypted: false },
      ),
    );
    expect(out["x-forwarded-host"]).toBe("10.0.0.8:8096");
    expect(out["x-forwarded-proto"]).toBe("http");
    expect(out["x-forwarded-for"]).toBe("192.168.1.20");
    expect(out.forwarded).toBeUndefined();
  });

  it("keeps what an outer HTTPS proxy already set", () => {
    const out = apiRequestHeaders(
      req(
        {
          host: "127.0.0.1:8096",
          "x-forwarded-host": "media.example.com",
          "x-forwarded-proto": "https",
          "x-forwarded-for": "203.0.113.5",
        },
        { remoteAddress: "127.0.0.1" },
      ),
    );
    expect(out["x-forwarded-host"]).toBe("media.example.com");
    expect(out["x-forwarded-proto"]).toBe("https");
    expect(out["x-forwarded-for"]).toBe("203.0.113.5, 127.0.0.1");
  });
});

function freePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function stubServer(label) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(`${label}:${req.url}`);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: typeof address === "object" && address ? address.port : 0 });
    });
  });
}

function reloadGatewaySocket(socketPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: "/reload", method: "POST" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        if ((res.statusCode || 500) >= 400) reject(new Error(body));
        else resolve(JSON.parse(body));
      });
    });
    req.on("error", reject);
    req.end();
  });
}

describe("managed gateway promotion", () => {
  it("switches traffic to a healthy slot without restarting the listener", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gateway-managed-"));
    const stateFile = path.join(tmp, "active.json");
    const socketPath = path.join(tmp, "gateway.sock");
    const infoFile = path.join(tmp, "gateway.json");
    const publicPort = await freePort();
    const blueApi = await stubServer("blue-api");
    const blueWeb = await stubServer("blue-web");
    const greenApi = await stubServer("green-api");
    const greenWeb = await stubServer("green-web");
    const writeState = (activeSlot, generation) => {
      const payload = {
        generation,
        activeSlot,
        publicPrefix: "",
        slots: {
          blue: { apiPort: blueApi.port, webPort: blueWeb.port },
          green: { apiPort: greenApi.port, webPort: greenWeb.port },
        },
      };
      const tmpFile = `${stateFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(payload));
      fs.renameSync(tmpFile, stateFile);
    };
    writeState("blue", 1);

    const child = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "public-gateway.mjs")], {
      env: {
        ...process.env,
        MEDIA_HOST: "127.0.0.1",
        MEDIA_GATEWAY_PORT: String(publicPort),
        MEDIA_ACTIVE_STATE_FILE: stateFile,
        MEDIA_GATEWAY_CONTROL_SOCKET: socketPath,
        MEDIA_GATEWAY_INFO_FILE: infoFile,
      },
    });

    try {
      let body = "";
      for (let i = 0; i < 60; i++) {
        try {
          body = await (await fetch(`http://127.0.0.1:${publicPort}/api/health`)).text();
          if (body === "blue-api:/api/health") break;
        } catch {
          // starting
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(body).toBe("blue-api:/api/health");
      expect(await (await fetch(`http://127.0.0.1:${publicPort}/page`)).text()).toBe(
        "blue-web:/page",
      );

      writeState("green", 2);
      await reloadGatewaySocket(socketPath);

      expect(await (await fetch(`http://127.0.0.1:${publicPort}/api/health`)).text()).toBe(
        "green-api:/api/health",
      );
      expect(await (await fetch(`http://127.0.0.1:${publicPort}/page`)).text()).toBe(
        "green-web:/page",
      );
      expect(child.exitCode).toBeNull();
    } finally {
      child.kill("SIGTERM");
      for (const stub of [blueApi, blueWeb, greenApi, greenWeb]) stub.server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("keeps retrying the public listener until a restarting stack releases the port", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gateway-retry-"));
    const stateFile = path.join(tmp, "active.json");
    const socketPath = path.join(tmp, "gateway.sock");
    const infoFile = path.join(tmp, "gateway.json");
    const publicPort = await freePort();
    const blueApi = await stubServer("blue-api");
    const blueWeb = await stubServer("blue-web");
    fs.writeFileSync(
      stateFile,
      JSON.stringify({
        generation: 1,
        activeSlot: "blue",
        publicPrefix: "",
        slots: { blue: { apiPort: blueApi.port, webPort: blueWeb.port } },
      }),
    );
    const blocker = http.createServer((req, res) => {
      res.writeHead(200);
      res.end("old");
    });
    await new Promise((resolve, reject) => {
      blocker.once("error", reject);
      blocker.listen(publicPort, "127.0.0.1", resolve);
    });

    const child = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "public-gateway.mjs")], {
      env: {
        ...process.env,
        MEDIA_HOST: "127.0.0.1",
        MEDIA_GATEWAY_PORT: String(publicPort),
        MEDIA_ACTIVE_STATE_FILE: stateFile,
        MEDIA_GATEWAY_CONTROL_SOCKET: socketPath,
        MEDIA_GATEWAY_INFO_FILE: infoFile,
      },
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(child.exitCode).toBeNull();
      await new Promise((resolve) => blocker.close(resolve));
      let body = "";
      for (let i = 0; i < 60; i++) {
        try {
          body = await (await fetch(`http://127.0.0.1:${publicPort}/api/health`)).text();
          if (body === "blue-api:/api/health") break;
        } catch {
          // waiting for retry
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(body).toBe("blue-api:/api/health");
    } finally {
      child.kill("SIGTERM");
      blueApi.server.close();
      blueWeb.server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
