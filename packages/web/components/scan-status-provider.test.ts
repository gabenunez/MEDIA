import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ServerStatus } from "@/lib/api";
import { PROFILE_SWITCHED_EVENT } from "@/lib/profile-events";
import { ScanStatusProvider, useScanStatus } from "./scan-status-provider";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function StatusProbe() {
  const { status } = useScanStatus();
  return createElement("span", null, status?.libraries[0]?.name ?? "loading");
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ScanStatusProvider", () => {
  it("does not rerender consumers when an idle status poll returns identical data", async () => {
    const status = {
      libraries: [{ id: 1, name: "Movies" }],
    } as unknown as ServerStatus;
    vi.spyOn(api, "getStatus").mockResolvedValue(status);
    let renders = 0;
    function RefreshProbe() {
      renders += 1;
      const value = useScanStatus();
      return createElement(
        "button",
        { type: "button", onClick: () => void value.refresh() },
        value.status?.libraries[0]?.name ?? "loading",
      );
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ScanStatusProvider, null, createElement(RefreshProbe)));
        await Promise.resolve();
      });
      const settledRenders = renders;
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")?.click();
        await Promise.resolve();
      });
      expect(container.textContent).toBe("Movies");
      expect(renders).toBe(settledRenders);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("drops the previous profile's library status when the profile changes", async () => {
    let resolveKid!: (status: ServerStatus) => void;
    vi.spyOn(api, "getStatus")
      .mockResolvedValueOnce({
        libraries: [{ id: 1, name: "Adult Library" }],
      } as unknown as ServerStatus)
      .mockImplementationOnce(() => new Promise<ServerStatus>((resolve) => {
        resolveKid = resolve;
      }));

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(ScanStatusProvider, null, createElement(StatusProbe)),
        );
      });
      expect(container.textContent).toBe("Adult Library");

      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(PROFILE_SWITCHED_EVENT, { detail: { profileId: 3 } }),
        );
      });
      expect(container.textContent).toBe("loading");

      await act(async () => {
        resolveKid({
          libraries: [{ id: 1, name: "Kid Library" }],
        } as unknown as ServerStatus);
      });
      expect(container.textContent).toBe("Kid Library");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
