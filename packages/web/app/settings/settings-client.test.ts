import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type AppSettings } from "@/lib/api";
import { SettingsClient, settingsPollDelayMs } from "./settings-client";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const profileState = vi.hoisted(() => ({
  currentProfile: { id: 1 } as { id: number },
}));

vi.mock("@/lib/use-browser-pathname", () => ({
  useBrowserPathname: () => window.location.pathname.replace(/\/+$/, "") || "/",
}));

vi.mock("@/components/auth-gate", () => ({
  useAuth: () => ({
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(undefined),
  }),
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ currentProfile: profileState.currentProfile }),
}));
vi.mock("@/lib/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/components/api-keys-settings", () => ({
  ApiKeysSettings: () => "API_KEYS_COMPONENT",
}));
vi.mock("@/components/library-manager", () => ({
  LibraryManager: () => "LIBRARY_MANAGER_COMPONENT",
}));
vi.mock("@/components/deck-manager", () => ({
  DeckManager: () => "DECK_MANAGER_COMPONENT",
}));
vi.mock("@/components/update-manager", () => ({
  UpdateManager: () => "UPDATE_MANAGER_COMPONENT",
}));
vi.mock("@/components/alias-manager", () => ({
  AliasManager: () => "ALIAS_MANAGER_COMPONENT",
}));
vi.mock("@/components/playback-activity-settings", () => ({
  PlaybackActivitySettings: ({ active = true }: { active?: boolean }) =>
    `PLAYBACK_ACTIVITY_COMPONENT:${active}`,
}));
vi.mock("@/components/background-jobs-settings", () => ({
  BackgroundJobsSettings: ({ active = true }: { active?: boolean }) =>
    `BACKGROUND_JOBS_COMPONENT:${active}`,
}));
vi.mock("@/components/settings-profile-entry", () => ({
  SettingsProfileEntry: () => "PROFILE_ENTRY_COMPONENT",
}));

const settingsFixture: AppSettings = {
  ffmpegAvailable: true,
  hardwareAcceleration: {
    requested: "auto",
    active: "none",
    encoder: "libx264",
    hevcEncoder: null,
    supports4K: false,
    available: [],
    device: null,
    reason: "Using CPU encoding",
  },
  passwordConfigured: false,
  publicPrefix: "",
  libraries: [],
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
  downloadsDir: "",
};

async function renderSettings(initialTab?: "libraries" | "playback" | "connections" | "system") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(SettingsClient, initialTab ? { initialTab } : {}));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  return { container, root };
}

