import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FirstViewing } from "./first-viewing";

const mocks = vi.hoisted(() => ({
  createProfile: vi.fn(),
  updateProfile: vi.fn(),
  uploadProfileAvatar: vi.fn(),
  deleteProfileAvatar: vi.fn(),
  upsertProfile: vi.fn(),
  onBack: vi.fn(),
  onContinue: vi.fn(),
  onSkip: vi.fn(),
  profiles: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: React.ReactNode } & Record<string, unknown>) =>
    createElement("a", props, children),
}));
vi.mock("@/components/onboarding-libraries-form", () => ({
  OnboardingLibrariesForm: () => createElement("div", null, "Folders form"),
}));
vi.mock("@/components/onboarding-api-keys-form", () => ({
  OnboardingApiKeysForm: ({ onContinue }: { onContinue: () => void }) =>
    createElement(
      "div",
      null,
      createElement("button", { type: "button", onClick: onContinue }, "Continue from keys"),
    ),
}));
vi.mock("@/components/profile-provider", () => ({
  useProfiles: () => ({ profiles: mocks.profiles, upsertProfile: mocks.upsertProfile }),
}));
vi.mock("@/lib/api", () => ({
  api: {
    createProfile: mocks.createProfile,
    updateProfile: mocks.updateProfile,
    uploadProfileAvatar: mocks.uploadProfileAvatar,
    deleteProfileAvatar: mocks.deleteProfileAvatar,
  },
}));
vi.mock("@/lib/api-cache", () => ({ invalidateApiCache: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.createProfile.mockReset();
  mocks.updateProfile.mockReset();
  mocks.uploadProfileAvatar.mockReset();
  mocks.deleteProfileAvatar.mockReset();
  mocks.upsertProfile.mockReset();
  mocks.onBack.mockReset();
  mocks.onContinue.mockReset();
  mocks.onSkip.mockReset();
  mocks.profiles = [];
  sessionStorage.clear();
  document.body.replaceChildren();
});

async function renderProfileStep(draftStorageKey?: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(FirstViewing, {
      stage: "profiles",
      draftStorageKey,
      onBack: mocks.onBack,
      onContinue: mocks.onContinue,
      onSkip: mocks.onSkip,
    }));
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
        root.render(createElement(FirstViewing, { stage: "library", onBack: vi.fn(), onLibrarySaved: async () => undefined }));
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
      expect(
        container.querySelector('[data-testid="welcome-stage"] svg text')?.textContent,
      ).toBe("M");
      expect(
        container.querySelector('[data-testid="welcome-stage"] svg text[fill="#D9FF5C"]')?.textContent,
      ).toBe("!");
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
      expect(container.textContent).toContain("You can set this up later from the Profiles link in Settings.");
      const skip = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Skip for now");
      expect(skip).toBeTruthy();
      await act(async () => skip?.click());
      expect(mocks.onSkip).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it("places Back in the profile header, separate from the primary actions", async () => {
    const { container, cleanup } = await renderProfileStep();
    try {
      const heading = Array.from(container.querySelectorAll("h2"))
        .find((entry) => entry.textContent?.includes("Set up your first profile"));
      const headerRow = heading?.previousElementSibling;
      const back = Array.from(headerRow?.querySelectorAll("button") ?? [])
        .find((button) => button.textContent?.trim() === "Back");
      const create = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Create profile");
      expect(back).toBeTruthy();
      expect(create?.parentElement?.textContent).toContain("Skip for now");
      expect(create?.parentElement?.textContent).not.toContain("Back");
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

      expect(mocks.createProfile).toHaveBeenCalledWith({
        name: "Gabe",
        avatarColor: "cyan",
        defaultLanguage: "en",
      });
      expect(mocks.upsertProfile).toHaveBeenCalledWith(profile);
      expect(mocks.onContinue).toHaveBeenCalledWith(profile);
    } finally {
      await cleanup();
    }
  });
});

