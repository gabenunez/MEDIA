import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlaybackMarker } from "@media-app/shared";
import { PlaybackSkipPrompt } from "./playback-skip-prompt";

const introMarker: PlaybackMarker = {
  kind: "intro",
  startMs: 60_000,
  endMs: 90_000,
  skipToMs: 90_000,
  confidence: 0.95,
  source: "hybrid",
};

const creditsMarker: PlaybackMarker = {
  kind: "credits",
  startMs: 480_000,
  endMs: 600_000,
  skipToMs: 600_000,
  confidence: 0.92,
  source: "chapters",
};

describe("PlaybackSkipPrompt", () => {
  it("renders a filled web action with its destination time and placement flags", () => {
    const html = renderToStaticMarkup(
      createElement(PlaybackSkipPrompt, {
        marker: introMarker,
        onSkip: vi.fn(),
        raised: true,
        besideNextEpisode: true,
      }),
    );
    expect(html).toContain('class="watch-skip-prompt"');
    expect(html).toContain('data-raised="true"');
    expect(html).toContain('data-beside-next-episode="true"');
    expect(html).toContain('class="watch-skip-button"');
    expect(html).toContain('data-kind="intro"');
    expect(html).toContain("watch-skip-icon");
    expect(html).toContain("watch-skip-copy");
    expect(html).toContain("watch-skip-label");
    expect(html).toContain("watch-skip-target");
    expect(html).toContain("Skip intro");
    expect(html).toContain("1:30");
  });

  it("uses the primary-tone variant for credits and omits inactive placement flags", () => {
    const html = renderToStaticMarkup(
      createElement(PlaybackSkipPrompt, {
        marker: creditsMarker,
        onSkip: vi.fn(),
      }),
    );
    expect(html).not.toContain("data-raised");
    expect(html).not.toContain("data-beside-next-episode");
    expect(html).toContain('data-kind="credits"');
    expect(html).toContain("Skip credits");
    expect(html).toContain("watch-skip-target");
    expect(html).toContain("10:00");
  });

  it("uses the focusable TV button and TV placement class on Android TV", () => {
    const html = renderToStaticMarkup(
      createElement(PlaybackSkipPrompt, {
        marker: introMarker,
        onSkip: vi.fn(),
        tv: true,
        raised: true,
      }),
    );
    expect(html).toContain('class="watch-skip-prompt watch-skip-prompt--tv"');
    expect(html).toContain('data-tv-item=""');
    expect(html).toContain('data-tv-skip-marker="intro"');
    expect(html).toContain('data-raised="true"');
    expect(html).toContain("watch-skip-label");
    expect(html).toContain("Skip theme");
    expect(html).toContain("watch-skip-target");
    expect(html).toContain("Jump to 1:30");
  });

  it("marks a faded intro prompt inert and non-focusable on TV", () => {
    const html = renderToStaticMarkup(
      createElement(PlaybackSkipPrompt, {
        marker: introMarker,
        onSkip: vi.fn(),
        tv: true,
        faded: true,
      }),
    );
    expect(html).toContain('data-faded="true"');
    expect(html).toContain(" inert=\"\"");
    expect(html).toContain('tabindex="-1"');
    expect(html).not.toContain('data-tv-item=""');
  });
});