beforeEach(() => {
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/settings/");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  profileState.currentProfile = { id: 1 };
  vi.spyOn(api, "getSettings").mockResolvedValue(settingsFixture);
  vi.spyOn(api, "previewPlexImport").mockResolvedValue({
    detected: false,
    dbPath: null,
    candidates: [],
    plexEntries: 0,
    resumeEntries: 0,
    watchedEntries: 0,
    matchableEntries: 0,
    mediaMovieFiles: 0,
    mediaEpisodes: 0,
    warning: "No Plex database found",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SettingsClient Studio", () => {
  it("keeps every existing setting mounted across the four Studio tabs", async () => {
    const { container, root } = await renderSettings();
    try {
      const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
        "Libraries",
        "Playback",
        "Connections",
        "System",
      ]);

      expect(container.querySelectorAll("button[aria-expanded]")).toHaveLength(0);
      expect(container.querySelector("header")?.textContent).toContain("PROFILE_ENTRY_COMPONENT");

      const panels = [...container.querySelectorAll<HTMLElement>("[data-settings-panel]")];
      expect(panels.map((panel) => panel.dataset.settingsPanel)).toEqual([
        "libraries",
        "playback",
        "connections",
        "system",
      ]);
      expect(panels.map((panel) => panel.hidden)).toEqual([false, true, true, true]);

      expect(container.textContent).toContain("PLAYBACK_ACTIVITY_COMPONENT:false");
      expect(container.textContent).toContain("BACKGROUND_JOBS_COMPONENT:false");

      for (const marker of [
        "LIBRARY_MANAGER_COMPONENT",
        "DECK_MANAGER_COMPONENT",
        "Video encoding",
        "Theme music",
        "ALIAS_MANAGER_COMPONENT",
        "PLAYBACK_ACTIVITY_COMPONENT",
        "BACKGROUND_JOBS_COMPONENT",
        "API_KEYS_COMPONENT",
        "Import from Plex",
        "Reverse proxy",
        "PROFILE_ENTRY_COMPONENT",
        "UPDATE_MANAGER_COMPONENT",
        "Password",
        "System status",
      ]) {
        expect(container.textContent).toContain(marker);
      }

      await act(async () => {
        container.querySelector<HTMLButtonElement>("#settings-tab-playback")!.click();
      });
      expect(panels[0]!.hidden).toBe(true);
      expect(panels[1]!.hidden).toBe(false);
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim())
        .toBe("Playback");
      expect(window.location.pathname).toBe("/settings/playback/");
      expect(container.textContent).toContain("PLAYBACK_ACTIVITY_COMPONENT:true");
      expect(container.textContent).toContain("BACKGROUND_JOBS_COMPONENT:true");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });


  it("polls libraries quickly and backs off on other Studio tabs", () => {
    expect(settingsPollDelayMs("libraries")).toBe(5_000);
    expect(settingsPollDelayMs("playback")).toBe(30_000);
    expect(settingsPollDelayMs("connections")).toBe(30_000);
    expect(settingsPollDelayMs("system")).toBe(30_000);
  });

  it("defers Plex detection until the Connections tab opens", async () => {
    const { container, root } = await renderSettings();
    try {
      expect(api.previewPlexImport).not.toHaveBeenCalled();
      await act(async () => {
        container.querySelector<HTMLButtonElement>("#settings-tab-connections")!.click();
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
      expect(api.previewPlexImport).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("uses a two-column settings tab grid on phones instead of hidden horizontal overflow", async () => {
    const { container, root } = await renderSettings();
    try {
      const nav = container.querySelector<HTMLElement>('[role="tablist"]')!;
      const navClasses = nav.className.split(/\s+/);
      expect(navClasses).toContain("grid");
      expect(navClasses).toContain("grid-cols-2");
      expect(navClasses).toContain("md:flex");
      expect(navClasses).not.toContain("overflow-x-auto");

      for (const tab of container.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
        expect(tab.className.split(/\s+/)).toContain("h-11");
      }
      expect(
        container.querySelector<HTMLSelectElement>('select[aria-label="Jump to setting"]')
          ?.className.split(/\s+/),
      ).toContain("text-base");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("stacks every Playback section in one column", async () => {
    const { container, root } = await renderSettings("playback");
    try {
      const panel = container.querySelector<HTMLElement>('[data-settings-panel="playback"]')!;
      const column = panel.firstElementChild;
      expect(column?.className).toContain("space-y-4");
      expect(column?.className).not.toContain("grid");
      expect([...column?.children ?? []].map((child) => child.id)).toEqual([
        "video-encoding",
        "theme-music",
        "missing-download-aliases",
        "playback-sessions",
        "background-jobs",
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("opens the matching Studio tab for API-key deep links and header arrow keys", async () => {
    window.history.replaceState(null, "", "/settings/#api-keys");
    const { container, root } = await renderSettings();
    try {
      expect(window.location.pathname).toBe("/settings/connections/");
      expect(container.querySelector("#settings-tab-connections")?.getAttribute("aria-selected"))
        .toBe("true");
      expect(container.querySelector<HTMLElement>('[data-settings-panel="connections"]')?.hidden)
        .toBe(false);

      const librariesTab = container.querySelector<HTMLButtonElement>("#settings-tab-libraries")!;
      librariesTab.focus();
      await act(async () => {
        librariesTab.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
        );
      });
      expect(container.querySelector("#settings-tab-playback")?.getAttribute("aria-selected"))
        .toBe("true");
      expect(container.querySelector<HTMLElement>('[data-settings-panel="playback"]')?.hidden)
        .toBe(false);
      expect(window.location.pathname).toBe("/settings/playback/");
      expect(window.location.hash).toBe("");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("jumps from the setting picker to a tab and its target section", async () => {
    const { container, root } = await renderSettings();
    try {
      const picker = container.querySelector<HTMLSelectElement>('select[aria-label="Jump to setting"]')!;
      expect([...picker.querySelectorAll("option")].map((option) => option.textContent)).toContain(
        "System status",
      );
      await act(async () => {
        picker.value = "system-status";
        picker.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
      expect(container.querySelector("#settings-tab-system")?.getAttribute("aria-selected"))
        .toBe("true");
      expect(container.querySelector<HTMLElement>('[data-settings-panel="system"]')?.hidden)
        .toBe(false);
      expect(container.querySelector("#system-status")).toBeTruthy();
      expect(window.location.pathname).toBe("/settings/system/");
      expect(window.location.hash).toBe("#system-status");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("hides server update controls and jump targets from non-owner adults", async () => {
    profileState.currentProfile = { id: 2 };
    window.history.replaceState(null, "", "/settings/system/#updates");
    const { container, root } = await renderSettings("system");
    try {
      expect(window.location.pathname).toBe("/settings/system/");
      expect(window.location.hash).toBe("");
      expect(container.textContent).not.toContain("UPDATE_MANAGER_COMPONENT");
      expect(container.querySelector("#updates")).toBeNull();
      expect(
        [...container.querySelectorAll('select[aria-label="Jump to setting"] option')]
          .map((option) => option.textContent),
      ).not.toContain("Updates");
      expect(container.textContent).toContain("Password");
      expect(container.textContent).toContain("System status");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it.each([
    ["libraries", "Libraries"],
    ["playback", "Playback"],
    ["connections", "Connections"],
    ["system", "System"],
  ] as const)("opens the %s page directly from its own URL", async (tab, label) => {
    window.history.replaceState(null, "", `/settings/${tab}/`);
    const { container, root } = await renderSettings(tab);
    try {
      expect(window.location.pathname).toBe(`/settings/${tab}/`);
      expect(container.querySelector(`#settings-tab-${tab}`)?.getAttribute("aria-selected"))
        .toBe("true");
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim())
        .toBe(label);
      expect(container.querySelector<HTMLElement>(`[data-settings-panel="${tab}"]`)?.hidden)
        .toBe(false);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
