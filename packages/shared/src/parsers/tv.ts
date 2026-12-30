import type { ParsedEpisode } from "../types.js";
import { isVideoFile } from "./movie.js";

const EPISODE_PATTERNS = [
  // Consume the whole multi-episode marker so paired files are still TV
  // episodes and the trailing E05 is not left in the episode title.
  /(?<![A-Za-z0-9])[Ss](\d{1,2})[Ee](\d{1,3})(?:(?:[._-]?[Ee]\d{1,3})|(?:[-_]\d{1,3}))*(?![A-Za-z0-9])/,
  /(?<![A-Za-z0-9])(\d{1,2})[xX](\d{1,3})(?:(?:[._-]?[xX]\d{1,3})|(?:[-_]\d{1,3}))*(?![A-Za-z0-9])/,
  /\b[Ss]eason\s*(\d{1,2}).*?[Ee]pisode\s*(\d{1,3})\b/i,
  /\b[Ee]p(?:isode)?\.?\s*(\d{1,3})\b/,
];

const SEASON_FOLDER_PATTERN = /[Ss]eason[\s._-]*(\d{1,2})/i;
const RELEASE_TAG_PATTERN = /\b(?:2160p|1080p|720p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|webrip|web-dl|webdl|hdtv|dvdrip|x264|x265|h264|h265|hevc|avc|aac(?:\d+(?:\.\d+)?)?|ac3|eac3|dts(?:-hd)?|truehd|atmos|ddp?\d*(?:\.\d+)?|remux|amzn|dsnp|hmax|atvp|pcok|pmtp)\b/i;

function cleanShowName(name: string): string {
  return name
    .replace(/[\[\(][^\]\)]+[\]\)]/g, " ")
    .replace(/[._\-+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function episodeTitleAfterMarker(base: string, markerEnd: number): string | undefined {
  const remainder = base.slice(markerEnd).replace(/^[\s._-]+/, "");
  if (!remainder) return undefined;
  const releaseAt = remainder.search(RELEASE_TAG_PATTERN);
  const titlePart = releaseAt >= 0 ? remainder.slice(0, releaseAt) : remainder;
  const title = cleanShowName(titlePart).replace(/^[-:]+|[-:]+$/g, "").trim();
  return title || undefined;
}

function parseShowIdentity(name: string): Pick<ParsedEpisode, "showName" | "showYear"> {
  const year = name.match(/(?:\(((?:19|20)\d{2})\)|\[((?:19|20)\d{2})\]|[\s._-]+((?:19|20)\d{2}))\s*$/);
  if (year?.index !== undefined) {
    const showName = cleanShowName(name.slice(0, year.index));
    if (showName) return { showName, showYear: Number(year[1] ?? year[2] ?? year[3]) };
  }
  return { showName: cleanShowName(name) };
}

export function parseEpisodeFromPath(
  filePath: string,
  libraryRoot: string,
): ParsedEpisode | null {
  const relative = filePath.startsWith(libraryRoot)
    ? filePath.slice(libraryRoot.length).replace(/^[/\\]+/, "")
    : filePath;

  const parts = relative.split(/[/\\]/);
  if (parts.length === 0) return null;

  const filename = parts[parts.length - 1];
  if (!isVideoFile(filename)) return null;

  let season: number | undefined;
  let episode: number | undefined;
  let episodeTitle: string | undefined;
  let showPart = "";

  for (const part of parts) {
    const seasonMatch = part.match(SEASON_FOLDER_PATTERN);
    if (seasonMatch) {
      season = parseInt(seasonMatch[1], 10);
      break;
    }
  }

  for (const pattern of EPISODE_PATTERNS) {
    const match = filename.match(pattern);
    if (match && match.index !== undefined) {
      showPart = filename.slice(0, match.index).replace(/[\s._-]+$/, "");
      episodeTitle = episodeTitleAfterMarker(
        filename.replace(/\.[^.]+$/, ""),
        match.index + match[0].length,
      );
      if (match.length >= 3 && match[1] && match[2]) {
        season = season ?? parseInt(match[1], 10);
        episode = parseInt(match[2], 10);
      } else if (match.length >= 2 && match[1]) {
        episode = parseInt(match[1], 10);
      }
      break;
    }
  }

  if (episode === undefined) return null;

  const fromFilename = parseShowIdentity(showPart);
  const show = parts.length >= 2 ? parseShowIdentity(parts[0]) : fromFilename;
  if (show.showYear == null && fromFilename.showYear != null &&
      show.showName.toLowerCase() === fromFilename.showName.toLowerCase()) {
    show.showYear = fromFilename.showYear;
  }

  if (!show.showName) return null;

  return {
    ...show,
    season: season ?? 1,
    episode,
    ...(episodeTitle ? { episodeTitle } : {}),
    rawFilename: filename,
    filePath,
  };
}

/** Parse season/episode from a torrent-style filename (no library folders). */
export function parseEpisodeFilename(
  filename: string,
): { showName: string; season: number; episode: number; episodeTitle?: string } | null {
  const base = filename.replace(/\.[^.]+$/, "");
  for (const pattern of EPISODE_PATTERNS) {
    const match = base.match(pattern);
    if (!match || match.index === undefined) continue;

    let season: number | undefined;
    let episode: number | undefined;
    if (match.length >= 3 && match[1] && match[2]) {
      season = parseInt(match[1], 10);
      episode = parseInt(match[2], 10);
    } else if (match.length >= 2 && match[1]) {
      episode = parseInt(match[1], 10);
      season = 1;
    }
    if (episode === undefined || Number.isNaN(episode)) continue;

    const showName = cleanShowName(base.slice(0, match.index));
    if (!showName) continue;
    const episodeTitle = episodeTitleAfterMarker(
      base,
      match.index + match[0].length,
    );

    return {
      showName,
      season: season && !Number.isNaN(season) ? season : 1,
      episode,
      ...(episodeTitle ? { episodeTitle } : {}),
    };
  }
  return null;
}

export function extractShowFolder(filePath: string, libraryRoot: string): string {
  const relative = filePath.startsWith(libraryRoot)
    ? filePath.slice(libraryRoot.length).replace(/^[/\\]+/, "")
    : filePath;
  const parts = relative.split(/[/\\]/);
  return parts.length >= 2 ? cleanShowName(parts[0]) : cleanShowName(parts[0] ?? "");
}

/** Absolute path to the TV show root directory (first folder under the library). */
export function resolveShowDirectory(
  filePath: string,
  libraryRoot: string,
): string | null {
  const relative = filePath.startsWith(libraryRoot)
    ? filePath.slice(libraryRoot.length).replace(/^[/\\]+/, "")
    : filePath;
  const parts = relative.split(/[/\\]/).filter(Boolean);
  if (parts.length < 2) return null;
  const root = libraryRoot.replace(/[/\\]+$/, "");
  const sep = root.includes("\\") ? "\\" : "/";
  return `${root}${sep}${parts[0]}`;
}
