import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { OnboardingLibrariesForm } from "./onboarding-libraries-form";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  sessionStorage.clear();
});

function setInputValue(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("Input not found");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function inputByLabel(container: HTMLElement, labelText: string, index = 0) {
  const label = [...container.querySelectorAll("label")]
    .filter((entry) => entry.textContent?.trim() === labelText)[index];
  return label?.htmlFor ? document.getElementById(label.htmlFor) as HTMLInputElement | null : null;
}

async function renderForm(props: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(OnboardingLibrariesForm, { onSaved: () => undefined, ...props }));
  });
  await act(async () => {
    await Promise.resolve();
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("OnboardingLibrariesForm", () => {
  it("adds multiple Docker shared folders with their own names and scan types", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
      container: true,
      mediaFolders: [
        { label: "Movies", path: "/media/movies", kind: "movies" },
        { label: "TV Shows", path: "/media/tv", kind: "tv" },
      ],
    });
    vi.spyOn(api, "validatePath").mockResolvedValue({ valid: true });
    const create = vi.spyOn(api, "createLibrary").mockImplementation(async (data) => ({
      success: true,
      library: {
        id: data.path === "/media/movies" ? 1 : 2,
        name: data.name,
        type: data.type,
        path: data.path,
        itemCount: 0,
      },
    }));
    const onSaved = vi.fn();
    const { container, cleanup } = await renderForm({ onSaved });
    try {
      await vi.waitFor(() => expect(container.textContent).toContain("Folders shared with MEDIA!"));

      const moviesChip = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("/media/movies"));
      await act(async () => moviesChip?.click());
      const tvChip = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("/media/tv"));
      await act(async () => tvChip?.click());

      const names = [...container.querySelectorAll<HTMLInputElement>('input[aria-label^="Library name for folder"]')];
      expect(names).toHaveLength(2);
      await act(async () => setInputValue(names[0], "Family Movies"));

      const submit = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Add 2 libraries and scan");
      expect(submit).toBeTruthy();
      await vi.waitFor(() => expect(submit?.disabled).toBe(false), { timeout: 2500 });
      await act(async () => submit?.click());
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

      expect(create.mock.calls.map(([data]) => data)).toEqual([
        { name: "Family Movies", type: "movies", path: "/media/movies" },
        { name: "TV Shows", type: "tv", path: "/media/tv" },
      ]);
    } finally {
      await cleanup();
    }
  });

  it("lets a custom folder use any library name and scan type", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    vi.spyOn(api, "validatePath").mockResolvedValue({ valid: true });
    const create = vi.spyOn(api, "createLibrary").mockResolvedValue({
      success: true,
      library: { id: 5, name: "Anime Classics", type: "tv", path: "/media/anime", itemCount: 0 },
    });
    const onSaved = vi.fn();
    const { container, cleanup } = await renderForm({ onSaved });
    try {
      await act(async () => {
        setInputValue(inputByLabel(container, "Folder 1"), "/media/anime");
        setInputValue(
          container.querySelector<HTMLInputElement>('input[aria-label="Library name for folder 1"]'),
          "Anime Classics",
        );
      });
      const typeGroup = container.querySelector('[aria-label="Scan as for folder 1"]');
      const tvType = Array.from(typeGroup?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent?.trim() === "TV Shows");
      await act(async () => tvType?.click());

      const submit = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Add library and scan");
      expect(submit).toBeTruthy();
      await vi.waitFor(() => expect(submit?.disabled).toBe(false), { timeout: 2500 });
      await act(async () => submit?.click());
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

      expect(create).toHaveBeenCalledWith({
        name: "Anime Classics",
        type: "tv",
        path: "/media/anime",
      });
    } finally {
      await cleanup();
    }
  });

  it("flags duplicate folders and prevents saving them twice", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    vi.spyOn(api, "validatePath").mockResolvedValue({ valid: true });
    const { container, cleanup } = await renderForm();
    try {
      await act(async () => setInputValue(inputByLabel(container, "Folder 1"), "/media/movies"));
      const addAnother = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Add another folder"));
      await act(async () => addAnother?.click());
      await act(async () => setInputValue(inputByLabel(container, "Folder 2"), "/media/movies"));

      expect(container.textContent).toContain("Each folder can only be added once.");
      const submit = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Add 2 libraries and scan");
      expect(submit?.disabled).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("restores multiple folders from the onboarding draft", async () => {
    const key = `media:library-draft:test-${Date.now()}`;
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    vi.spyOn(api, "validatePath").mockResolvedValue({ valid: true });
    const first = await renderForm({ draftStorageKey: key });
    try {
      await act(async () => {
        setInputValue(inputByLabel(first.container, "Folder 1"), "/media/movies");
        setInputValue(
          first.container.querySelector<HTMLInputElement>('input[aria-label="Library name for folder 1"]'),
          "Films",
        );
      });
      const addAnother = [...first.container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Add another folder"));
      await act(async () => addAnother?.click());
      await act(async () => {
        setInputValue(inputByLabel(first.container, "Folder 2"), "/media/tv");
        const typeGroup = first.container.querySelector('[aria-label="Scan as for folder 2"]');
        const tvType = Array.from(typeGroup?.querySelectorAll<HTMLButtonElement>("button") ?? [])
          .find((button) => button.textContent?.trim() === "TV Shows");
        tvType?.click();
      });
    } finally {
      await first.cleanup();
    }

    const second = await renderForm({ draftStorageKey: key });
    try {
      expect(inputByLabel(second.container, "Folder 1")?.value).toBe("/media/movies");
      expect(inputByLabel(second.container, "Folder 2")?.value).toBe("/media/tv");
      expect(
        second.container.querySelector<HTMLInputElement>('input[aria-label="Library name for folder 1"]')?.value,
      ).toBe("Films");
      const selectedType = second.container.querySelector(
        '[aria-label="Scan as for folder 2"] button[aria-pressed="true"]',
      );
      expect(selectedType?.textContent?.trim()).toBe("TV Shows");
    } finally {
      await second.cleanup();
    }
  });

  it("updates existing libraries instead of creating duplicates when returning", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    vi.spyOn(api, "validatePath").mockResolvedValue({ valid: true });
    const update = vi.spyOn(api, "updateLibrary").mockResolvedValue({ success: true });
    const create = vi.spyOn(api, "createLibrary");
    const onSaved = vi.fn();
    const { container, cleanup } = await renderForm({
      libraries: [{ id: 1, name: "Movies", type: "movies", path: "/media/movies" }],
      onSaved,
    });
    try {
      const submit = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Save and continue");
      expect(submit).toBeTruthy();
      await vi.waitFor(() => expect(submit?.disabled).toBe(false), { timeout: 2500 });
      await act(async () => submit?.click());
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

      expect(update).toHaveBeenCalledWith(1, {
        name: "Movies",
        type: "movies",
        path: "/media/movies",
      });
      expect(create).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });
});
