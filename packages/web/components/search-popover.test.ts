import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchPopover } from "./search-popover";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

describe("SearchPopover mobile inputs", () => {
  const containers: HTMLElement[] = [];

  afterEach(() => {
    for (const container of containers.splice(0)) container.remove();
    vi.unstubAllGlobals();
  });

  it.each(["bar", "icon"] as const)(
    "uses at least 16px text in the %s search field so mobile browsers do not zoom",
    async (variant) => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const container = document.createElement("div");
      document.body.append(container);
      containers.push(container);
      const root = createRoot(container);

      await act(async () => root.render(createElement(SearchPopover, { variant })));
      if (variant === "icon") {
        await act(async () => container.querySelector("button")?.click());
      }

      const input = container.querySelector("input");
      expect(input).not.toBeNull();
      expect(input?.className.split(/\s+/)).toContain("text-base");
      expect(input?.className.split(/\s+/)).not.toContain("text-sm");

      await act(async () => root.unmount());
    },
  );
});
