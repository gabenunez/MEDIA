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

async function renderForm() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(LibraryForm, { onSaved: () => undefined }));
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
