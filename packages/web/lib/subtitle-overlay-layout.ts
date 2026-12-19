import type { WebVttCue } from "@media-app/shared";

export interface SubtitleCuePlacementStyle {
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
  width?: string;
  transform?: string;
  textAlign: "left" | "center" | "right";
}

function percentValue(value?: string): number | null {
  if (!value) return null;
  const match = value.match(/^(-?\d+(?:\.\d+)?)%$/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Translate WebVTT cue placement into safe absolute positioning for the DOM overlay. */
export function subtitleCuePlacementStyle(
  cue: Pick<WebVttCue, "align" | "line" | "position">,
): SubtitleCuePlacementStyle {
  const textAlign: SubtitleCuePlacementStyle["textAlign"] =
    cue.align === "left" || cue.align === "start"
      ? "left"
      : cue.align === "right" || cue.align === "end"
        ? "right"
        : "center";
  const style: SubtitleCuePlacementStyle = { textAlign };
  const line = percentValue(cue.line);
  const position = percentValue(cue.position);
  const translateX =
    position == null
      ? "0"
      : textAlign === "left"
        ? "0"
        : textAlign === "right"
          ? "-100%"
          : "-50%";
  const translateY = position != null || (line != null && line >= 35 && line <= 65)
    ? "-50%"
    : line != null && line > 75
      ? "-100%"
      : "0";

  if (line != null) {
    style.top = `${Math.max(0, Math.min(100, line))}%`;
  } else {
    style.bottom = "5.5rem";
  }

  if (position != null) {
    style.left = `${Math.max(0, Math.min(100, position))}%`;
    style.width = "auto";
    style.right = "auto";
  } else {
    style.left = "0";
    style.right = "0";
    style.width = "100%";
  }

  if (translateX !== "0" || translateY !== "0") {
    style.transform = `translate(${translateX}, ${translateY})`;
  }
  return style;
}
