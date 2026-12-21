import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ProfileDetail, type UserProfile } from "@/lib/api";
import { ProfileManager } from "./profile-manager";
import { ProfileProvider, useProfiles } from "./profile-provider";

const mainProfile: UserProfile = {
  id: 1,
  name: "Main",
  avatarColor: "cyan",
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
  isChild: true,
  movieRatingLimit: "PG",
  tvRatingLimit: "TV-PG",
  hideUnrated: true,
};

const mainDetail: ProfileDetail = { ...mainProfile, exclusions: [] };
const mayaDetail: ProfileDetail = { ...mayaProfile, exclusions: [] };

function ProfileHarness() {
  const { loading } = useProfiles();
  return loading ? createElement("span", null, "Loading") : createElement(ProfileManager);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ProfileManager", () => {
  it("adds a newly created profile immediately without reloading the page", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const getProfiles = vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [mainProfile],
      currentProfileId: 1,
      selected: true,
    });
    const getProfile = vi.spyOn(api, "getProfile").mockImplementation(async (id) => (
      id === 1 ? mainDetail : mayaDetail
    ));
    vi.spyOn(api, "createProfile").mockResolvedValue({
      success: true,
      profile: mayaDetail,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    const flush = async () => {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await flush();
      expect(container.textContent).toContain("Main");

      const addButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Add profile");
      expect(addButton).toBeTruthy();
      await act(async () => addButton?.click());

      const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]');
      expect(nameInput).toBeTruthy();
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setValue?.call(nameInput, "Maya");
        nameInput?.dispatchEvent(new Event("input", { bubbles: true }));
      });

      const createButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Create profile");
      expect(createButton).toBeTruthy();
      await act(async () => createButton?.click());
      await flush();

      expect(container.textContent).toContain("Maya");
      expect(container.textContent).toContain("Profile created.");
      expect(getProfiles).toHaveBeenCalledTimes(1);
      expect(getProfile).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
