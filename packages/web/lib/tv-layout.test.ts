import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TV_LIVING_ROOM_LAYOUT,
  TV_LIVING_ROOM_MEDIA,
  extractCssBlock,
  parseClampMaxRem,
  parseRem,
  parseVh,
  readCssCustomProps,
  readTvGlobalsCss,
  tvRowPosterCount,
} from "./tv-layout";

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe("TV living-room catalog scale", () => {
  const css = readTvGlobalsCss(webRoot);
  const tvUi = readCssCustomProps(extractCssBlock(css, ".tv-ui, .catalog-ui {"));

  it("keeps catalog tokens at a breathing living-room scale", () => {
    expect(parseRem(tvUi["--tv-poster-width"])).toBe(TV_LIVING_ROOM_LAYOUT.posterWidthRem);
    expect(parseRem(tvUi["--tv-grid-poster-min"])).toBe(TV_LIVING_ROOM_LAYOUT.gridPosterMinRem);
    expect(parseRem(tvUi["--tv-browse-card-min"])).toBe(TV_LIVING_ROOM_LAYOUT.browseCardMinRem);
    expect(parseRem(tvUi["--tv-page-gutter"])).toBe(TV_LIVING_ROOM_LAYOUT.pageGutterRem);
    expect(parseRem(tvUi["--tv-row-gap"])).toBe(TV_LIVING_ROOM_LAYOUT.rowGapRem);
    expect(parseRem(tvUi["--tv-section-gap"])).toBe(TV_LIVING_ROOM_LAYOUT.sectionGapRem);
    expect(parseRem(tvUi["--tv-scroll-pad-top"])).toBe(
      TV_LIVING_ROOM_LAYOUT.scrollRowPadTopRem,
    );
    expect(parseRem(tvUi["--tv-scroll-pad-bottom"])).toBe(
      TV_LIVING_ROOM_LAYOUT.scrollRowPadBottomRem,
    );
    const scrollRow = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-scroll-row {");
    expect(scrollRow).toMatch(/align-items:\s*flex-start/);
    expect(scrollRow).toMatch(
      /padding-block:\s*var\(--tv-scroll-pad-top\)\s+var\(--tv-scroll-pad-bottom\)/,
    );
    expect(scrollRow).toMatch(/overflow-y:\s*hidden/);
    const main = extractCssBlock(css, ".tv-ui > main {");
    expect(main).toMatch(
      new RegExp(
        `padding-block:\\s*${TV_LIVING_ROOM_LAYOUT.mainPadTopRem}rem ${TV_LIVING_ROOM_LAYOUT.mainPadBottomRem}rem`,
      ),
    );
  });

  it("keeps two home rows inside a 1080p TV viewport", () => {
    const layout = TV_LIVING_ROOM_LAYOUT;
    const headerRem = 1.25;
    const tilePadRem = 0.4;
    const artRem = layout.posterWidthRem * 1.5;
    const titleRem = 0.4 + 1.25 * 0.875;
    const subtitleRem = 0.15 + 0.875;
    const row = (subtitle: boolean) =>
      headerRem +
      layout.scrollRowPadTopRem +
      layout.scrollRowPadBottomRem +
      tilePadRem +
      artRem +
      titleRem +
      (subtitle ? subtitleRem : 0);
    const stackRem =
      layout.mainPadTopRem +
      row(true) +
      layout.sectionGapRem +
      row(false) +
      layout.mainPadBottomRem;
    expect(stackRem * layout.rootFontPx).toBeLessThan(1080);
  });

  it("fits at least 10 posters in a 1080p TV row", () => {
    expect(tvRowPosterCount(1920)).toBeGreaterThanOrEqual(
      TV_LIVING_ROOM_LAYOUT.minRowPostersAt1080,
    );
  });

  it("does not let tv-4k inflate layout on a 1920 CSS-pixel WebView", () => {
    const fourKRoot = extractCssBlock(css, "html.tv-mode.tv-4k {");
    expect(fourKRoot).not.toMatch(/font-size\s*:\s*112/);

    const fourKUi = extractCssBlock(css, "html.tv-mode.tv-4k .tv-ui {");
    expect(fourKUi).not.toMatch(/--tv-poster-width\s*:/);
    expect(fourKUi).not.toMatch(/--tv-grid-poster-min\s*:/);
    expect(fourKUi).not.toMatch(/--tv-page-gutter\s*:/);

    const fourKPageTitle = extractCssBlock(css, "html.tv-mode.tv-4k .tv-ui .tv-page h1 {");
    expect(fourKPageTitle.trim()).toBe("");
  });
});

describe("TV living-room series title page", () => {
  const css = readTvGlobalsCss(webRoot);
  const tvUi = readCssCustomProps(extractCssBlock(css, ".tv-ui, .catalog-ui {"));
  const mediaView = readFileSync(
    path.join(webRoot, "components/tv/views/media-view.tsx"),
    "utf8",
  );

  it("keeps the series hero and episode stills at living-room size", () => {
    expect(parseRem(tvUi["--tv-media-poster-width"])).toBe(
      TV_LIVING_ROOM_MEDIA.posterWidthRem,
    );
    const series = readCssCustomProps(extractCssBlock(css, ".tv-ui .tv-media-page[data-tv-series] {"));
    expect(parseClampMaxRem(series["--tv-media-poster-width"])).toBe(TV_LIVING_ROOM_MEDIA.posterWidthRem);
    const still = extractCssBlock(css, ".tv-ui .tv-episode-still {");
    expect(still).toMatch(/aspect-ratio:\s*16\s*\/\s*9/);
    expect(parseClampMaxRem(still.match(/width:\s*([^;]+);/)?.[1])).toBe(TV_LIVING_ROOM_MEDIA.episodeStillWidthRem);

    const hero = extractCssBlock(css, ".tv-ui .tv-media-hero {");
    expect(hero).toMatch(/position:\s*absolute/);
    expect(hero).not.toMatch(/min-height\s*:/);
    expect(mediaView).not.toMatch(/-mt-20/);
    expect(mediaView).not.toMatch(/justify-end/);
    expect(mediaView).not.toMatch(/mt-3 flex gap-4/);

    // Movies reserve backdrop space. The series header follows its content.
    const heroSection = extractCssBlock(
      css,
      ".tv-ui .tv-media-page > section:first-child {",
    );
    expect(parseVh(heroSection.match(/min-height\s*:\s*([^;]+);/)?.[1])).toBe(
      TV_LIVING_ROOM_MEDIA.movieHeroMinHeightVh,
    );
    expect(heroSection).toMatch(/justify-content:\s*flex-end/);
    expect(extractCssBlock(css, ".tv-ui .tv-media-page[data-tv-series] > section:first-child {"))
      .toMatch(/min-height:\s*0;/);

    const title = extractCssBlock(css, ".tv-ui .tv-media-title {");
    expect(parseClampMaxRem(title.match(/font-size\s*:\s*([^;]+);/)?.[1])).toBe(
      TV_LIVING_ROOM_MEDIA.titleMaxRem,
    );
  });

  it("does not keep the 10-foot series markup", () => {
    expect(mediaView).not.toMatch(/w-\[10\.5rem\]/);
    expect(mediaView).not.toMatch(/-mt-\[7\.5rem\]/);
    expect(mediaView).not.toMatch(/px-6 py-3 text-lg/);
    expect(mediaView).not.toMatch(/line-clamp-3 max-w-4xl/);
    expect(mediaView).toMatch(/px-4 py-2 text-sm/);
    expect(mediaView).toMatch(/tv-media-episode-title/);
    expect(mediaView).toMatch(/tv-media-episode-meta/);
    expect(mediaView).toMatch(/episodeStatusLabel/);
    expect(mediaView).not.toMatch(/ep\.overview/);
    expect(mediaView).not.toMatch(/line-clamp-1/);
  });

  it("does not let tv-4k inflate the series hero", () => {
    expect(extractCssBlock(css, "html.tv-mode.tv-4k .tv-media-hero {").trim()).toBe("");
  });
});
