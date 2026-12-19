export type SubtitleKind = "text" | "bitmap";

export type SubtitleCodec =
  | "ass"
  | "ssa"
  | "srt"
  | "vtt"
  | "mov_text"
  | "hdmv_pgs_subtitle"
  | "dvd_subtitle"
  | "dvb_subtitle"
  | "xsub"
  | "vobsub"
  | string;

const BITMAP_SUBTITLE_CODECS = new Set([
  "hdmv_pgs_subtitle",
  "pgs",
  "pgssub",
  "dvd_subtitle",
  "dvdsub",
  "dvb_subtitle",
  "dvbsub",
  "xsub",
  "vobsub",
  "sup",
  "dvb_teletext",
]);

const STYLED_SUBTITLE_CODECS = new Set(["ass", "ssa"]);

export function normalizeSubtitleCodec(
  codec?: string | null,
): string | null {
  if (!codec?.trim()) return null;
  return codec
    .trim()
    .toLowerCase()
    .replace(/^[.]/, "")
    .replace(/[\s-]+/g, "_");
}

export function subtitleCodecFromPath(filePath?: string | null): string | null {
  if (!filePath?.trim()) return null;
  const name = filePath.split(/[?#]/, 1)[0] ?? filePath;
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1];
  return ext ? normalizeSubtitleCodec(ext) : null;
}

export function isBitmapSubtitleCodec(codec?: string | null): boolean {
  const normalized = normalizeSubtitleCodec(codec);
  if (!normalized) return false;
  if (normalized === "idx") return true;
  return BITMAP_SUBTITLE_CODECS.has(normalized);
}

export function isStyledSubtitleCodec(codec?: string | null): boolean {
  const normalized = normalizeSubtitleCodec(codec);
  return normalized != null && STYLED_SUBTITLE_CODECS.has(normalized);
}

export function subtitleKindForCodec(codec?: string | null): SubtitleKind {
  return isBitmapSubtitleCodec(codec) ? "bitmap" : "text";
}

export function subtitleCodecLabel(codec?: string | null): string {
  const normalized = normalizeSubtitleCodec(codec);
  switch (normalized) {
    case "ass":
    case "ssa":
      return "Styled";
    case "hdmv_pgs_subtitle":
    case "pgs":
    case "pgssub":
      return "PGS bitmap";
    case "dvd_subtitle":
    case "dvdsub":
    case "vobsub":
      return "DVD bitmap";
    case "dvb_subtitle":
    case "dvbsub":
      return "DVB bitmap";
    case "xsub":
      return "XSUB bitmap";
    case "subrip":
    case "srt":
      return "SRT";
    case "webvtt":
    case "vtt":
      return "WebVTT";
    case "mov_text":
      return "MP4 text";
    default:
      return normalized?.toUpperCase() ?? "Text";
  }
}
