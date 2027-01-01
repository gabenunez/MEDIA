import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invalidateApiCache } from "./api-cache";
import { resetHomeProgressForTests } from "./home-progress";
import { useLiveHomeData } from "./use-live-home-data";
import { AppNotifications } from "@/components/app-notifications";
import { ScanStatusProvider, useScanStatus } from "@/components/scan-status-provider";
import type { HomeData, ServerStatus } from "./api";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

vi.mock("@/components/update-status-provider", () => ({
  useUpdateStatus: () => ({
    status: null,
    loading: false,
    openModal: vi.fn(),
  }),
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ currentProfile: { id: 1 } }),
}));

const baseHome: HomeData = {
  continueWatching: [],
  recentlyAdded: [],
  favorites: [],
  libraries: [{ id: 1, name: "Movies", type: "movies", path: "/movies", itemCount: 1 }],
  decks: [],
  tmdbConfigured: true,
  recentPlay: null,
};

function statusFor(itemCount: number): ServerStatus {
  return {
    ffmpegAvailable: true,
    tmdbConfigured: true,
    libraries: [{ id: 1, name: "Movies", type: "movies", itemCount }],
    activeScan: null,
    activeScans: [],
    pendingDownloads: [],
  };
}

describe("Home catalog refresh", () => {
  afterEach(() => {
    invalidateApiCache();
    resetHomeProgressForTests();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses one Home request when a status poll sees a library count change", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let libraryCount = 1;
    let homeRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/status")) {
        return Response.json(statusFor(libraryCount));
      }
      if (url.endsWith("/api/home")) {
        homeRequests += 1;
        return Response.json({
          ...baseHome,
          libraries: [{
            ...baseHome.libraries[0],
            itemCount: libraryCount,
          }],
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    function HomeProbe() {
      const { data } = useLiveHomeData(baseHome);
      return createElement("span", { "data-home-count": "" }, data?.libraries[0]?.itemCount ?? "none");
    }

    function RefreshProbe() {
      const { refresh } = useScanStatus();
      return createElement(
        "button",
        { type: "button", onClick: () => void refresh() },
        "Refresh status",
      );
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          createElement(
            ScanStatusProvider,
            null,
            createElement(AppNotifications),
            createElement(HomeProbe),
            createElement(RefreshProbe),
          ),
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector("[data-home-count]")?.textContent).toBe("1");

      libraryCount = 2;
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")?.click();
        await Promise.resolve();
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(container.querySelector("[data-home-count]")?.textContent).toBe("2");
      });
      await act(async () => Promise.resolve());
      expect(homeRequests).toBe(1);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
