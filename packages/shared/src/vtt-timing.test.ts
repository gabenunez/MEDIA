import { describe, expect, it } from "vitest";
import {
  formatVttTimestamp,
  parseVttTimestamp,
  shiftVttByOffset,
  shiftVttTimestamps,
} from "./vtt-timing.js";

describe("vtt-timing", () => {
  it("parses and formats short timestamps", () => {
    expect(parseVttTimestamp("01:23.456")).toBeCloseTo(83.456, 3);
    expect(formatVttTimestamp(83.456)).toBe("1:23.456");
  });

  it("parses SRT-style comma milliseconds", () => {
    expect(parseVttTimestamp("00:00:01,000")).toBe(1);
    expect(parseVttTimestamp("1:02:03,500")).toBeCloseTo(3723.5, 3);
  });

  it("parses and formats hour timestamps", () => {
    expect(parseVttTimestamp("1:02:03.500")).toBeCloseTo(3723.5, 3);
    expect(formatVttTimestamp(3723.5)).toBe("1:02:03.500");
  });

  it("shifts cues to align with an HLS resume offset", () => {
    const source = `WEBVTT

1
00:10:00.000 --> 00:10:02.000
Hello

2
00:10:05.000 --> 00:10:07.000
World`;

    const shifted = shiftVttByOffset(source, 600);
    expect(shifted).toContain("0:00.000 --> 0:02.000");
    expect(shifted).toContain("0:05.000 --> 0:07.000");
    expect(shifted).not.toContain("00:10:00.000");
  });

  it("moves cues later or earlier by a tenth of a second", () => {
    const source = `WEBVTT

1
00:00:01.000 --> 00:00:02.000
Hello`;

    expect(shiftVttTimestamps(source, 0.1)).toContain("0:01.100 --> 0:02.100");
    expect(shiftVttTimestamps(source, -0.1)).toContain("0:00.900 --> 0:01.900");
  });

  it("keeps STYLE blocks while shifting styled cues", () => {
    const source = `WEBVTT

STYLE
::cue(.lead) { color: #ffcc00; }

1
00:10:00.000 --> 00:10:02.000
<c.lead>Hello</c>`;
    const shifted = shiftVttByOffset(source, 600);
    expect(shifted).toContain("::cue(.lead) { color: #ffcc00; }");
    expect(shifted).toContain("<c.lead>Hello</c>");
    expect(shifted).toContain("0:00.000 --> 0:02.000");
  });

  it("drops cues that end before the offset", () => {
    const source = `WEBVTT

1
00:05:00.000 --> 00:05:02.000
Too early

2
00:10:00.000 --> 00:10:02.000
On time`;

    const shifted = shiftVttByOffset(source, 600);
    expect(shifted).not.toContain("Too early");
    expect(shifted).toContain("On time");
  });

  it("preserves fractional offsets without flooring to whole seconds", () => {
    const source = `WEBVTT

1
1:02:03.750 --> 1:02:05.000
Fractional
`;
    const shifted = shiftVttByOffset(source, 3723.5);
    expect(shifted).toContain("0:00.250 --> 0:01.500");
    expect(shifted).toContain("Fractional");
  });
});
