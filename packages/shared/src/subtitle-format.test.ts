import { describe, expect, it } from "vitest";
import {
  isBitmapSubtitleCodec,
  isStyledSubtitleCodec,
  subtitleCodecFromPath,
  subtitleCodecLabel,
  subtitleKindForCodec,
} from "./subtitle-format.js";

describe("subtitle format classification", () => {
  it("recognizes bitmap subtitle codecs", () => {
    for (const codec of [
      "hdmv_pgs_subtitle",
      "pgs",
      "dvd_subtitle",
      "dvb_subtitle",
      "xsub",
      "VobSub",
    ]) {
      expect(isBitmapSubtitleCodec(codec)).toBe(true);
      expect(subtitleKindForCodec(codec)).toBe("bitmap");
    }
  });

  it("recognizes styled text codecs and paths", () => {
    expect(isStyledSubtitleCodec("ass")).toBe(true);
    expect(isStyledSubtitleCodec("SSA")).toBe(true);
    expect(subtitleCodecFromPath("/movies/Film.en.ASS")).toBe("ass");
    expect(subtitleCodecFromPath("/movies/Film.sup")).toBe("sup");
    expect(subtitleKindForCodec("subrip")).toBe("text");
  });

  it("produces readable codec labels", () => {
    expect(subtitleCodecLabel("hdmv_pgs_subtitle")).toBe("PGS bitmap");
    expect(subtitleCodecLabel("ass")).toBe("Styled");
    expect(subtitleCodecLabel("srt")).toBe("SRT");
  });
});
