import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { OnboardingApiKeysForm } from "./onboarding-api-keys-form";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const settings = {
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
} as never;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function setInputValue(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("Input not found");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function renderForm(props: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(OnboardingApiKeysForm, { onContinue: () => undefined, ...props }));
  });
  await act(async () => { await Promise.resolve(); });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("OnboardingApiKeysForm", () => {
  it("lets the user continue without adding any keys", async () => {
    vi.spyOn(api, "getSettings").mockResolvedValue(settings);
    const onContinue = vi.fn();
    const { container, cleanup } = await renderForm({ onContinue });
    try {
      expect(container.textContent).toContain("Keys are tested before saving.");
      expect(container.querySelector('a[href="https://www.themoviedb.org/settings/api"]')).toBeTruthy();
      expect(container.querySelector('a[href="https://www.opensubtitles.com/en/consumers"]')).toBeTruthy();
      expect(container.querySelector('a[href="https://store.wyzie.io/redeem"]')).toBeTruthy();
      expect(container.querySelector('a[href="https://fanart.tv/get-an-api-key/"]')).toBeTruthy();

      const continueButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Continue");
      expect(continueButton).toBeTruthy();
      await act(async () => continueButton?.click());
      expect(onContinue).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it("saves a verified TMDB key and reports the refresh result", async () => {
    vi.spyOn(api, "getSettings").mockResolvedValue(settings);
    const update = vi.spyOn(api, "updateMetadata").mockResolvedValue({
      success: true,
      tmdbConfigured: true,
      metadataRefresh: { updated: 2, skipped: 0 },
    });
    const onKeySaved = vi.fn();
    const { container, cleanup } = await renderForm({ onKeySaved });
    try {
      const input = container.querySelector<HTMLInputElement>('input[aria-label="TMDB API key"]');
      await act(async () => setInputValue(input, "verified-key"));
      const save = input?.parentElement?.querySelector<HTMLButtonElement>("button");
      await act(async () => save?.click());
      await vi.waitFor(() => expect(onKeySaved).toHaveBeenCalledTimes(1));

      expect(update).toHaveBeenCalledWith("verified-key");
      expect(input?.value).toBe("");
      expect(container.textContent).toContain("Configured");
      expect(container.textContent).toContain("Saved. Updated 2 titles");
    } finally {
      await cleanup();
    }
  });

  it("keeps the entered key visible when the server rejects it", async () => {
    vi.spyOn(api, "getSettings").mockResolvedValue(settings);
    vi.spyOn(api, "updateMetadata").mockRejectedValue(
      new Error("TMDB rejected this API key. Check the key and try again."),
    );
    const onKeySaved = vi.fn();
    const { container, cleanup } = await renderForm({ onKeySaved });
    try {
      const input = container.querySelector<HTMLInputElement>('input[aria-label="TMDB API key"]');
      await act(async () => setInputValue(input, "bad-key"));
      const save = input?.parentElement?.querySelector<HTMLButtonElement>("button");
      await act(async () => save?.click());
      await vi.waitFor(() => {
        expect(container.querySelector('[role="alert"]')?.textContent).toContain("TMDB rejected this API key");
      });
      expect(input?.value).toBe("bad-key");
      expect(onKeySaved).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it("sends subtitle and fanart keys to their matching save endpoints", async () => {
    vi.spyOn(api, "getSettings").mockResolvedValue(settings);
    const osUpdate = vi.spyOn(api, "updateOpenSubtitlesKey").mockResolvedValue({
      success: true,
      opensubtitlesConfigured: true,
      wyzieConfigured: false,
    });
    const wyzieUpdate = vi.spyOn(api, "updateWyzieKey").mockResolvedValue({
      success: true,
      opensubtitlesConfigured: true,
      wyzieConfigured: true,
    });
    const fanartUpdate = vi.spyOn(api, "updateFanartKey").mockResolvedValue({
      success: true,
      fanartConfigured: true,
    });
    const { container, cleanup } = await renderForm();
    try {
      const cases = [
        ["OpenSubtitles API key", "os-key", osUpdate],
        ["Wyzie API key", "wyzie-key", wyzieUpdate],
        ["fanart.tv API key", "fanart-key", fanartUpdate],
      ] as const;
      for (const [label, value, spy] of cases) {
        const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
        await act(async () => setInputValue(input, value));
        const save = input?.parentElement?.querySelector<HTMLButtonElement>("button");
        await act(async () => save?.click());
        await vi.waitFor(() => expect(spy).toHaveBeenCalledWith(value));
      }
    } finally {
      await cleanup();
    }
  });
});
