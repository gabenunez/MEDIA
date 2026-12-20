import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DirectDownloadButton } from "./direct-download-button";

describe("DirectDownloadButton", () => {
  it("links to the original video as a browser download", () => {
    const markup = renderToStaticMarkup(createElement(DirectDownloadButton, {
      fileId: 42,
      type: "episode",
      size: "sm",
      className: "watch-control-btn",
    }));

    expect(markup).toContain('href="/api/stream/42?type=episode&amp;download=1"');
    expect(markup).toContain("download");
    expect(markup).toContain('aria-label="Download original video"');
    expect(markup).toContain("watch-control-btn");
  });
});
