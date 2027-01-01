import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("MEDIA! brand asset", () => {
  it.each([
    ["../app/icon.svg", "../../web/app/icon.svg"],
    ["../public/app-icon.png", "../../web/public/icons/icon-512.png"],
  ])("uses the same artwork for %s as the app", async (sitePath, appPath) => {
    const [siteIcon, appIcon] = await Promise.all([
      readFile(new URL(sitePath, import.meta.url)),
      readFile(new URL(appPath, import.meta.url)),
    ]);

    expect(siteIcon.equals(appIcon)).toBe(true);
  });
});
