import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { EpisodeSpriteArtwork } from "./media-view";

it("renders a cached episode sprite immediately without a placeholder flash", () => {
  const html = renderToStaticMarkup(createElement(EpisodeSpriteArtwork, {
    episodeId: 4583,
    episodeNumber: 1,
    durationMs: 2_687_402,
    priority: true,
  }));

  expect(html).toContain("thumbnails/sprite?type=episode");
  expect(html).toContain("width:1000%");
  expect(html).toContain("height:1800%");
  expect(html).not.toContain("media-art-placeholder");
});
