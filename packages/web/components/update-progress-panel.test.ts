import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UpdateProgress } from "@/lib/api";
import { UpdateProgressPanel } from "./update-progress-panel";

function progress(
  phase: UpdateProgress["phase"],
  overrides: Partial<UpdateProgress> = {},
): UpdateProgress {
  return {
    phase,
    message: "Updating",
    error: null,
    releaseTag: "v1.0.3-beta.12",
    startedAt: null,
    updatedAt: null,
    elapsedMs: 0,
    steps: [],
    logTail: [],
    ...overrides,
  };
}

describe("UpdateProgressPanel copy", () => {
  it("does not warn about restarts or disconnects during zero-downtime updates", () => {
    const building = renderToStaticMarkup(
      createElement(UpdateProgressPanel, { progress: progress("building") }),
    );
    expect(building).toContain("current version stays online");
    expect(building).not.toMatch(/disconnect|restart step/i);

    const promoting = renderToStaticMarkup(
      createElement(UpdateProgressPanel, { progress: progress("restarting") }),
    );
    expect(promoting).toContain("stays online while traffic switches");
    expect(promoting).not.toMatch(/is restarting now|reconnect/i);
  });

  it("shows a copyable reason when promotion fails", () => {
    const reason = "Candidate release did not pass health checks\n\nError [ERR_REQUIRE_ESM]: require() failed";
    const failed = renderToStaticMarkup(
      createElement(UpdateProgressPanel, {
        progress: progress("failed", {
          message: "Update failed: Candidate release did not pass health checks",
          error: reason,
        }),
        onDismiss: () => {},
      }),
    );
    expect(failed).toContain("Error reason");
    expect(failed).toContain("Copy error");
    expect(failed).toContain("Dismiss");
    expect(failed).toContain("ERR_REQUIRE_ESM");
    expect(failed).not.toContain("animate-spin");
  });
});
