import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type UserProfile } from "@/lib/api";
import { ProfileProvider, useProfiles } from "./profile-provider";

const avatarCache = vi.hoisted(() => ({
  preloadProfileAvatar: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/profile-avatar-cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/profile-avatar-cache")>(),
  preloadProfileAvatar: avatarCache.preloadProfileAvatar,
}));

const mainProfile: UserProfile = {
  id: 1,
  name: "Main",
  avatarColor: "cyan",
  avatarPath: null,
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
  avatarPath: "/api/images/profile-avatar-2-maya.webp",
  isChild: true,
  movieRatingLimit: "PG",
  tvRatingLimit: "TV-PG",
  hideUnrated: true,
};

function ProfileSwitchProbe() {
  const { currentProfile, selected, switchProfile } = useProfiles();
  return createElement(
    "div",
    null,
    createElement("span", null, `${currentProfile?.name ?? "none"}:${selected ? "selected" : "unselected"}`),
    createElement(
      "button",
      { type: "button", onClick: () => void switchProfile(2) },
      "Switch",
    ),
  );
}

afterEach(() => {
  avatarCache.preloadProfileAvatar.mockClear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ProfileProvider switching", () => {
  it("leaves the current profile unset until a profile is configured", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const getProfiles = vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [],
      currentProfileId: null,
      selected: false,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileSwitchProbe)));
      });
      await act(async () => { await Promise.resolve(); });

      expect(container.textContent).toContain("none:unselected");
      expect(getProfiles).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("prepares profile pictures before revealing the app shell", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let finishAvatar = () => {};
    avatarCache.preloadProfileAvatar.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishAvatar = resolve;
    }));
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [mayaProfile],
      currentProfileId: mayaProfile.id,
      selected: true,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileSwitchProbe)));
      });
      await act(async () => { await Promise.resolve(); });
      expect(container.textContent).toContain("none:unselected");
      expect(avatarCache.preloadProfileAvatar).toHaveBeenCalledWith(mayaProfile.avatarPath);

      await act(async () => {
        finishAvatar();
        await Promise.resolve();
      });
      expect(container.textContent).toContain("Maya:selected");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("activates the switched profile immediately without refetching the list", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const getProfiles = vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [mainProfile, mayaProfile],
      currentProfileId: 1,
      selected: true,
    });
    const switched = {
      id: mayaProfile.id,
      name: mayaProfile.name,
      avatarColor: mayaProfile.avatarColor,
      avatarPath: mayaProfile.avatarPath,
      isChild: mayaProfile.isChild,
      movieRatingLimit: mayaProfile.movieRatingLimit,
      tvRatingLimit: mayaProfile.tvRatingLimit,
      hideUnrated: mayaProfile.hideUnrated,
      hasPin: mayaProfile.hasPin,
      createdAt: mayaProfile.createdAt,
      updatedAt: mayaProfile.updatedAt,
    } as UserProfile;
    const switchProfile = vi.spyOn(api, "switchProfile").mockResolvedValue({
      success: true,
      profile: switched,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileSwitchProbe)));
      });
      await act(async () => { await Promise.resolve(); });
      expect(container.textContent).toContain("Main:selected");

      const button = container.querySelector("button")!;
      await act(async () => button.click());
      await act(async () => { await Promise.resolve(); });

      expect(container.textContent).toContain("Maya:selected");
      expect(switchProfile).toHaveBeenCalledWith(2, undefined);
      expect(avatarCache.preloadProfileAvatar).toHaveBeenCalledWith(mayaProfile.avatarPath);
      expect(getProfiles).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
