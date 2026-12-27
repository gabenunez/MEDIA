import { describe, expect, it } from "vitest";
import { assessSubtitleTiming, parseSubtitleEndMs } from "./subtitle-timing.js";

const HOUR = 3_600_000;
const MINUTE = 60_000;

describe("parseSubtitleEndMs", () => {
  it("finds the latest cue end in SRT, including comma milliseconds", () => {
    const srt = [
      "1",
      "00:00:01,250 --> 00:00:03,500",
      "Hello",
      "",
      "2",
      "01:58:42,100 --> 01:58:45,750",
      "Goodbye",
      "",
    ].join("\n");
    expect(parseSubtitleEndMs(srt)).toBe(HOUR + 58 * MINUTE + 45_750);
  });

  it("handles WebVTT timestamps, cue settings, and out-of-order blocks", () => {
    const vtt = [
      "WEBVTT",
      "",
      "NOTE 00:00:01.000 --> 00:00:02.000",
      "",
      "01:59:00.000 --> 01:59:02.500 align:start position:10%",
      "Later cue",
      "",
      "00:10.000 --> 00:12.250",
      "Earlier cue",
    ].join("\n");
    expect(parseSubtitleEndMs(vtt)).toBe(HOUR + 59 * MINUTE + 2500);
  });

  it("returns null when there are no valid timed cues", () => {
    expect(parseSubtitleEndMs("WEBVTT\n\nnot a subtitle")).toBeNull();
    expect(parseSubtitleEndMs("00:00:10.000 --> 00:00:05.000\nBackwards")).toBeNull();
  });
});

describe("assessSubtitleTiming", () => {
  const twoHourVideo = 2 * HOUR;

  it("accepts a subtitle that ends a few minutes early for end credits", () => {
    const result = assessSubtitleTiming(
      "00:00:01,000 --> 01:56:30,000\nLast line before credits\n",
      twoHourVideo,
    );
    expect(result.verdict).toBe("within-range");
    expect(result.differenceMs).toBe(-3.5 * MINUTE);
  });

  it("keeps a normal end-credits gap of nearly ten minutes in range", () => {
    const result = assessSubtitleTiming(
      "00:00:01,000 --> 01:50:00,000\nLast line before credits\n",
      twoHourVideo,
    );
    expect(result.verdict).toBe("within-range");
    expect(result.differenceMs).toBe(-10 * MINUTE);
  });

  it("warns when dialogue stops far before the end of the video", () => {
    const result = assessSubtitleTiming(
      "00:00:01,000 --> 01:42:00,000\nLast line\n",
      twoHourVideo,
    );
    expect(result.verdict).toBe("ends-early");
    expect(result.differenceMs).toBe(-18 * MINUTE);
  });

  it("warns when subtitle timing runs well past the end of the video", () => {
    const result = assessSubtitleTiming(
      "00:00:01,000 --> 02:08:00,000\nLast line\n",
      twoHourVideo,
    );
    expect(result.verdict).toBe("ends-late");
    expect(result.differenceMs).toBe(8 * MINUTE);
  });

  it("returns unknown when video runtime or subtitle cues are unavailable", () => {
    expect(assessSubtitleTiming("not subtitles", twoHourVideo)).toMatchObject({
      verdict: "unknown",
      subtitleEndMs: null,
      differenceMs: null,
    });
    expect(assessSubtitleTiming("00:00:01,000 --> 00:01:00,000\nHi\n", null)).toMatchObject({
      verdict: "unknown",
      videoDurationMs: null,
      differenceMs: null,
    });
  });
});
