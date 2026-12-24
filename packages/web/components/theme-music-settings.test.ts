import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_MUSIC_ENABLED_KEY,
  THEME_MUSIC_VOLUME_KEY,
  ThemeMusicSettingsProvider,
  isThemeMusicEnabled,
} from "./theme-music-settings";
import { ThemeMusicSettingsPanel } from "./theme-music-settings-panel";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

async function renderPanel() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ThemeMusicSettingsProvider,
        null,
        createElement(ThemeMusicSettingsPanel),
      ),
    );
  });
  return { container, root };
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
});

describe("ThemeMusicSettingsPanel", () => {
  it("defaults to enabled at 38 percent and persists the enable toggle", async () => {
    const { container, root } = await renderPanel();
    try {
      const toggle = container.querySelector<HTMLButtonElement>('[role="switch"]')!;
      const slider = container.querySelector<HTMLInputElement>("#theme-music-volume")!;
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(slider.value).toBe("38");
      expect(slider.disabled).toBe(false);
      expect(container.textContent).toContain("On · 38%");

      await act(async () => toggle.click());
      expect(localStorage.getItem(THEME_MUSIC_ENABLED_KEY)).toBe("0");
      expect(isThemeMusicEnabled()).toBe(false);
      expect(toggle.getAttribute("aria-checked")).toBe("false");
      expect(slider.disabled).toBe(true);
      expect(container.textContent).toContain("Off");

      await act(async () => toggle.click());
      expect(localStorage.getItem(THEME_MUSIC_ENABLED_KEY)).toBeNull();
      expect(isThemeMusicEnabled()).toBe(true);
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(slider.disabled).toBe(false);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("persists the default volume across remounts", async () => {
    const first = await renderPanel();
    let slider = first.container.querySelector<HTMLInputElement>("#theme-music-volume")!;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    try {
      await act(async () => {
        valueSetter?.call(slider, "65");
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        slider.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(localStorage.getItem(THEME_MUSIC_VOLUME_KEY)).toBe("65");
      expect(first.container.textContent).toContain("On · 65%");
      expect(first.container.textContent).toContain("65%");
    } finally {
      await act(async () => first.root.unmount());
      first.container.remove();
    }

    const second = await renderPanel();
    try {
      slider = second.container.querySelector<HTMLInputElement>("#theme-music-volume")!;
      expect(slider.value).toBe("65");
      expect(second.container.textContent).toContain("On · 65%");
    } finally {
      await act(async () => second.root.unmount());
      second.container.remove();
    }
  });
});
