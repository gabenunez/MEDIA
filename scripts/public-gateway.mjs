#!/usr/bin/env node
/**
 * Public front door when MEDIA_PUBLIC_PREFIX is set.
 * - Redirects / → {prefix}/ (preserves query string)
 * - Sends {prefix}/api/* and unprefixed /api/* (Android TV pairing) straight to
 *   Fastify when MEDIA_API_UPSTREAM_PORT is set, so stream/HLS bytes skip the
 *   Next rewrite proxy
 * - Proxies everything else to the Next standalone server on 127.0.0.1
 *
 * Must not impose request timeouts: stream/HLS traffic also flows through here.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  atomicWriteJson,
  gatewayRouteForState,
  normalizePublicPrefix,
} from "./lib/release-runtime.mjs";

export { normalizePublicPrefix };

const DROP_REQUEST_HEADERS = new Set(["connection", "keep-alive", "proxy-connection"]);
const DROP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  // Node will set these appropriately when piping the upstream body.
  "transfer-encoding",
]);

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Decide where a request goes.
 * Works on the raw request URL so query strings and percent-encoding reach
 * the upstream exactly as the client sent them.
 *
 * @returns {{ kind: "redirect", location: string }
 *   | { kind: "api", path: string }
 *   | { kind: "web", path: string }}
 */
export function resolveRoute(rawUrl, { publicPrefix = "", apiEnabled = false } = {}) {
  const url = rawUrl || "/";
  const queryIndex = url.indexOf("?");
  const pathname = queryIndex === -1 ? url : url.slice(0, queryIndex);
  const search = queryIndex === -1 ? "" : url.slice(queryIndex);

  if (publicPrefix && (pathname === "/" || pathname === "")) {
    return { kind: "redirect", location: `${publicPrefix}/${search}` };
  }

  if (apiEnabled) {
    if (publicPrefix && pathname.startsWith(`${publicPrefix}/`)) {
      // Fastify routes live at /api/*; Next's rewrite dropped the basePath too.
      const unprefixed = pathname.slice(publicPrefix.length);
      if (isApiPath(unprefixed)) {
        return { kind: "api", path: `${unprefixed}${search}` };
      }
    } else if (isApiPath(pathname)) {
      return { kind: "api", path: url };
    }
  }

  return { kind: "web", path: url };
}

function filterHeaders(source, drop) {
  /** @type {Record<string, string | string[] | undefined>} */
  const out = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (drop.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

function isLoopbackAddress(address) {
  const value = String(address || "").replace(/^::ffff:/, "");
  return value === "127.0.0.1" || value === "::1";
}

function stripForwardingHeaders(headers) {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (lower === "forwarded" || lower.startsWith("x-forwarded-")) {
      delete headers[key];
    }
  }
}

/**
 * Headers for the upstream web or API hop. Preserve proxy metadata only when
 * this gateway itself received the request from a local reverse proxy. Direct
 * clients cannot spoof X-Forwarded-* to bypass login or PIN rate limits.
 */
export function apiRequestHeaders(req) {
  const headers = filterHeaders(req.headers, DROP_REQUEST_HEADERS);
  const remote = req.socket?.remoteAddress || "";
  const fromTrustedProxy = isLoopbackAddress(remote);
  if (!fromTrustedProxy) stripForwardingHeaders(headers);

  if (!headers["x-forwarded-host"] && req.headers.host) {
    headers["x-forwarded-host"] = req.headers.host;
  }
  if (!headers["x-forwarded-proto"]) {
    headers["x-forwarded-proto"] = req.socket?.encrypted ? "https" : "http";
  }
  if (remote) {
    const prior = fromTrustedProxy ? headers["x-forwarded-for"] : null;
    headers["x-forwarded-for"] = prior ? `${prior}, ${remote}` : remote;
  }
  return headers;
}

function proxy(req, res, { port, path, headers, onStart, onEnd }) {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onEnd?.();
  };
  onStart?.();

  const upstream = http.request(
    {
      hostname: "127.0.0.1",
      port,
      path,
      method: req.method,
      // Keep transfer-encoding / content-length so chunked POST bodies stay valid.
      headers,
      timeout: 0,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, filterHeaders(upRes.headers, DROP_RESPONSE_HEADERS));
      upRes.pipe(res);
      upRes.once("end", finish);
      upRes.once("close", finish);
    },
  );

  upstream.on("timeout", () => {
    upstream.destroy(new Error("upstream timeout"));
  });

  upstream.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end(`Bad gateway: ${err.message}`);
    finish();
  });

  req.on("aborted", () => {
    upstream.destroy();
  });
  res.on("close", () => {
    if (!res.writableEnded) upstream.destroy();
    finish();
  });

  req.pipe(upstream);
}

