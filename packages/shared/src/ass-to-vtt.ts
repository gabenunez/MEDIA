import { convertSrtToVtt } from "./srt-to-vtt.js";
import { subtitleCodecFromPath } from "./subtitle-format.js";

type AssStyle = {
  name: string;
  className: string;
  fontName: string;
  fontSize: number;
  primaryColor: string;
  alpha: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeout: boolean;
  alignment: number;
};

type InlineState = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeout: boolean;
  color: string | null;
  alpha: number;
  fontSize: number | null;
  fontName: string | null;
  alignment: number | null;
  position: { x: number; y: number } | null;
};

type StyledSegment = {
  text: string;
  styleClass: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeout: boolean;
  color: string | null;
  alpha: number;
  fontSize: number | null;
  fontName: string | null;
  breakAfter?: boolean;
};

const DEFAULT_STYLE: AssStyle = {
  name: "Default",
  className: "ass-style-0",
  fontName: "",
  fontSize: 0,
  primaryColor: "#ffffff",
  alpha: 1,
  bold: false,
  italic: false,
  underline: false,
  strikeout: false,
  alignment: 2,
};

function parseAssColor(raw?: string): { color: string; alpha: number } | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^&H/i, "").replace(/&$/, "");
  if (!/^[0-9a-f]+$/i.test(cleaned)) return null;
  const padded = cleaned.padStart(8, "0").slice(-8);
  const alphaByte = parseInt(padded.slice(0, 2), 16);
  const blue = parseInt(padded.slice(2, 4), 16);
  const green = parseInt(padded.slice(4, 6), 16);
  const red = parseInt(padded.slice(6, 8), 16);
  if (![alphaByte, blue, green, red].every(Number.isFinite)) return null;
  const hex = `#${[red, green, blue]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
  return { color: hex, alpha: Math.max(0, Math.min(1, 1 - alphaByte / 255)) };
}

function parseAssAlpha(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^&H/i, "").replace(/&$/, "");
  if (!/^[0-9a-f]+$/i.test(cleaned)) return null;
  if (cleaned.length <= 2) {
    const alphaByte = parseInt(cleaned, 16);
    return Number.isFinite(alphaByte)
      ? Math.max(0, Math.min(1, 1 - alphaByte / 255))
      : null;
  }
  return parseAssColor(raw)?.alpha ?? null;
}

function parseAssTimestamp(value: string): number | null {
  const match = value.trim().match(/^(\d+):(\d{2}):(\d{2})[.:](\d{1,3})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = match[4]!;
  const millis = fraction.length === 1
    ? Number(fraction) * 100
    : fraction.length === 2
      ? Number(fraction) * 10
      : Number(fraction.slice(0, 3));
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function formatVttTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalMillis = Math.round(safe * 1000);
  const hours = Math.floor(totalMillis / 3_600_000);
  const minutes = Math.floor((totalMillis % 3_600_000) / 60_000);
  const secs = Math.floor((totalMillis % 60_000) / 1000);
  const millis = totalMillis % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

function splitAssFields(line: string, fieldCount: number): string[] {
  const result: string[] = [];
  let rest = line;
  for (let index = 0; index < fieldCount - 1; index++) {
    const comma = rest.indexOf(",");
    if (comma === -1) break;
    result.push(rest.slice(0, comma).trim());
    rest = rest.slice(comma + 1);
  }
  result.push(rest);
  return result;
}

function formatMap(line: string): string[] {
  return line
    .replace(/^\s*Format\s*:/i, "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase());
}

function parseAssStyles(sectionLines: string[]): AssStyle[] {
  const formatLine = sectionLines.find((line) => /^\s*Format\s*:/i.test(line));
  const fields = formatLine
    ? formatMap(formatLine)
    : [
        "name",
        "fontname",
        "fontsize",
        "primarycolour",
        "secondarycolour",
        "outlinecolour",
        "backcolour",
        "bold",
        "italic",
        "underline",
        "strikeout",
        "scalex",
        "scaley",
        "spacing",
        "angle",
        "borderstyle",
        "outline",
        "shadow",
        "alignment",
        "marginl",
        "marginr",
        "marginv",
        "encoding",
      ];
  const at = (values: string[], key: string) => {
    const index = fields.indexOf(key);
    return index >= 0 ? values[index]?.trim() ?? "" : "";
  };

  const styles: AssStyle[] = [];
  for (const line of sectionLines) {
    if (!/^\s*Style\s*:/i.test(line)) continue;
    const values = splitAssFields(line.replace(/^\s*Style\s*:/i, ""), fields.length);
    const parsedColor = parseAssColor(at(values, "primarycolour"));
    const style: AssStyle = {
      name: at(values, "name") || "Default",
      className: "",
      fontName: at(values, "fontname"),
      fontSize: Number.parseFloat(at(values, "fontsize")) || 0,
      primaryColor: parsedColor?.color ?? "#ffffff",
      alpha: parsedColor?.alpha ?? 1,
      bold: Number.parseInt(at(values, "bold"), 10) !== 0,
      italic: Number.parseInt(at(values, "italic"), 10) !== 0,
      underline: Number.parseInt(at(values, "underline"), 10) !== 0,
      strikeout: Number.parseInt(at(values, "strikeout"), 10) !== 0,
      alignment: Number.parseInt(at(values, "alignment"), 10) || 2,
    };
    styles.push(style);
  }
  return styles;
}

function cssColor(color: string, alpha: number): string {
  if (alpha >= 0.999) return color;
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, alpha).toFixed(3)})`;
}

