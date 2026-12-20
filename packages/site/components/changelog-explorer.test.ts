import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChangelogExplorer } from "./changelog-explorer";

describe("ChangelogExplorer", () => {
  it("renders inline markdown in release notes", () => {
    const markup = renderToStaticMarkup(createElement(ChangelogExplorer, {
      releases: [{
        version: "1.0.0",
        date: "2026-12-20",
        sections: [{
          title: "Highlights",
          items: [
            "**Bold label:** supports `inline code` and [a link](https://example.com).",
            "Plain release note.",
          ],
        }],
      }],
    }));

    expect(markup).toContain("<strong>Bold label:</strong>");
    expect(markup).toContain("<code>inline code</code>");
    expect(markup).toContain('<a href="https://example.com">a link</a>');
    expect(markup).not.toContain("**Bold label:**");
    expect(markup).not.toContain("`inline code`");
  });
});
