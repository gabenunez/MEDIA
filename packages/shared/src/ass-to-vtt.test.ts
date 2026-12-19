import { describe, expect, it } from "vitest";
import { convertAssToVtt, convertSubtitleToVtt } from "./ass-to-vtt.js";
import {
  findActiveCues,
  parseStyledWebVttCues,
} from "./vtt-cues.js";

const ASS = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1
Style: Sign,Georgia,60,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,0,8,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.25,0:00:04.50,Default,,0,0,0,,{\\i1}Hello, <world>{\\i0}\\NSecond\\hline
Dialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,,{\\b1\\c&H0000FF&}Red bold{\\b0\\c&HFFFFFF&} plain
Dialogue: 0,0:00:08.00,0:00:09.00,Sign,,0,0,0,,{\\an8}Top sign
Dialogue: 0,0:00:10.00,0:00:11.00,Default,,0,0,0,,{\\pos(960,270)}Centered
Dialogue: 0,0:00:12.00,0:00:13.00,Default,,0,0,0,,{\\p1}m 0 0 l 10 0 10 10{\\p0}Visible
Dialogue: 0,0:00:14.00,0:00:15.00,Default,,0,0,0,,{\\fnGeorgia\\u1\\alpha&H80&}Soft
`;

describe("convertAssToVtt", () => {
  it("preserves timing, line breaks, escape characters, and markup", () => {
    const vtt = convertAssToVtt(ASS);
    expect(vtt).toContain("00:00:01.250 --> 00:00:04.500 align:center");
    expect(vtt).toContain("Hello, &lt;world&gt;");
    expect(vtt).toContain("<i>Hello, &lt;world&gt;</i>");
    expect(vtt).toContain("Second\u00a0line");
    expect(vtt).toContain("::cue(.ass-color-ff0000) { color: #ff0000; }");
    expect(vtt).toContain("<c.ass-color-ff0000>");
    expect(vtt).not.toContain("m 0 0 l 10 0 10 10");
    expect(vtt).toContain("Visible");
    expect(vtt).toMatch(/<u>.*Soft.*<\/u>/);
    expect(vtt).toContain("::cue(.ass-color-ffffff-7f) { color: rgba(255, 255, 255, 0.498); }");
  });

  it("maps alignment and positioned overrides to WebVTT cue settings", () => {
    const vtt = convertAssToVtt(ASS);
    expect(vtt).toContain("00:00:08.000 --> 00:00:09.000 align:center line:10%");
    expect(vtt).toContain("00:00:10.000 --> 00:00:11.000 align:center line:25.0% position:50.0%");
  });

  it("parses back into styled cues for the DOM overlay", () => {
    const cues = parseStyledWebVttCues(convertAssToVtt(ASS));
    const styled = findActiveCues(cues, 6)[0]!;
    expect(styled.text).toBe("Red bold plain");
    expect(styled.segments?.[0]).toMatchObject({
      text: "Red bold",
      color: "#ff0000",
      fontWeight: "700",
    });
    expect(cues.find((cue) => cue.text === "Top sign")?.line).toBe("10%");
  });

  it("converts raw ASS through the generic subtitle converter", () => {
    expect(convertSubtitleToVtt(ASS, "movie.en.ass")).toContain("WEBVTT");
  });
});
