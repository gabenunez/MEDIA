import { describe, expect, it } from "vitest";
import type { WebVttCue } from "@media-app/shared";
import { sameActiveCueSet } from "./web-subtitle-cue-overlay";

const first: WebVttCue = { start: 1, end: 3, text: "First line" };
const second: WebVttCue = { start: 3, end: 5, text: "Second line" };

describe("sameActiveCueSet", () => {
  it("keeps the same React state when the active cue references do not change", () => {
    expect(sameActiveCueSet([first], [first])).toBe(true);
    expect(sameActiveCueSet([], [])).toBe(true);
    expect(sameActiveCueSet([first, second], [first, second])).toBe(true);
  });

  it("updates when a cue starts, ends, or changes identity", () => {
    expect(sameActiveCueSet([first], [])).toBe(false);
    expect(sameActiveCueSet([], [first])).toBe(false);
    expect(sameActiveCueSet([first], [{ ...first }])).toBe(false);
    expect(sameActiveCueSet([first], [second])).toBe(false);
  });
});
