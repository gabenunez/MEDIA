import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ProfileDetail, type UserProfile } from "@/lib/api";
import { ProfileManager } from "./profile-manager";
import { ProfileProvider, useProfiles } from "./profile-provider";

const avatarCache = vi.hoisted(() => ({
  preloadProfileAvatar: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/profile-avatar-cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/profile-avatar-cache")>(),
  preloadProfileAvatar: avatarCache.preloadProfileAvatar,
}));

vi.mock("./profile-avatar-cropper", async () => {
  const { createElement } = await import("react");
  return {
    ProfileAvatarCropper: ({
      file,
      onApply,
    }: {
      file: File;
      onApply: (file: File, previewUrl: string) => void;
    }) => createElement(
      "button",
      { type: "button", onClick: () => onApply(file, "blob:profile-preview") },
      "Apply test crop",
    ),
  };
});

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
  isChild: true,
  movieRatingLimit: "PG",
  tvRatingLimit: "TV-PG",
  hideUnrated: true,
};

const mainDetail: ProfileDetail = { ...mainProfile, exclusions: [] };
const mayaDetail: ProfileDetail = { ...mayaProfile, exclusions: [] };
const gabeProfile: UserProfile = {
  ...mainProfile,
  name: "Gabe",
  avatarColor: "amber",
  totalTitleCount: 0,
  visibleTitleCount: 0,
  stats: { totalTitles: 0, visibleTitles: 0, hiddenTitles: 0, hiddenByRating: 0, handPickedExclusions: 0 },
};
const gabeDetail: ProfileDetail = { ...gabeProfile, exclusions: [] };
const bellaProfile: UserProfile = {
  ...mainProfile,
  id: 2,
  name: "Bella",
  avatarColor: "rose",
};
const bellaDetail: ProfileDetail = { ...bellaProfile, exclusions: [] };
const kennedyProfile: UserProfile = {
  ...mainProfile,
  id: 3,
  name: "Kennedy",
  avatarColor: "violet",
  isChild: true,
  movieRatingLimit: "PG",
  tvRatingLimit: "TV-PG",
  hideUnrated: true,
};
const kennedyDetail: ProfileDetail = { ...kennedyProfile, exclusions: [] };

function ProfileHarness() {
  const { loading } = useProfiles();
  return loading ? createElement("span", null, "Loading") : createElement(ProfileManager);
}

