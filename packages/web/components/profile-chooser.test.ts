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
    selected: true,
    router: { push: vi.fn(), replace: vi.fn() },
    switchProfile: vi.fn().mockResolvedValue(undefined),
    upsertProfile: vi.fn(),
    createProfile: vi.fn(),
    getHome: vi.fn().mockResolvedValue(undefined),
    order: [] as string[],
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => fixture.router }));
vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => fixture.isTv }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getHome: fixture.getHome,
      createProfile: fixture.createProfile,
    },
  };
});
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({
    profiles: fixture.profiles,
    currentProfile: fixture.currentProfile,
    selected: fixture.selected,
    switchProfile: fixture.switchProfile,
    upsertProfile: fixture.upsertProfile,
  }),
}));
vi.mock("@/components/profile-avatar", () => ({ ProfileAvatar: () => null }));

afterEach(() => {
  fixture.isTv = true;
  fixture.router.push.mockClear();
  fixture.router.replace.mockClear();
  fixture.switchProfile.mockClear();
  fixture.upsertProfile.mockClear();
  fixture.createProfile.mockReset();
  fixture.getHome.mockClear();
  fixture.order = [];
  fixture.profiles = fixture.baseProfiles;
  fixture.currentProfile = fixture.baseProfiles[0];
  fixture.selected = true;
});

async function setInputValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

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

  it("routes Home after a successful TV PIN unlock from the profile gate", async () => {
    fixture.isTv = true;
    fixture.selected = false;
    fixture.currentProfile = fixture.profiles[0];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "gate", insideTvShell: true }));
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label^="Maya"]')!.click();
      });

      const input = container.querySelector<HTMLInputElement>('input[aria-label="PIN for Maya"]')!;
      await setInputValue(input, "1234");
      const unlock = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Unlock"));
      expect(unlock?.disabled).toBe(false);

      await act(async () => {
        unlock?.click();
        await Promise.resolve();
      });

      expect(fixture.switchProfile).toHaveBeenCalledWith(2, "1234");
      expect(fixture.getHome).toHaveBeenCalledTimes(1);
      expect(fixture.router.replace).toHaveBeenCalledWith("/");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("creates an adult profile on TV and enters it directly", async () => {
    const created = {
      ...fixture.baseProfiles[0],
      id: 3,
      name: "Jordan",
      avatarColor: "amber",
    };
    fixture.createProfile.mockResolvedValue({ success: true, profile: created });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent?.includes("Add profile"))?.click();
      });
      expect(container.textContent).toContain("Add a profile");
      expect(container.textContent).toContain("Adult");
      expect(container.textContent).toContain("Kids");

      const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]')!;
      await setInputValue(nameInput, "Jordan");
      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent?.trim() === "Create profile")?.click();
        await Promise.resolve();
      });

      expect(fixture.createProfile).toHaveBeenCalledWith({
        name: "Jordan",
        avatarColor: "amber",
        defaultLanguage: "en",
        isChild: false,
      });
      expect(fixture.upsertProfile).toHaveBeenCalledWith(created);
      expect(fixture.switchProfile).toHaveBeenCalledWith(3, undefined);
      expect(fixture.router.push).not.toHaveBeenCalled();
      expect(fixture.router.replace).toHaveBeenCalledWith("/");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("creates a Kids profile with optional PINs from a non-owner adult", async () => {
    fixture.currentProfile = fixture.baseProfiles[1];
    const created = {
      ...fixture.baseProfiles[0],
      id: 3,
      name: "Sam",
      avatarColor: "amber",
      isChild: true,
      hasPin: true,
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
      hideUnrated: true,
    };
    fixture.createProfile.mockResolvedValue({ success: true, profile: created });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent?.includes("Add profile"))?.click();
      });
      expect(container.textContent).toContain("New profiles from this account are Kids profiles.");
      expect(container.textContent).not.toContain("Full library access");

      await setInputValue(
        container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]')!,
        "Sam",
      );
      await setInputValue(
        container.querySelector<HTMLInputElement>('input[aria-label="New profile PIN"]')!,
        "2468",
      );
      await setInputValue(
        container.querySelector<HTMLInputElement>('input[aria-label="Your current profile PIN"]')!,
        "1357",
      );
      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent?.trim() === "Create profile")?.click();
        await Promise.resolve();
      });

      expect(fixture.createProfile).toHaveBeenCalledWith({
        name: "Sam",
        avatarColor: "amber",
        defaultLanguage: "en",
        isChild: true,
        pin: "2468",
        verifyPin: "1357",
      });
      expect(fixture.switchProfile).toHaveBeenCalledWith(3, "2468");
      expect(fixture.router.replace).toHaveBeenCalledWith("/");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("offers first-profile Owner sign-up on the TV Profiles page", async () => {
    fixture.profiles = [];
    fixture.currentProfile = null as never;
    fixture.selected = false;
    const created = { ...fixture.baseProfiles[0], id: 1, name: "Owner" };
    fixture.createProfile.mockResolvedValue({ success: true, profile: created });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(ProfileChooser, { mode: "page", insideTvShell: true }));
      });
      const start = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Create profile"));
      expect(start).toBeTruthy();
      await act(async () => start?.click());
      expect(container.textContent).toContain("Create your profile");
      expect(container.textContent).toContain("This first profile becomes the household Owner.");

      await setInputValue(
        container.querySelector<HTMLInputElement>('input[aria-label="Profile name"]')!,
        "Owner",
      );
      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>("button")]
          .filter((button) => button.textContent?.trim() === "Create profile")
          .at(-1)?.click();
        await Promise.resolve();
      });

      expect(fixture.createProfile).toHaveBeenCalledWith({
        name: "Owner",
        avatarColor: "cyan",
        defaultLanguage: "en",
        isChild: false,
      });
      expect(fixture.router.replace).toHaveBeenCalledWith("/");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
