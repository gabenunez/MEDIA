import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TvWatchIcon } from "./tv-watch-icon";

describe("TvWatchIcon seek arrows", () => {
  it("labels back and forward time jumps with their seconds", () => {
    const back = renderToStaticMarkup(createElement(TvWatchIcon, {
      icon: "back",
      seconds: 10,
      className: "h-5 w-5",
    }));
    const forward = renderToStaticMarkup(createElement(TvWatchIcon, {
      icon: "forward",
      seconds: 30,
      className: "h-5 w-5",
    }));

    expect(back).toContain(">10</text>");
    expect(back).toContain("h-5 w-5");
    expect(forward).toContain(">30</text>");
    expect(forward).toContain("scale(-1 1)");
  });
});
