import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { ActiveLibraryScan } from "@media-app/shared";
import type { SettingsLibrary } from "@/lib/api";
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
    { id: 2, name: "TV Shows", type: "tv", path: "/shows", pathExists: true },
    {
      id: 3, name: "Archive", type: "movies", path: "/archive", pathExists: true,
      scanResult: { status: "completed", message: "Scan complete: 3 files checked.", completedAt: null },
    },
  ];

  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(createElement(LibraryManager, { libraries, onChange: vi.fn() }));
  const statuses = [...container.querySelectorAll("[role=status]")].map((node) => node.textContent);
  expect(statuses).toEqual([
    "Checking Fanart artwork · 2 of 5 titles · 2 searches · 1 logo savedScanning · 90%",
    "Checking video files · 3 of 13Scanning · 20%",
  ]);
  expect(container.querySelector('[aria-label="Scanning Movies"]')?.hasAttribute("disabled")).toBe(true);
  expect(container.querySelector('[aria-label="Scanning TV Shows"]')?.hasAttribute("disabled")).toBe(true);
  expect(container.querySelector('[aria-label="Scan Archive"]')?.hasAttribute("disabled")).toBe(false);
  expect(container.textContent).toContain("Scan complete: 3 files checked.");
});
