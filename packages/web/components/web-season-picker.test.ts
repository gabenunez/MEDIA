import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaSeason } from "@/app/media/types";
import { WebSeasonPicker } from "./web-season-picker";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const seasons: MediaSeason[] = Array.from({ length: 8 }, (_, index) => ({
  id: index + 1,
  seasonNumber: index + 1,
  episodes: [],
}));

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("WebSeasonPicker", () => {
  it("reveals scroll arrows only when the season row overflows", async () => {
    const onSelect = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(WebSeasonPicker, {
          seasons,
          selectedSeasonId: 1,
          onSelect,
        }));
      });
      expect(container.querySelector('[aria-label="Next seasons"]')).toBeNull();

      const row = container.querySelector<HTMLElement>("[data-web-season-row]")!;
      Object.defineProperty(row, "scrollWidth", { value: 900, configurable: true });
      Object.defineProperty(row, "clientWidth", { value: 320, configurable: true });
      Object.defineProperty(row, "scrollLeft", { value: 0, writable: true, configurable: true });
      const scrollTo = vi.fn();
      Object.defineProperty(row, "scrollTo", { value: scrollTo, configurable: true });

      await act(async () => {
        row.dispatchEvent(new Event("scroll"));
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      const previous = container.querySelector<HTMLButtonElement>('[aria-label="Previous seasons"]')!;
      const next = container.querySelector<HTMLButtonElement>('[aria-label="Next seasons"]')!;
      expect(previous.disabled).toBe(true);
      expect(next.disabled).toBe(false);

      await act(async () => next.click());
      expect(scrollTo).toHaveBeenCalledWith({ left: 230, behavior: "smooth" });

      row.scrollLeft = 300;
      await act(async () => {
        row.dispatchEvent(new Event("scroll"));
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
      expect(previous.disabled).toBe(false);
      expect(next.disabled).toBe(false);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("uses Left and Right arrow keys to select adjacent seasons", async () => {
    const onSelect = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(WebSeasonPicker, {
          seasons,
          selectedSeasonId: 1,
          onSelect,
        }));
      });
      const row = container.querySelector<HTMLElement>("[data-web-season-row]")!;
      const buttons = Array.from(
        row.querySelectorAll<HTMLButtonElement>("[data-web-season-option]"),
      );
      expect(buttons).toHaveLength(8);

      await act(async () => {
        buttons[0]!.focus();
        row.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      });
      expect(onSelect).toHaveBeenCalledWith(seasons[1], buttons[1]);
      expect(document.activeElement).toBe(buttons[1]);

      await act(async () => {
        buttons[1]!.focus();
        row.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      });
      expect(onSelect).toHaveBeenLastCalledWith(seasons[7], buttons[7]);
      expect(document.activeElement).toBe(buttons[7]);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
