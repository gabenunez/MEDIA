import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MediaTitle } from "./media-title";

it("shows readable title text until the logo loads and restores it if the image fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(() => root.render(createElement(MediaTitle, {
      title: "Example Show",
      logoPath: "/api/media/2/logo",
    })));
    const text = container.querySelector("h1 span")!;
    const img = container.querySelector("h1 img")!;
    expect(text.textContent).toBe("Example Show");
    expect(text.classList.contains("sr-only")).toBe(false);
    expect(img.classList.contains("invisible")).toBe(true);

    Object.defineProperty(img, "naturalWidth", { value: 800 });
    await act(() => { img.dispatchEvent(new Event("load")); });
    expect(text.classList.contains("sr-only")).toBe(true);
    expect(img.classList.contains("invisible")).toBe(false);
    expect(img.getAttribute("aria-hidden")).toBe("true");

    await act(() => { img.dispatchEvent(new Event("error")); });
    expect(text.classList.contains("sr-only")).toBe(false);
    expect(img.classList.contains("invisible")).toBe(true);
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.unstubAllGlobals();
  }
});
