import { describe, expect, it } from "vitest";
import { IS_BETA, RELEASE_CHANNEL, isBetaVersion } from "./content";

describe("release channel", () => {
  it("marks 1.x releases as stable while keeping 0.1.x history as beta", () => {
    expect(RELEASE_CHANNEL).toBe("stable");
    expect(IS_BETA).toBe(false);
    expect(isBetaVersion("0.1.409")).toBe(true);
    expect(isBetaVersion("0.1.404")).toBe(true);
    expect(isBetaVersion("1.0.0")).toBe(false);
    expect(isBetaVersion("1.1.0")).toBe(false);
    expect(isBetaVersion("1.1.1")).toBe(false);
    expect(isBetaVersion("1.1.2")).toBe(false);
  });
});
