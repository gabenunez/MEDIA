import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type UserProfile } from "@/lib/api";
import { ProfileGatedContent } from "./profile-gated-content";
import { ProfileProvider, useProfiles } from "./profile-provider";

const avatarCache = vi.hoisted(() => ({
  preloadProfileAvatar: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/profile-avatar-cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/profile-avatar-cache")>(),
  preloadProfileAvatar: avatarCache.preloadProfileAvatar,
}));

vi.mock("@/components/profile-chooser", () => ({
  ProfileChooser: () => createElement("div", null, "Choose a profile"),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const mainProfile: UserProfile = {
  id: 1,
  name: "Main",
  avatarColor: "cyan",
  avatarPath: "/api/images/profile-avatar-1.webp",
  isChild: false,
  movieRatingLimit: "NC-17",
  tvRatingLimit: "TV-MA",
  hideUnrated: false,
  hasPin: false,
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  totalTitleCount: 4,
  visibleTitleCount: 4,
  stats: {
    totalTitles: 4,
    visibleTitles: 4,
    hiddenTitles: 0,
    hiddenByRating: 0,
    handPickedExclusions: 0,
  },
};

const mayaProfile: UserProfile = {
  ...mainProfile,
  id: 2,
  name: "Maya",
  avatarColor: "rose",
  avatarPath: "/api/images/profile-avatar-2.webp",
};

let childMounts = 0;

function ProfileContentProbe() {
  const { currentProfile, switchProfile } = useProfiles();
  useEffect(() => {
    childMounts += 1;
  }, []);
  return createElement(
    "div",
    null,
    createElement("span", null, currentProfile?.name ?? "none"),
    createElement(
      "button",
      { type: "button", onClick: () => void switchProfile(2) },
      "Switch profile",
    ),
  );
}

afterEach(() => {
  avatarCache.preloadProfileAvatar.mockClear();
  childMounts = 0;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ProfileGatedContent", () => {
  it("shows the route skeleton while profiles are loading", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let resolveProfiles!: (value: {
      profiles: UserProfile[];
      currentProfileId: number | null;
      selected: boolean;
    }) => void;
    vi.spyOn(api, "getProfiles").mockImplementationOnce(() => new Promise((resolve) => {
      resolveProfiles = resolve;
    }));

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(
            ProfileProvider,
            null,
            createElement(
              ProfileGatedContent,
              null,
              createElement(ProfileContentProbe),
            ),
          ),
        );
        await Promise.resolve();
      });
      expect(container.querySelector("[data-app-loading-screen]")).toBeTruthy();
      expect(container.querySelector(".animate-pulse")).toBeTruthy();
      expect(container.textContent).not.toContain("Main");

      await act(async () => {
        resolveProfiles({
          profiles: [mainProfile, mayaProfile],
          currentProfileId: 1,
          selected: true,
        });
        await Promise.resolve();
      });
      expect(container.querySelector("[data-app-loading-screen]")).toBeNull();
      expect(container.textContent).toContain("Main");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("keeps the mounted page shell intact while switching profiles", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [mainProfile, mayaProfile],
      currentProfileId: 1,
      selected: true,
    });
    vi.spyOn(api, "switchProfile").mockResolvedValue({
      success: true,
      profile: mayaProfile,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(
            ProfileProvider,
            null,
            createElement(
              ProfileGatedContent,
              null,
              createElement(ProfileContentProbe),
            ),
          ),
        );
      });
      await act(async () => { await Promise.resolve(); });
      expect(container.textContent).toContain("Main");
      expect(childMounts).toBe(1);

      await act(async () => {
        container.querySelector("button")?.click();
        await Promise.resolve();
      });

      expect(container.textContent).toContain("Maya");
      expect(childMounts).toBe(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
