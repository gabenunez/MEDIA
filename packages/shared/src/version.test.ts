import { describe, expect, it } from "vitest";
import {
  compareVersions,
  isNewerVersion,
  normalizeVersion,
} from "./version.js";

describe("normalizeVersion", () => {
  it("strips leading v prefix", () => {
    expect(normalizeVersion("v1.2.3")).toBe("1.2.3");
  });
});

describe("compareVersions", () => {
  it("orders semantic versions", () => {
    expect(compareVersions("1.2.0", "1.10.0")).toBeLessThan(0);
    expect(compareVersions("2.0.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });
});

describe("prerelease versions", () => {
  it("orders beta builds before their stable release", () => {
    expect(compareVersions("1.0.1-beta.1", "1.0.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0.1-beta.2", "1.0.1-beta.1")).toBeGreaterThan(0);
    expect(compareVersions("1.0.1", "1.0.1-beta.2")).toBeGreaterThan(0);
    expect(compareVersions("1.0.1-beta.2", "1.0.1")).toBeLessThan(0);
  });

  it("normalizes a leading v on prerelease tags", () => {
    expect(normalizeVersion("v1.0.2-beta.1")).toBe("1.0.2-beta.1");
  });
});

describe("isNewerVersion", () => {
  it("detects newer releases", () => {
    expect(isNewerVersion("1.3.0", "1.2.9")).toBe(true);
    expect(isNewerVersion("1.2.0", "1.2.0")).toBe(false);
    expect(isNewerVersion("1.0.1-beta.1", "1.0.0")).toBe(true);
    expect(isNewerVersion("1.0.1", "1.0.1-beta.2")).toBe(true);
  });
});
