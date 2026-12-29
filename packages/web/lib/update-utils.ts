export function formatReleaseDate(value: string | null): string | null {
  if (!value) return null;
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function previewReleaseNotes(
  notes: string | null,
  maxLines?: number,
): string | null {
  if (!notes?.trim()) return null;
  const trimmed = notes.trim();
  if (maxLines === undefined) return trimmed;
  return trimmed.split("\n").slice(0, maxLines).join("\n");
}

/** One summary paragraph plus the first few bullets for compact update cards. */
export function summarizeReleaseNotes(
  notes: string | null,
  maxBullets = 3,
): string | null {
  if (!notes?.trim()) return null;
  const lines = notes.trim().split(/\r?\n/).map((line) => line.trim());
  const summary = lines.find((line) => (
    line.length > 0 &&
    !line.startsWith("#") &&
    !/^[-*]\s+/.test(line) &&
    !/^\d+\.\s+/.test(line)
  ));
  const bullets = lines
    .filter((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .slice(0, Math.max(0, maxBullets));
  const parts = [summary, bullets.join("\n")].filter(Boolean);
  return parts.length > 0 ? parts.join("\n\n") : previewReleaseNotes(notes, 4);
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}
