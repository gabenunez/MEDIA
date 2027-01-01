import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@/lib/api";
import { UpdateAvailableButton } from "./update-available-button";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const state = vi.hoisted(() => ({
  currentProfile: { id: 1 } as { id: number },
  status: null as UpdateStatus | null,
}));

vi.mock("@/components/update-status-provider", () => ({
  useUpdateStatus: () => ({
    status: state.status,
    loading: false,
    openModal: vi.fn(),
  }),
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ currentProfile: state.currentProfile }),
}));

const updatingStatus: UpdateStatus = {
  currentVersion: "1.1.0",
  latestVersion: "1.2.0",
  latestReleaseName: "MEDIA! v1.2.0",
  latestIsPrerelease: false,
  includeBetaReleases: false,
  updateAvailable: true,
  releaseUrl: null,
  releaseNotes: null,
  publishedAt: null,
  updateSupported: true,
  updateInProgress: true,
  container: false,
  installDir: "/opt/media",
  updateProgress: {
    phase: "building",
    message: "Building",
    error: null,
    releaseTag: "v1.2.0",
    startedAt: null,
    updatedAt: null,
    elapsedMs: 0,
    steps: [],
    logTail: [],
  },
  updateCheckWarning: null,
};

beforeEach(() => {
  document.body.replaceChildren();
  state.currentProfile = { id: 1 };
  state.status = updatingStatus;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("UpdateAvailableButton", () => {
  it("shows the update progress button to the owner", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateAvailableButton));
      });
      expect(container.querySelector("button")).toBeTruthy();
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("hides update progress from non-owner profiles", async () => {
    state.currentProfile = { id: 2 };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(UpdateAvailableButton));
      });
      expect(container.querySelector("button")).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
