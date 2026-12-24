import { describe, expect, it } from "vitest";
import {
  applyCastCorsHeaders,
  applySecurityHeaders,
  isCrossSiteWrite,
  redactSensitiveUrl,
} from "./http-security.js";

const write = (
  headers: Record<string, string | string[] | undefined>,
  protocol: "http" | "https" = "http",
  method = "POST",
) => isCrossSiteWrite({ method, headers, protocol });

describe("isCrossSiteWrite", () => {
  it("blocks browser writes marked cross-site or same-site", () => {
    expect(write({ host: "media.example", "sec-fetch-site": "cross-site" })).toBe(true);
    expect(write({ host: "media.example", "sec-fetch-site": "same-site" })).toBe(true);
    expect(write({ host: "media.example", "sec-fetch-site": "same-origin" })).toBe(false);
  });

  it("trusts browser-controlled same-origin metadata when a proxy rewrites Host", () => {
    expect(
      write({
        host: "127.0.0.1:8096",
        origin: "https://dotpeenge.example",
        "sec-fetch-site": "same-origin",
      }),
    ).toBe(false);
    expect(
      write({
        host: "127.0.0.1:8096",
        origin: "https://dotpeenge.example",
        "sec-fetch-site": "cross-site",
      }),
    ).toBe(true);
  });

  it("compares Origin to the forwarded public origin", () => {
    expect(
      write({
        host: "127.0.0.1:8097",
        "x-forwarded-host": "media.example",
        "x-forwarded-proto": "https",
        origin: "https://media.example",
      }),
    ).toBe(false);
    expect(
      write({
        host: "127.0.0.1:8097",
        "x-forwarded-host": "media.example",
        "x-forwarded-proto": "https",
        origin: "https://evil.example",
      }),
    ).toBe(true);
    expect(write({ host: "media.example", origin: "null" })).toBe(true);
  });

  it("keeps native and command-line clients working", () => {
    expect(write({ host: "media.example" })).toBe(false);
    expect(write({ host: "media.example", origin: "https://media.example" }, "https")).toBe(false);
    expect(write({ "sec-fetch-site": "cross-site" }, "http", "GET")).toBe(false);
  });
});


describe("security response headers", () => {
  function replySpy() {
    const headers = new Map<string, string>();
    let credentialsRemoved = false;
    return {
      headers,
      get credentialsRemoved() { return credentialsRemoved; },
      header(name: string, value: string) { headers.set(name.toLowerCase(), value); return this; },
      removeHeader(name: string) { if (name === "access-control-allow-credentials") credentialsRemoved = true; },
    };
  }

  it("sets browser isolation and transport headers on HTTPS", () => {
    const reply = replySpy();
    applySecurityHeaders(reply as never, true);
    expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
    expect(reply.headers.get("x-frame-options")).toBe("DENY");
    expect(reply.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(reply.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  it("allows credential-free wildcard CORS only for media helpers", () => {
    const reply = replySpy();
    applyCastCorsHeaders(reply as never);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    expect(reply.credentialsRemoved).toBe(true);
  });
});


describe("redactSensitiveUrl", () => {
  it("removes cast and API credentials from logged query strings", () => {
    expect(
      redactSensitiveUrl("/api/stream/12?type=movie&castToken=secret&key=abc&api_key=xyz"),
    ).toBe("/api/stream/12?type=movie&castToken=REDACTED&key=REDACTED&api_key=REDACTED");
  });
});
