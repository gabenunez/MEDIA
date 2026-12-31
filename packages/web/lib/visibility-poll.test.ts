import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startVisibilityAwarePolling } from "./visibility-poll";

const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  if (originalVisibility) {
    Object.defineProperty(document, "visibilityState", originalVisibility);
  } else {
    delete (document as { visibilityState?: unknown }).visibilityState;
  }
});

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("startVisibilityAwarePolling", () => {
  it("polls immediately, waits for each request, and follows the adaptive delay", async () => {
    setVisibility("visible");
    let resolveFirst!: (value: string) => void;
    const poll = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValue("next");
    const stop = startVisibilityAwarePolling({
      poll,
      nextDelayMs: (value) => value === "slow" ? 1_000 : 2_000,
    });

    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(1);

    resolveFirst("slow");
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(3);
    stop();
  });

  it("pauses while hidden and refreshes immediately when visible again", async () => {
    setVisibility("visible");
    const poll = vi.fn().mockResolvedValue("ok");
    const stop = startVisibilityAwarePolling({ poll, nextDelayMs: () => 1_000 });
    await Promise.resolve();
    expect(poll).toHaveBeenCalledTimes(1);

    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(poll).toHaveBeenCalledTimes(2);
    stop();
  });

  it("stops scheduling when nextDelayMs returns null", async () => {
    setVisibility("visible");
    const poll = vi.fn().mockResolvedValue(true);
    const stop = startVisibilityAwarePolling({
      poll,
      nextDelayMs: (done) => done ? null : 1_000,
    });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(1);
    stop();
  });

  it("can defer the first request until a caller-selected delay", async () => {
    setVisibility("visible");
    const poll = vi.fn().mockResolvedValue("ok");
    const stop = startVisibilityAwarePolling({
      poll,
      nextDelayMs: () => 5_000,
      immediate: false,
    });
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(1);
    stop();
  });
});
