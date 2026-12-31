import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("MEDIA! brand asset", () => {
  it("serves the canonical vector logo from docs/brand", async () => {
    const [siteLogo, canonicalLogo] = await Promise.all([
      readFile(new URL("../public/media-logo.svg", import.meta.url), "utf8"),
      readFile(new URL("../../../docs/brand/media-logo.svg", import.meta.url), "utf8"),
    ]);

    expect(siteLogo).toBe(canonicalLogo);
  });
});
