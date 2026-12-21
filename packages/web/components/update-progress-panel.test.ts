import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UpdateProgress } from "@/lib/api";
import { UpdateProgressPanel } from "./update-progress-panel";

function progress(phase: UpdateProgress["phase"]): UpdateProgress {
  return {
    phase,
    message: "Updating",
    releaseTag: "v1.0.3-beta.12",
    startedAt: null,
    updatedAt: null,
    elapsedMs: 0,
    steps: [],
    logTail: [],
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
});
