import path from "node:path";

export type SubtitleMatchConfidence =
  | "exact"
  | "strong"
  | "possible"
  | "unverified"
  | "mismatch";

export interface MatchableSubtitleResult {
  release: string;
  fileName?: string;
  downloadCount: number;
  fps?: number;
  fileHashMatch?: boolean;
}

export interface SubtitleMatchContext {
  filePath: string;
  fps?: number | null;
}

export type RankedSubtitleResult<T extends MatchableSubtitleResult> = T & {
  matchScore: number;
  matchConfidence: SubtitleMatchConfidence;
  matchReasons: string[];
};

type Category = "group" | "source" | "resolution" | "codec" | "edition" | "hdr" | "audio" | "year";

interface ReleaseProfile {
  categories: Map<Category, Set<string>>;
  group: string | null;
}

const WEIGHTS: Record<Category, number> = {
  group: 6,
  source: 4,
  resolution: 2,
  codec: 2,
  edition: 3,
  hdr: 1,
  audio: 1,
  year: 2,
};
const TAG_SCALE = 18;
const STRONG_MATCH_SCORE = 140;
const POSSIBLE_MATCH_SCORE = 35;
const TECHNICAL_CATEGORIES: Category[] = [
  "resolution",
  "source",
  "codec",
  "edition",
  "hdr",
  "audio",
];

