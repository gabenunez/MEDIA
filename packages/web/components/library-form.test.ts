import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { LibraryForm } from "./library-form";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function renderForm(props: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(LibraryForm, { onSaved: () => undefined, ...props }));
  });
  await act(async () => {
    await Promise.resolve();
  });
  return { container, root };
}

describe("LibraryForm Docker guidance", () => {
  it("offers readable media folders already shared with the container", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
      container: true,
      mediaFolders: [
        { label: "Movies", path: "/media/movies", kind: "movies" },
        { label: "TV Shows", path: "/media/tv", kind: "tv" },
      ],
    });
    const { container, root } = await renderForm();

    expect(container.textContent).toContain("MEDIA! is running in Docker");
    expect(container.textContent).toContain("Folders already shared with MEDIA!");
    expect(container.querySelector("details")?.open).toBe(false);

    const movies = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("/media/movies"));
    expect(movies).toBeTruthy();
    await act(async () => movies!.click());

    const input = container.querySelector<HTMLInputElement>("input");
    expect(input?.value).toBe("/media/movies");
    expect(container.textContent).toContain("Folder shared with MEDIA!");
    expect(movies?.getAttribute("aria-pressed")).toBe("true");

    await act(async () => root.unmount());
  });

  it("opens Browse at the shared parent with Docker folder shortcuts visible", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
      container: true,
      mediaFolders: [
        { label: "Movies", path: "/media/movies", kind: "movies" },
        { label: "TV Shows", path: "/media/tv", kind: "tv" },
      ],
    });
    const browse = vi.spyOn(api, "browse").mockResolvedValue({
      current: "/media",
      parent: "/",
      entries: [
        { name: "movies", path: "/media/movies" },
        { name: "tv", path: "/media/tv" },
      ],
      exists: true,
      isDirectory: true,
    });
    const { container, root } = await renderForm();

    const browseButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Browse");
    await act(async () => browseButton?.click());
    await act(async () => { await Promise.resolve(); });

    expect(browse).toHaveBeenCalledWith("/media");
    const dialog = container.querySelector(".media-dialog");
    expect(dialog?.textContent).toContain("/media");
    expect(dialog?.textContent).toContain("Movies");
    expect(dialog?.textContent).toContain("TV Shows");
    expect(dialog?.textContent).toContain("movies");
    expect(dialog?.textContent).toContain("tv");

    await act(async () => root.unmount());
  });

  it("opens plain drive-mount and container recreation steps when nothing is mounted", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
      container: true,
      mediaFolders: [],
    });
    const { container, root } = await renderForm();

    expect(container.querySelector("details")?.open).toBe(true);
    expect(container.textContent).toContain("Show me how to share a drive");
    expect(container.textContent).toContain("/Users/you/Movies:/media/movies:ro");
    expect(container.textContent).toContain("D:/Movies:/media/movies:ro");
    expect(container.textContent).toContain("docker compose up -d --force-recreate");
    expect(container.textContent).toContain("A plain restart will not add the new drive.");

    await act(async () => root.unmount());
  });

  it("keeps the standard folder form outside Docker", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
      container: false,
      mediaFolders: [],
    });
    const { container, root } = await renderForm();

    expect(container.textContent).not.toContain("MEDIA! is running in Docker");
    expect(container.textContent).toContain("Media folder");

    await act(async () => root.unmount());
  });
});

describe("LibraryForm onboarding navigation", () => {
  it("restores the library draft after going Back and returning", async () => {
    const key = `media:library-draft:test-${Date.now()}`;
    const onBack = vi.fn();
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    const first = await renderForm({ draftStorageKey: key, onBack });
    const inputs = first.container.querySelectorAll<HTMLInputElement>("input");
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(inputs[0], "/media/kids");
      inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
      setValue?.call(inputs[1], "Family");
      inputs[1].dispatchEvent(new Event("input", { bubbles: true }));
    });
    const back = [...first.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Back");
    await act(async () => back?.click());
    expect(onBack).toHaveBeenCalledTimes(1);
    await act(async () => first.root.unmount());
    first.container.remove();

    const second = await renderForm({ draftStorageKey: key, onBack });
    const restored = second.container.querySelectorAll<HTMLInputElement>("input");
    expect(restored[0].value).toBe("/media/kids");
    expect(restored[1].value).toBe("Family");
    await act(async () => second.root.unmount());
  });

  it("disables the forward action while the folder path is invalid", async () => {
    vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({ container: false, mediaFolders: [] });
    const validate = vi.spyOn(api, "validatePath").mockResolvedValue({
      valid: false,
      error: "Folder does not exist or is not readable",
    });
    const { container, root } = await renderForm({ initialPath: "/not/here" });
    const submit = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Add and scan");
    await vi.waitFor(() => {
      expect(validate).toHaveBeenCalledWith("/not/here", { scope: "library", libraryId: undefined });
      expect(submit?.disabled).toBe(true);
    });
    await act(async () => root.unmount());
  });
});
