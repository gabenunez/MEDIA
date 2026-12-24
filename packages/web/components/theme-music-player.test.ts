import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { ThemeMusicSettingsProvider, THEME_MUSIC_ENABLED_KEY, THEME_MUSIC_VOLUME_KEY } from "./theme-music-settings";
import { ThemeMusicProvider } from "./theme-music-player";

const mocks = vi.hoisted(() => ({
  ensureAudioUnlocked: vi.fn(),
}));

vi.mock("@/lib/audio-unlock", () => ({
  ensureAudioUnlocked: mocks.ensureAudioUnlocked,
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  src: string;
  preload = "";
  volume = 0;
  muted = false;
  paused = true;
  duration = 20;
  readyState = 0;
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  removeAttribute = vi.fn((name: string) => {
    if (name === "src") this.src = "";
  });
  load = vi.fn(() => {
    this.dispatchEvent(new Event("canplay"));
  });

  constructor(src: string) {
    super();
    this.src = src;
    FakeAudio.instances.push(this);
  }
}

const frameCallbacks: FrameRequestCallback[] = [];
let now = 0;

function flushFade() {
  now = 2_000;
  for (const callback of frameCallbacks.splice(0)) callback(now);
}

beforeEach(() => {
  localStorage.clear();
  FakeAudio.instances = [];
  frameCallbacks.length = 0;
  now = 0;
  mocks.ensureAudioUnlocked.mockReset().mockResolvedValue(undefined);
  vi.spyOn(api, "themeMusicUrl").mockImplementation((mediaId) => `/api/media/${mediaId}/theme`);
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("fetch", vi.fn(async () => ({
    status: 200,
    ok: true,
    blob: async () => new Blob(["theme"]),
  })));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:theme-music");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frameCallbacks.push(callback);
    return frameCallbacks.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("ThemeMusicProvider", () => {
  it("fades theme music in at the configured default volume", async () => {
    localStorage.setItem(THEME_MUSIC_VOLUME_KEY, "65");
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(
            ThemeMusicSettingsProvider,
            null,
            createElement(ThemeMusicProvider, {
              mediaId: 901,
              children: createElement("div", null, "Media page"),
            }),
          ),
        );
        await settle();
      });
      expect(FakeAudio.instances).toHaveLength(1);
      await act(async () => flushFade());
      expect(FakeAudio.instances[0]?.muted).toBe(false);
      expect(FakeAudio.instances[0]?.volume).toBeCloseTo(0.65, 5);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("does not fetch or play theme music when disabled", async () => {
    localStorage.setItem(THEME_MUSIC_ENABLED_KEY, "0");
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(
            ThemeMusicSettingsProvider,
            null,
            createElement(ThemeMusicProvider, {
              mediaId: 902,
              children: createElement("div", null, "Media page"),
            }),
          ),
        );
        await settle();
      });
      expect(globalThis.fetch).not.toHaveBeenCalled();
      expect(FakeAudio.instances).toHaveLength(0);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
