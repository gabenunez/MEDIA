import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@/lib/api";
import { UpdateManager } from "./update-manager";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const mocks = vi.hoisted(() => ({
  saveUpdateSettings: vi.fn(),
  refresh: vi.fn(),
  setIncludeBetaReleases: vi.fn(),
  status: null as UpdateStatus | null,
}));

vi.mock("@/lib/api", () => ({
  api: { saveUpdateSettings: mocks.saveUpdateSettings },
}));
vi.mock("@/components/update-status-provider", () => ({
  useUpdateStatus: () => ({
    status: mocks.status,
    loading: false,
    checking: false,
    refresh: mocks.refresh,
    setIncludeBetaReleases: mocks.setIncludeBetaReleases,
  }),
}));
vi.mock("@/components/use-apply-update", () => ({
  useApplyUpdate: () => ({
    applying: false,
    message: null,
    error: null,
    applyUpdate: vi.fn(),
  }),
}));

const stableStatus: UpdateStatus = {
  currentVersion: "1.0.0",
  latestVersion: "1.0.0",
  latestReleaseName: "MEDIA! v1.0.0",
  latestIsPrerelease: false,
  includeBetaReleases: false,
  updateAvailable: false,
  releaseUrl: "https://github.com/gabenunez/MEDIA/releases/tag/v1.0.0",
  releaseNotes: null,
  publishedAt: null,
  updateSupported: true,
  updateInProgress: false,
  installDir: "/opt/media",
  updateProgress: null,
  updateCheckWarning: null,
};

beforeEach(() => {
  document.body.innerHTML = "";
  mocks.saveUpdateSettings.mockReset().mockResolvedValue({
    success: true,
    includeBetaReleases: true,
  });
  mocks.refresh.mockReset().mockResolvedValue({
    ...stableStatus,
    latestVersion: "1.1.0",
    includeBetaReleases: true,
    latestIsPrerelease: true,
  });
  mocks.setIncludeBetaReleases.mockReset();
  mocks.status = stableStatus;
});

describe("UpdateManager beta releases setting", () => {
  it("shows the new checked state immediately while the save is still in flight", async () => {
    let finishSave!: (value: { success: boolean; includeBetaReleases: boolean }) => void;
    mocks.saveUpdateSettings.mockReturnValue(new Promise((resolve) => {
      finishSave = resolve;
    }));

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(createElement(UpdateManager));
      });
      expect(container.querySelector("button[aria-expanded]")).toBeNull();
      const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

      await act(async () => {
        checkbox.click();
        await Promise.resolve();
      });

      expect(checkbox.checked).toBe(true);
      expect(checkbox.disabled).toBe(true);
      expect(mocks.setIncludeBetaReleases).toHaveBeenCalledWith(true);

      await act(async () => {
        finishSave({ success: true, includeBetaReleases: true });
        await Promise.resolve();
      });
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("always shows the Docker update command for container installs", async () => {
    mocks.status = {
      ...stableStatus,
      container: true,
      updateSupported: false,
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(UpdateManager));
    });
    expect(container.querySelector("button[aria-expanded]")).toBeNull();
    expect(container.textContent).toContain("Running in Docker");
    expect(container.textContent).toContain("docker compose pull && docker compose up -d");
    expect(container.querySelector("[data-docker-update-note]")).toBeTruthy();

    await act(async () => root.unmount());
  });

  it("saves the opt-in and immediately refreshes update status", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(UpdateManager));
    });

    expect(container.querySelector("button[aria-expanded]")).toBeNull();
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const label = checkbox.closest("label");
    expect(label?.textContent).toContain("Beta releases");
    expect(checkbox.checked).toBe(false);

    await act(async () => {
      checkbox.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(mocks.saveUpdateSettings).toHaveBeenCalledWith(true);
      expect(mocks.setIncludeBetaReleases).toHaveBeenCalledWith(true);
      expect(mocks.refresh).toHaveBeenCalledWith(true);
    });
    expect(container.textContent).toContain("Beta releases enabled");

    await act(async () => root.unmount());
  });

  it("shows one clear release title and keeps long notes out of a nested scroll box", async () => {
    mocks.status = {
      ...stableStatus,
      currentVersion: "1.1.7",
      latestVersion: "1.1.8",
      latestReleaseName: "MEDIA! v1.1.8",
      updateAvailable: true,
      releaseNotes: [
        "MEDIA! 1.1.8 makes playback calmer.",
        "",
        "### Playback",
        "",
        "- First outcome",
        "- Second outcome",
        "- Third outcome",
        "- Fourth outcome",
      ].join("\n"),
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(createElement(UpdateManager));
      });

      expect(container.textContent).toContain("MEDIA! v1.1.8 is ready");
      expect(container.textContent).toContain("Stable");
      expect(container.textContent).not.toContain("Update available: v1.1.8: MEDIA! v1.1.8");
      expect(container.querySelector(".overflow-y-auto")).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
