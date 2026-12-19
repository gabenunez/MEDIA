import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MediaTitle } from "./media-title";

it("shows a logo as soon as artwork arrives and falls back to text only when every source fails", async () => {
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

it("uses the inline logo first, then falls back to the authenticated image and text", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const logoPath = "/api/media/2/logo";
  const logoDataUrl = "data:image/webp;base64,UklGRg==";
  try {
    await act(() => root.render(createElement(MediaTitle, { title: "Example", logoPath, logoDataUrl })));
    const slot = container.querySelector("[data-logo-state]")!;
    const inline = slot.querySelector("img")!;
    expect(slot.getAttribute("data-logo-state")).toBe("logo");
    expect(inline.getAttribute("src")).toBe(logoDataUrl);
    expect(inline.getAttribute("decoding")).toBe("sync");
    await act(() => { inline.dispatchEvent(new Event("error")); });
    const fallback = slot.querySelector("img")!;
    expect(fallback.getAttribute("src")).toBe(logoPath);
    expect(slot.getAttribute("data-logo-state")).toBe("logo");
    await act(() => { fallback.dispatchEvent(new Event("error")); });
    expect(slot.getAttribute("data-logo-state")).toBe("text");
    expect(slot.textContent).toBe("Example");
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("never reveals text while a TV logo is waiting to be measured", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("devicePixelRatio", 2);
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(() => root.render(createElement(MediaTitle, {
      title: "Example Show",
      logoDataUrl: "data:image/webp;base64,UklGRg==",
      fitLogoToDevicePixels: true,
    })));
    const slot = container.querySelector<HTMLElement>("[data-logo-state]")!;
    const image = slot.querySelector("img")!;
    expect(slot.dataset.logoState).toBe("loading");
    expect(slot.textContent).toBe("Example Show");

    Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 200 } });
    await act(() => { image.dispatchEvent(new Event("load")); });
    expect(slot.dataset.logoState).toBe("logo");
    expect(image.style.maxWidth).toBe("320px");
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("keeps the TV hero title readable while loading and never stretches the logo on a high-density display", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("devicePixelRatio", 2);
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const logoPath = "/api/media/2/logo";
  try {
    await act(() => root.render(createElement(MediaTitle, {
      title: "Example Show",
      logoPath,
      logoDataUrl: "data:image/webp;base64,UklGRg==",
      logoSize: { width: 640, height: 200 },
      fitLogoToDevicePixels: true,
    })));
    const slot = container.querySelector<HTMLElement>("[data-logo-state]")!;
    const image = slot.querySelector("img")!;
    expect(image.getAttribute("src")).toBe("data:image/webp;base64,UklGRg==");
    expect(slot.dataset.logoState).toBe("logo");
    expect(image.style.maxWidth).toBe("320px");
    Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 200 } });
    await act(() => { image.dispatchEvent(new Event("load")); });
    expect(slot.dataset.logoState).toBe("logo");
    expect(image.style.maxWidth).toBe("320px");

    vi.stubGlobal("devicePixelRatio", 5);
    await act(() => { window.dispatchEvent(new Event("resize")); });
    expect(slot.dataset.logoState).toBe("text");
    expect(slot.textContent).toBe("Example Show");
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.unstubAllGlobals();
  }
});
