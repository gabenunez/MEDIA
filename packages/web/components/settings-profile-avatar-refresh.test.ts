import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ProfileDetail } from "@/lib/api";
import { ProfileProvider } from "./profile-provider";
import { SettingsProfileEntry } from "./settings-profile-entry";

vi.mock("next/image", () => ({
  default: ({ src, alt, ...props }: { src: string; alt?: string } & Record<string, unknown>) =>
    createElement("img", { src, alt: alt ?? "", ...props }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) =>
    createElement("a", { href, ...props }, children),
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
      { type: "button", onClick: () => onApply(file, "blob:preview") },
      "Apply test crop",
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("Settings profile image refresh", () => {
  it("updates the Settings avatar immediately without refetching profiles", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const profile: ProfileDetail = {
      id: 1,
      name: "Gabe",
      avatarColor: "cyan",
      avatarPath: "/api/images/profile-avatar-1-old.webp",
      isChild: false,
      movieRatingLimit: "NC-17",
      tvRatingLimit: "TV-MA",
      hideUnrated: false,
      hasPin: false,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      totalTitleCount: 0,
      visibleTitleCount: 0,
      stats: { totalTitles: 0, visibleTitles: 0, hiddenTitles: 0, hiddenByRating: 0, handPickedExclusions: 0 },
      exclusions: [],
    };
    const getProfiles = vi.spyOn(api, "getProfiles").mockResolvedValue({
      profiles: [profile],
      currentProfileId: 1,
      selected: true,
    });
    const upload = vi.spyOn(api, "uploadProfileAvatar").mockResolvedValue({
      success: true,
      profile: {
        ...profile,
        avatarPath: "/api/images/profile-avatar-1-new.webp",
        updatedAt: "2026-12-21T00:00:00.000Z",
      },
    });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const flush = async () => {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };
    const file = new File(["image"], "new.png", { type: "image/png" });

    try {
      await act(async () => {
        root.render(createElement(ProfileProvider, null, createElement(SettingsProfileEntry)));
      });
      await vi.waitFor(() => {
        expect(container.querySelector("img")?.getAttribute("src"))
          .toBe("/api/images/profile-avatar-1-old.webp");
      });

      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const applyCrop = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Apply test crop");
      await act(async () => applyCrop?.click());
      await flush();

      expect(upload).toHaveBeenCalledWith(1, file, undefined);
      expect(container.querySelector("img")?.getAttribute("src"))
        .toBe("/api/images/profile-avatar-1-new.webp");
      expect(getProfiles).toHaveBeenCalledTimes(1);
      expect(container.textContent).toContain("Profile picture updated.");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
