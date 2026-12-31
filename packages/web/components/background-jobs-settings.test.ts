import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJobsSnapshot } from "@media-app/shared";
import { BackgroundJobsSettings, backgroundJobsPollDelayMs } from "./background-jobs-settings";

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
    introDbLookups: { completed: 6, total: 40 },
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
    introDbLookups: { completed: 40, total: 40 },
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

describe("backgroundJobsPollDelayMs", () => {
  it("polls quickly while jobs run and backs off when they wait or finish", () => {
    expect(backgroundJobsPollDelayMs(runningSnapshot)).toBe(2_500);
    expect(backgroundJobsPollDelayMs({
      ...completeSnapshot,
      playbackMarkers: { ...completeSnapshot.playbackMarkers, status: "waiting", waitingFor: "playback" },
    })).toBe(5_000);
    expect(backgroundJobsPollDelayMs(completeSnapshot)).toBe(15_000);
    expect(backgroundJobsPollDelayMs(null)).toBe(15_000);
  });
});

describe("BackgroundJobsSettings", () => {
  it("shows current jobs with their progress while work is active", async () => {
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

      expect(container.querySelector("button[aria-expanded]")).toBeNull();
      expect(container.textContent).toContain("Running");
      expect(container.textContent).toContain("IntroDB lookups");
      expect(container.textContent).toContain("6 of 40");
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
      expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(6);
    } finally {
      await act(async () => root.unmount());
    }
  });


  it("does not poll while its hidden settings tab is inactive", async () => {
    mocks.getBackgroundJobs.mockResolvedValue(runningSnapshot);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackgroundJobsSettings, { active: false }));
        await Promise.resolve();
      });
      expect(mocks.getBackgroundJobs).not.toHaveBeenCalled();

      await act(async () => {
        root.render(createElement(BackgroundJobsSettings, { active: true }));
        await Promise.resolve();
      });
      await vi.waitFor(() => expect(mocks.getBackgroundJobs).toHaveBeenCalledOnce());
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("stays open with its summary when everything is up to date", async () => {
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
      expect(container.querySelector("button[aria-expanded]")).toBeNull();
      expect(container.textContent).toContain("10 of 10");
      expect(container.textContent).toContain("60 of 60");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("labels an active IntroDB lookup separately from local analysis", async () => {
    mocks.getBackgroundJobs.mockResolvedValue({
      ...runningSnapshot,
      playbackMarkers: {
        ...runningSnapshot.playbackMarkers,
        current: {
          job: "episode-introdb",
          label: "Dance Moms: S01E03",
          stage: "Checking IntroDB",
        },
        introDbLookups: { completed: 12, total: 40 },
      },
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackgroundJobsSettings));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(container.textContent).toContain("IntroDB episode lookup");
      });
      expect(container.textContent).toContain("Dance Moms: S01E03");
      expect(container.textContent).toContain("Checking IntroDB");
      expect(container.textContent).toContain("12 of 40");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
