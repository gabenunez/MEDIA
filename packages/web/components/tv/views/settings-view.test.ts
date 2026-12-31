import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
import type { ActiveLibraryScan } from "@media-app/shared";
import type { AppSettings } from "@/lib/api";
import { TvSettingsView } from "./settings-view";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  scanLibrary: vi.fn(),
  refresh: vi.fn(),
  focusTvItem: vi.fn(),
  logout: vi.fn(),
  state: {
    activeScans: [] as ActiveLibraryScan[],
    libraries: [] as Array<{ id: number; itemCount: number; lastScannedAt?: string | null }>,
    openAccountMenu: undefined as (() => void) | undefined,
  },
}));

vi.mock("@/lib/api", () => ({
  api: {
    getSettings: mocks.getSettings,
    scanLibrary: mocks.scanLibrary,
  },
}));
vi.mock("@/components/scan-status-provider", () => {
  const context = () => ({
    status: {
      libraries: mocks.state.libraries,
      activeScans: mocks.state.activeScans,
    },
    activeScan: mocks.state.activeScans[0] ?? null,
    pendingDownloads: [],
    refresh: mocks.refresh,
  });
  return {
    useScanStatus: context,
    useOptionalScanStatus: context,
  };
});
vi.mock("@/components/auth-gate", () => ({
  useAuth: () => ({ required: false, authenticated: true, logout: mocks.logout }),
}));
vi.mock("@/lib/android-bridge", () => ({
  getAndroidTvAccountAction: () => mocks.state.openAccountMenu,
}));
vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => true }));
vi.mock("@/lib/tv-focus", () => ({ focusTvItem: mocks.focusTvItem }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

const settings: AppSettings = {
  ffmpegAvailable: true,
  hardwareAcceleration: {
    requested: "auto",
    active: "none",
    encoder: "libx264",
    hevcEncoder: null,
    supports4K: false,
    available: [],
    device: null,
    reason: "No hardware encoder detected",
  },
  passwordConfigured: false,
  publicPrefix: "",
  downloadsDir: "",
  decks: [],
  metadata: {
    tmdbConfigured: false,
    tmdbApiKeyPreview: "",
    fanartConfigured: false,
    fanartApiKeyPreview: "",
    language: "en-US",
  },
  subtitles: {
    opensubtitlesConfigured: false,
    opensubtitlesApiKeyPreview: "",
    wyzieConfigured: false,
    wyzieApiKeyPreview: "",
  },
  browseShortcuts: [],
  libraries: [
    {
      id: 1,
      name: "Movies",
      type: "movies",
      path: "/movies",
      pathExists: true,
      itemCount: 2,
      lastScannedAt: "2026-12-18T14:20:00.000Z",
    },
    {
      id: 2,
      name: "TV Shows",
      type: "tv",
      path: "/tv",
      pathExists: true,
      itemCount: 5,
      lastScannedAt: null,
    },
    {
      id: 3,
      name: "Archive",
      type: "movies",
      path: "/missing",
      pathExists: false,
      itemCount: 0,
    },
  ],
};

async function renderSettings() {
  const container = document.createElement("main");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(TvSettingsView)));
  await vi.waitFor(() => expect(container.querySelector("[data-tv-library-id]")).toBeTruthy());
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("TV library settings", () => {
  beforeEach(() => {
    mocks.getSettings.mockReset().mockResolvedValue(settings);
    mocks.scanLibrary.mockReset().mockResolvedValue({ success: true });
    mocks.refresh.mockReset().mockResolvedValue(null);
    mocks.focusTvItem.mockReset();
    mocks.logout.mockReset();
    mocks.state.activeScans = [];
    mocks.state.libraries = settings.libraries.map((library) => ({
      id: library.id,
      itemCount: library.itemCount ?? 0,
      lastScannedAt: library.lastScannedAt,
    }));
    mocks.state.openAccountMenu = undefined;
  });

  it("groups scan actions into a compact remote-friendly dashboard", async () => {
    const { container, cleanup } = await renderSettings();
    try {
      const items = [...container.querySelectorAll<HTMLElement>("[data-tv-item]")];
      expect(items.map((item) => item.textContent?.replace(/\s+/g, " ").trim())).toEqual([
        "Scan all",
        expect.stringContaining("Movies"),
        expect.stringContaining("TV Shows"),
        expect.stringContaining("Archive"),
        "Browse library",
      ]);
      expect(container.querySelector(".tv-settings-scan-title")?.textContent).toBe("Scan all libraries");
      expect(container.querySelector(".tv-settings-scan-hero[data-tv-content-row]")).toBeTruthy();
      expect(container.querySelector(".tv-settings-library-grid[data-tv-grid]")).toBeTruthy();
      expect(container.querySelector(".tv-settings-utility-row[data-tv-content-row]")).toBeTruthy();
      expect(container.querySelector("[data-tv-vertical]")).toBeNull();

      const archive = container.querySelector<HTMLButtonElement>('[data-tv-library-id="3"]');
      expect(archive?.getAttribute("aria-disabled")).toBe("true");
      expect(archive?.textContent).toContain("Folder unavailable");
      expect(mocks.focusTvItem.mock.calls[0]?.[0]).toBe(container.querySelector("[data-tv-scan-all]"));
    } finally {
      await cleanup();
    }
  });

  it("starts a scan for the focused library and keeps it focusable while starting", async () => {
    const { container, cleanup } = await renderSettings();
    try {
      const tvShows = container.querySelector<HTMLButtonElement>('[data-tv-library-id="2"]')!;
      await act(async () => {
        tvShows.click();
        await Promise.resolve();
      });

      expect(mocks.scanLibrary).toHaveBeenCalledWith(2);
      expect(mocks.refresh).toHaveBeenCalled();
      expect(tvShows.getAttribute("aria-disabled")).toBe("true");
      expect(tvShows.hasAttribute("disabled")).toBe(false);
      expect(tvShows.textContent).toContain("Starting scan");
      expect(container.querySelector(".tv-settings-scan-title")?.textContent).toBe("Starting TV Shows scan");
    } finally {
      await cleanup();
    }
  });

  it("scans every readable library from the primary action", async () => {
    const { container, cleanup } = await renderSettings();
    try {
      const scanAll = container.querySelector<HTMLButtonElement>("[data-tv-scan-all]")!;
      await act(async () => {
        scanAll.click();
        await Promise.resolve();
      });

      expect(mocks.scanLibrary.mock.calls.map(([id]) => id)).toEqual([1, 2]);
      expect(scanAll.getAttribute("aria-disabled")).toBe("true");
      const archive = container.querySelector<HTMLButtonElement>('[data-tv-library-id="3"]')!;
      expect(archive.textContent).not.toContain("Scanning");
      expect(archive.textContent).toContain("Folder unavailable");
    } finally {
      await cleanup();
    }
  });

  it("keeps the native server settings action reachable from TV Settings", async () => {
    const openAccountMenu = vi.fn();
    mocks.state.openAccountMenu = openAccountMenu;
    const { container, cleanup } = await renderSettings();
    try {
      const serverSettings = [...container.querySelectorAll<HTMLButtonElement>("[data-tv-item]")]
        .find((item) => item.textContent?.includes("Server settings"));
      expect(serverSettings).toBeTruthy();
      await act(async () => serverSettings!.click());
      expect(openAccountMenu).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it("shows live scan progress separately from the focus surface", async () => {
    mocks.state.activeScans = [{
      libraryId: 2,
      libraryName: "TV Shows",
      status: "running",
      phase: "import",
      progress: 45,
      message: "Checking video files · 3 of 7",
    }];
    const { container, cleanup } = await renderSettings();
    try {
      const scanAll = container.querySelector<HTMLButtonElement>("[data-tv-scan-all]")!;
      const tvShows = container.querySelector<HTMLButtonElement>('[data-tv-library-id="2"]')!;
      expect(container.querySelector(".tv-settings-scan-title")?.textContent).toBe("Scanning TV Shows");
      expect(container.querySelector(".tv-settings-scan-detail")?.textContent).toContain("45%");
      expect(scanAll.textContent).toContain("Scanning");
      expect(tvShows.textContent).toContain("Checking video files · 3 of 7");
      expect(tvShows.textContent).toContain("Scanning");
      expect(tvShows.getAttribute("aria-disabled")).toBe("true");
      expect(tvShows.hasAttribute("disabled")).toBe(false);
      expect(tvShows.textContent).not.toContain("●");
    } finally {
      await cleanup();
    }
  });

  it("labels metadata work as metadata instead of a library scan", async () => {
    mocks.state.activeScans = [{
      libraryId: 2,
      libraryName: "TV Shows",
      status: "running",
      phase: "metadata",
      progress: 83.6,
      message: "Checking TMDB matches · 2 of 4 titles",
    }];
    const { container, cleanup } = await renderSettings();
    try {
      const scanAll = container.querySelector<HTMLButtonElement>("[data-tv-scan-all]")!;
      const tvShows = container.querySelector<HTMLButtonElement>('[data-tv-library-id="2"]')!;
      expect(container.querySelector(".tv-settings-scan-title")?.textContent)
        .toBe("Fetching metadata for TV Shows");
      expect(container.querySelector(".tv-settings-scan-detail")?.textContent)
        .toContain("Checking TMDB matches · 2 of 4 titles");
      expect(scanAll.textContent).toContain("Metadata");
      expect(tvShows.textContent).toContain("Fetching metadata");
      expect(tvShows.textContent).toContain("Checking TMDB matches · 2 of 4 titles");
      expect(container.textContent).not.toContain("Scanning TV Shows");
    } finally {
      await cleanup();
    }
  });
});
