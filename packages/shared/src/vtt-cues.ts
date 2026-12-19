import { parseVttTimestamp } from "./vtt-timing.js";

export interface WebVttCueSegment {
  text: string;
  color?: string;
  backgroundColor?: string;
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  fontStyle?: string;
  textDecoration?: string;
}

export interface WebVttCue {
  start: number;
  end: number;
  text: string;
  segments?: WebVttCueSegment[];
  align?: "start" | "center" | "end" | "left" | "right";
  line?: string;
  position?: string;
}

type CueClassStyle = Record<string, string>;

type RichCue = WebVttCue & { segments: WebVttCueSegment[] };

function stripVttMarkup(text: string): string {
  return decodeVttEntities(text.replace(/<[^>]+>/g, "")).trim();
}

function decodeVttEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&lrm;/gi, "\u200e")
    .replace(/&rlm;/gi, "\u200f")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function isCueSettingLine(line: string): boolean {
  return /^(align|line|position|region|size|vertical):/i.test(line);
}

function parseStyleRules(vtt: string): Map<string, CueClassStyle> {
  const styles = new Map<string, CueClassStyle>();
  for (const styleBlock of vtt.matchAll(/STYLE\s*\n([\s\S]*?)(?=\n\s*\n|$)/gi)) {
    const block = styleBlock[1] ?? "";
    for (const rule of block.matchAll(/::cue\(\.([\w-]+)\)\s*\{([^}]*)\}/gi)) {
      const className = rule[1]!;
      const declarations: CueClassStyle = {};
      for (const entry of (rule[2] ?? "").split(";")) {
        const colon = entry.indexOf(":");
        if (colon === -1) continue;
        const key = entry.slice(0, colon).trim().toLowerCase();
        const value = entry.slice(colon + 1).trim();
        if (key && value) declarations[key] = value;
      }
      styles.set(className, { ...(styles.get(className) ?? {}), ...declarations });
    }
  }
  return styles;
}

function parseCueSettings(raw: string): Pick<WebVttCue, "align" | "line" | "position"> {
  let align: WebVttCue["align"];
  let line: string | undefined;
  let position: string | undefined;
  for (const token of raw.trim().split(/\s+/)) {
    const [key, value] = token.split(":", 2);
    if (!value) continue;
    if (key === "align") {
      const normalized = value.toLowerCase();
      if (
        normalized === "start" ||
        normalized === "center" ||
        normalized === "end" ||
        normalized === "left" ||
        normalized === "right"
      ) {
        align = normalized;
      }
    } else if (key === "line") {
      line = value;
    } else if (key === "position") {
      position = value;
    }
  }
  return { align, line, position };
}

function classStyle(
  activeClasses: string[],
  styles: Map<string, CueClassStyle>,
): CueClassStyle {
  const merged: CueClassStyle = {};
  for (const className of activeClasses) {
    Object.assign(merged, styles.get(className) ?? {});
  }
  return merged;
}

