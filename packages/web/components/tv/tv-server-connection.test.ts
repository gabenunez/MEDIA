import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const mocks = vi.hoisted(() => ({
  getAuthStatus: vi.fn(),
  raiseNativeWebOverlay: vi.fn(),
  focusTvItem: vi.fn(),
  focusPrimaryContentItem: vi.fn(),
  getLastTvFocus: vi.fn(),
  markTvBootContentReady: vi.fn(),
  openAccountMenu: vi.fn(),
}));

vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => true }));
vi.mock("@/lib/api", () => ({
  api: { getAuthStatus: mocks.getAuthStatus },
}));
vi.mock("@/lib/android-bridge", () => ({
  getAndroidTvAccountAction: () => mocks.openAccountMenu,
  raiseNativeWebOverlay: mocks.raiseNativeWebOverlay,
}));
vi.mock("@/lib/tv-focus", () => ({
  focusPrimaryContentItem: mocks.focusPrimaryContentItem,
  focusTvItem: mocks.focusTvItem,
  getLastTvFocus: mocks.getLastTvFocus,
}));
vi.mock("@/lib/tv-boot-ready", () => ({
  markTvBootContentReady: mocks.markTvBootContentReady,
}));

import {
  reportPlaybackBufferAhead,
  reportServerReachable,
  reportServerUnreachable,
  resetServerConnectionState,
} from "@/lib/server-connection";
import {
  ServerConnectionProvider,
  TvServerUnreachableOverlay,
} from "./tv-server-connection";

