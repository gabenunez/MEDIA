import { describe, expect, it } from "vitest";
import { rankSubtitleSearchResults } from "./subtitle-match.js";

const videoPath = "/movies/The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME.mkv";

describe("rankSubtitleSearchResults", () => {
  it("keeps an exact-file-hash subtitle above a much more popular unrelated result", () => {
    const ranked = rankSubtitleSearchResults([
      {
        release: "The.Martian.2015.2160p.BluRay.HEVC-GROUP",
        fileName: "The.Martian.2015.2160p.BluRay.HEVC-GROUP.srt",
        downloadCount: 90_000,
        fps: 25,
      },
      {
        release: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME",
        fileName: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME.srt",
        downloadCount: 3,
        fileHashMatch: true,
        fps: 25,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked[0].fileHashMatch).toBe(true);
    expect(ranked[0].matchConfidence).toBe("exact");
    expect(ranked[0].matchReasons[0]).toContain("Exact file match");
  });

  it("treats an exact release filename as a strong match, not proof of sync", () => {
    const ranked = rankSubtitleSearchResults([
      {
        release: "The Martian 2015 1080p WEB-DL DDP5.1 H.264-FLAME",
        fileName: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME.srt",
        downloadCount: 12,
        fps: 23.976,
      },
      {
        release: "The.Martian.2015.EXTENDED.1080p.BluRay.x264-OTHER",
        fileName: "The.Martian.2015.EXTENDED.1080p.BluRay.x264-OTHER.srt",
        downloadCount: 500,
        fps: 25,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked[0].matchConfidence).toBe("strong");
    expect(ranked[0].matchReasons).toContain("Release filename matches your video exactly");
    expect(ranked[0].matchScore).toBeGreaterThan(ranked[1].matchScore);
  });

  it("prefers matching source, codec, group, and frame rate over popularity", () => {
    const ranked = rankSubtitleSearchResults([
      {
        release: "The.Martian.2015.1080p.BluRay.x265-OTHER",
        downloadCount: 8_000,
        fps: 25,
      },
      {
        release: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME",
        downloadCount: 20,
        fps: 23.976,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked[0].release).toContain("WEB-DL.H.264-FLAME");
    expect(ranked[0].matchConfidence).toBe("strong");
    expect(ranked[0].matchReasons.join(" ")).toContain("1080p · WEB-DL · H.264");
    expect(ranked[0].matchReasons.join(" ")).toContain("Matches 23.976 fps");
    expect(ranked[0].matchReasons.join(" ")).toContain("Same release group (FLAME)");
  });

  it("finds the release group in the subtitle filename when the display release omits it", () => {
    const [ranked] = rankSubtitleSearchResults([
      {
        release: "The Martian 2015 1080p WEB-DL H.264",
        fileName: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME.srt",
        downloadCount: 4,
        fps: 23.976,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked.matchConfidence).toBe("strong");
    expect(ranked.matchReasons).toContain("Same release group (FLAME)");
  });

  it("flags a frame-rate mismatch even when the release name matches", () => {
    const [ranked] = rankSubtitleSearchResults([
      {
        release: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME",
        fileName: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME.srt",
        downloadCount: 100,
        fps: 25,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked.matchConfidence).toBe("mismatch");
    expect(ranked.matchReasons).toContain(
      "Frame rate differs: subtitle 25 fps, video 23.976 fps",
    );
  });

  it("trusts an exact file hash over an incorrect frame-rate label from the uploader", () => {
    const [ranked] = rankSubtitleSearchResults([
      {
        release: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME",
        downloadCount: 100,
        fps: 25,
        fileHashMatch: true,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked.matchConfidence).toBe("exact");
  });

  it("keeps a known frame-rate mismatch below results that have no conflicting evidence", () => {
    const ranked = rankSubtitleSearchResults([
      {
        release: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME",
        fileName: "The.Martian.2015.1080p.WEB-DL.H.264-FLAME.srt",
        downloadCount: 100,
        fps: 25,
      },
      {
        release: "English",
        downloadCount: 5,
      },
    ], { filePath: videoPath, fps: 23.976 });

    expect(ranked[0].release).toBe("English");
    expect(ranked[0].matchConfidence).toBe("unverified");
    expect(ranked[1].matchConfidence).toBe("mismatch");
  });

  it("does not recommend a title-only result just because it is popular", () => {
    const [ranked] = rankSubtitleSearchResults([
      { release: "English", downloadCount: 1_000_000 },
    ], { filePath: "/movies/movie.mkv" });

    expect(ranked.matchConfidence).toBe("unverified");
    expect(ranked.matchReasons).toEqual([]);
  });

  it("prefers the matching cut over a more popular theatrical release", () => {
    const ranked = rankSubtitleSearchResults([
      {
        release: "The Martian 2015 Theatrical 1080p WEB-DL H.264",
        downloadCount: 5_000,
      },
      {
        release: "The Martian 2015 Extended 1080p WEB-DL H.264",
        downloadCount: 10,
      },
    ], { filePath: "/movies/The.Martian.2015.Extended.1080p.WEB-DL.H.264.mkv" });

    expect(ranked[0].release).toContain("Extended");
    expect(ranked[0].matchConfidence).toBe("strong");
    expect(ranked[0].matchScore).toBeGreaterThan(ranked[1].matchScore);
    expect(ranked[1].matchConfidence).toBe("possible");
  });
});
