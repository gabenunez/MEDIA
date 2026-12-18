import type { MediaAudioTrack } from "@media-app/shared";

const LANGUAGE_NAMES: Record<string, string> = {
  ara: "Arabic", ar: "Arabic",
  ben: "Bengali", bn: "Bengali",
  ces: "Czech", cze: "Czech", cs: "Czech",
  dan: "Danish", da: "Danish",
  deu: "German", ger: "German", de: "German",
  ell: "Greek", gre: "Greek", el: "Greek",
  eng: "English", en: "English",
  spa: "Spanish", es: "Spanish",
  fin: "Finnish", fi: "Finnish",
  fra: "French", fre: "French", fr: "French",
  heb: "Hebrew", he: "Hebrew",
  hin: "Hindi", hi: "Hindi",
  hun: "Hungarian", hu: "Hungarian",
  ind: "Indonesian", id: "Indonesian",
  ita: "Italian", it: "Italian",
  jpn: "Japanese", ja: "Japanese",
  kor: "Korean", ko: "Korean",
  msa: "Malay", may: "Malay", ms: "Malay",
  nld: "Dutch", dut: "Dutch", nl: "Dutch",
  nor: "Norwegian", nb: "Norwegian", nn: "Norwegian", no: "Norwegian",
  pol: "Polish", pl: "Polish",
  por: "Portuguese", pt: "Portuguese",
  rus: "Russian", ru: "Russian",
  swe: "Swedish", sv: "Swedish",
  tam: "Tamil", ta: "Tamil",
  tel: "Telugu", te: "Telugu",
  tha: "Thai", th: "Thai",
  tur: "Turkish", tr: "Turkish",
  ukr: "Ukrainian", uk: "Ukrainian",
  vie: "Vietnamese", vi: "Vietnamese",
  zho: "Chinese", chi: "Chinese", zh: "Chinese",
};

const LANGUAGE_CODES: Record<string, string> = {
  ara: "AR", ar: "AR", ben: "BN", bn: "BN", ces: "CS", cze: "CS", cs: "CS",
  dan: "DA", da: "DA", deu: "DE", ger: "DE", de: "DE", ell: "EL", gre: "EL", el: "EL",
  eng: "EN", en: "EN", spa: "ES", es: "ES", fin: "FI", fi: "FI", fra: "FR", fre: "FR", fr: "FR",
  heb: "HE", he: "HE", hin: "HI", hi: "HI", hun: "HU", hu: "HU", ind: "ID", id: "ID",
  ita: "IT", it: "IT", jpn: "JA", ja: "JA", kor: "KO", ko: "KO", msa: "MS", may: "MS", ms: "MS",
  nld: "NL", dut: "NL", nl: "NL", nor: "NO", nb: "NO", nn: "NO", no: "NO", pol: "PL", pl: "PL",
  por: "PT", pt: "PT", rus: "RU", ru: "RU", swe: "SV", sv: "SV", tam: "TA", ta: "TA",
  tel: "TE", te: "TE", tha: "TH", th: "TH", tur: "TR", tr: "TR", ukr: "UK", uk: "UK",
  vie: "VI", vi: "VI", zho: "ZH", chi: "ZH", zh: "ZH",
};

function languageKey(track: MediaAudioTrack): string {
  return track.language?.trim().toLowerCase().replace(/_/g, "-") ?? "";
}

export function formatAudioTrackLanguage(track: MediaAudioTrack): string {
  const key = languageKey(track);
  return LANGUAGE_NAMES[key] ?? track.title?.trim() ?? `Audio ${track.index + 1}`;
}

export function audioTrackCode(track: MediaAudioTrack): string {
  const key = languageKey(track);
  const mapped = LANGUAGE_CODES[key] ?? LANGUAGE_CODES[key.split("-")[0] ?? ""];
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

export function formatAudioTrackLabel(track: MediaAudioTrack): string {
  return `${formatAudioTrackLanguage(track)} · ${formatAudioTrackDetail(track)}`;
}

export function formatAudioTrackShortLabel(track: MediaAudioTrack): string {
  const language = formatAudioTrackLanguage(track);
  const channels = channelLabel(track);
  return channels ? `${language} · ${channels}` : language;
}
