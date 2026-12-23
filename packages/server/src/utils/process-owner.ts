import fs from "node:fs";
import path from "node:path";

export interface ProcessOwner {
  pid: number;
  slot: string | null;
  startedAt: string;
  encoderPid?: number | null;
}

const OWNER_FILE = ".owner.json";

export function ownerFilePath(dir: string): string {
  return path.join(dir, OWNER_FILE);
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function writeProcessOwner(
  dir: string,
  options: { slot?: string | null; encoderPid?: number | null } = {},
): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const owner: ProcessOwner = {
      pid: process.pid,
      slot: options.slot ?? process.env.MEDIA_SLOT ?? null,
      startedAt: new Date().toISOString(),
      encoderPid: options.encoderPid ?? null,
    };
    fs.writeFileSync(ownerFilePath(dir), `${JSON.stringify(owner)}\n`);
  } catch {
    // Ownership metadata is best effort; playback must still work.
  }
}

export function readProcessOwner(dir: string): ProcessOwner | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(ownerFilePath(dir), "utf8")) as Partial<ProcessOwner>;
    if (!Number.isInteger(parsed.pid) || (parsed.pid as number) <= 0) return null;
    return {
      pid: parsed.pid as number,
      slot: typeof parsed.slot === "string" ? parsed.slot : null,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
      encoderPid: Number.isInteger(parsed.encoderPid) ? parsed.encoderPid : null,
    };
  } catch {
    return null;
  }
}

export function removeProcessOwner(dir: string, expectedPid = process.pid): void {
  try {
    const owner = readProcessOwner(dir);
    if (!owner || owner.pid !== expectedPid) return;
    fs.rmSync(ownerFilePath(dir), { force: true });
  } catch {
    // ignore
  }
}

export function isProcessOwnerAlive(dir: string): boolean {
  const owner = readProcessOwner(dir);
  return Boolean(owner && pidAlive(owner.pid));
}

export function isOwnedByOtherLiveProcess(dir: string): boolean {
  const owner = readProcessOwner(dir);
  return Boolean(owner && owner.pid !== process.pid && pidAlive(owner.pid));
}

export function getProcessOwnerSlot(dir: string): string | null {
  return readProcessOwner(dir)?.slot ?? null;
}
