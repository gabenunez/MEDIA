import fs from "node:fs";

export interface SlotActivityOptions {
  stateFile?: string | null;
  slot?: string | null;
}

/**
 * A managed blue/green slot is active only when the shared active-release
 * state points at it. Standalone/dev installs have no state file and are
 * always active.
 */
export function isSlotActive({ stateFile, slot }: SlotActivityOptions): boolean {
  if (!stateFile || !slot) return true;
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { activeSlot?: unknown };
    if (typeof parsed.activeSlot !== "string" || !parsed.activeSlot) return true;
    return parsed.activeSlot === slot;
  } catch {
    return true;
  }
}
