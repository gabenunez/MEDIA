import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Input } from "./input";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("mobile input zoom prevention", () => {
  it("uses 16px text on phones and keeps compact desktop sizing", () => {
    const html = renderToStaticMarkup(
      createElement(Input, { "aria-label": "Example" }),
    );
    const classes = html.match(/class="([^"]+)"/)?.[1].split(/\s+/) ?? [];
    expect(classes).toContain("text-base");
    expect(classes).toContain("sm:text-sm");
    expect(classes).not.toContain("text-sm");
  });

  it("keeps every mobile text-entry control at 16px", () => {
    const css = fs.readFileSync(path.join(webRoot, "app/globals.css"), "utf8");
    expect(css).toContain("@media (max-width: 767px), (pointer: coarse)");
    expect(css).toContain("html:not(.tv-mode)");
    expect(css).toContain('input:not(');
    expect(css).toContain('select,');
    expect(css).toContain('textarea');
    expect(css).toContain("font-size: 16px !important;");
  });
});