const PATTERNS: Array<[Category, RegExp, string | ((match: RegExpMatchArray) => string)]> = [
  ["resolution", /\b(2160p|4k|uhd)\b/i, "2160p"],
  ["resolution", /\b1080p\b/i, "1080p"],
  ["resolution", /\b720p\b/i, "720p"],
  ["resolution", /\b480p\b/i, "480p"],
  ["source", /\bweb[\s._-]?dl\b/i, "WEB-DL"],
  ["source", /\bwebrip\b/i, "WEBRip"],
  ["source", /\b(?:bluray|blu-ray|brrip|bdrip)\b/i, "BluRay"],
  ["source", /\bremux\b/i, "REMUX"],
  ["source", /\bhdtv\b/i, "HDTV"],
  ["source", /\bdvdrip\b/i, "DVDRip"],
  ["codec", /\b(?:x265|h[\s._-]?265|hevc)\b/i, "HEVC"],
  ["codec", /\b(?:x264|h[\s._-]?264|avc)\b/i, "H.264"],
  ["codec", /\bav1\b/i, "AV1"],
  ["codec", /\bxvid\b/i, "XviD"],
  ["edition", /\bextended\b/i, "Extended"],
  ["edition", /\bunrated\b/i, "Unrated"],
  ["edition", /\bdirector(?:'s|s)?[\s._-]?cut\b/i, "Director's Cut"],
  ["edition", /\btheatrical\b/i, "Theatrical"],
  ["edition", /\bremastered\b/i, "Remastered"],
  ["edition", /\b(?:proper|repack)\b/i, (match) => match[0][0]!.toUpperCase() + match[0].slice(1).toLowerCase()],
  ["edition", /\bimax\b/i, "IMAX"],
  ["hdr", /\b(?:dolby[\s._-]?vision|dovi|dv)\b/i, "Dolby Vision"],
  ["hdr", /\bhdr10\+?\b/i, (match) => match[0].toUpperCase()],
  ["hdr", /\bhdr\b/i, "HDR"],
  ["audio", /\b(?:aac|ddp|eac3)\b/i, "AAC/DD+"],
  ["audio", /\b(?:ac3|ac[\s._-]?3)\b/i, "AC3"],
  ["audio", /\b(?:dts|truehd|atmos)\b/i, "DTS/TrueHD"],
  ["audio", /\b(?:flac|opus|mp3)\b/i, "other audio"],
];

function stripSubtitleExtension(value: string): string {
  return value.replace(/\.(?:srt|vtt|ass|ssa|sub)$/i, "");
}

function stripMediaExtension(value: string): string {
  return value.replace(/\.(?:mkv|mp4|m4v|avi|mov|ts|m2ts|webm)$/i, "");
}

function mediaBaseName(filePath: string): string {
  return stripMediaExtension(path.basename(filePath.replaceAll("\\", "/")));
}

function compact(value: string): string {
  return stripMediaExtension(stripSubtitleExtension(value))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function extractGroup(value: string): string | null {
  const base = stripMediaExtension(stripSubtitleExtension(value.trim()));
  const match = base.match(/-([a-z0-9]{2,24})$/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function profileRelease(value: string): ReleaseProfile {
  const categories = new Map<Category, Set<string>>();
  for (const [category, pattern, label] of PATTERNS) {
    for (const match of value.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))) {
      const normalized = typeof label === "function" ? label(match) : label;
      const bucket = categories.get(category) ?? new Set<string>();
      bucket.add(normalized);
      categories.set(category, bucket);
    }
  }
  const years = new Set<string>();
  for (const match of value.matchAll(/\b(?:19|20)\d{2}\b/g)) years.add(match[0]);
  if (years.size) categories.set("year", years);
  return { categories, group: extractGroup(value) };
}

function formatFps(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function sharedValues(a?: Set<string>, b?: Set<string>): string[] {
  if (!a || !b) return [];
  return [...a].filter((value) => b.has(value));
}

function disjoint(a?: Set<string>, b?: Set<string>): boolean {
  return Boolean(a?.size && b?.size && sharedValues(a, b).length === 0);
}

/**
 * Rank provider results by evidence that the subtitle belongs to this exact
 * video file. Providers do not expose subtitle timing before download, so the
 * ranking uses what is available: OpenSubtitles' file hash, release names,
 * technical release tags, and the video/subtitle frame rates. Popularity is
 * only a tiny tie-breaker; a popular release of a different cut, source, or
 * frame rate must not outrank a matching one.
 */
export function rankSubtitleSearchResults<T extends MatchableSubtitleResult>(
  results: T[],
  context: SubtitleMatchContext,
): Array<RankedSubtitleResult<T>> {
  const actualName = mediaBaseName(context.filePath);
  const actualCompact = compact(actualName);
  const actualProfile = profileRelease(actualName);

  return results
    .map((result) => {
      const candidateName = result.fileName || result.release;
      const candidateCompact = compact(candidateName);
      const releaseCompact = compact(result.release);
      const candidateProfile = profileRelease(`${candidateName} ${result.release}`);
      // The group sits at the end of a release name. Do not let a second copy
      // of the title appended above hide it during extraction.
      candidateProfile.group = extractGroup(candidateName) ?? extractGroup(result.release);

      const reasons: string[] = [];
      const technicalMatches: string[] = [];
      let score = Math.log10(Math.max(0, result.downloadCount) + 1);
      let releaseMatch = false;
      let fpsMismatch = false;
      let fpsMatchReason: string | null = null;
      let groupMatchReason: string | null = null;

      if (result.fileHashMatch) {
        score += 1000;
        reasons.push("Exact file match: the subtitle is for this video file");
      }

      if (candidateCompact && candidateCompact === actualCompact) {
        score += 600;
        releaseMatch = true;
        reasons.push("Release filename matches your video exactly");
      } else if (releaseCompact === actualCompact && releaseCompact.length >= 12) {
        score += 520;
        releaseMatch = true;
        reasons.push("Release name matches your video exactly");
      } else if (
        candidateCompact.length >= 16 &&
        (actualCompact.includes(candidateCompact) || candidateCompact.includes(actualCompact))
      ) {
        score += 280;
        releaseMatch = true;
        reasons.push("Release filename closely matches your video");
      } else if (
        releaseCompact.length >= 16 &&
        (actualCompact.includes(releaseCompact) || releaseCompact.includes(actualCompact))
      ) {
        score += 240;
        releaseMatch = true;
        reasons.push("Release name closely matches your video");
      }

      for (const category of TECHNICAL_CATEGORIES) {
        const shared = sharedValues(actualProfile.categories.get(category), candidateProfile.categories.get(category));
        if (shared.length) {
          score += WEIGHTS[category] * shared.length * TAG_SCALE;
          technicalMatches.push(...shared);
        } else if (disjoint(actualProfile.categories.get(category), candidateProfile.categories.get(category))) {
          score -= WEIGHTS[category] * 12;
        }
      }
      if (technicalMatches.length) {
        reasons.push(`Matches ${technicalMatches.slice(0, 4).join(" · ")}`);
      }

      if (actualProfile.group && candidateProfile.group) {
        if (actualProfile.group === candidateProfile.group) {
          score += WEIGHTS.group * TAG_SCALE;
          groupMatchReason = `Same release group (${candidateProfile.group.toUpperCase()})`;
        } else {
          score -= 80;
        }
      } else if (actualProfile.group && candidateCompact.includes(actualProfile.group)) {
        score += 75;
        groupMatchReason = `Mentions release group ${actualProfile.group.toUpperCase()}`;
      }

      if (disjoint(actualProfile.categories.get("year"), candidateProfile.categories.get("year"))) {
        score -= 45;
      }

      if (context.fps && result.fps) {
        const difference = Math.abs(context.fps - result.fps);
        if (difference <= 0.15) {
          score += 120;
          fpsMatchReason = `Matches ${formatFps(result.fps)} fps`;
        } else {
          score -= 180;
          fpsMismatch = true;
          fpsMatchReason = `Frame rate differs: subtitle ${formatFps(result.fps)} fps, video ${formatFps(context.fps)} fps`;
        }
      }

      if (fpsMatchReason) reasons.push(fpsMatchReason);
      if (groupMatchReason) reasons.push(groupMatchReason);

      const confidence: SubtitleMatchConfidence = result.fileHashMatch
        ? "exact"
        : fpsMismatch
          ? "mismatch"
          : releaseMatch || score >= STRONG_MATCH_SCORE
            ? "strong"
            : score >= POSSIBLE_MATCH_SCORE
              ? "possible"
              : "unverified";

      return {
        ...result,
        matchScore: Math.round(score * 100) / 100,
        matchConfidence: confidence,
        matchReasons: [...new Set(reasons)].slice(0, 4),
      };
    })
    .sort((a, b) => {
      const aMismatch = a.matchConfidence === "mismatch" ? 1 : 0;
      const bMismatch = b.matchConfidence === "mismatch" ? 1 : 0;
      if (aMismatch !== bMismatch) return aMismatch - bMismatch;
      return b.matchScore - a.matchScore;
    });
}
