import { describe, expect, it } from "vitest";
import { summarizeReleaseNotes } from "./update-utils";

describe("summarizeReleaseNotes", () => {
  it("keeps the summary paragraph and first three outcome bullets", () => {
    const notes = [
      "MEDIA! 1.1.8 makes playback calmer.",
      "",
      "### Playback",
      "",
      "- First outcome",
      "- Second outcome",
      "- Third outcome",
      "- Fourth outcome",
    ].join("\n");

    expect(summarizeReleaseNotes(notes)).toBe([
      "MEDIA! 1.1.8 makes playback calmer.",
      "",
      "- First outcome",
      "- Second outcome",
      "- Third outcome",
    ].join("\n"));
  });

  it("handles prose-only, bullet-only, and empty release notes", () => {
    expect(summarizeReleaseNotes("Only a summary.")).toBe("Only a summary.");
    expect(summarizeReleaseNotes("- One\n- Two")).toBe("- One\n- Two");
    expect(summarizeReleaseNotes(null)).toBeNull();
    expect(summarizeReleaseNotes("  ")).toBeNull();
  });
});