export function createGateway({
  webPort,
  apiPort,
  publicPrefix = "",
  getRoute,
  activeRequests,
}) {
  const staticRoute = {
    slot: "static",
    webPort,
    apiPort,
    publicPrefix: normalizePublicPrefix(publicPrefix),
  };
  const currentRoute = () => {
    const dynamic = getRoute?.();
    if (dynamic) return dynamic;
    if (getRoute) return null;
    return staticRoute;
  };

  const track = (slot, delta) => {
    if (!activeRequests || !slot) return;
    const next = Math.max(0, (activeRequests.get(slot) || 0) + delta);
    if (next === 0) activeRequests.delete(slot);
    else activeRequests.set(slot, next);
  };

  const server = http.createServer((req, res) => {
    if (!req.url || !req.url.startsWith("/")) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad request");
      return;
    }
    const upstreams = currentRoute();
    if (!upstreams) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "1" });
      res.end("MEDIA! is starting");
      return;
    }
    const configuredPrefix = normalizePublicPrefix(upstreams.publicPrefix);
    const configuredApiPort = Number(upstreams.apiPort);
    const apiEnabled = Number.isFinite(configuredApiPort) && configuredApiPort > 0;
    const route = resolveRoute(req.url, { publicPrefix: configuredPrefix, apiEnabled });

    if (route.kind === "redirect") {
      res.writeHead(302, { Location: route.location, "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (route.kind === "api") {
      const slot = upstreams.slot || "static";
      proxy(req, res, {
        port: configuredApiPort,
        path: route.path,
        headers: apiRequestHeaders(req),
        onStart: () => track(slot, 1),
        onEnd: () => track(slot, -1),
      });
      return;
    }

    const slot = upstreams.slot || "static";
    proxy(req, res, {
      port: Number(upstreams.webPort),
      path: route.path,
      headers: apiRequestHeaders(req),
      onStart: () => track(slot, 1),
      onEnd: () => track(slot, -1),
    });
  });

  // Never time out a long movie or HLS response, but keep a finite bound on
  // receiving request headers so unauthenticated clients cannot hold sockets
  // open indefinitely before authentication runs.
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;
  server.timeout = 0;
  server.keepAliveTimeout = 65_000;

  return server;
}

export function readGatewayRouteFromState(stateFile) {
  const state = readActiveStateFromPath(stateFile);
  return gatewayRouteForState(state);
}

function readActiveStateFromPath(stateFile) {
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {
    return null;
  }
}

function createManagedGateway({ stateFile, controlSocket, infoFile, host, publicPort }) {
  let route = readGatewayRouteFromState(stateFile);
  let routeError = route ? null : "Active release state is unavailable";
  const activeRequests = new Map();

  const reload = () => {
    const next = readGatewayRouteFromState(stateFile);
    if (!next) {
      routeError = "Active release state is unavailable";
      throw new Error(routeError);
    }
    route = next;
    routeError = null;
    return route;
  };

  const server = createGateway({
    getRoute: () => route,
    activeRequests,
  });

  const statusPayload = () => ({
    ok: true,
    pid: process.pid,
    host,
    publicPort,
    activeSlot: route?.slot ?? null,
    generation: route?.generation ?? 0,
    route,
    routeError,
    activeRequests: Object.fromEntries(activeRequests.entries()),
    startedAt: new Date().toISOString(),
  });

  let controlServer = null;
  const startControl = () => new Promise((resolve, reject) => {
    if (!controlSocket) {
      resolve();
      return;
    }
    try {
      fs.rmSync(controlSocket, { force: true });
      fs.mkdirSync(path.dirname(controlSocket), { recursive: true });
    } catch {
      // listen will report the real error
    }
    controlServer = http.createServer((req, res) => {
      if (req.url === "/status" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(statusPayload()));
        return;
      }
      if (req.url === "/reload" && req.method === "POST") {
        try {
          const next = reload();
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, ...statusPayload(), activeSlot: next.slot }));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
        }
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });
    controlServer.on("error", reject);
    controlServer.listen(controlSocket, () => {
      try {
        fs.chmodSync(controlSocket, 0o600);
      } catch {
        // best effort
      }
      resolve();
    });
  });

  const cleanup = () => {
    try {
      controlServer?.close();
    } catch {
      // ignore
    }
    if (controlSocket) {
      try {
        fs.rmSync(controlSocket, { force: true });
      } catch {
        // ignore
      }
    }
    if (infoFile) {
      try {
        fs.rmSync(infoFile, { force: true });
      } catch {
        // ignore
      }
    }
  };

  return {
    server,
    startControl,
    reload,
    statusPayload,
    cleanup,
  };
}

