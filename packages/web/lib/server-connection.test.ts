import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getServerConnectionSnapshot,
  isServerUnreachableError,
  isTemporaryUnavailableStatus,
  nextServerRetryDelayMs,
  reportPlaybackBufferAhead,
  reportServerReachable,
  reportServerUnreachable,
  resetServerConnectionState,
  shouldShowServerOutage,
  shouldReloadAfterReconnect,
  subscribeServerConnection,
} from "./server-connection";

describe("server connection state", () => {
  beforeEach(() => {
    resetServerConnectionState();
  });

  it("notifies subscribers on outage and recovery", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeServerConnection(listener);
    reportServerUnreachable("api");
    reportServerUnreachable("api");
    expect(getServerConnectionSnapshot()).toMatchObject({
      status: "unreachable",
      source: "api",
      recoveryCount: 0,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    reportServerReachable();
    reportServerReachable();
    expect(getServerConnectionSnapshot()).toMatchObject({
      status: "online",
      source: null,
      recoveryCount: 1,
    });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("classifies fetch failures and gateway failures without treating aborts as outages", () => {
    expect(isServerUnreachableError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isServerUnreachableError(new Error("ECONNREFUSED"))).toBe(true);
    expect(isServerUnreachableError(new Error("API error: 401"))).toBe(false);
    expect(isServerUnreachableError(new TypeError("Failed to fetch"), { aborted: true })).toBe(false);
    expect(isServerUnreachableError(new DOMException("Aborted", "AbortError"))).toBe(false);
    expect(isTemporaryUnavailableStatus(502)).toBe(true);
    expect(isTemporaryUnavailableStatus(503)).toBe(true);
    expect(isTemporaryUnavailableStatus(504)).toBe(true);
    expect(isTemporaryUnavailableStatus(500)).toBe(false);
    expect(isTemporaryUnavailableStatus(404)).toBe(false);
  });

  it("hides an outage until buffered playback has drained", () => {
    reportServerUnreachable("api");
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(true);

    reportPlaybackBufferAhead(12);
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(false);

    reportPlaybackBufferAhead(0.5);
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(false);

    reportPlaybackBufferAhead(0);
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(true);
  });

  it("backs off retries and keeps player pages mounted on recovery", () => {
    expect([0, 1, 2, 3, 8].map(nextServerRetryDelayMs)).toEqual([
      1_500,
      2_500,
      4_000,
      5_000,
      5_000,
    ]);
    expect(shouldReloadAfterReconnect("/")).toBe(true);
    expect(shouldReloadAfterReconnect("/settings/")).toBe(true);
    expect(shouldReloadAfterReconnect("/watch/movie/7/")).toBe(false);
    expect(shouldReloadAfterReconnect("/media-app/watch/episode/9/")).toBe(false);
  });
});
