import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SUBTITLE_STYLES,
  SUBTITLE_STYLES_KEY,
  playbackSubtitleAppearance,
  previewSubtitleAppearance,
  readSubtitleStyles,
  writeSubtitleStyles,
} from "./subtitle-styles";

describe("subtitle appearance", () => {
  beforeEach(() => localStorage.clear());

  it("defaults subtitles to small", () => {
    expect(DEFAULT_SUBTITLE_STYLES.size).toBe("small");
  });

  it("migrates the untouched legacy default size to small once", () => {
    localStorage.setItem(
      SUBTITLE_STYLES_KEY,
      JSON.stringify({ ...DEFAULT_SUBTITLE_STYLES, size: "large" }),
    );
    expect(readSubtitleStyles().size).toBe("small");

    writeSubtitleStyles({ ...DEFAULT_SUBTITLE_STYLES, size: "large" });
    expect(readSubtitleStyles().size).toBe("large");
  });

  it("keeps an intentional non-default subtitle appearance unchanged", () => {
    localStorage.setItem(
      SUBTITLE_STYLES_KEY,
      JSON.stringify({
        ...DEFAULT_SUBTITLE_STYLES,
        size: "large",
        color: "yellow",
      }),
    );
    expect(readSubtitleStyles()).toMatchObject({ size: "large", color: "yellow" });
  });

  it("scales preview size with the same ratios as playback", () => {
    const preview = previewSubtitleAppearance({
      ...DEFAULT_SUBTITLE_STYLES,
      size: "large",
    });
    const playback = playbackSubtitleAppearance({
      ...DEFAULT_SUBTITLE_STYLES,
      size: "large",
    });

    expect(preview.fontSize).toBe("3.1cqmin");
    expect(playback.fontSize).toBe("clamp(1.35rem, 3.1vmin, 1.95rem)");
  });

  it("uses native fractional height in native preview mode", () => {
    const preview = previewSubtitleAppearance(
      { ...DEFAULT_SUBTITLE_STYLES, size: "extra-large" },
      { nativePlayback: true },
    );

    expect(preview.fontSize).toBe("8cqh");
  });

  it("applies shared padding and colors", () => {
    const preview = previewSubtitleAppearance({
      ...DEFAULT_SUBTITLE_STYLES,
      background: "black",
      backgroundOpacity: "75",
      color: "yellow",
      opacity: "50",
    });

    expect(preview.color).toBe("rgba(255, 235, 59, 0.5)");
    expect(preview.backgroundColor).toBe("rgba(0, 0, 0, 0.75)");
    expect(preview.padding).toBe("0.2em 0.45em");
  });
});
