import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MediaTitle } from "./media-title";

it.each([false, true])("keeps one title slot while resolving the logo (slow: %s)", async (slow) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(() => root.render(createElement(MediaTitle, {
      title: "Example Show",
      logoPath: "/api/media/2/logo",
    })));
    const slot = container.querySelector<HTMLElement>("[data-logo-state]")!;
    const text = container.querySelector("h1 .media-title-text")!;
    const img = container.querySelector<HTMLImageElement>("h1 img")!;
    expect(text.textContent).toBe("Example Show");
    expect(slot.dataset.logoState).toBe("waiting");

    if (slow) {
      await act(() => { vi.advanceTimersByTime(200); });
      expect(slot.dataset.logoState).toBe("text");
    }

    Object.defineProperty(img, "naturalWidth", { value: 800 });
    let finishDecode: () => void = () => {};
    img.decode = () => new Promise<void>((resolve) => { finishDecode = resolve; });
    await act(() => { img.dispatchEvent(new Event("load")); });
    expect(slot.dataset.logoState).toBe(slow ? "text" : "waiting");

    await act(() => { finishDecode(); });
    await act(() => { vi.advanceTimersByTime(200); });
    expect(slot.dataset.logoState).toBe("logo");
    expect(container.querySelector("[data-logo-state]")).toBe(slot);
    expect(slot.textContent).toBe("Example Show");
    expect(img.getAttribute("aria-hidden")).toBe("true");

    await act(() => { img.dispatchEvent(new Event("error")); });
    expect(slot.dataset.logoState).toBe("text");
  } finally {
    await act(() => root.unmount());
    container.remove();
    complete.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
