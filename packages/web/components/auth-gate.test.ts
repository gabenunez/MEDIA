import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerConnectionSnapshot } from "@/lib/server-connection";
import { AuthProvider } from "./auth-gate";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const fixture = vi.hoisted(() => {
  const snapshot: ServerConnectionSnapshot = {
    status: "online",
    source: null,
    changedAt: 0,
    recoveryCount: 0,
    playbackBuffered: false,
  };
  return {
    snapshot,
    getAuthStatus: vi.fn(async () => ({ required: false, authenticated: true })),
  };
});

vi.mock("@/components/tv/tv-server-connection", () => ({
  useServerConnectionState: () => ({
    snapshot: fixture.snapshot,
    checking: false,
    retryNow: async () => {},
  }),
}));
vi.mock("@/lib/api", () => ({
  api: {
    getAuthStatus: fixture.getAuthStatus,
    rememberTvSession: vi.fn(async () => ({})),
    login: vi.fn(),
    logout: vi.fn(),
  },
}));
vi.mock("@/lib/pwa", () => ({
  cacheAuthStatus: vi.fn(),
  readCachedAuthStatus: () => null,
}));
vi.mock("@/lib/tv-mode-detect", () => ({
  isTvClient: () => false,
  isTvUserAgent: () => false,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

afterEach(() => {
  fixture.snapshot.status = "online";
  fixture.snapshot.source = null;
  fixture.snapshot.playbackBuffered = false;
  fixture.getAuthStatus.mockReset().mockResolvedValue({ required: false, authenticated: true });
});

describe("AuthProvider server outage handling", () => {
  it("shows the route skeleton instead of an empty screen while auth resolves", async () => {
    let resolveStatus!: (status: { required: boolean; authenticated: boolean }) => void;
    fixture.getAuthStatus.mockImplementationOnce(() => new Promise((resolve) => {
      resolveStatus = resolve;
    }));

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const child = createElement("div", { "data-auth-child": "" });
    try {
      await act(async () => {
        root.render(createElement(AuthProvider, null, child));
        await Promise.resolve();
      });
      expect(container.querySelector("[data-app-loading-screen]")).toBeTruthy();
      expect(container.querySelector(".animate-pulse")).toBeTruthy();
      expect(container.querySelector("[data-auth-child]")).toBeNull();

      await act(async () => {
        resolveStatus({ required: false, authenticated: true });
        await Promise.resolve();
      });
      expect(container.querySelector("[data-app-loading-screen]")).toBeNull();
      expect(container.querySelector("[data-auth-child]")).toBeTruthy();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("keeps watch content mounted while playback still has buffer", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const child = createElement("div", { "data-auth-child": "" });
    try {
      await act(async () => {
        root.render(createElement(AuthProvider, null, child));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector("[data-auth-child]")).toBeTruthy();

      fixture.snapshot.status = "unreachable";
      fixture.snapshot.playbackBuffered = true;
      await act(async () => {
        root.render(createElement(AuthProvider, null, child));
      });
      expect(container.querySelector("[data-auth-child]")).toBeTruthy();

      fixture.snapshot.playbackBuffered = false;
      await act(async () => {
        root.render(createElement(AuthProvider, null, child));
      });
      expect(container.querySelector("[data-auth-child]")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
