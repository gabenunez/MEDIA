import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pruneLogFile } from "./prune-logs.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

function line(timestamp, message) {
  return `${JSON.stringify({ level: 30, time: timestamp, msg: message })}\n`;
}

describe("pruneLogFile", () => {
  let dir;
  let logFile;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-prune-logs-"));
    logFile = path.join(dir, "slot-blue.log");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("drops expired entries while keeping the file inode stable", async () => {
    const now = Date.now();
    fs.writeFileSync(
      logFile,
      line(now - 10 * DAY_MS, "expired") + line(now - 1_000, "current"),
    );
    const inode = fs.statSync(logFile).ino;

    const result = await pruneLogFile(logFile, 7, 0);
    const content = fs.readFileSync(logFile, "utf8");

    expect(result).toEqual({ kept: 1, removed: 1, skipped: false });
    expect(content).toBe(line(now - 1_000, "current"));
    expect(fs.statSync(logFile).ino).toBe(inode);
  });

  it("keeps an active append descriptor attached after pruning", async () => {
    const now = Date.now();
    fs.writeFileSync(
      logFile,
      line(now - 10 * DAY_MS, "expired") + line(now - 1_000, "kept"),
    );
    const writer = fs.openSync(logFile, "a");
    try {
      await pruneLogFile(logFile, 7, 0);
      fs.writeSync(writer, line(now, "after"));
    } finally {
      fs.closeSync(writer);
    }

    expect(fs.readFileSync(logFile, "utf8")).toBe(
      line(now - 1_000, "kept") + line(now, "after"),
    );
  });

  it("caps the file by bytes without leaving a partial line", async () => {
    const now = Date.now();
    const entries = Array.from({ length: 30 }, (_, index) =>
      line(now - 1_000 + index, `line-${index}-${"x".repeat(40)}`),
    );
    fs.writeFileSync(logFile, entries.join(""));

    const result = await pruneLogFile(logFile, 7, 500);
    const content = fs.readFileSync(logFile, "utf8");
    const kept = content.trimEnd().split("\n").map((entry) => JSON.parse(entry));

    expect(result.removed).toBeGreaterThan(0);
    expect(result.kept).toBe(kept.length);
    expect(Buffer.byteLength(content)).toBeLessThanOrEqual(500);
    expect(kept.at(-1).msg).toContain("line-29-");
    expect(kept.every((entry) => typeof entry.msg === "string")).toBe(true);
  });

  it("keeps recent non-JSON output after the last expired entry", async () => {
    const now = Date.now();
    fs.writeFileSync(
      logFile,
      `${line(now - 10 * DAY_MS, "expired")}starting fresh\n${line(now - 1_000, "current")}`,
    );

    await pruneLogFile(logFile, 7, 0);
    const content = fs.readFileSync(logFile, "utf8");

    expect(content).toBe(`starting fresh\n${line(now - 1_000, "current")}`);
  });
});
