import { act, createElement, useInsertionEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
}));

import { useBrowserPathname } from "./use-browser-pathname";

describe("useBrowserPathname", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("defers history-store notifications until after insertion effects", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    window.history.replaceState(null, "", "/");

    function Probe() {
      const pathname = useBrowserPathname();
      const [navigate, setNavigate] = useState(false);
      useInsertionEffect(() => {
        if (navigate) {
          window.history.pushState(null, "", "/watch/movie/7/?media=6");
        }
      }, [navigate]);
      return createElement(
        "button",
        { type: "button", onClick: () => setNavigate(true) },
        pathname,
      );
    }

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(Probe)));
      expect(container.textContent).toBe("/");
      await act(async () => {
        container.querySelector("button")?.click();
        await Promise.resolve();
      });
      expect(container.textContent).toBe("/watch/movie/7/");
      expect(consoleError.mock.calls.flat().join(" ")).not.toContain(
        "useInsertionEffect must not schedule updates",
      );
    } finally {
      await act(async () => root.unmount());
    }
  });
});
