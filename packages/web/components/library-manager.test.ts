import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { ActiveLibraryScan } from "@media-app/shared";
import { api, type SettingsLibrary } from "@/lib/api";
import { LibraryManager } from "./library-manager";

const useScanStatus = vi.hoisted(() => vi.fn());
vi.mock("@/components/scan-status-provider", () => ({ useScanStatus }));

it("shows progress and results under the corresponding library", () => {
  const activeScans: ActiveLibraryScan[] = [
    {
      libraryId: 1, libraryName: "Movies", status: "running", progress: 90,
      phase: "fanart", message: "Checking Fanart artwork · 2 of 5 titles",
      detail: "2 searches · 1 logo saved",
    },
    {
      libraryId: 2, libraryName: "TV Shows", status: "running", progress: 20,
      phase: "import", message: "Checking video files · 3 of 13",
    },
  ];
  useScanStatus.mockReturnValue({ status: { activeScans }, activeScan: activeScans[0] });
  const libraries: SettingsLibrary[] = [
    { id: 1, name: "Movies", type: "movies", path: "/movies", pathExists: true },
    { id: 2, name: "TV Shows", type: "tv", path: "/shows", pathExists: true, itemCount: 1 },
    {
      id: 3, name: "Archive", type: "movies", path: "/archive", pathExists: true,
      scanResult: { status: "completed", message: "Scan complete: 3 files checked.", completedAt: null },
    },
  ];

  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(createElement(LibraryManager, { libraries, onChange: vi.fn() }));
  const statuses = [...container.querySelectorAll("[role=status]")].map((node) => node.textContent);
  expect(statuses).toEqual([
    "Checking Fanart artwork · 2 of 5 titles · 2 searches · 1 logo savedFetching artwork · 90%",
    "Checking video files · 3 of 13Scanning library · 20%",
  ]);
  expect(container.textContent).toContain("TV Shows / 1 item");
  expect(container.textContent).not.toContain("TV Shows / 1 items");
  expect(container.querySelector('[aria-label="Fetching artwork for Movies"]')?.hasAttribute("disabled")).toBe(true);
  expect(container.querySelector('[aria-label="Scanning library for TV Shows"]')?.hasAttribute("disabled")).toBe(true);
  expect(container.querySelector('[aria-label="Scan Archive"]')?.hasAttribute("disabled")).toBe(false);
  expect(container.textContent).toContain("Scan complete: 3 files checked.");
});

it("shows shared Docker folders in Settings and prefills a new library", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useScanStatus.mockReturnValue({ status: { activeScans: [] }, activeScan: null });
  const getEnvironment = vi.spyOn(api, "getLibraryEnvironment").mockResolvedValue({
    container: true,
    mediaFolders: [
      { label: "Movies", path: "/media/movies", kind: "movies" },
      { label: "TV Shows", path: "/media/tv", kind: "tv" },
    ],
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(createElement(LibraryManager, { libraries: [], onChange: vi.fn() }));
    });
    await act(async () => { await Promise.resolve(); });

    expect(container.textContent).toContain("MEDIA! is running in Docker");
    expect(container.textContent).toContain("Folders already shared with MEDIA!");
    const movies = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("/media/movies"));
    expect(movies).toBeTruthy();

    await act(async () => movies?.click());

    expect(container.textContent).toContain("New Library");
    const values = [...container.querySelectorAll<HTMLInputElement>("input")].map((input) => input.value);
    expect(values).toContain("/media/movies");
    expect(values).toContain("Movies");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    getEnvironment.mockRestore();
    vi.unstubAllGlobals();
  }
});
