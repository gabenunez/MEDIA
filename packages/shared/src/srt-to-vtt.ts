function normalizeSrtColor(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  const named: Record<string, string> = {
    white: "ffffff",
    black: "000000",
    red: "ff0000",
    green: "008000",
    lime: "00ff00",
    blue: "0000ff",
    yellow: "ffff00",
    cyan: "00ffff",
    magenta: "ff00ff",
    fuchsia: "ff00ff",
    gray: "808080",
    grey: "808080",
    silver: "c0c0c0",
    orange: "ffa500",
    purple: "800080",
    teal: "008080",
    navy: "000080",
    maroon: "800000",
    olive: "808000",
  };
  if (named[value]) return named[value];
  const hex = value.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/);
  if (hex) {
    return hex[1]!.length === 3
      ? hex[1]!.split("").map((part) => `${part}${part}`).join("")
      : hex[1]!;
  }
  const rgb = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (rgb) {
    const parts = rgb.slice(1, 4).map((part) => Math.max(0, Math.min(255, Number(part))));
    return parts.map((part) => part.toString(16).padStart(2, "0")).join("");
  }
  return null;
}

/** Convert SubRip (SRT) dialogue to WebVTT for browser + ExoPlayer. */
export function convertSrtToVtt(srtContent: string): string {
  const normalized = srtContent
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!normalized) return "WEBVTT\n";

  const lines = normalized.split("\n");
  const cues: string[][] = [];
  const colorClasses = new Set<string>();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]?.trim() ?? "";
    if (!line) {
      i += 1;
      continue;
    }

    // Optional numeric cue index
    if (/^\d+$/.test(line)) {
      i += 1;
    }

    const timeLine = lines[i]?.trim() ?? "";
    if (!timeLine.includes("-->")) {
      i += 1;
      continue;
    }

    // SRT uses comma decimals; WebVTT requires a period.
    const vttTime = timeLine.replace(/,/g, ".");
    i += 1;

    const textLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== "") {
      const styled = lines[i]!
        .replace(/<font\s+color\s*=\s*["']?([^"'\s>]+)["']?\s*>/gi, (_match, rawColor: string) => {
          const hex = normalizeSrtColor(rawColor);
          if (!hex) return "";
          colorClasses.add(hex);
          return `<c.srt-color-${hex}>`;
        })
        .replace(/<\/font\s*>/gi, "</c>");
      textLines.push(styled);
      i += 1;
    }

    if (textLines.some((text) => text.trim())) {
      cues.push([vttTime, ...textLines]);
    }
  }

  const blocks: string[] = ["WEBVTT"];
  if (colorClasses.size > 0) {
    const rules = [...colorClasses]
      .sort()
      .map((hex) => `::cue(.srt-color-${hex}) { color: #${hex}; }`);
    blocks.push(`STYLE\n${rules.join("\n")}`);
  }
  for (const cue of cues) {
    blocks.push(cue.join("\n"));
  }
  return `${blocks.join("\n\n").trimEnd()}\n`;
}
