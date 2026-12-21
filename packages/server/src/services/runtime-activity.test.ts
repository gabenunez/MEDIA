import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isSlotActive } from "./runtime-activity.js";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("isSlotActive", () => {
  it("treats standalone installs without managed state as active", () => {
    expect(isSlotActive({})).toBe(true);
    expect(isSlotActive({ stateFile: "/missing/active.json", slot: "blue" })).toBe(true);
  });

  it("matches only the active managed slot", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-activity-"));
    dirs.push(dir);
    const stateFile = path.join(dir, "active.json");
    fs.writeFileSync(stateFile, JSON.stringify({ activeSlot: "green" }));
    expect(isSlotActive({ stateFile, slot: "green" })).toBe(true);
    expect(isSlotActive({ stateFile, slot: "blue" })).toBe(false);
  });
});