// Compare real paths: start-prod.sh may launch us through a symlinked install
// dir (e.g. macOS /var → /private/var), while import.meta.url is always real.
function isRunDirectly() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

function listenWithRetry(server, port, host, maxWaitMs = 60_000) {
  const deadline = Date.now() + maxWaitMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const onError = (err) => {
        server.removeListener("listening", onListening);
        if (err?.code === "EADDRINUSE" && Date.now() < deadline) {
          setTimeout(attempt, 200);
          return;
        }
        reject(err);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      try {
        server.listen(port, host);
      } catch (err) {
        onError(err);
      }
    };
    attempt();
  });
}

const isMain = isRunDirectly();

if (isMain) {
  const publicPort = Number(process.env.MEDIA_GATEWAY_PORT || process.env.PORT || "1818");
  const host = process.env.MEDIA_HOST || "0.0.0.0";
  const stateFile = process.env.MEDIA_ACTIVE_STATE_FILE || "";
  const controlSocket = process.env.MEDIA_GATEWAY_CONTROL_SOCKET || "";
  const infoFile = process.env.MEDIA_GATEWAY_INFO_FILE || "";

  if (stateFile) {
    const managed = createManagedGateway({ stateFile, controlSocket, infoFile, host, publicPort });
    managed.startControl()
      .then(() => listenWithRetry(managed.server, publicPort, host))
      .then(() => {
        const status = managed.statusPayload();
        if (infoFile) atomicWriteJson(infoFile, status);
        console.log(
          `MEDIA! gateway on http://${host}:${status.publicPort} → ` +
            (status.route
              ? `${status.route.slot} (web :${status.route.webPort}, api :${status.route.apiPort})`
              : "waiting for active release"),
        );
        fs.watchFile(stateFile, { interval: 500 }, () => {
          try {
            managed.reload();
          } catch {
            // keep serving the previous healthy route
          }
        });
      })
      .catch((err) => {
        console.error("MEDIA! gateway failed to start:", err);
        managed.cleanup();
        process.exit(1);
      });

    const shutdown = () => {
      fs.unwatchFile(stateFile);
      managed.cleanup();
      managed.server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    process.once("SIGHUP", () => {
      try {
        managed.reload();
      } catch (err) {
        console.warn("MEDIA! gateway reload failed:", err instanceof Error ? err.message : err);
      }
    });

    const parentPid = Number(process.env.MEDIA_GATEWAY_PARENT_PID || 0);
    if (Number.isInteger(parentPid) && parentPid > 0) {
      const parentWatch = setInterval(() => {
        try {
          process.kill(parentPid, 0);
        } catch {
          shutdown();
        }
      }, 500);
      parentWatch.unref();
    }
  } else {
    const webPort = Number(process.env.MEDIA_WEB_UPSTREAM_PORT || "8098");
    const apiPort = Number(process.env.MEDIA_API_UPSTREAM_PORT || "");
    const publicPrefix = normalizePublicPrefix(process.env.MEDIA_PUBLIC_PREFIX);

    const server = createGateway({ webPort, apiPort, publicPrefix });
    listenWithRetry(server, publicPort, host)
      .then(() => {
        const apiNote = apiPort > 0 ? `, /api → 127.0.0.1:${apiPort}` : "";
        console.log(
          `MEDIA! gateway on http://${host}:${publicPort} → 127.0.0.1:${webPort}${apiNote}` +
            (publicPrefix ? ` (root → ${publicPrefix}/)` : ""),
        );
      })
      .catch((err) => {
        console.error("MEDIA! gateway failed to start:", err);
        process.exit(1);
      });
  }
}
