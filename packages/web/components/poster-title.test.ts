import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PosterTitle } from "./poster-title";

describe("PosterTitle", () => {
  it("uses the two-line wrap class on web while keeping one-line truncation for TV", () => {
    const web = renderToStaticMarkup(createElement(PosterTitle, {
      title: "The Quiet Signal",
      wrap: true,
    }));
    const tv = renderToStaticMarkup(createElement(PosterTitle, {
      title: "The Quiet Signal",
    }));

    expect(web).toContain("poster-title-label-wrap");
    expect(web).not.toContain("truncate");
    expect(tv).toContain("truncate");
    expect(tv).not.toContain("poster-title-label-wrap");
  });
});