async function renderConnectionOverlay() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ServerConnectionProvider,
        null,
        createElement(TvServerUnreachableOverlay),
      ),
    );
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("TV server connection overlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetServerConnectionState();
    document.documentElement.classList.remove("tv-boot-ready");
    window.history.replaceState(null, "", "/watch/movie/42/");
    mocks.getAuthStatus.mockReset().mockResolvedValue({
      required: false,
      authenticated: true,
    });
    mocks.raiseNativeWebOverlay.mockReset();
    mocks.focusTvItem.mockReset();
    mocks.focusPrimaryContentItem.mockReset();
    mocks.getLastTvFocus.mockReset().mockReturnValue(null);
    mocks.markTvBootContentReady.mockReset();
    mocks.openAccountMenu.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetServerConnectionState();
    document.documentElement.classList.remove("tv-boot-ready");
  });

  it("shows a remote-friendly recovery state and keeps Retry focused", async () => {
    reportServerUnreachable("api");
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeTruthy();
      expect(container.textContent).toContain("Can’t reach MEDIA!");
      expect(container.textContent).toContain("server may be restarting");
      expect(container.textContent).toContain("reconnect automatically");
      expect(mocks.markTvBootContentReady).toHaveBeenCalled();
      expect(mocks.raiseNativeWebOverlay).toHaveBeenCalledOnce();
      expect(window.__mediaHandleBack?.()).toBe(true);
      const retry = container.querySelector<HTMLButtonElement>("[data-tv-connection-primary]");
      expect(retry).toBeTruthy();
      expect(mocks.focusTvItem).toHaveBeenCalledWith(retry);

      const serverSettings = [...container.querySelectorAll<HTMLButtonElement>("[data-tv-item]")]
        .find((button) => button.textContent?.includes("Server settings"));
      expect(serverSettings).toBeTruthy();
      await act(async () => serverSettings!.click());
      expect(mocks.openAccountMenu).toHaveBeenCalledOnce();
    } finally {
      await cleanup();
    }
  });

  it("keeps the outage page hidden until native playback buffer drains", async () => {
    reportPlaybackBufferAhead(8);
    reportServerUnreachable("api");
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeNull();
      expect(mocks.raiseNativeWebOverlay).not.toHaveBeenCalled();

      await act(async () => {
        reportPlaybackBufferAhead(0);
        await Promise.resolve();
      });
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeTruthy();
      expect(mocks.raiseNativeWebOverlay).toHaveBeenCalledOnce();
    } finally {
      reportPlaybackBufferAhead(0);
      await cleanup();
    }
  });

  it("never shows the outage page when buffered playback outlasts a brief disconnect", async () => {
    reportPlaybackBufferAhead(8);
    reportServerUnreachable("api");
    mocks.getAuthStatus.mockImplementation(async () => {
      reportServerReachable();
      return { required: false, authenticated: true };
    });
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(1_600);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeNull();
      expect(mocks.raiseNativeWebOverlay).not.toHaveBeenCalled();
    } finally {
      reportPlaybackBufferAhead(0);
      await cleanup();
    }
  });

  it("retries the server and removes the overlay in place on a watch route", async () => {
    reportServerUnreachable("api");
    mocks.getAuthStatus.mockImplementation(async () => {
      reportServerReachable();
      return { required: false, authenticated: true };
    });
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(1_600);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mocks.getAuthStatus).toHaveBeenCalledOnce();
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeNull();
    } finally {
      await cleanup();
    }
  });

  it("moves and activates focus inside the overlay even without the TV shell", async () => {
    reportServerUnreachable("api");
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      const retry = container.querySelector<HTMLButtonElement>("[data-tv-connection-primary]")!;
      const server = [...container.querySelectorAll<HTMLButtonElement>("[data-tv-item]")]
        .find((button) => button.textContent?.includes("Server settings"))!;
      retry.getBoundingClientRect = () => new DOMRect(40, 40, 100, 44);
      server.getBoundingClientRect = () => new DOMRect(164, 40, 164, 44);
      retry.setAttribute("data-tv-focused", "");
      mocks.focusTvItem.mockClear();

      window.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }));
      expect(mocks.focusTvItem).toHaveBeenCalledWith(server);

      retry.removeAttribute("data-tv-focused");
      server.setAttribute("data-tv-focused", "");
      mocks.focusTvItem.mockClear();
      window.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowLeft",
        bubbles: true,
        cancelable: true,
      }));
      expect(mocks.focusTvItem).toHaveBeenCalledWith(retry);

      retry.setAttribute("data-tv-focused", "");
      server.removeAttribute("data-tv-focused");
      mocks.openAccountMenu.mockClear();
      window.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }));
      server.setAttribute("data-tv-focused", "");
      retry.removeAttribute("data-tv-focused");
      window.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }));
      expect(mocks.openAccountMenu).toHaveBeenCalledOnce();
    } finally {
      await cleanup();
    }
  });

  it("restores catalog focus after the reconnect overlay closes", async () => {
    const main = document.createElement("main");
    const previous = document.createElement("button");
    previous.setAttribute("data-tv-item", "");
    main.append(previous);
    document.body.prepend(main);
    mocks.getLastTvFocus.mockReturnValue(previous);
    reportServerUnreachable("api");
    const { cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      mocks.focusTvItem.mockClear();

      await act(async () => {
        reportServerReachable();
        await Promise.resolve();
      });
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      expect(mocks.focusTvItem).toHaveBeenCalledWith(previous);
    } finally {
      main.remove();
      await cleanup();
    }
  });

  it("keeps the overlay visible when a manual retry still cannot reach the server", async () => {
    reportServerUnreachable("api");
    mocks.getAuthStatus.mockRejectedValue(new Error("still offline"));
    const { container, cleanup } = await renderConnectionOverlay();
    try {
      await act(async () => {
        vi.advanceTimersByTime(20);
      });
      const retry = container.querySelector<HTMLButtonElement>("[data-tv-connection-primary]")!;
      await act(async () => {
        retry.click();
        await Promise.resolve();
      });
      expect(mocks.getAuthStatus).toHaveBeenCalledOnce();
      expect(container.querySelector("[data-tv-connection-overlay]")).toBeTruthy();
      expect(container.textContent).toContain("reconnect automatically");
    } finally {
      await cleanup();
    }
  });
});
