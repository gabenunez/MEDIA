import type { ActiveLibraryScan, ScanPhase } from "@media-app/shared";

const PHASE_ACTIVITY: Record<ScanPhase, string> = {
  discovery: "Scanning library",
  import: "Scanning library",
  reconcile: "Scanning library",
  metadata: "Fetching metadata",
  fanart: "Fetching artwork",
  catalog: "Refreshing catalog",
};

const PHASE_SHORT_ACTIVITY: Record<ScanPhase, string> = {
  discovery: "Scanning",
  import: "Scanning",
  reconcile: "Scanning",
  metadata: "Metadata",
  fanart: "Artwork",
  catalog: "Refreshing",
};

export function scanPercent(progress: number): number {
  return Math.min(100, Math.max(0, Math.round(progress)));
}

export function scanActivityLabel(phase?: ScanPhase): string {
  return phase ? PHASE_ACTIVITY[phase] : "Scanning library";
}

export function scanActivityShortLabel(phase?: ScanPhase): string {
  return phase ? PHASE_SHORT_ACTIVITY[phase] : "Scanning";
}

/** Natural heading for one library or a count of libraries. */
export function scanSubjectActivity(phase: ScanPhase | undefined, subject: string): string {
  switch (phase) {
    case "metadata":
      return `Fetching metadata for ${subject}`;
    case "fanart":
      return `Fetching artwork for ${subject}`;
    case "catalog":
      return `Refreshing catalog for ${subject}`;
    default:
      return `Scanning ${subject}`;
  }
}

export function scanStatusLabel(
  scan: Pick<ActiveLibraryScan, "phase" | "progress">,
): string {
  return `${scanActivityLabel(scan.phase)} · ${scanPercent(scan.progress)}%`;
}

export function scanDetailLabel(
  scan: Pick<ActiveLibraryScan, "phase" | "progress" | "message">,
): string {
  if (!scan.message) return scanStatusLabel(scan);
  return `${scanActivityLabel(scan.phase)} · ${scan.message} · ${scanPercent(scan.progress)}%`;
}
