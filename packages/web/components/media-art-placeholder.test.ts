import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaArtPlaceholder } from "./media-art-placeholder";

describe("MediaArtPlaceholder", () => {
  it("renders a CSS-colored hero SVG with no image asset", () => {
    const html = renderToStaticMarkup(createElement(MediaArtPlaceholder, {
      seed: 1,
      variant: "hero",
      mediaType: "tv",
    }));
    expect(html).toContain("media-art-placeholder-hero");
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
    expect(html).toContain("art-stroke-grid");
    expect(html).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it("varies palette and pattern by seed for cards", () => {
    const first = renderToStaticMarkup(createElement(MediaArtPlaceholder, {
      seed: 1,
      variant: "landscape",
      mediaType: "movie",
    }));
    const second = renderToStaticMarkup(createElement(MediaArtPlaceholder, {
      seed: 2,
      variant: "landscape",
      mediaType: "movie",
    }));
    expect(first).not.toBe(second);
    expect(first).toContain('data-art-palette="0"');
    expect(second).toMatch(/data-art-palette="[1-5]"/);
    expect(first).toContain("media-art-placeholder-svg");
    expect(first).not.toContain("<img");
  });
});
