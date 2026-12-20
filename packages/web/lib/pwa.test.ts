import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  cacheAuthStatus,
  isIosDevice,
  isStandalonePwa,
  readCachedAuthStatus,
  shouldOfferPwaInstall,
  supportsOfflineDownloads,
} from "./pwa";

describe("isIosDevice", () => {
  it("detects iPhone user agents", () => {
    const original = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15",
    });
    expect(isIosDevice()).toBe(true);
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: original,
    });
  });
});

describe("isMobileClient", () => {
  it("treats Android phones as mobile", async () => {
    const { isMobileClient } = await import("./pwa");
    const original = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36",
    });
    expect(isMobileClient()).toBe(true);
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: original,
    });
  });

  it("does not treat desktop Chrome as mobile", async () => {
    const { isMobileClient } = await import("./pwa");
    const original = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    });
    expect(isMobileClient()).toBe(false);
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: original,
    });
  });
});

describe("supportsOfflineDownloads", () => {
  it("uses direct downloads instead of the offline library on iPhone", () => {
    const original = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15",
    });
    expect(supportsOfflineDownloads()).toBe(false);
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: original,
    });
  });

  it("keeps the offline library on Android phones", async () => {
    const { supportsOfflineDownloads } = await import("./pwa");
    const original = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36",
    });
    expect(supportsOfflineDownloads()).toBe(true);
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: original,
    });
  });
});

describe("standalone / install offer", () => {
  it("does not offer install when already standalone", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) =>
      ({
        matches: query.includes("standalone"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
        onchange: null,
      })) as unknown as typeof window.matchMedia;
    expect(isStandalonePwa()).toBe(true);
    expect(shouldOfferPwaInstall()).toBe(false);
    window.matchMedia = matchMedia;
  });
});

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
  });
});