describe("onboarding navigation", () => {
  it("keeps profile details when going Back and returning", async () => {
    const key = `media:profile-draft:test-${Date.now()}`;
    const first = await renderProfileStep(key);
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    const input = first.container.querySelector<HTMLInputElement>("#onboarding-profile-name")!;
    await act(async () => {
      setValue?.call(input, "Gabe");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const amber = first.container.querySelector<HTMLButtonElement>('button[aria-label="amber profile color"]');
    await act(async () => amber?.click());
    const back = [...first.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Back");
    await act(async () => back?.click());
    expect(mocks.onBack).toHaveBeenCalledTimes(1);
    await first.cleanup();

    const second = await renderProfileStep(key);
    try {
      expect(second.container.querySelector<HTMLInputElement>("#onboarding-profile-name")?.value).toBe("Gabe");
      expect(second.container.querySelector('button[aria-label="amber profile color"]')?.getAttribute("aria-checked"))
        .toBe("true");
    } finally {
      await second.cleanup();
    }
  });

  it("offers Back on scan and ready steps", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onBack = vi.fn();
    const onDismiss = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(FirstViewing, { stage: "scan", empty: false, onBack, onDismiss }));
      });
      const stepHeader = (label: string) => Array.from(container.querySelectorAll("p"))
        .find((entry) => entry.textContent?.includes(label))?.parentElement ?? null;
      const scanHeaderRow = stepHeader("Finding your titles");
      const scanBack = Array.from(scanHeaderRow?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent?.trim() === "Back");
      const scanAction = [...container.querySelectorAll<HTMLElement>("a, button")]
        .find((action) => action.textContent?.includes("Check library settings"));
      expect(scanBack).toBeTruthy();
      expect(scanAction?.parentElement?.textContent).not.toContain("Back");
      expect(scanAction?.getAttribute("href")).toMatch(/^\/settings\/libraries\/?#media-libraries$/);
      await act(async () => scanBack?.click());
      expect(onBack).toHaveBeenCalledTimes(1);

      await act(async () => {
        root.render(createElement(FirstViewing, {
          stage: "ready",
          title: "First Movie",
          onBack,
          onDismiss,
        }));
      });
      const readyHeaderRow = stepHeader("Now showing");
      const readyBack = Array.from(readyHeaderRow?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent?.trim() === "Back");
      const readyAction = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Go to your library");
      expect(readyBack).toBeTruthy();
      expect(readyAction?.parentElement?.textContent).not.toContain("Back");
      await act(async () => readyBack?.click());
      expect(onBack).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("shows an explicit optional API keys step with Back in the header", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onBack = vi.fn();
    const onContinue = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(FirstViewing, { stage: "keys", onBack, onContinue }));
      });
      const stepHeader = Array.from(container.querySelectorAll("p"))
        .find((entry) => entry.textContent?.includes("API keys"))?.parentElement ?? null;
      expect(stepHeader?.textContent).toContain("04");
      const back = Array.from(stepHeader?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent?.trim() === "Back");
      expect(back).toBeTruthy();
      expect(container.textContent).toContain("Optional");
      expect(container.textContent).toContain("Every key is optional.");
      await act(async () => back?.click());
      expect(onBack).toHaveBeenCalledTimes(1);

      const continueButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Continue from keys");
      await act(async () => continueButton?.click());
      expect(onContinue).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("celebrates the ready step and fades into the library after Go to your library", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onBack = vi.fn();
    const onDismiss = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(FirstViewing, {
          stage: "ready",
          title: "Glass Harbor",
          onBack,
          onDismiss,
        }));
      });
      const frame = container.querySelector("section");
      expect(container.querySelector("#first-viewing-title")?.textContent).toBe("You're ready to go!");
      expect(container.textContent).toContain("Your library is set up and ready to browse.");
      expect(container.querySelector('[data-testid="ready-confetti"]')).toBeTruthy();
      expect(container.textContent).toContain("First up in your library.");
      const goToLibrary = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Go to your library");
      expect(goToLibrary).toBeTruthy();
      expect(container.textContent).not.toContain("Open first title");
      expect(container.textContent).not.toContain("Browse Home");

      await act(async () => goToLibrary?.click());
      expect(frame?.getAttribute("data-ready-leaving")).toBe("true");
      expect(onDismiss).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(600));
      expect(onDismiss).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});

it("clips the full-screen welcome exit so setup never flashes page scrollbars", () => {
  const css = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "first-viewing.module.css"),
    "utf8",
  );
  const welcomeMainRule = css.match(/:global\(main\.catalog-ui\):has\(\.welcome\)\s*\{([^}]*)\}/)?.[1] ?? "";
  expect(welcomeMainRule).toContain("overflow: hidden;");
  expect(welcomeMainRule).toContain("overflow: clip;");
});

it("leaves paint room for the A before the lime exclamation point", () => {
  const css = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "first-viewing.module.css"),
    "utf8",
  );
  const wordRule = css.match(/\.welcomeTitle \.welcomeWord\s*\{([^}]*)\}/)?.[1] ?? "";
  expect(wordRule).toContain("padding-right: .14em;");
  expect(wordRule).toContain("margin-right: -.06em;");
});
