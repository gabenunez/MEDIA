import { describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { FastifyRequest } from "fastify";
import { getCastBaseUrl, listenHost, toAbsoluteUrl, withPublicPrefix } from "./network.js";

describe("listenHost", () => {
  it("keeps the API-only process on loopback regardless of server.host", () => {
    expect(listenHost("0.0.0.0", true)).toBe("127.0.0.1");
    expect(listenHost(undefined, true)).toBe("127.0.0.1");
  });

  it("uses server.host for the single-process server", () => {
    expect(listenHost("0.0.0.0", false)).toBe("0.0.0.0");
    expect(listenHost("192.168.1.20", false)).toBe("192.168.1.20");
    expect(listenHost(undefined, false)).toBe("0.0.0.0");
  });
});

function configWithPrefix(prefix?: string): AppConfig {
  return {
    server: {
      port: 8096,
      host: "0.0.0.0",
      ...(prefix ? { public_prefix: prefix } : {}),
    },
    data_dir: "/tmp",
    transcoding: {
      enabled: true,
      cache_dir: "/tmp",
      hls_segment_duration: 6,
    },
    metadata: {},
  } as AppConfig;
}

describe("withPublicPrefix", () => {
  it("leaves values unchanged when no public_prefix is configured", () => {
    const config = configWithPrefix();
    expect(withPublicPrefix(config, "/api/stream/1/hls/segment_001.ts")).toBe(
      "/api/stream/1/hls/segment_001.ts",
    );
    expect(withPublicPrefix(config, "https://example.com")).toBe(
      "https://example.com",
    );
  });

  it("prefixes API paths and origins for reverse-proxy installs", () => {
    const config = configWithPrefix("/media-app");
    expect(withPublicPrefix(config, "/api/stream/1/hls/segment_001.ts")).toBe(
      "/media-app/api/stream/1/hls/segment_001.ts",
    );
    expect(withPublicPrefix(config, "https://example.com")).toBe(
      "https://example.com/media-app",
    );
    expect(withPublicPrefix(config, "https://example.com/media-app")).toBe(
      "https://example.com/media-app",
    );
    expect(withPublicPrefix(config, "/media-app/api/stream/1")).toBe(
      "/media-app/api/stream/1",
    );
  });
});

describe("toAbsoluteUrl", () => {
  it("joins cast base (with public_prefix) and API paths", () => {
    expect(
      toAbsoluteUrl(
        "https://example.com/media-app",
        "/api/stream/1/hls/segment_001.ts?type=movie",
      ),
    ).toBe("https://example.com/media-app/api/stream/1/hls/segment_001.ts?type=movie");
  });
});

describe("getCastBaseUrl", () => {
  it("preserves the public reverse-proxy host for Chromecast URLs", () => {
    const request = {
      headers: {
        host: "127.0.0.1:8097",
        "x-forwarded-host": "media.example.com",
        "x-forwarded-proto": "https",
      },
      protocol: "http",
    } as unknown as FastifyRequest;

    expect(getCastBaseUrl(request, configWithPrefix("/media-app"))).toBe(
      "https://media.example.com/media-app",
    );
  });

  it("prefers the HTTPS Origin header when Next overwrites proto to http", () => {
    const request = {
      headers: {
        host: "127.0.0.1:8097",
        origin: "https://media.example.com",
        "x-forwarded-host": "media.example.com",
        "x-forwarded-proto": "http",
      },
      protocol: "http",
    } as unknown as FastifyRequest;

    expect(getCastBaseUrl(request, configWithPrefix("/media-app"))).toBe(
      "https://media.example.com/media-app",
    );
  });

  it("uses the sender page origin when Fastify only sees localhost", () => {
    const request = {
      headers: {
        host: "127.0.0.1:8097",
      },
      protocol: "http",
    } as unknown as FastifyRequest;

    expect(
      getCastBaseUrl(
        request,
        configWithPrefix("/media-app"),
        "https://media.example.com",
      ),
    ).toBe("https://media.example.com/media-app");
  });

  it("ignores localhost sender origins so Chromecast still gets a LAN URL", () => {
    const request = {
      headers: {
        host: "127.0.0.1:8097",
        origin: "http://localhost:8096",
      },
      protocol: "http",
    } as unknown as FastifyRequest;

    const base = getCastBaseUrl(
      request,
      configWithPrefix("/media-app"),
      "http://localhost:8096",
    );
    expect(base.startsWith("http://")).toBe(true);
    expect(base.includes("localhost")).toBe(false);
    expect(base.endsWith("/media-app")).toBe(true);
  });

  it("does not treat Chromecast's gstatic Origin as the media host", () => {
    const request = {
      headers: {
        host: "127.0.0.1:8097",
        origin: "https://www.gstatic.com",
        "x-forwarded-host": "media.example.com",
        "x-forwarded-proto": "https",
      },
      protocol: "http",
    } as unknown as FastifyRequest;

    expect(getCastBaseUrl(request, configWithPrefix("/media-app"))).toBe(
      "https://media.example.com/media-app",
    );
  });
});
