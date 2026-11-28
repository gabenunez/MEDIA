import { describe, expect, it } from "vitest";
import {
  parseFfprobeFrameRate,
  resolveVideoFrameRate,
} from "./frame-rate.js";

describe("frame rate helpers", () => {
  it("parses fractional ffprobe frame rates", () => {
    expect(parseFfprobeFrameRate("30000/1001")).toBeCloseTo(29.97, 2);
    expect(parseFfprobeFrameRate("60/1")).toBe(60);
  });

  it("prefers avg_frame_rate over r_frame_rate", () => {
    expect(
      resolveVideoFrameRate({
        avg_frame_rate: "24/1",
        r_frame_rate: "60/1",
      }),
    ).toBe(24);
  });
});