function segmentStyle(
  activeClasses: string[],
  styles: Map<string, CueClassStyle>,
  standardTags: Set<string>,
): Omit<WebVttCueSegment, "text"> {
  const css = classStyle(activeClasses, styles);
  const textDecoration = [
    css["text-decoration"],
    standardTags.has("u") ? "underline" : null,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    color: css.color,
    backgroundColor: css["background-color"],
    fontFamily: css["font-family"]?.replace(/^['"]|['"]$/g, ""),
    fontSize: css["font-size"],
    fontWeight: standardTags.has("b") ? "700" : css["font-weight"],
    fontStyle: standardTags.has("i") ? "italic" : css["font-style"],
    textDecoration: textDecoration || undefined,
  };
}

function cueMarkupToSegments(
  markup: string,
  styles: Map<string, CueClassStyle>,
): WebVttCueSegment[] {
  const segments: WebVttCueSegment[] = [];
  const openClasses: Array<{ tag: "c"; classes: string[] }> = [];
  const standardTags = new Set<string>();

  const pushText = (raw: string) => {
    const text = decodeVttEntities(raw).replace(/\u0000/g, "");
    if (!text) return;
    const activeClasses = openClasses.flatMap((entry) => entry.classes);
    segments.push({
      text,
      ...segmentStyle(activeClasses, styles, standardTags),
    });
  };

  for (const token of markup.match(/<[^>]+>|[^<]+/g) ?? []) {
    if (!token.startsWith("<")) {
      pushText(token);
      continue;
    }
    const close = token.startsWith("</");
    const content = token.slice(close ? 2 : 1, -1).trim();
    if (!content) continue;
    if (close) {
      if (content === "b" || content === "i" || content === "u") {
        standardTags.delete(content);
      } else if (content.startsWith("c")) {
        openClasses.pop();
      }
      continue;
    }

    if (content === "b" || content === "i" || content === "u") {
      standardTags.add(content);
    } else if (content.startsWith("c.")) {
      const classes = content
        .slice(2)
        .split(".")
        .map((entry) => entry.trim())
        .filter(Boolean);
      openClasses.push({ tag: "c", classes });
    }
  }

  // Merge adjacent text nodes that share the same computed appearance.
  const merged: WebVttCueSegment[] = [];
  for (const segment of segments) {
    const previous = merged.at(-1);
    if (
      previous &&
      previous.color === segment.color &&
      previous.backgroundColor === segment.backgroundColor &&
      previous.fontFamily === segment.fontFamily &&
      previous.fontSize === segment.fontSize &&
      previous.fontWeight === segment.fontWeight &&
      previous.fontStyle === segment.fontStyle &&
      previous.textDecoration === segment.textDecoration
    ) {
      previous.text += segment.text;
    } else {
      merged.push(segment);
    }
  }
  return merged;
}

function parseWebVttInternal(vtt: string, rich: boolean): WebVttCue[] {
  const normalized = vtt.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const styles = rich ? parseStyleRules(normalized) : new Map<string, CueClassStyle>();

  const cues: WebVttCue[] = [];
  for (const block of normalized.split(/\n\s*\n/)) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const header = lines[0]?.toUpperCase() ?? "";
    if (header.startsWith("WEBVTT") && !block.includes("-->")) continue;
    if (header.startsWith("NOTE") || header.startsWith("STYLE") || header.startsWith("REGION")) {
      continue;
    }

    const timeLineIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeLineIndex === -1) continue;

    const match = lines[timeLineIndex].match(/^(.+?)\s+-->\s+(.+?)(\s+.*)?$/);
    if (!match) continue;

    const start = parseVttTimestamp(match[1]);
    const end = parseVttTimestamp(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    const payload = lines
      .slice(timeLineIndex + 1)
      .filter((line) => !isCueSettingLine(line) && !/^\d+$/.test(line))
      .join("\n")
      .trim();
    if (!payload) continue;

    const segments = rich
      ? cueMarkupToSegments(payload, styles)
      : [{ text: stripVttMarkup(payload) }];
    const text = segments.map((segment) => segment.text).join("").trim();
    if (!text) continue;

    const settings = rich ? parseCueSettings(match[3] ?? "") : {};
    const cue: WebVttCue = { start, end, text };
    if (rich) {
      cue.segments = segments;
      if (settings.align) cue.align = settings.align;
      if (settings.line) cue.line = settings.line;
      if (settings.position) cue.position = settings.position;
    }
    cues.push(cue);
  }
  return cues;
}

/** Parse dialogue cues from a WebVTT document. */
export function parseWebVttCues(vtt: string): WebVttCue[] {
  return parseWebVttInternal(vtt, false);
}

/** Parse cues with authored WebVTT class styling, inline tags, and placement. */
export function parseStyledWebVttCues(vtt: string): RichCue[] {
  return parseWebVttInternal(vtt, true) as RichCue[];
}

export function findActiveCueTexts(cues: WebVttCue[], timeSeconds: number): string[] {
  if (!Number.isFinite(timeSeconds) || cues.length === 0) return [];

  const active: string[] = [];
  for (const cue of cues) {
    if (timeSeconds >= cue.start && timeSeconds < cue.end) {
      active.push(cue.text);
    }
  }
  return active;
}

export function findActiveCues<T extends WebVttCue>(
  cues: T[],
  timeSeconds: number,
): T[] {
  if (!Number.isFinite(timeSeconds) || cues.length === 0) return [];
  return cues.filter((cue) => timeSeconds >= cue.start && timeSeconds < cue.end);
}
