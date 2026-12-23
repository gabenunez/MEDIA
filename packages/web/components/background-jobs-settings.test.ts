import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJobsSnapshot } from "@media-app/shared";
import { BackgroundJobsSettings } from "./background-jobs-settings";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const mocks = vi.hoisted(() => ({
  getBackgroundJobs: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: { getBackgroundJobs: mocks.getBackgroundJobs },
}));

const runningSnapshot: BackgroundJobsSnapshot = {
  playbackMarkers: {
    status: "running",
    current: {
      job: "movie-credits",
      label: "Dune: Part Two (2024)",
      stage: "Analyzing audio",
    },
    movieCredits: { completed: 4, total: 10 },
    episodeCredits: { completed: 20, total: 30 },
    seasonIntros: { completed: 18, total: 30 },
  },
  timelinePreviews: {
    status: "running",
    current: {
      label: "Dance Moms: S02E03 · Episode title",
      stage: "Extracting preview frames",
      framesCompleted: 12,
      framesTotal: 40,
    },
    completed: 40,
    total: 60,
  },
};

const completeSnapshot: BackgroundJobsSnapshot = {
  playbackMarkers: {
    status: "complete",
    current: null,
    movieCredits: { completed: 10, total: 10 },
    episodeCredits: { completed: 30, total: 30 },
    seasonIntros: { completed: 30, total: 30 },
  },
  timelinePreviews: {
    status: "complete",
    current: null,
    completed: 60,
    total: 60,
  },
};

beforeEach(() => {
  mocks.getBackgroundJobs.mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("BackgroundJobsSettings", () => {
  it("opens when work is active and shows current jobs with their progress", async () => {
    mocks.getBackgroundJobs.mockResolvedValue(runningSnapshot);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackgroundJobsSettings));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(container.textContent).toContain("Dune: Part Two (2024)");
      });

      const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(container.textContent).toContain("Running");
      expect(container.textContent).toContain("Movie credits");
      expect(container.textContent).toContain("4 of 10");
      expect(container.textContent).toContain("Episode credits");
      expect(container.textContent).toContain("20 of 30");
      expect(container.textContent).toContain("Season intros");
      expect(container.textContent).toContain("18 of 30");
      expect(container.textContent).toContain("Analyzing audio");
      expect(container.textContent).toContain("Dance Moms: S02E03 · Episode title");
      expect(container.textContent).toContain("Extracting preview frames");
      expect(container.textContent).toContain("12 of 40 frames");
      expect(container.textContent).toContain("40 of 60");
      expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(5);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("stays collapsed when everything is up to date", async () => {
    mocks.getBackgroundJobs.mockResolvedValue(completeSnapshot);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackgroundJobsSettings));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(container.textContent).toContain("Up to date");
      });
      const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");

      await act(async () => toggle.click());
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(container.textContent).toContain("10 of 10");
      expect(container.textContent).toContain("60 of 60");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
