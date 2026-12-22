import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FirstViewing } from "./first-viewing";

const mocks = vi.hoisted(() => ({
  createProfile: vi.fn(),
  upsertProfile: vi.fn(),
  onSkip: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: React.ReactNode } & Record<string, unknown>) =>
    createElement("a", props, children),
}));
vi.mock("@/components/library-form", () => ({
  LibraryForm: () => createElement("div", null, "Library form"),
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ upsertProfile: mocks.upsertProfile }),
}));
vi.mock("@/lib/api", () => ({
  api: { createProfile: mocks.createProfile },
}));
vi.mock("@/lib/api-cache", () => ({ invalidateApiCache: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.createProfile.mockReset();
  mocks.upsertProfile.mockReset();
  mocks.onSkip.mockReset();
  document.body.replaceChildren();
});

async function renderProfileStep() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(FirstViewing, { stage: "profiles", onSkip: mocks.onSkip }));
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

describe("setup chrome", () => {
  it("hides the global app header during every onboarding stage", () => {
    const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "first-viewing.module.css"), "utf8");
    expect(css).toContain(":global([data-web-only]):has(.frame) > :global(header)");
    expect(css).toContain(":global([data-web-only]):has(.welcome) > :global(header)");
    expect(css).toContain("display: none;");
  });

  it("fills the viewport for the welcome and centers the remaining setup cards", () => {
    const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "first-viewing.module.css"), "utf8");
    expect(css).toContain(":global(main.catalog-ui):has(.frame)");
    expect(css).toContain("place-items: center;");
    expect(css).toContain("height: 100dvh;");
    expect(css).toContain("min-height: 100dvh;");
    expect(css).toContain("border-radius: 0;");
  });
});

describe("library onboarding headline", () => {
  it("breaks the headline into exactly two intentional lines", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(FirstViewing, { stage: "library", onLibrarySaved: async () => undefined }));
      });
      const heading = container.querySelector<HTMLHeadingElement>("#first-viewing-title");
      expect(heading?.textContent).toBe("Your movie night starts here.");
      expect([...heading?.children ?? []].map((line) => line.textContent)).toEqual([
        "Your movie night",
        "starts here.",
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});

describe("welcome transition", () => {
  it("welcomes the user, animates out on click, then continues to setup", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onContinue = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(FirstViewing, { stage: "welcome", onContinue }));
      });
      const stage = container.querySelector<HTMLElement>('[data-testid="welcome-stage"]');
      const heading = container.querySelector<HTMLHeadingElement>("#welcome-title");
      const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((entry) => entry.textContent?.includes("Continue"));
      expect(heading?.textContent).toContain("Welcome to MEDIA!");
      expect(container.textContent).not.toContain("Your private cinema");
      expect(stage?.getAttribute("data-leaving")).toBe("false");
      expect(button).toBeTruthy();

      await act(async () => button?.click());
      expect(stage?.getAttribute("data-leaving")).toBe("true");
      expect(onContinue).not.toHaveBeenCalled();

      await act(async () => vi.advanceTimersByTime(620));
      expect(onContinue).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});

describe("first-run profile setup", () => {
  it("can be skipped with the Settings guidance visible", async () => {
    const { container, cleanup } = await renderProfileStep();
    try {
      expect(container.textContent).toContain("Set up your first profile");
      expect(container.textContent).toContain("You can set this up later under Settings → Profiles.");
      const skip = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Skip for now");
      expect(skip).toBeTruthy();
      await act(async () => skip?.click());
      expect(mocks.onSkip).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it("creates the first profile and applies it immediately", async () => {
    const profile = {
      id: 1,
      name: "Gabe",
      avatarColor: "cyan",
      avatarPath: null,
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
    mocks.createProfile.mockResolvedValue({ success: true, profile });
    const { container, cleanup } = await renderProfileStep();
    try {
      const input = container.querySelector<HTMLInputElement>("#onboarding-profile-name")!;
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setValue?.call(input, "Gabe");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const create = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Create profile");
      await act(async () => create?.click());
      await act(async () => { await Promise.resolve(); });

      expect(mocks.createProfile).toHaveBeenCalledWith({ name: "Gabe", avatarColor: "cyan" });
      expect(mocks.upsertProfile).toHaveBeenCalledWith(profile);
    } finally {
      await cleanup();
    }
  });
});
