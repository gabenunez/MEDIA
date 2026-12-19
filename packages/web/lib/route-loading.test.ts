import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { rememberMediaType } from "./media-type-hints";

const route = vi.hoisted(() => ({ pathname: "/media/811/" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => false }));
vi.mock("@/lib/tv-boot-ready", () => ({ markTvBootContentReady: vi.fn() }));

import { MediaLoadingSkeleton } from "./route-loading";

describe("media detail loading skeletons", () => {
  beforeEach(() => {
    route.pathname = "/media/811/";
  });

  it("uses the cinematic movie hero without an episode column", () => {
    route.pathname = "/media/811/";
    rememberMediaType(811, "movie");

    const html = renderToStaticMarkup(createElement(MediaLoadingSkeleton));

    expect(html).toContain("tv-media-cinema");
    expect(html).toContain("data-tv-movie-page");
    expect(html).not.toContain("data-tv-series-page");
    expect(html).not.toContain("tv-media-episode-list");
  });

  it("uses the split series layout with episode rows for TV titles", () => {
    route.pathname = "/media/812/";
    rememberMediaType(812, "tv");

    const html = renderToStaticMarkup(createElement(MediaLoadingSkeleton));

    expect(html).toContain("tv-media-split");
    expect(html).toContain("data-tv-series-page");
    expect(html).toContain("tv-media-episode-list");
    expect(html).not.toContain("data-tv-movie-page");
  });
});
