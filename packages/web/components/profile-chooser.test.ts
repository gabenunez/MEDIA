import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileChooser } from "./profile-chooser";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const fixture = vi.hoisted(() => {
  const main = {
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
  };
  const maya = {
    ...main,
    id: 2,
    name: "Maya",
    hasPin: true,
  };
  return {
    isTv: true,
    profiles: [main, maya],
    baseProfiles: [main, maya],
    currentProfile: main,
    router: { push: vi.fn(), replace: vi.fn() },
    switchProfile: vi.fn().mockResolvedValue(undefined),
    getHome: vi.fn().mockResolvedValue(undefined),
    order: [] as string[],
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => fixture.router }));
vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => fixture.isTv }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, getHome: fixture.getHome } };
});
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({
    profiles: fixture.profiles,
    currentProfile: fixture.currentProfile,
    selected: true,
    switchProfile: fixture.switchProfile,
  }),
}));
vi.mock("@/components/profile-avatar", () => ({ ProfileAvatar: () => null }));

afterEach(() => {
  fixture.isTv = true;
  fixture.router.push.mockClear();
  fixture.router.replace.mockClear();
  fixture.switchProfile.mockClear();
  fixture.getHome.mockClear();
  fixture.order = [];
  fixture.profiles = fixture.baseProfiles;
  fixture.currentProfile = fixture.baseProfiles[0];
});

describe("ProfileChooser", () => {
  it.each([true, false])("omits the close action and footer instructions (TV: %s)", async (isTv) => {
    fixture.isTv = isTv;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Close")).toBe(false);
      expect(container.textContent).not.toContain("D-pad to move");
      expect(container.textContent).not.toContain("OK to switch");
      expect(container.textContent).not.toContain("Back to close");
      expect(container.textContent).not.toContain("Moving focus doesn't switch profiles");
      const chooser = container.querySelector("[data-profile-chooser]");
      expect(chooser?.hasAttribute("data-tv-scroll-viewport")).toBe(isTv);
      expect(chooser?.classList.contains("!overflow-y-auto")).toBe(isTv);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("sizes TV profile cards to share a row and keeps wrapped rows scrollable", async () => {
    fixture.isTv = true;
    fixture.profiles = Array.from({ length: 5 }, (_, index) => ({
      ...fixture.baseProfiles[0],
      id: index + 1,
      name: `Profile ${index + 1}`,
    }));
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      const chooser = container.querySelector<HTMLElement>("[data-profile-chooser]");
      const grid = container.querySelector<HTMLElement>("[data-profile-grid]");
      const profileButtons = [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Profile "]')];
      const addButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Add profile"));

      expect(chooser?.hasAttribute("data-tv-scroll-viewport")).toBe(true);
      expect(grid?.classList.contains("max-w-none")).toBe(true);
      expect(profileButtons).toHaveLength(5);
      profileButtons.forEach((button) => {
        expect(button.classList.contains("flex-[1_1_8rem]")).toBe(true);
        expect(button.classList.contains("min-w-[8rem]")).toBe(true);
        expect(button.classList.contains("max-w-[13rem]")).toBe(true);
      });
      expect(addButton?.classList.contains("flex-[1_1_8rem]")).toBe(true);
      expect(addButton?.classList.contains("max-w-[9.5rem]")).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });


  it("warms the new profile's Home data before routing away from the chooser", async () => {
    fixture.currentProfile = fixture.profiles[1];
    fixture.switchProfile.mockImplementationOnce(async () => {
      fixture.order.push("switch");
    });
    fixture.getHome.mockImplementationOnce(async () => {
      fixture.order.push("home");
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label^="Main"]')!.click();
      });
      expect(fixture.order).toEqual(["switch", "home"]);
      expect(fixture.router.replace).toHaveBeenCalledWith("/");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("uses a TV focus trap, flow grid, and inert background for the PIN dialog", async () => {
    fixture.isTv = true;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      expect(container.querySelector("[data-profile-chooser][data-tv-focus-trap]")).toBeTruthy();
      expect(container.querySelector("[data-profile-grid][data-tv-flow-grid]")).toBeTruthy();

      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label^="Maya"]')!.click();
      });
      const form = container.querySelector<HTMLFormElement>("form");
      expect(form?.hasAttribute("data-tv-focus-trap")).toBe(true);
      expect(form?.hasAttribute("data-tv-flow-grid")).toBe(true);
      expect(form?.querySelector("[data-tv-item]")).toBeTruthy();
      expect(container.querySelector("header")?.hasAttribute("inert")).toBe(true);
      expect(container.querySelector("main")?.hasAttribute("inert")).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
