import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DirectDownloadButton } from "./direct-download-button";

describe("DirectDownloadButton", () => {
  it("links to the original video as a browser download", () => {
    const markup = renderToStaticMarkup(createElement(DirectDownloadButton, {
      fileId: 42,
      type: "episode",
      label: "Download",
      "aria-label": "Download movie",
      className: "media-download-button",
    }));

    expect(markup).toContain('href="/api/stream/42?type=episode&amp;download=1"');
    expect(markup).toContain("download=\"\"");
    expect(markup).toContain('aria-label="Download movie"');
    expect(markup).toContain("media-download-button");
    expect(markup).toContain("Download</span>");
  });

  it("renders a compact accessible episode download action", () => {
    const markup = renderToStaticMarkup(createElement(DirectDownloadButton, {
      fileId: 77,
      type: "episode",
      iconOnly: true,
      label: "Download episode 3",
      className: "tv-episode-action tv-episode-download",
    }));

    expect(markup).toContain('href="/api/stream/77?type=episode&amp;download=1"');
    expect(markup).toContain('aria-label="Download episode 3"');
    expect(markup).toContain('title="Download episode 3"');
    expect(markup).toContain("tv-episode-download");
    expect(markup).not.toContain("<span>Download episode 3</span>");
  });
});
