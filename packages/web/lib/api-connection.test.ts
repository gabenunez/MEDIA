import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import {
  getServerConnectionSnapshot,
  resetServerConnectionState,
  SERVER_UNREACHABLE_MESSAGE,
} from "./server-connection";

describe("API connection tracking", () => {
  beforeEach(() => {
    resetServerConnectionState();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetServerConnectionState();
  });

  it("reports a network failure and gives callers a TV-friendly message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    await expect(api.getAuthStatus()).rejects.toThrow(SERVER_UNREACHABLE_MESSAGE);
    expect(getServerConnectionSnapshot().status).toBe("unreachable");
  });

  it("treats a gateway 502/503/504 as unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 503 })));
    await expect(api.getAuthStatus()).rejects.toThrow(SERVER_UNREACHABLE_MESSAGE);
    expect(getServerConnectionSnapshot()).toMatchObject({
      status: "unreachable",
      source: "gateway",
    });
  });

  it("recovers when an API response is received again", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        required: false,
        authenticated: true,
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.getAuthStatus()).rejects.toThrow(SERVER_UNREACHABLE_MESSAGE);
    await expect(api.getAuthStatus()).resolves.toMatchObject({ authenticated: true });
    expect(getServerConnectionSnapshot()).toMatchObject({
      status: "online",
      recoveryCount: 1,
    });
  });

  it("does not flag an intentional request abort as a server outage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new DOMException("Aborted", "AbortError");
    }));
    await expect(api.getAuthStatus()).rejects.toThrow("Aborted");
    expect(getServerConnectionSnapshot().status).toBe("online");
  });
});
