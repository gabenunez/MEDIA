import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("MEDIA! brand asset", () => {
  it("crops the canonical wordmark without changing its artwork", async () => {
    const [siteLogo, canonicalLogo] = await Promise.all([
      readFile(new URL("../public/media-logo.svg", import.meta.url), "utf8"),
      readFile(new URL("../../../docs/brand/media-logo.svg", import.meta.url), "utf8"),
    ]);

    expect(siteLogo).toBe(canonicalLogo
      .replace(/^  <rect[^>]*\/>\r?\n/m, "")
      .replace('viewBox="0 0 860 232" width="860" height="232"', 'viewBox="58 31 744 170" width="744" height="170"'));
  });
});
