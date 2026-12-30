import { describe, expect, it } from "vitest";
import {
  scanActivityLabel,
  scanActivityShortLabel,
  scanDetailLabel,
  scanStatusLabel,
  scanSubjectActivity,
} from "./scan-activity";

describe("scan activity labels", () => {
  it("keeps file discovery under scanning and names metadata and artwork work", () => {
    expect(scanActivityLabel("import")).toBe("Scanning library");
    expect(scanActivityLabel("metadata")).toBe("Fetching metadata");
    expect(scanActivityLabel("fanart")).toBe("Fetching artwork");
    expect(scanActivityLabel("catalog")).toBe("Refreshing catalog");
    expect(scanActivityLabel(undefined)).toBe("Scanning library");
  });

  it("builds progress, detail, and subject labels for each phase", () => {
    expect(scanStatusLabel({ phase: "metadata", progress: 83.6 })).toBe("Fetching metadata · 84%");
    expect(scanDetailLabel({
      phase: "metadata",
      progress: 83.6,
      message: "Checking TMDB matches · 2 of 4 titles",
    })).toBe("Fetching metadata · Checking TMDB matches · 2 of 4 titles · 84%");
    expect(scanSubjectActivity("fanart", "Movies")).toBe("Fetching artwork for Movies");
    expect(scanActivityShortLabel("metadata")).toBe("Metadata");
  });
});
