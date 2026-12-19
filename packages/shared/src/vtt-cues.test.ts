import { describe, expect, it } from "vitest";
import { findActiveCueTexts, parseStyledWebVttCues, parseWebVttCues } from "./vtt-cues.js";

const SAMPLE = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
First line.

2
00:00:05.500 --> 00:00:08.000
Second <i>line</i>.
`;

describe("parseWebVttCues", () => {
  it("parses dialogue cues", () => {
    const cues = parseWebVttCues(SAMPLE);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      start: 1,
      end: 4,
      text: "First line.",
    });
    expect(cues[1]?.text).toBe("Second line.");
  });

  it("finds active cue text for a playback time", () => {
    const cues = parseWebVttCues(SAMPLE);
    expect(findActiveCueTexts(cues, 0.5)).toEqual([]);
    expect(findActiveCueTexts(cues, 2)).toEqual(["First line."]);
    expect(findActiveCueTexts(cues, 6)).toEqual(["Second line."]);
    expect(findActiveCueTexts(cues, 9)).toEqual([]);
  });

  it("keeps hour-long tracks aligned after the first hour", () => {
    const cues = parseWebVttCues(`WEBVTT

1
01:00:00.000 --> 01:00:04.000
Later cue.

2
00:00:01,000 --> 00:00:03,000
Comma cue.
`);
    expect(findActiveCueTexts(cues, 2)).toEqual(["Comma cue."]);
    expect(findActiveCueTexts(cues, 3602)).toEqual(["Later cue."]);
  });
});

describe("parseStyledWebVttCues", () => {
  it("preserves classes, inline emphasis, and cue placement", () => {
    const cues = parseStyledWebVttCues(`WEBVTT

STYLE
::cue(.lead) { color: #ffcc00; font-weight: 700; }

00:00:01.000 --> 00:00:04.000 align:left line:20% position:15%
<c.lead>Hello <i>there</i></c>`);
    expect(cues[0]).toMatchObject({
      text: "Hello there",
      align: "left",
      line: "20%",
      position: "15%",
    });
    expect(cues[0]?.segments?.[0]).toMatchObject({
      text: "Hello ",
      color: "#ffcc00",
      fontWeight: "700",
    });
    expect(cues[0]?.segments?.[1]).toMatchObject({
      text: "there",
      color: "#ffcc00",
      fontWeight: "700",
      fontStyle: "italic",
    });
  });
});
