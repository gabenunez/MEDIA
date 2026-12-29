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
  fixture.currentProfile = fixture.profiles[0];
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
