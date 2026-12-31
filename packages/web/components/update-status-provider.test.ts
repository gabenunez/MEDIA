import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@/lib/api";
import { UpdateStatusProvider, useUpdateStatus } from "./update-status-provider";

const mocks = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  currentProfile: { id: 1 } as { id: number } | null,
}));

vi.mock("@/lib/api", () => ({
  api: {
    checkForUpdates: mocks.checkForUpdates,
    getUpdateProgress: vi.fn().mockResolvedValue({ updateInProgress: false, progress: null }),
  },
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ currentProfile: mocks.currentProfile }),
}));

const baseStatus: UpdateStatus = {
  currentVersion: "1.1.0",
  latestVersion: "1.1.0",
  latestReleaseName: "MEDIA! v1.1.0",
  latestIsPrerelease: false,
  includeBetaReleases: false,
  updateAvailable: false,
  releaseUrl: null,
  releaseNotes: null,
  publishedAt: null,
  updateSupported: true,
  updateInProgress: false,
  container: false,
  installDir: "/opt/media",
  updateProgress: null,
  updateCheckWarning: null,
};

function Probe() {
  const { status, refresh, setIncludeBetaReleases, modalOpen } = useUpdateStatus();
  return createElement(
    "div",
    null,
    createElement(
      "span",
      { "data-update-status": "" },
      `${status?.latestVersion ?? "none"}:${status?.includeBetaReleases ?? "none"}`,
    ),
    createElement("span", { "data-update-modal": "" }, modalOpen ? "open" : "closed"),
    createElement("button", { type: "button", id: "beta", onClick: () => setIncludeBetaReleases(true) }, "Beta"),
    createElement("button", { type: "button", id: "refresh", onClick: () => void refresh(true) }, "Refresh"),
  );
}

beforeEach(() => {
  mocks.currentProfile = { id: 1 };
});

afterEach(() => {
  mocks.checkForUpdates.mockReset();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("UpdateStatusProvider initial check", () => {
  it("uses the server cache first and forces only explicit refreshes", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.checkForUpdates.mockResolvedValue(baseStatus);

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });
      expect(mocks.checkForUpdates).toHaveBeenNthCalledWith(1, false);

      await act(async () => {
        container.querySelector<HTMLButtonElement>("#refresh")?.click();
        await Promise.resolve();
      });
      expect(mocks.checkForUpdates).toHaveBeenNthCalledWith(2, true);
    } finally {
      await act(async () => root.unmount());
    }
  });
});

describe("UpdateStatusProvider preference changes", () => {
  it("ignores an older update check that resolves after the beta preference changed", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.checkForUpdates.mockResolvedValueOnce(baseStatus);

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });
      expect(container.textContent).toContain("1.1.0:false");

      let resolveStale!: (status: UpdateStatus) => void;
      mocks.checkForUpdates.mockImplementationOnce(() => new Promise<UpdateStatus>((resolve) => {
        resolveStale = resolve;
      }));
      await act(async () => {
        container.querySelector<HTMLButtonElement>("#refresh")?.click();
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>("#beta")?.click();
      });
      await act(async () => {
        resolveStale({ ...baseStatus, includeBetaReleases: false });
        await Promise.resolve();
      });

      expect(container.textContent).toContain("1.1.0:true");

      mocks.checkForUpdates.mockResolvedValueOnce({
        ...baseStatus,
        latestVersion: "1.1.1-beta.3",
        latestIsPrerelease: true,
        includeBetaReleases: true,
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>("#refresh")?.click();
        await Promise.resolve();
      });
      expect(container.textContent).toContain("1.1.1-beta.3:true");
    } finally {
      await act(async () => root.unmount());
    }
  });
});

describe("UpdateStatusProvider owner access", () => {
  it("does not check for server updates for non-owner profiles", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.currentProfile = { id: 2 };

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });

      expect(mocks.checkForUpdates).not.toHaveBeenCalled();
      expect(container.querySelector("[data-update-status]")?.textContent).toBe("none:none");
      expect(container.querySelector("[data-update-modal]")?.textContent).toBe("closed");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("discards an owner update check after switching to a non-owner profile", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.currentProfile = { id: 2 };
    let resolveCheck!: (status: UpdateStatus) => void;
    mocks.checkForUpdates.mockImplementationOnce(() => new Promise<UpdateStatus>((resolve) => {
      resolveCheck = resolve;
    }));

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });
      expect(mocks.checkForUpdates).not.toHaveBeenCalled();

      mocks.currentProfile = { id: 1 };
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });
      expect(mocks.checkForUpdates).toHaveBeenCalledTimes(1);

      mocks.currentProfile = { id: 2 };
      await act(async () => {
        root.render(createElement(UpdateStatusProvider, null, createElement(Probe)));
        await Promise.resolve();
      });

      await act(async () => {
        resolveCheck({ ...baseStatus, updateAvailable: true, updateInProgress: true });
        await Promise.resolve();
      });

      expect(container.querySelector("[data-update-status]")?.textContent).toBe("none:none");
      expect(container.querySelector("[data-update-modal]")?.textContent).toBe("closed");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
