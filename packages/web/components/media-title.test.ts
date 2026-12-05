import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MediaTitle } from "./media-title";

it("changes a text heading to a logo only on the next visit, and keeps the slot on image failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const title = "Example Show";
  const logoPath = "/api/media/2/logo";
  const render = (key: string, path: string | null) =>
    act(() => root.render(createElement(MediaTitle, { key, title, logoPath: path })));
  try {
    await render("first-visit", null);
    expect(container.querySelector("h1")?.textContent).toBe(title);
    expect(container.querySelector("h1 img")).toBeNull();

    await render("first-visit", logoPath);
    expect(container.querySelector("h1 img")).toBeNull();

    await render("next-visit", logoPath);
    const slot = container.querySelector<HTMLElement>("[data-logo-state]")!;
    const img = container.querySelector<HTMLImageElement>("h1 img")!;
    expect(slot.dataset.logoState).toBe("logo");
    expect(img.getAttribute("src")).toBe(logoPath);
    expect(slot.textContent).toBe(title);
    expect(img.getAttribute("aria-hidden")).toBe("true");

    await act(() => { img.dispatchEvent(new Event("error")); });
    expect(slot.dataset.logoState).toBe("text");
    expect(container.querySelector("[data-logo-state]")).toBe(slot);
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.unstubAllGlobals();
  }
});
