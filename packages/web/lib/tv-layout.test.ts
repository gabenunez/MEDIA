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
    expect(tvUi["--tv-page-gutter"]).toBe("5vw");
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
    expect(parseRem(readCssCustomProps(main)["--tv-main-padding-top"])).toBe(
      TV_LIVING_ROOM_LAYOUT.mainPadTopRem,
    );
    expect(main).toMatch(/padding-block:\s*var\(--tv-main-padding-top\)\s+max\(0\.8rem,\s*5vh\)/);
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

  it("expands the Home spotlight backdrop across the full hero", () => {
    const image = extractCssBlock(
      css,
      ":is(.tv-ui, .catalog-ui) .tv-home-spotlight-image:not(.tv-home-spotlight-poster) {",
    );

    expect(image).toMatch(/inset:\s*0;/);
    expect(image).toMatch(/width:\s*100%;/);
    expect(image).toMatch(/mask-image:\s*none;/);
    expect(image).not.toMatch(/width:\s*89%/);
  });

  it("keeps focused Browse cards inside the Home shelf scroll clip", () => {
    const browseRow = extractCssBlock(css, ".tv-ui .tv-home-browse-shelf .tv-scroll-row {");
    expect(browseRow).toMatch(/--tv-scroll-focus-inset:\s*clamp\(0\.45rem, 0\.7vw, 0\.9rem\)/);
    expect(browseRow).toMatch(
      /margin-inline:\s*calc\(var\(--tv-page-gutter\) - var\(--tv-scroll-focus-inset\)\)/,
    );
    expect(browseRow).toMatch(/padding-inline:\s*var\(--tv-scroll-focus-inset\)/);
    expect(browseRow).toMatch(/scroll-padding-inline:\s*var\(--tv-scroll-focus-inset\)/);
    expect(css.indexOf(".tv-ui .tv-home-browse-shelf .tv-scroll-row {")).toBeGreaterThan(
      css.indexOf(":is(.tv-ui, .catalog-ui) .tv-row-section .tv-scroll-row {"),
    );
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

describe("web catalog shelf scrollbars", () => {
  const css = readTvGlobalsCss(webRoot);
  const tvRow = readFileSync(
    path.join(webRoot, "components/tv/tv-row.tsx"),
    "utf8",
  );

  it("keeps web shelves on the shared horizontal scroll row without native scrollbars", () => {
    expect(tvRow).toContain('className={tvScrollRowClassName}');
    expect(tvRow).not.toContain('isTv && "scrollbar-hide"');
    const rowClass = tvRow.match(/const tvScrollRowClassName =\s*"([^"]+)"/)?.[1] ?? "";
    expect(rowClass).toContain("scrollbar-hide");
    expect(rowClass).toContain("overflow-x-auto");
  });

  it("hides native scrollbar tracks for both TV and web scroll rows", () => {
    const catalogRow = extractCssBlock(css, ".catalog-ui .tv-row-section > .tv-scroll-row {");
    expect(catalogRow).not.toMatch(/scrollbar-width:\s*thin/);
    expect(catalogRow).not.toMatch(/scrollbar-color:/);

    const hideHeader = ":is(.tv-ui, .catalog-ui) .tv-scroll-row,\n  :is(.tv-ui, .catalog-ui) [data-tv-scroll-row] {";
    const hideBlock = extractCssBlock(css, hideHeader);
    expect(hideBlock).toMatch(/scrollbar-width:\s*none/);
    expect(hideBlock).toMatch(/-ms-overflow-style:\s*none/);

    const webkitBlock = extractCssBlock(
      css,
      ":is(.tv-ui, .catalog-ui) .tv-scroll-row::-webkit-scrollbar,\n  :is(.tv-ui, .catalog-ui) [data-tv-scroll-row]::-webkit-scrollbar {",
    );
    expect(webkitBlock).toMatch(/display:\s*none/);
    expect(webkitBlock).toMatch(/width:\s*0/);
    expect(webkitBlock).toMatch(/height:\s*0/);
  });

  it("snaps every carousel to whole cards and pages by exact visible counts", () => {
    const snap = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-row-section .tv-scroll-row {");
    expect(snap).toMatch(/margin-inline:\s*var\(--tv-page-gutter\)/);
    expect(snap).toMatch(/padding-inline:\s*0/);
    expect(snap).toMatch(/scroll-padding-inline:\s*0/);
    expect(snap).toMatch(/scroll-snap-type:\s*x mandatory/);
    expect(snap).toMatch(/overscroll-behavior-inline:\s*contain/);

    const items = extractCssBlock(
      css,
      ":is(.tv-ui, .catalog-ui) .tv-row-section .tv-scroll-row > * {",
    );
    expect(items).toMatch(/scroll-snap-align:\s*start/);

    expect(tvRow).toContain("carouselFitLayout");
    expect(tvRow).toContain("carouselPageScrollLeft");
    expect(tvRow).toMatch(/fitCards:\s*true/);
    expect(tvRow).not.toContain("row.clientWidth * 0.8");
    expect(tvRow).not.toContain("row.scrollBy");
  });

  it("keeps overflowing desktop shelves clear on Home while preserving the edge fade elsewhere", () => {
    expect(tvRow).toContain('data-overflow-after={overflow.after ? "" : undefined}');

    const fadeBlock = extractCssBlock(
      css,
      ".catalog-ui .catalog-shelf-scroll-shell[data-overflow-after]::after {",
    );
    expect(fadeBlock).toMatch(/position:\s*absolute/);
    expect(fadeBlock).toMatch(/inset-block:\s*0/);
    expect(fadeBlock).toMatch(/pointer-events:\s*none/);
    expect(fadeBlock).toMatch(/background:\s*linear-gradient\(/);
    expect(fadeBlock).not.toMatch(/backdrop-filter/);

    const homeOverride = extractCssBlock(
      css,
      ".catalog-ui .tv-home-page .catalog-shelf-scroll-shell[data-overflow-after]::after {",
    );
    expect(homeOverride).toMatch(/content:\s*none/);
  });
});

describe("web episode list scrollbar", () => {
  const css = readTvGlobalsCss(webRoot);

  it("shows a thin themed scrollbar only for the web episode list", () => {
    const hiddenBase = extractCssBlock(
      css,
      ":is(.tv-ui, .catalog-ui) .tv-media-episode-list {",
    );
    expect(hiddenBase).toMatch(/scrollbar-width:\s*none/);

    const webList = extractCssBlock(css, ".catalog-ui .tv-media-episode-list {");
    expect(webList).toMatch(/scrollbar-width:\s*thin/);
    expect(webList).toMatch(/scrollbar-color:\s*hsl\(var\(--primary\)/);

    const webTrack = extractCssBlock(
      css,
      ".catalog-ui .tv-media-episode-list::-webkit-scrollbar-track {",
    );
    expect(webTrack).toMatch(/border-radius:\s*999px/);
    expect(webTrack).toMatch(/background:\s*hsl\(var\(--foreground\)/);
  });

  it("places season arrows outside the full-width season strip", () => {
    const picker = extractCssBlock(css, ".web-season-picker {");
    expect(picker).toMatch(/position:\s*relative/);
    expect(picker).toMatch(/width:\s*100%/);
    expect(picker).toMatch(/max-width:\s*none/);
    expect(picker).toMatch(/overflow:\s*visible/);

    const row = extractCssBlock(css, ".web-season-row {");
    expect(row).toMatch(/width:\s*100%/);

    expect(extractCssBlock(
      css,
      ".web-season-arrow[aria-label=\"Previous seasons\"] {",
    )).toMatch(/left:\s*-2\.5rem/);
    expect(extractCssBlock(
      css,
      ".web-season-arrow[aria-label=\"Next seasons\"] {",
    )).toMatch(/right:\s*-2\.5rem/);
  });

  it("keeps a clear gutter between episode rows and the web scrollbar", () => {
    const splitList = extractCssBlock(
      css,
      ".catalog-ui .tv-media-split .tv-media-episode-list {",
    );
    expect(splitList).toMatch(/padding-right:\s*1rem/);
  });

  it("puts the TV episode list on an opaque backing plate", () => {
    const tvList = extractCssBlock(css, ".tv-ui .tv-media-episode-list {");
    expect(tvList).toMatch(/padding:\s*0\.5rem/);
    expect(tvList).toMatch(/border-radius:\s*1rem/);
    expect(tvList).toMatch(/background:\s*hsl\(var\(--background\)\)/);
  });
});

describe("poster title wrapping", () => {
  const css = readTvGlobalsCss(webRoot);

  it("clamps wrapped titles to two lines and disables hover marquee on touch screens", () => {
    const wrap = extractCssBlock(css, ".poster-title-label-wrap {");
    expect(wrap).toMatch(/display:\s*-webkit-box/);
    expect(wrap).toMatch(/-webkit-line-clamp:\s*2/);
    expect(wrap).toMatch(/white-space:\s*normal/);
    expect(wrap).toMatch(/text-overflow:\s*ellipsis/);
    expect(css).toContain("@media (max-width: 639px), (hover: none)");
    expect(css).toContain(".catalog-ui .poster-title-link .poster-title-marquee {");
  });
});

describe("web skip intro active prompt", () => {
  const css = readTvGlobalsCss(webRoot);

  it("floods the web action with the current accent and inverts its icon", () => {
    const buttonAt = css.indexOf("\n  .watch-skip-button {\n    --watch-skip-accent-hsl");
    expect(buttonAt).toBeGreaterThan(-1);
    const button = extractCssBlock(css.slice(buttonAt), ".watch-skip-button {");
    expect(button).toMatch(/background:\s*hsl\(var\(--watch-skip-accent-hsl\)\)/);
    expect(button).toMatch(/color:\s*hsl\(var\(--watch-skip-accent-ink-hsl\)\)/);
    expect(button).toMatch(/0 0 0 4px hsl\(var\(--watch-skip-accent-hsl\) \/ 0\.15\)/);
    expect(button).toMatch(/0 0 30px hsl\(var\(--watch-skip-accent-hsl\) \/ 0\.3\)/);

    const icon = extractCssBlock(css, ".watch-skip-icon {");
    expect(icon).toMatch(/background:\s*hsl\(var\(--watch-skip-accent-ink-hsl\)\)/);
    expect(icon).toMatch(/color:\s*hsl\(var\(--watch-skip-accent-hsl\)\)/);
  });

  it("keeps the TV Skip theme focus ring outside the global TV focus reset", () => {
    const focused = extractCssBlock(
      css,
      ".watch-skip-prompt--tv .watch-skip-button[data-tv-focused],",
    );
    expect(focused).toMatch(/background:\s*hsl\(var\(--watch-skip-accent-hsl\)\)/);
    expect(focused).toMatch(/color:\s*hsl\(var\(--watch-skip-accent-ink-hsl\)\)/);
    expect(focused).toMatch(/0 0 0 0\.16em #051413/);
    expect(focused).toMatch(/0 0 0 0\.34em hsl\(var\(--watch-skip-accent-hsl\)\)/);
    expect(focused).toMatch(/0 0 1\.8em hsl\(var\(--watch-skip-accent-hsl\) \/ 0\.36\)/);

    const reset = extractCssBlock(
      css,
      ".tv-ui [data-tv-item]:is(:focus, [data-tv-focused]):not(.watch-skip-button) {",
    );
    expect(reset).toMatch(/box-shadow:\s*none !important/);
    expect(css).not.toContain(".tv-ui [data-tv-item]:is(:focus, [data-tv-focused]) {");
  });

  it("keeps the TV Skip theme surface out of generic TV focus paint rules", () => {
    expect(css).toContain(
      ":is(.tv-ui, .catalog-ui) [data-tv-item].tv-focus-button:not(.watch-skip-button) {",
    );
    expect(css).toContain(
      ".tv-ui [data-tv-item][data-tv-focused]:is(.tv-focus-nav, .tv-focus-button, .tv-focus-chip, .tv-focus-card, .tv-episode-action):not(:where(.tv-media-episode, [data-tv-watch-scrub], .watch-skip-button)) {",
    );
    expect(css).toContain(
      ".tv-ui [data-tv-item]:not(:where(.tv-poster-link, .tv-media-episode, [data-tv-watch-scrub], .watch-skip-button, input, textarea)) {",
    );
    expect(css).toContain(
      ".tv-ui [data-tv-item][data-tv-focused]:not(:where(.tv-poster-link, .tv-media-episode, [data-tv-watch-scrub], .watch-skip-button, input, textarea)) {",
    );
  });

  it("shows the destination time on web while leaving the TV rest state intact", () => {
    const target = extractCssBlock(
      css,
      ".watch-skip-prompt:not(.watch-skip-prompt--tv) .watch-skip-target {",
    );
    expect(target).toMatch(/display:\s*inline-flex/);
    expect(target).toMatch(/border-left:\s*1px solid/);
    expect(target).toMatch(/font-variant-numeric:\s*tabular-nums/);

    const tvButton = extractCssBlock(css, ".watch-skip-prompt--tv .watch-skip-button {");
    expect(tvButton).toMatch(/background:\s*rgb\(4 20 22 \/ 0\.95\)/);
  });
});

describe("web desktop max-width container", () => {
  const css = readTvGlobalsCss(webRoot);

  it("caps web catalog pages and rows at the shared container width", () => {
    const root = extractCssBlock(css, ":root {");
    expect(readCssCustomProps(root)["--web-page-max-width"]).toBe("80rem");

    const container = extractCssBlock(css, ".web-page-container {");
    expect(container).toMatch(/width:\s*100%/);
    expect(container).toMatch(/max-width:\s*var\(--web-page-max-width\)/);
    expect(container).toMatch(/margin-inline:\s*auto/);

    const catalog = extractCssBlock(
      css,
      ".catalog-ui :is(.tv-page, .related-catalog-row, .tv-media-split, .tv-media-related) {",
    );
    expect(catalog).toMatch(/max-width:\s*var\(--web-page-max-width\)/);
    expect(catalog).toMatch(/margin-inline:\s*auto/);
  });

  it("keeps the web Home hero full-bleed while content and shelves stay in the container", () => {
    const home = extractCssBlock(css, ".catalog-ui .tv-home-page {");
    expect(home).toMatch(/--web-home-offset:\s*max\(/);
    expect(home).toMatch(/max-width:\s*none/);
    expect(home).toMatch(/margin-inline:\s*0/);

    const spotlight = extractCssBlock(css, ".catalog-ui .tv-home-spotlight {");
    expect(spotlight).toMatch(/padding-inline:\s*var\(--web-home-offset\)/);

    expect(
      extractCssBlock(
        css,
        ".catalog-ui .tv-home-spotlight-image:not(.tv-home-spotlight-poster) {",
      ),
    ).toBe("");

    const section = extractCssBlock(css, ".catalog-ui .tv-home-page > .tv-row-section {");
    expect(section).toMatch(/padding-inline:\s*var\(--web-home-offset\)/);

    const row = extractCssBlock(
      css,
      ".catalog-ui .tv-home-page > .tv-row-section > .catalog-shelf-scroll-shell > .tv-scroll-row {",
    );
    expect(row).toMatch(/margin-inline:\s*0/);
    expect(row).toMatch(/padding-inline:\s*0/);
    expect(row).toMatch(/scroll-padding-inline:\s*0/);
    expect(row).not.toMatch(/mask-image:/);
  });

  it("fills rounded poster frames completely at rest and during focus zoom", () => {
    const poster = readFileSync(path.join(webRoot, "components/tv/tv-poster.tsx"), "utf8");
    const continuePoster = readFileSync(path.join(webRoot, "components/catalog/continue-poster.tsx"), "utf8");
    const continueView = readFileSync(path.join(webRoot, "components/catalog/continue-view.tsx"), "utf8");
    const mediaView = readFileSync(path.join(webRoot, "components/tv/views/media-view.tsx"), "utf8");
    const placeholder = readFileSync(path.join(webRoot, "components/media-art-placeholder.tsx"), "utf8");
    expect(poster).toContain("useHighResolutionArtwork()");
    expect(poster).not.toContain("onTvHome && (hasAndroidUhdDisplay()");
    expect(poster).toContain("tv-poster-art relative overflow-hidden bg-muted");
    expect(poster).toContain('data-tv-artwork=""');
    expect(poster).not.toContain("inset-[1px]");
    expect(poster).not.toContain("rounded-[11px]");
    expect(poster).not.toContain("rounded-[7px]");
    expect(poster).not.toContain("poster-shadow");
    expect(poster).toContain('className="object-cover"');
    expect(poster).not.toContain("object-contain");
    expect(poster).not.toContain("artworkFit");
    expect(continuePoster).not.toContain("artworkFit");
    expect(continuePoster).not.toContain("fillArtwork");
    expect(continueView).not.toContain("fillArtwork");
    expect(css.match(/--tv-art-rest-scale:\s*1;/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(css.match(/--tv-art-focus-scale:\s*1\.04;/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(css).toMatch(/\[data-tv-item\][^{]*:is\(\.tv-poster-art, \.tv-episode-still\) > \[data-tv-artwork\]\s*\{[^}]*scale:\s*var\(--tv-art-rest-scale\);/);
    expect(css).toMatch(/\[data-tv-focused\][^{]*:is\(\.tv-poster-art, \.tv-episode-still\) > \[data-tv-artwork\]\s*\{[^}]*scale:\s*var\(--tv-art-focus-scale\);/);
    expect(css).toMatch(/\.catalog-ui \[data-tv-item\]:is\(:hover, :focus-visible\) :is\(\.tv-poster-art, \.tv-episode-still\) > \[data-tv-artwork\]\s*\{[^}]*scale:\s*var\(--tv-art-focus-scale\);/);
    expect(mediaView.match(/data-tv-artwork=""/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(placeholder).toContain('data-tv-artwork=""');
    expect(css).not.toMatch(/--tv-art-rest-scale:\s*0\.9/);
  });

  it("keeps TV catalog geometry full-width", () => {
    const shared = readCssCustomProps(extractCssBlock(css, ".tv-ui, .catalog-ui {"));
    const catalog = readCssCustomProps(extractCssBlock(css, "\n  .catalog-ui {"));
    expect(shared["--tv-catalog-width"]).toBe("100vw");
    expect(catalog["--tv-catalog-width"]).toBe(
      "min(100vw, var(--web-page-max-width))",
    );
  });

  it("aligns the navbar and media copy to the container without squeezing backdrops", () => {
    const navbar = readFileSync(path.join(webRoot, "components/navbar.tsx"), "utf8");
    expect(navbar).toContain('web-page-container web-page-gutter flex h-16');
    expect(navbar).toContain('<MediaWordmark className="hidden text-[1.7rem] sm:inline-block lg:text-[1.85rem]" />');
    expect(navbar).toContain('<MediaIcon background={false} className="h-11 w-auto sm:hidden" />');

    const movieCopy = extractCssBlock(css, ".catalog-ui .tv-media-cinema .tv-media-header-copy {");
    expect(movieCopy).toMatch(/width:\s*min\(100%,\s*var\(--web-page-max-width\)\)/);
    expect(movieCopy).toMatch(/margin-inline:\s*auto/);
    expect(css).not.toMatch(/\.catalog-ui \.tv-media-cinema\s*\{[^}]*max-width:/);
  });
});

describe("desktop web typography cap", () => {
  const css = readTvGlobalsCss(webRoot);

  it("caps viewport text scaling for web while leaving TV scaling unchanged", () => {
    const shared = readCssCustomProps(extractCssBlock(css, ".tv-ui, .catalog-ui {"));
    const catalog = readCssCustomProps(extractCssBlock(css, "\n  .catalog-ui {"));

    expect(shared["--tv-font-vw"]).toBe("1vw");
    expect(shared["--tv-font-vh"]).toBe("1vh");
    expect(catalog["--tv-font-vw"]).toBe("min(1vw, 14.4px)");
    expect(catalog["--tv-font-vh"]).toBe("min(1vh, 9px)");

    const cappedSelectors = [
      ":is(.tv-ui, .catalog-ui) .tv-page-title {",
      ":is(.tv-ui, .catalog-ui) .tv-section-heading {",
      ":is(.tv-ui, .catalog-ui) .tv-home-spotlight-copy h1 {",
      ":is(.tv-ui, .catalog-ui) .tv-home-spotlight-action {",
      ":is(.tv-ui, .catalog-ui) .tv-media-title {",
    ];
    for (const selector of cappedSelectors) {
      expect(extractCssBlock(css, selector)).toMatch(
        /font-size:.*var\(--tv-font-vw\)/,
      );
    }

    expect(extractCssBlock(css, ".tv-ui .tv-home-spotlight-copy h1 {")).toContain("7vh");
  });
});

describe("TV media detail layouts", () => {
  const css = readTvGlobalsCss(webRoot);
  const tvUi = readCssCustomProps(extractCssBlock(css, ".tv-ui, .catalog-ui {"));
  const mediaView = readFileSync(
    path.join(webRoot, "components/tv/views/media-view.tsx"),
    "utf8",
  );

  it("keeps a cinematic movie header and widescreen episode stills", () => {
    expect(parseRem(tvUi["--tv-media-poster-width"])).toBe(
      TV_LIVING_ROOM_MEDIA.posterWidthRem,
    );
    const still = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-episode-still {");
    expect(still).toMatch(/aspect-ratio:\s*16\s*\/\s*9/);
    expect(parseClampMaxRem(still.match(/width:\s*([^;]+);/)?.[1])).toBe(TV_LIVING_ROOM_MEDIA.episodeStillWidthRem);

    const hero = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-hero {");
    expect(hero).toMatch(/position:\s*absolute/);
    expect(hero).not.toMatch(/min-height\s*:/);
    expect(mediaView).not.toMatch(/-mt-20/);
    expect(mediaView).not.toMatch(/justify-end/);
    expect(mediaView).not.toMatch(/mt-3 flex gap-4/);
    expect(mediaView).toContain("fitLogoToDevicePixels={!web}");

    const movieHeader = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) [data-tv-movie-page] .tv-media-cinema > .tv-media-header {");
    expect(parseVh(movieHeader.match(/min-height\s*:\s*([^;]+);/)?.[1])).toBe(
      TV_LIVING_ROOM_MEDIA.heroSectionMinHeightVh,
    );
    expect(extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-split > [data-tv-media-no-backdrop] {"))
      .toMatch(/min-height:\s*0;/);
    const title = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-title {");
    expect(parseClampMaxRem(title.match(/font-size\s*:\s*([^;]+);/)?.[1])).toBe(
      TV_LIVING_ROOM_MEDIA.titleMaxRem,
    );
  });

  it("keeps media detail backdrops free of ambient waveform art", () => {
    expect(mediaView).not.toContain("ThemeMusicWaveform");
    expect(mediaView).not.toContain("tv-media-theme-ambient");
    expect(mediaView).not.toContain("ThemeMusicPageControl");
    expect(mediaView).not.toContain("tv-media-theme-control");
    expect(css).not.toContain(".tv-media-theme-ambient");
    expect(css).not.toContain(".tv-media-theme-control");
    expect(css).not.toContain("tv-theme-music-bar");
  });

  it("shows episode names and progress without fetching episode overviews", () => {
    expect(mediaView).toMatch(/tv-media-episode-title/);
    expect(mediaView).toMatch(/tv-media-episode-meta/);
    expect(mediaView).toMatch(/episodeStatusLabel/);
    expect(mediaView).not.toMatch(/ep\.overview/);
  });

  it("compacts short-screen subtitle search so focused results remain whole", () => {
    const subtitleSearch = readFileSync(
      path.join(webRoot, "components/subtitle-search-dialog.tsx"),
      "utf8",
    );
    expect(subtitleSearch).toContain("tv-subtitle-search-sheet");
    expect(subtitleSearch).toContain("tv-subtitle-search-result");
    expect(subtitleSearch).toContain("tv-subtitle-search-list");
    expect(subtitleSearch).not.toContain("data-tv-whole-list");
    expect(css).toMatch(/\.tv-ui \.tv-subtitle-search-sheet\s*\{[^}]*width:\s*min\(100%,\s*22rem\)/);
    expect(css).toMatch(/\.tv-ui \[data-tv-vertical\] \[data-tv-item\]\.tv-focus-card\.tv-subtitle-search-result\s*\{[^}]*margin-block:\s*0;[^}]*scale:\s*1;/);
    expect(css).toMatch(/\.tv-ui \.tv-subtitle-search-result\s*\{[^}]*padding-block:\s*0\.5rem/);
  });

  it("uses full-height Option B drawers for every TV player menu", () => {
    const watchView = readFileSync(
      path.join(webRoot, "components/tv/views/watch-view.tsx"),
      "utf8",
    );
    const watchMenu = readFileSync(
      path.join(webRoot, "components/tv/tv-watch-settings-menu.tsx"),
      "utf8",
    );
    expect(watchView).toContain("TvWatchDrawer");
    expect(watchView).toContain("TvWatchOption");
    expect(watchView).not.toContain("TvWatchPopover");
    expect(watchView).toContain("hasAlternateAudio &&");
    expect(watchMenu).not.toContain("data-tv-watch-popover");
    expect(css).toMatch(/\.tv-ui \[data-tv-watch-side-sheet\]\.tv-watch-drawer[\s\S]*?width:\s*min\(100%,\s*clamp\(22rem,\s*39\.8vw,\s*26rem\)\)/);
    expect(css).toContain(".tv-ui .tv-watch-drawer-leading");
  });

  it("keeps the series backdrop still while its episode list scrolls", () => {
    const hero = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-split > .tv-media-hero {");
    expect(hero).toMatch(/position:\s*fixed/);
    expect(hero).toMatch(/width:\s*100vw/);
    expect(hero).toMatch(/height:\s*100dvh/);
    const episodeHeader = extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-episode-header {");
    expect(episodeHeader).toMatch(/background:\s*transparent/);
    expect(episodeHeader).not.toMatch(/background:\s*hsl/);
    expect(extractCssBlock(css, ":is(.tv-ui, .catalog-ui) .tv-media-episode-list {")).toMatch(/padding-bottom:\s*0\.75rem/);
    expect(extractCssBlock(css, ":is(.tv-ui, .catalog-ui) [data-tv-vertical] [data-tv-item].tv-media-episode {")).toMatch(
      /padding:\s*0\.125rem\s+clamp\(0\.45rem,\s*1vw,\s*0\.85rem\)\s+0\.125rem\s+0\.125rem/,
    );
    expect(extractCssBlock(css, ".tv-ui .tv-media-episode-list {")).toMatch(
      /padding:\s*0\.5rem/,
    );
    expect(extractCssBlock(css, ".tv-ui .tv-media-episodes {")).toMatch(
      /padding-bottom:\s*max\(0\.75rem,\s*5vh\)/,
    );
    expect(css).toMatch(/\.tv-media-split \.tv-media-episode-list\s*\{[^}]*overflow-y:\s*auto/);
    expect(mediaView).toMatch(/data-tv-series-page=/);
    expect(mediaView).toMatch(/ref=\{episodeListRef\}[\s\S]{0,80}data-tv-scroll-viewport/);
    expect(mediaView).toContain("fitTvEpisodeList");
    expect(mediaView).toContain("revealNextTvEpisode");
    expect(mediaView).toContain("keepTvEpisodeListAligned");
  });

  it("does not let tv-4k inflate the series hero", () => {
    expect(extractCssBlock(css, "html.tv-mode.tv-4k .tv-media-hero {").trim()).toBe("");
  });

  it("uses one solid shell and one Home layout for web and TV", () => {
    expect(css).not.toContain("--web-body-grid");
    expect(css).toContain(":is(.tv-ui, .catalog-ui) .tv-home-spotlight-copy h1 {");
    expect(css).toContain(":is(.tv-ui, .catalog-ui) .tv-home-preview-shelf {");
    expect(css).not.toContain(".catalog-ui .tv-home-spotlight-copy h1 {");
  });
});
