import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getProcessOwnerSlot,
  isOwnedByOtherLiveProcess,
  isProcessOwnerAlive,
  ownerFilePath,
  readProcessOwner,
  removeProcessOwner,
  writeProcessOwner,
} from "./process-owner.js";

const dirs: string[] = [];

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-owner-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("process ownership markers", () => {
  it("writes the current process and slot and removes only its own marker", () => {
    const dir = tempDir();
    writeProcessOwner(dir, { slot: "blue", encoderPid: 123 });
    expect(readProcessOwner(dir)).toMatchObject({ pid: process.pid, slot: "blue", encoderPid: 123 });
    expect(getProcessOwnerSlot(dir)).toBe("blue");
    expect(isOwnedByOtherLiveProcess(dir)).toBe(false);
    expect(isProcessOwnerAlive(dir)).toBe(true);
    removeProcessOwner(dir, process.pid + 1);
    expect(fs.existsSync(ownerFilePath(dir))).toBe(true);
    removeProcessOwner(dir, process.pid);
    expect(fs.existsSync(ownerFilePath(dir))).toBe(false);
  });

  it("treats a live parent process as an external owner and a dead PID as stale", () => {
    const dir = tempDir();
    fs.writeFileSync(
      ownerFilePath(dir),
      JSON.stringify({ pid: process.ppid, slot: "green", startedAt: new Date().toISOString() }),
    );
    expect(isOwnedByOtherLiveProcess(dir)).toBe(true);
    fs.writeFileSync(
      ownerFilePath(dir),
      JSON.stringify({ pid: 999_999_999, slot: "green", startedAt: new Date().toISOString() }),
    );
    expect(isOwnedByOtherLiveProcess(dir)).toBe(false);
    expect(isProcessOwnerAlive(dir)).toBe(false);
  });
});
