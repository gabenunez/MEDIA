import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TvEpisodeActions } from "./tv-episode-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

describe("TvEpisodeActions", () => {
  it("moves the web download into the integrated icon-only action group", () => {
    const markup = renderToStaticMarkup(createElement(TvEpisodeActions, {
      fileId: 42,
      mediaId: 7,
      watched: false,
      episodeNumber: 3,
      canRestart: true,
      interactive: true,
      onToggleWatched: () => {},
    }));

    expect(markup).toContain('href="/api/stream/42?type=episode&amp;download=1"');
    expect(markup).toContain('aria-label="Download episode 3"');
    expect(markup).toContain("tv-episode-action-primary");
    expect(markup).toContain('href="/watch/episode/42?fromStart=1&amp;media=7"');
    expect(markup).toContain('aria-label="Watched"');
  });

  it("keeps Android TV actions unchanged without browser downloads", () => {
    const markup = renderToStaticMarkup(createElement(TvEpisodeActions, {
      fileId: 42,
      mediaId: 7,
      watched: true,
      canRestart: false,
      interactive: false,
      onToggleWatched: () => {},
    }));

    expect(markup).not.toContain("download=1");
    expect(markup).not.toContain("tv-episode-action-primary");
    expect(markup).toContain('tabindex="-1"');
  });
});
