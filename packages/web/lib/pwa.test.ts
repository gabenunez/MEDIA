import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  cacheAuthStatus,
  readCachedAuthStatus,
} from "./pwa";

describe("cached auth status", () => {
  it("round-trips the last known gate state", () => {
    cacheAuthStatus({ required: true, authenticated: true });
    expect(readCachedAuthStatus()).toEqual({
      required: true,
      authenticated: true,
    });
  });
});

describe("service worker cache versioning", () => {
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  it("versions the cache by release and bypasses client-router payloads", () => {
    const source = readFileSync(path.join(webRoot, "public/sw.js"), "utf8");
    expect(source).toContain('searchParams.get("v")');
    expect(source).toContain("media-pwa-${APP_VERSION}");
    expect(source).toContain('request.headers.has("rsc")');
    expect(source).toContain('url.searchParams.has("_rsc")');
  });

  it("registers the current release, checks for updates, and reloads on replacement", () => {
    const source = readFileSync(path.join(webRoot, "components/pwa-register.tsx"), "utf8");
    expect(source).toContain("/sw.js?v=${encodeURIComponent(APP_VERSION)}");
    expect(source).toContain('updateViaCache: "none"');
    expect(source).toContain("registration.update()");
    expect(source).toContain('addEventListener("controllerchange"');
    expect(source).toContain("window.location.reload()");
    expect(source).toContain('withBasePath("/api/health")');
    expect(source).toContain("shouldReloadForServerVersion(APP_VERSION, payload.version)");
    expect(source).toContain("CLIENT_VERSION_POLL_MS");
  });
});