function styleRule(style: AssStyle): string {
  const declarations = [
    `color: ${cssColor(style.primaryColor, style.alpha)}`,
    style.fontName ? `font-family: "${style.fontName.replace(/"/g, "'")}"` : null,
    style.fontSize > 0 ? `font-size: ${Math.max(50, Math.min(300, Math.round(style.fontSize / 0.48)))}%` : null,
    style.bold ? "font-weight: 700" : null,
    style.italic ? "font-style: italic" : null,
    style.underline || style.strikeout
      ? `text-decoration: ${[style.underline ? "underline" : null, style.strikeout ? "line-through" : null].filter(Boolean).join(" ")}`
      : null,
  ].filter(Boolean);
  return `::cue(.${style.className}) { ${declarations.join("; ")}; }`;
}

function hashCssToken(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function alphaToken(alpha: number): string {
  return Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
}

function colorClassToken(color: string, alpha: number): string {
  const hex = color.slice(1).toLowerCase();
  return alpha >= 0.999
    ? `ass-color-${hex}`
    : `ass-color-${hex}-${alphaToken(alpha)}`;
}

function fontClassToken(fontName: string): string {
  return `ass-font-${hashCssToken(fontName)}`;
}

function fontSizePercent(fontSize: number): number {
  return Math.max(50, Math.min(300, Math.round(fontSize / 0.48)));
}

function fontSizeClassToken(fontSize: number): string {
  return `ass-fs-${Math.max(1, Math.round(fontSize))}`;
}

function applyInlineTags(
  block: string,
  state: InlineState,
  playRes: { x: number; y: number } | null,
): void {
  let cursor = 0;
  while (cursor < block.length) {
    const slash = block.indexOf("\\", cursor);
    if (slash === -1) break;
    const remainder = block.slice(slash + 1);
    const match = remainder.match(
      /^(pos|move|fade|fad|an|alpha|fn|fs|1a|[1-4]?[biusc])/i,
    );
    if (!match) {
      cursor = slash + 2;
      continue;
    }
    const tag = match[1]!.toLowerCase();
    let next = slash + 1 + tag.length;
    let rawValue = "";
    if (block[next] === "(") {
      const close = block.indexOf(")", next + 1);
      rawValue = close === -1 ? "" : block.slice(next + 1, close);
      next = close === -1 ? block.length : close + 1;
    } else {
      const nextSlash = block.indexOf("\\", next);
      const end = nextSlash === -1 ? block.length : nextSlash;
      rawValue = block.slice(next, end).trim();
      next = end;
    }
    cursor = next;

    if (tag === "pos") {
      const parts = rawValue.split(",").map((part) => Number.parseFloat(part.trim()));
      if (playRes && parts.length >= 2 && parts.every(Number.isFinite)) {
        state.position = {
          x: Math.max(0, Math.min(100, (parts[0]! / playRes.x) * 100)),
          y: Math.max(0, Math.min(100, (parts[1]! / playRes.y) * 100)),
        };
      }
      continue;
    }

    const numeric = Number.parseFloat(rawValue);
    const numericOn = Number.isFinite(numeric) ? numeric !== 0 : true;
    switch (tag) {
      case "b":
      case "1b":
        state.bold = numericOn;
        break;
      case "i":
      case "1i":
        state.italic = numericOn;
        break;
      case "u":
      case "1u":
        state.underline = numericOn;
        break;
      case "s":
      case "1s":
        state.strikeout = numericOn;
        break;
      case "c":
      case "1c": {
        const parsed = parseAssColor(rawValue);
        if (parsed) {
          state.color = parsed.color;
          state.alpha = parsed.alpha;
        } else {
          state.color = null;
          state.alpha = 1;
        }
        break;
      }
      case "alpha":
      case "1a": {
        const alpha = parseAssAlpha(rawValue);
        if (alpha != null) state.alpha = alpha;
        break;
      }
      case "fs":
        if (Number.isFinite(numeric)) state.fontSize = numeric > 0 ? numeric : null;
        break;
      case "fn":
        state.fontName = rawValue.trim() || null;
        break;
      case "an": {
        const alignment = Number.parseInt(rawValue, 10);
        if (alignment >= 1 && alignment <= 9) state.alignment = alignment;
        break;
      }
      default:
        break;
    }
  }
}

function escapeVttText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stateForStyle(style: AssStyle): InlineState {
  return {
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    strikeout: style.strikeout,
    color: null,
    alpha: 1,
    fontSize: null,
    fontName: null,
    alignment: style.alignment,
    position: null,
  };
}

function segmentsForDialogue(
  text: string,
  style: AssStyle,
  playRes: { x: number; y: number } | null,
): { segments: StyledSegment[]; state: InlineState } {
  const state = stateForStyle(style);
  const segments: StyledSegment[] = [];
  let plain = "";
  let drawing = false;

  const flush = (breakAfter = false) => {
    if (!plain) return;
    segments.push({
      text: plain,
      styleClass: style.className,
      bold: state.bold,
      italic: state.italic,
      underline: state.underline,
      strikeout: state.strikeout,
      color: state.color ?? (state.alpha !== style.alpha ? style.primaryColor : null),
      alpha: state.alpha,
      fontSize: state.fontSize,
      fontName: state.fontName,
      breakAfter,
    });
    plain = "";
  };

  let cursor = 0;
  while (cursor < text.length) {
    if (text[cursor] === "{") {
      flush();
      const end = text.indexOf("}", cursor + 1);
      if (end === -1) {
        plain += text.slice(cursor);
        break;
      }
      const block = text.slice(cursor + 1, end);
      const drawingMatch = block.match(/\\p(\d+)/i);
      if (drawingMatch) drawing = Number(drawingMatch[1]) > 0;
      if (!drawing) applyInlineTags(block, state, playRes);
      cursor = end + 1;
      continue;
    }

    if (drawing) {
      cursor += 1;
      continue;
    }

    const char = text[cursor]!;
    if (char === "\\") {
      const next = text[cursor + 1];
      if (next === "N" || next === "n") {
        flush(true);
        cursor += 2;
        continue;
      }
      if (next === "h") {
        plain += "\u00a0";
        cursor += 2;
        continue;
      }
    }
    plain += char;
    cursor += 1;
  }
  flush();
  return { segments, state };
}

function wrapSegment(segment: StyledSegment): string {
  let output = escapeVttText(segment.text);
  if (segment.fontName) {
    output = `<c.${fontClassToken(segment.fontName)}>${output}</c>`;
  }
  if (segment.fontSize != null) {
    output = `<c.${fontSizeClassToken(segment.fontSize)}>${output}</c>`;
  }
  if (segment.color) {
    output = `<c.${colorClassToken(segment.color, segment.alpha)}>${output}</c>`;
  }
  if (segment.underline) output = `<u>${output}</u>`;
  if (segment.strikeout) output = `<c.ass-strike>${output}</c>`;
  if (segment.italic) output = `<i>${output}</i>`;
  if (segment.bold) output = `<b>${output}</b>`;
  return `<c.${segment.styleClass}>${output}</c>`;
}

function alignmentSettings(state: InlineState, style: AssStyle): string[] {
  const alignment = state.alignment ?? style.alignment ?? 2;
  const horizontal = [1, 4, 7].includes(alignment)
    ? "left"
    : [3, 6, 9].includes(alignment)
      ? "right"
      : "center";
  if (state.position) {
    return [
      `align:${horizontal}`,
      `line:${state.position.y.toFixed(1)}%`,
      `position:${state.position.x.toFixed(1)}%`,
    ];
  }
  if ([7, 8, 9].includes(alignment)) {
    return [`align:${horizontal}`, "line:10%"];
  }
  if ([4, 5, 6].includes(alignment)) {
    return [`align:${horizontal}`, "line:50%"];
  }
  return [`align:${horizontal}`];
}

/** Convert Advanced SubStation Alpha (ASS/SSA) dialogue into styled WebVTT. */
export function convertAssToVtt(input: string): string {
  const text = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const lines = text.split("\n");

  let section = "";
  let playResX = 0;
  let playResY = 0;
  const styleLines: string[] = [];
  const eventLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\[.+\]$/.test(trimmed)) {
      section = trimmed.toLowerCase();
      continue;
    }
    if (section === "[script info]") {
      const x = trimmed.match(/^PlayResX\s*:\s*(\d+)/i);
      const y = trimmed.match(/^PlayResY\s*:\s*(\d+)/i);
      if (x) playResX = Number(x[1]);
      if (y) playResY = Number(y[1]);
    }
    if (section === "[v4+ styles]" || section === "[v4 styles]") {
      styleLines.push(line);
    }
    if (section === "[events]") {
      eventLines.push(line);
    }
  }

  const parsedStyles = parseAssStyles(styleLines);
  if (parsedStyles.length === 0) parsedStyles.push({ ...DEFAULT_STYLE });
  parsedStyles.forEach((style, index) => {
    style.className = `ass-style-${index}`;
  });
  const stylesByName = new Map(parsedStyles.map((style) => [style.name.toLowerCase(), style]));
  const defaultStyle = stylesByName.get("default") ?? parsedStyles[0]!;
  const playRes = playResX > 0 && playResY > 0 ? { x: playResX, y: playResY } : null;

  const formatLine = eventLines.find((line) => /^\s*Format\s*:/i.test(line));
  const fields = formatLine
    ? formatMap(formatLine)
    : ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  const indexOf = (key: string) => fields.indexOf(key);
  const startIndex = indexOf("start");
  const endIndex = indexOf("end");
  const styleIndex = indexOf("style");
  const textIndex = indexOf("text");

  const dynamicRules = new Map<string, string>();
  const cueBlocks: string[] = [];

  for (const line of eventLines) {
    if (!/^\s*Dialogue\s*:/i.test(line)) continue;
    const values = splitAssFields(line.replace(/^\s*Dialogue\s*:/i, ""), fields.length);
    const start = parseAssTimestamp(values[startIndex] ?? "");
    const end = parseAssTimestamp(values[endIndex] ?? "");
    const rawText = values[textIndex] ?? "";
    if (start == null || end == null || end <= start || !rawText) continue;

    const styleName = (values[styleIndex] ?? "").trim().toLowerCase();
    const style = stylesByName.get(styleName) ?? defaultStyle;
    const { segments, state } = segmentsForDialogue(rawText, style, playRes);
    if (segments.length === 0) continue;

    const payloadLines: string[] = [];
    let currentLine = "";
    for (const segment of segments) {
      currentLine += wrapSegment(segment);
      if (segment.color) {
        const token = colorClassToken(segment.color, segment.alpha);
        dynamicRules.set(
          token,
          `::cue(.${token}) { color: ${cssColor(segment.color, segment.alpha)}; }`,
        );
      }
      if (segment.fontName) {
        const token = fontClassToken(segment.fontName);
        dynamicRules.set(
          token,
          `::cue(.${token}) { font-family: "${segment.fontName.replace(/"/g, "'")}"; }`,
        );
      }
      if (segment.fontSize != null) {
        const token = fontSizeClassToken(segment.fontSize);
        dynamicRules.set(
          token,
          `::cue(.${token}) { font-size: ${fontSizePercent(segment.fontSize)}%; }`,
        );
      }
      if (segment.breakAfter) {
        payloadLines.push(currentLine);
        currentLine = "";
      }
    }
    if (currentLine) payloadLines.push(currentLine);
    if (payloadLines.length === 0) continue;

    const settings = alignmentSettings(state, style);
    cueBlocks.push(
      `${formatVttTimestamp(start)} --> ${formatVttTimestamp(end)} ${settings.join(" ")}\n${payloadLines.join("\n")}`,
    );
  }

  const styleRules = parsedStyles.map(styleRule);
  if (dynamicRules.size > 0) {
    styleRules.push("::cue(.ass-strike) { text-decoration: line-through; }");
    for (const token of [...dynamicRules.keys()].sort()) {
      styleRules.push(dynamicRules.get(token)!);
    }
  }

  const blocks = ["WEBVTT"];
  if (styleRules.length > 0) {
    blocks.push(`STYLE\n${styleRules.join("\n")}`);
  }
  blocks.push(...cueBlocks);
  return `${blocks.join("\n\n").trimEnd()}\n`;
}

/** Convert supported external/embedded subtitle formats to WebVTT. */
export function convertSubtitleToVtt(
  content: string,
  codecOrPath?: string | null,
): string {
  const codec = subtitleCodecFromPath(codecOrPath) ??
    codecOrPath?.trim().toLowerCase() ??
    "";
  if (codec === "ass" || codec === "ssa") return convertAssToVtt(content);
  if (content.trimStart().toUpperCase().startsWith("WEBVTT")) return content;
  return convertSrtToVtt(content);
}
