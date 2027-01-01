import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeData, UpdateStatus } from "@/lib/api";
import { AppNotifications } from "./app-notifications";

const state = vi.hoisted(() => ({
  status: null as UpdateStatus | null,
  loading: false,
  openModal: vi.fn(),
  getHome: vi.fn(),
  currentProfile: { id: 1 } as { id: number },
}));

vi.mock("@/components/update-status-provider", () => ({
  useUpdateStatus: () => ({
    status: state.status,
    loading: state.loading,
    openModal: state.openModal,
  }),
}));
vi.mock("@/lib/api", () => ({
  api: { getHome: state.getHome },
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ currentProfile: state.currentProfile }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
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
  installDir: "/tmp/media",
  updateProgress: null,
  updateCheckWarning: null,
};

const updateReady: UpdateStatus = {
  ...baseStatus,
  latestVersion: "1.2.0",
  latestReleaseName: "MEDIA! v1.2.0",
  updateAvailable: true,
  releaseUrl: "https://github.com/gabenunez/MEDIA/releases/tag/v1.2.0",
  releaseNotes: "A new version is ready.",
};

const emptyHome: HomeData = {
  continueWatching: [],
  recentlyAdded: [],
  favorites: [],
  libraries: [],
  decks: [],
  tmdbConfigured: false,
  recentPlay: null,
};

const contentHome: HomeData = {
  ...emptyHome,
  recentlyAdded: [{ id: 1, libraryId: 1, type: "movie", title: "Severance" }],
};

async function renderNotifications(home: HomeData, status: UpdateStatus | null) {
  state.status = status;
  state.getHome.mockResolvedValue(home);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(AppNotifications));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(state.getHome).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  return { container, root };
}

describe("AppNotifications", () => {
  beforeEach(() => {
    localStorage.clear();
    state.loading = false;
    state.openModal.mockReset();
    state.getHome.mockReset();
    state.currentProfile = { id: 1 };
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });

  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("stays hidden when no action is required", async () => {
    const { container, root } = await renderNotifications(
      { ...emptyHome, tmdbConfigured: true },
      { ...updateReady, updateInProgress: true },
    );
    expect(container.querySelector("[data-app-notifications-trigger]")).toBeNull();
    await act(async () => root.unmount());
  });

  it("shows active tasks, opens the card stack, and dismisses only non-update tasks", async () => {
    const { container, root } = await renderNotifications(contentHome, updateReady);
    const trigger = container.querySelector<HTMLButtonElement>("[data-app-notifications-trigger]");
    expect(trigger?.getAttribute("aria-label")).toBe("Up next: 2 active tasks");
    expect(trigger?.textContent).toContain("2");
    expect(container.querySelector("[data-app-notifications-panel]")).toBeNull();

    await act(async () => trigger?.click());
    expect(container.querySelector("[data-app-notifications-panel]")).toBeTruthy();
    expect(container.querySelector('[data-notification-task="update"]')).toBeTruthy();
    expect(container.querySelector('[data-notification-task="tmdb"]')).toBeTruthy();
    expect(
      container.querySelector('[data-notification-task="tmdb"] a')?.getAttribute("href"),
    ).toMatch(/^\/settings\/connections\/?#api-keys$/);
    expect(container.querySelector('[data-notification-task="update"] [aria-label^="Dismiss"]')).toBeNull();

    const dismiss = container.querySelector<HTMLButtonElement>('[aria-label="Dismiss TMDB key task"]');
    expect(dismiss).toBeTruthy();
    await act(async () => dismiss?.click());

    expect(container.querySelector('[data-notification-task="tmdb"]')).toBeNull();
    expect(container.querySelector('[data-notification-task="update"]')).toBeTruthy();
    expect(container.querySelector("[data-app-notifications-trigger]")?.textContent).toContain("1");
    expect(localStorage.getItem("media:tmdb-tip-dismissed:/")).toBe("1");

    const updateButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Update now"));
    expect(updateButton).toBeTruthy();
    await act(async () => updateButton?.click());
    expect(state.openModal).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-app-notifications-panel]")).toBeNull();

    await act(async () => root.unmount());
  });

  it("remembers a dismissed setup task while keeping the update available", async () => {
    localStorage.setItem("media:tmdb-tip-dismissed:/", "1");
    const { container, root } = await renderNotifications(contentHome, updateReady);
    expect(container.querySelector("[data-app-notifications-trigger]")?.getAttribute("aria-label"))
      .toBe("Up next: 1 active task");
    await act(async () => root.unmount());
  });

  it("hides the trigger when the update is resolved and no setup task remains", async () => {
    const { container, root } = await renderNotifications(
      { ...contentHome, tmdbConfigured: true },
      baseStatus,
    );
    expect(container.querySelector("[data-app-notifications-trigger]")).toBeNull();
    await act(async () => root.unmount());
  });

  it("does not show server update notifications to non-owner profiles", async () => {
    state.currentProfile = { id: 2 };
    const { container, root } = await renderNotifications(
      { ...contentHome, tmdbConfigured: true },
      updateReady,
    );
    expect(container.querySelector("[data-app-notifications-trigger]")).toBeNull();
    await act(async () => root.unmount());
  });

  it("keeps setup tasks for non-owner adults without adding server update tasks", async () => {
    state.currentProfile = { id: 2 };
    const { container, root } = await renderNotifications(contentHome, updateReady);
    const trigger = container.querySelector<HTMLButtonElement>("[data-app-notifications-trigger]");
    expect(trigger?.getAttribute("aria-label")).toBe("Up next: 1 active task");
    await act(async () => trigger?.click());
    expect(container.querySelector('[data-notification-task="update"]')).toBeNull();
    expect(container.querySelector('[data-notification-task="tmdb"]')).toBeTruthy();
    await act(async () => root.unmount());
  });
});
