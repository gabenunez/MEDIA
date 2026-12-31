import { normalizeLanguageCode, type MediaAudioTrack } from "@media-app/shared";
import { languageCodeFor, languageNameFor } from "@/lib/language-codes";

export function formatAudioTrackLanguage(track: MediaAudioTrack): string {
  return languageNameFor(track.language) ?? track.title?.trim() ?? `Audio ${track.index + 1}`;
}

export function audioTrackCode(track: MediaAudioTrack): string {
  const mapped = languageCodeFor(track.language);
  if (mapped) return mapped;
  const titleCode = track.title?.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase();
  return titleCode || `A${track.index + 1}`;
}

function channelLabel(track: MediaAudioTrack): string | null {
  const layout = track.channelLayout?.trim().toLowerCase();
  if (layout && layout !== "unknown") {
    if (layout.includes("stereo")) return "Stereo";
    if (layout.includes("mono")) return "Mono";
    const surround = layout.match(/\b([1-9])\.([0-9])\b/);
    if (surround) return `${surround[1]}.${surround[2]}`;
  }
  switch (track.channels) {
    case 1: return "Mono";
    case 2: return "Stereo";
    case 3: return "2.1";
    case 4: return "4.0";
    case 5: return "5.0";
    case 6: return "5.1";
    case 7: return "6.1";
    case 8: return "7.1";
    default:
      return track.channels && track.channels > 0 ? `${track.channels} channels` : null;
  }
}

function codecLabel(codec?: string | null): string | null {
  const normalized = codec?.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.startsWith("pcm_")) return "PCM";
  switch (normalized) {
    case "aac": return "AAC";
    case "ac3": return "Dolby Digital";
    case "eac3": return "Dolby Digital Plus";
    case "truehd": return "Dolby TrueHD";
    case "dts":
    case "dca": return "DTS";
    case "flac": return "FLAC";
    case "opus": return "Opus";
    case "vorbis": return "Vorbis";
    case "mp3": return "MP3";
    case "alac": return "ALAC";
    default: return normalized.toUpperCase();
  }
}

export function formatAudioTrackDetail(track: MediaAudioTrack): string {
  const codec = codecLabel(track.codec);
  const channels = channelLabel(track);
  return [codec, channels].filter(Boolean).join(" ") || "Audio";
}

export function audioTrackRole(track: MediaAudioTrack): string | null {
  const title = track.title?.trim() ?? "";
  if (/(commentary|comentario|commentaire|kommentar)/i.test(title)) return "Commentary";
  if (/(audio description|descriptive|described|visually impaired)/i.test(title)) {
    return "Audio description";
  }
  if (track.isOriginal || /\boriginal\b/i.test(title)) return "Original";
  return null;
}

/** Best non-commentary track matching the profile language, if one exists. */
export function findPreferredLanguageAudioTrack(
  tracks: readonly MediaAudioTrack[] | null | undefined,
  defaultLanguage?: string | null,
): MediaAudioTrack | null {
  const wanted = normalizeLanguageCode(defaultLanguage);
  if (!wanted) return null;
  const matches = (tracks ?? []).filter((track) => {
    const role = audioTrackRole(track);
    return (!role || role === "Original") &&
      normalizeLanguageCode(track.language) === wanted;
  });
  if (matches.length === 0) return null;
  return [...matches].sort((left, right) => {
    const defaultDifference = Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault));
    if (defaultDifference !== 0) return defaultDifference;
    const originalDifference = Number(Boolean(right.isOriginal)) - Number(Boolean(left.isOriginal));
    if (originalDifference !== 0) return originalDifference;
    const channelDifference = (right.channels ?? 0) - (left.channels ?? 0);
    if (channelDifference !== 0) return channelDifference;
    return left.index - right.index;
  })[0] ?? null;
}

export function formatAudioTrackShortLabel(track: MediaAudioTrack): string {
  const language = formatAudioTrackLanguage(track);
  const channels = channelLabel(track);
  return channels ? `${language} · ${channels}` : language;
}