afterEach(() => {
  avatarCache.preloadProfileAvatar.mockClear();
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

  it("sets up the first profile as an adult without reloading the page", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const getProfiles = vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [],
      currentProfileId: null,
      selected: false,
    });
    const getProfile = vi.spyOn(api, "getProfile");
    const createProfile = vi.spyOn(api, "createProfile").mockResolvedValue({
      success: true,
      profile: gabeDetail,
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
      expect(container.textContent).toContain("Set up your first profile");
      expect(container.textContent).toContain("Owner");
      const palette = container.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Profile color"]');
      expect(palette?.className.split(/\s+/)).toEqual(expect.arrayContaining([
        "grid",
        "grid-cols-3",
        "gap-y-4",
        "sm:flex",
      ]));

      const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]');
      expect(nameInput).toBeTruthy();
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setValue?.call(nameInput, "Gabe");
        nameInput?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const createButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Create profile");
      await act(async () => createButton?.click());
      await flush();

      expect(createProfile).toHaveBeenCalledWith(expect.objectContaining({
        name: "Gabe",
        defaultLanguage: "en",
        isChild: false,
      }));
      expect(container.textContent).toContain("Gabe");
      expect(container.textContent).toContain("Profile created.");
      expect(getProfiles).toHaveBeenCalledTimes(1);
      expect(getProfile).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("lets non-owner adults edit their own name and picture while locking owner and other adults", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [gabeProfile, bellaProfile, kennedyProfile],
      currentProfileId: 2,
      selected: true,
    });
    const getProfile = vi.spyOn(api, "getProfile").mockImplementation(async (id) => {
      if (id === 3) return kennedyDetail;
      if (id === 2) return bellaDetail;
      return gabeDetail;
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await vi.waitFor(() => expect(getProfile).toHaveBeenCalledWith(2));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(container.textContent).toContain("Owner");
      expect(container.textContent).toContain("Adult");
      expect(container.textContent).toContain("Kids");
      expect(container.textContent).not.toContain("Standard");
      expect(container.textContent).toContain("You can edit your own name, picture, and language, and Kids profiles.");
      expect(container.textContent).toContain("Add child");
      const chips = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .filter((button) => ["Gabe", "Bella", "Kennedy"].some((name) => button.textContent?.includes(name)));
      expect(chips.find((button) => button.textContent?.includes("Gabe"))?.disabled).toBe(true);
      expect(chips.find((button) => button.textContent?.includes("Bella"))?.disabled).toBe(false);
      expect(chips.find((button) => button.textContent?.includes("Kennedy"))?.disabled).toBe(false);
      expect(container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]')?.value).toBe("Bella");
      expect(container.textContent).toContain("Name, picture, and language");
      expect(container.querySelector('button[aria-label="Child account"]')).toBeNull();
      expect(container.textContent).not.toContain("Profile color");
      expect(container.textContent).not.toContain("Content ratings");
      expect(getProfile).not.toHaveBeenCalledWith(1);

      const kennedyChip = chips.find((button) => button.textContent?.includes("Kennedy"));
      await act(async () => kennedyChip?.click());
      await vi.waitFor(() => expect(getProfile).toHaveBeenCalledWith(3));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]')?.value).toBe("Kennedy");
      expect(container.querySelector<HTMLButtonElement>('button[aria-label="Child account"]')?.disabled).toBe(true);
      expect(container.textContent).toContain("Content ratings");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("lets the owner manage adult profiles", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [gabeProfile, bellaProfile, kennedyProfile],
      currentProfileId: 1,
      selected: true,
    });
    const getProfile = vi.spyOn(api, "getProfile").mockImplementation(async (id) => {
      if (id === 3) return kennedyDetail;
      if (id === 2) return bellaDetail;
      return gabeDetail;
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await vi.waitFor(() => expect(getProfile).toHaveBeenCalledWith(1));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(container.textContent).toContain("Owner");
      expect(container.textContent).toContain("Adult");
      expect(container.textContent).toContain("Kids");
      expect(container.textContent).not.toContain("Standard");
      expect(container.textContent).not.toContain("View only:");
      expect(container.textContent).toContain("Add profile");
      expect(container.textContent).not.toContain("Owner profile");
      expect(container.textContent).toContain("Protected from other profiles");
      expect(container.querySelector('button[aria-label="Child account"]')).toBeNull();
      const chips = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .filter((button) => ["Gabe", "Bella", "Kennedy"].some((name) => button.textContent?.includes(name)));
      expect(chips).toHaveLength(3);
      expect(chips.every((button) => !button.disabled)).toBe(true);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("saves the selected default language for a profile", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const spanishDetail = { ...gabeDetail, defaultLanguage: "es" };
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [gabeProfile],
      currentProfileId: 1,
      selected: true,
    });
    vi.spyOn(api, "getProfile").mockResolvedValue(gabeDetail);
    const updateProfile = vi.spyOn(api, "updateProfile").mockResolvedValue({
      success: true,
      profile: spanishDetail,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await vi.waitFor(() => {
        expect(container.querySelector<HTMLSelectElement>('select[aria-label="Default language"]')).not.toBeNull();
      });
      const select = container.querySelector<HTMLSelectElement>('select[aria-label="Default language"]')!;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setter?.call(select, "es");
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const save = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Save changes");
      await act(async () => save?.click());
      await act(async () => { await Promise.resolve(); });

      expect(updateProfile).toHaveBeenCalledWith(1, expect.objectContaining({
        defaultLanguage: "es",
      }));
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("requires the active profile PIN before saving changes", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const pinnedProfile = { ...gabeProfile, hasPin: true };
    const pinnedDetail = { ...gabeDetail, hasPin: true };
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [pinnedProfile, bellaProfile, kennedyProfile],
      currentProfileId: 1,
      selected: true,
    });
    const getProfile = vi.spyOn(api, "getProfile").mockResolvedValue(pinnedDetail);
    const updateProfile = vi.spyOn(api, "updateProfile")
      .mockRejectedValueOnce(new Error("Incorrect PIN"))
      .mockResolvedValueOnce({
        success: true,
        profile: { ...pinnedDetail, name: "Gabe Updated" },
      });

    const container = document.createElement("div");
    const root = createRoot(container);
    const flush = async () => {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };
    const setInputValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await vi.waitFor(() => expect(getProfile).toHaveBeenCalledWith(1));
      await flush();

      const saveButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Save changes");
      await act(async () => saveButton?.click());

      expect(updateProfile).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Verify your PIN");
      expect(container.textContent).toContain("Enter Gabe's PIN to save changes.");

      const dialogInput = container.querySelector<HTMLInputElement>('[role="dialog"] input')!;
      await act(async () => {
        setInputValue(dialogInput, "0000");
      });
      const verifyButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Verify and save");
      expect(verifyButton?.disabled).toBe(false);
      const dialog = container.querySelector<HTMLFormElement>('[role="dialog"]')!;
      await act(async () => {
        dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await flush();

      expect(updateProfile).toHaveBeenCalledWith(1, expect.objectContaining({ verifyPin: "0000" }));
      expect(container.textContent).toContain("Incorrect PIN");

      await act(async () => {
        setInputValue(dialogInput, "1234");
      });
      await act(async () => {
        dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await flush();

      expect(updateProfile).toHaveBeenLastCalledWith(1, expect.objectContaining({ verifyPin: "1234" }));
      expect(container.textContent).toContain("Profile saved.");
      expect(container.querySelector('[role="dialog"]')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("uploads a selected profile picture after verifying the active PIN", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const pinnedProfile = { ...gabeProfile, hasPin: true };
    const pinnedDetail = { ...gabeDetail, hasPin: true };
    const uploadedDetail = {
      ...pinnedDetail,
      avatarPath: "/api/images/profile-avatar-1-test.webp",
    };
    vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [pinnedProfile],
      currentProfileId: 1,
      selected: true,
    });
    const getProfile = vi.spyOn(api, "getProfile").mockResolvedValue(pinnedDetail);
    const updateProfile = vi.spyOn(api, "updateProfile").mockResolvedValue({
      success: true,
      profile: pinnedDetail,
    });
    const uploadAvatar = vi.spyOn(api, "uploadProfileAvatar").mockResolvedValue({
      success: true,
      profile: uploadedDetail,
    });

    const container = document.createElement("div");
    const root = createRoot(container);
    const flush = async () => {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };
    const file = new File(["image"], "family.png", { type: "image/png" });

    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(ProfileHarness)));
      });
      await vi.waitFor(() => expect(getProfile).toHaveBeenCalledWith(1));
      await flush();

      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const applyCrop = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Apply test crop");
      await act(async () => applyCrop?.click());
      expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:profile-preview");

      const saveButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Save changes");
      await act(async () => saveButton?.click());

      const pinInput = container.querySelector<HTMLInputElement>('[role="dialog"] input')!;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setter?.call(pinInput, "1234");
        pinInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const dialog = container.querySelector<HTMLFormElement>('[role="dialog"]')!;
      await act(async () => {
        dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await flush();

      expect(updateProfile).toHaveBeenCalledWith(1, expect.objectContaining({ verifyPin: "1234" }));
      expect(uploadAvatar).toHaveBeenCalledWith(1, file, "1234");
      expect(avatarCache.preloadProfileAvatar).toHaveBeenCalledWith(uploadedDetail.avatarPath);
      expect(container.textContent).toContain("Profile saved.");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
