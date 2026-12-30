import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ActiveLibraryScan } from "@media-app/shared";
import { ScanProgressBanner } from "./scan-progress";

const scan: ActiveLibraryScan = {
  libraryId: 1,
  libraryName: "Movies",
  progress: 42.4,
  status: "running",
  phase: "import",
  message: "Checking video files · 3 of 10",
};

describe("ScanProgressBanner", () => {
  it("uses the compact web notice with a readable percentage and progress line", () => {
    const html = renderToStaticMarkup(createElement(ScanProgressBanner, { scan }));
    expect(html).toContain("bg-card/70");
    expect(html).toContain("text-card-foreground");
    expect(html).toContain("Movies");
    expect(html).toContain("Checking video files · 3 of 10");
    expect(html).toContain("Scanning library · 42%");
    expect(html).toContain("width:42.4%");
  });

  it("matches the TV download ribbon and stays outside the D-pad focus graph", () => {
    const html = renderToStaticMarkup(createElement(ScanProgressBanner, {
      scan,
      variant: "tv",
    }));
    expect(html).toContain("tv-activity-notice");
    expect(html).toContain("tv-scan-status");
    expect(html).toContain("Scanning library · 42%");
    expect(html).not.toContain("data-tv-item");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });

  it.each([
    ["metadata", "Fetching metadata", 83.6, "Fetching metadata · 84%"],
    ["fanart", "Fetching artwork", 90, "Fetching artwork · 90%"],
    ["catalog", "Refreshing catalog", 98, "Refreshing catalog · 98%"],
  ] as const)("names the %s phase instead of calling every step a scan", (phase, message, progress, expected) => {
    const html = renderToStaticMarkup(createElement(ScanProgressBanner, {
      scan: { ...scan, phase, message, progress },
    }));
    expect(html).toContain(expected);
    expect(html).not.toContain("Scanning library");
  });

  it("renders the scan as an inline collection-page chip", () => {
    const html = renderToStaticMarkup(createElement(ScanProgressBanner, {
      scan,
      variant: "inline",
    }));
    expect(html).toContain("tv-activity-inline");
    expect(html).toContain("tv-scan-status-inline");
    expect(html).toContain("Scanning library · 42%");
    expect(html).toContain("Movies");
  });
});
