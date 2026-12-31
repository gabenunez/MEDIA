import { describe, expect, it } from "vitest";
import type { MediaAudioTrack } from "@media-app/shared";
import {
  audioTrackCode,
  audioTrackRole,
  findPreferredLanguageAudioTrack,
  formatAudioTrackDetail,
  formatAudioTrackLanguage,
  formatAudioTrackShortLabel,
} from "./audio-tracks";

function track(overrides: Partial<MediaAudioTrack> = {}): MediaAudioTrack {
  return {
    index: 0,
    streamIndex: 2,
    language: "eng",
    title: "English 5.1",
    codec: "eac3",
    channels: 6,
    channelLayout: "5.1(side)",
    isDefault: true,
    isOriginal: true,
    ...overrides,
  };
}

describe("audio track labels", () => {
  it("formats language, codec, channels, and original status", () => {
    const main = track();
    expect(formatAudioTrackLanguage(main)).toBe("English");
    expect(audioTrackCode(main)).toBe("EN");
    expect(formatAudioTrackDetail(main)).toBe("Dolby Digital Plus 5.1");
    expect(audioTrackRole(main)).toBe("Original");
    expect(formatAudioTrackShortLabel(main)).toBe("English · 5.1");
  });

  it("identifies commentary and descriptive mixes", () => {
    const commentary = track({
      index: 1,
      language: "spa",
      title: "Director's Commentary",
      codec: "aac",
      channels: 2,
      channelLayout: "stereo",
      isDefault: false,
      isOriginal: false,
    });
    expect(audioTrackCode(commentary)).toBe("ES");
    expect(formatAudioTrackDetail(commentary)).toBe("AAC Stereo");
    expect(audioTrackRole(commentary)).toBe("Commentary");
    expect(audioTrackRole(track({ title: "English Audio Description", isOriginal: false })))
      .toBe("Audio description");
  });

  it("finds the profile language while skipping commentary and descriptive tracks", () => {
    const tracks = [
      track({ index: 0, language: "por", title: "Portuguese", isDefault: true, isOriginal: false }),
      track({ index: 1, language: "eng", title: "Director's Commentary", isDefault: false, isOriginal: false }),
      track({ index: 2, language: "eng", title: "English Audio Description", isDefault: false, isOriginal: false }),
      track({ index: 3, language: "eng", title: "English", channels: 2, isDefault: false, isOriginal: false }),
    ];
    expect(findPreferredLanguageAudioTrack(tracks, "English")?.index).toBe(3);
    expect(findPreferredLanguageAudioTrack(tracks, "xx")).toBeNull();
  });

  it("falls back cleanly when tags are sparse", () => {
    const untagged = track({
      language: null,
      title: null,
      codec: null,
      channels: null,
      channelLayout: null,
      isOriginal: false,
    });
    expect(formatAudioTrackLanguage(untagged)).toBe("Audio 1");
    expect(audioTrackCode(untagged)).toBe("A1");
    expect(formatAudioTrackDetail(untagged)).toBe("Audio");
  });
});
