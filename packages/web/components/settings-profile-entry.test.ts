import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { SettingsProfileEntry } from "./settings-profile-entry";

const state = vi.hoisted(() => ({
  profiles: [] as Array<Record<string, unknown>>,
  currentProfile: null as Record<string, unknown> | null,
  upsertProfile: vi.fn(),
}));

vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({
    profiles: state.profiles,
    currentProfile: state.currentProfile,
    upsertProfile: state.upsertProfile,
  }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode } & Record<string, unknown>) =>
    createElement("a", { href, ...props }, children),
}));
vi.mock("next/image", async () => {
  const { createElement } = await import("react");
  return {
    default: ({ src, alt }: { src: string; alt?: string }) =>
      createElement("img", { src, alt: alt ?? "" }),
  };
});
vi.mock("@/components/profile-avatar-cropper", async () => {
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

describe("SettingsProfileEntry", () => {
  beforeEach(() => {
    state.profiles = [];
    state.currentProfile = null;
    state.upsertProfile.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("renders a compact link to profile setup when no profile exists", () => {
    const html = renderToStaticMarkup(createElement(SettingsProfileEntry));

    expect(html).toContain('href="/profiles/"');
    expect(html).toContain("Profiles");
    expect(html).toContain("Not set up");
    expect(html).toContain("Set up profiles");
  });

  it("shows the active profile icon and uploads a cropped picture after PIN verification", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const profile = {
      id: 1,
      name: "Gabe",
      avatarColor: "cyan",
      avatarPath: null,
      hasPin: true,
      isChild: false,
    };
    state.profiles = [profile];
    state.currentProfile = profile;
    const upload = vi.spyOn(api, "uploadProfileAvatar").mockResolvedValue({
      success: true,
      profile: { ...profile, avatarPath: "/api/images/profile-avatar-1-test.webp" } as never,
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
    const file = new File(["image"], "portrait.png", { type: "image/png" });

    try {
      await act(async () => {
        root.render(createElement(SettingsProfileEntry));
      });
      expect(container.textContent).toContain("Click your icon to update your profile picture.");
      const avatarButton = container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
      await act(async () => avatarButton.click());
      const uploadOption = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((button) => button.textContent?.trim() === "Upload photo");
      const removeOption = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((button) => button.textContent?.trim() === "Remove photo");
      expect(removeOption?.disabled).toBe(true);
      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      const inputClick = vi.spyOn(fileInput, "click").mockImplementation(() => {});
      await act(async () => uploadOption?.click());
      expect(inputClick).toHaveBeenCalledTimes(1);

      Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const applyCrop = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Apply test crop");
      await act(async () => applyCrop?.click());

      expect(container.textContent).toContain("Verify your PIN");
      const pinInput = container.querySelector<HTMLInputElement>('[role="dialog"] input')!;
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setValue?.call(pinInput, "1234");
        pinInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const dialog = container.querySelector<HTMLFormElement>('[role="dialog"]')!;
      await act(async () => {
        dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await flush();

      expect(upload).toHaveBeenCalledWith(1, file, "1234");
      expect(state.upsertProfile).toHaveBeenCalledWith(
        expect.objectContaining({ avatarPath: "/api/images/profile-avatar-1-test.webp" }),
      );
      expect(container.textContent).toContain("Profile picture updated.");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("offers Remove photo when a picture exists and removes it immediately", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const profile = {
      id: 1,
      name: "Gabe",
      avatarColor: "cyan",
      avatarPath: "/api/images/profile-avatar-1-old.webp",
      hasPin: false,
      isChild: false,
    };
    state.profiles = [profile];
    state.currentProfile = profile;
    const remove = vi.spyOn(api, "deleteProfileAvatar").mockResolvedValue({
      success: true,
      profile: { ...profile, avatarPath: null } as never,
    });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SettingsProfileEntry));
      });
      const avatarButton = container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
      await act(async () => avatarButton.click());
      const removeOption = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((button) => button.textContent?.trim() === "Remove photo");
      expect(removeOption?.disabled).toBe(false);
      await act(async () => removeOption?.click());
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(remove).toHaveBeenCalledWith(1, undefined);
      expect(state.upsertProfile).toHaveBeenCalledWith(
        expect.objectContaining({ avatarPath: null }),
      );
      expect(container.textContent).toContain("Profile picture removed.");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
