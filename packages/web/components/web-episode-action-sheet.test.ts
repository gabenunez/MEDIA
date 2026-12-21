import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WebEpisodeActionSheet } from "./web-episode-action-sheet";

describe("WebEpisodeActionSheet", () => {
  it("renders download, restart, and watched actions for an episode", () => {
    const markup = renderToStaticMarkup(createElement(WebEpisodeActionSheet, {
      fileId: 42,
      mediaId: 7,
      seasonNumber: 1,
      episodeNumber: 3,
      episodeTitle: "The Claw of Shame",
      watched: false,
      canRestart: true,
      onToggleWatched: () => {},
      onClose: () => {},
    }));

    expect(markup).toContain("Season 1 · Episode 3");
    expect(markup).toContain("The Claw of Shame");
    expect(markup).toContain('href="/api/stream/42?type=episode&amp;download=1"');
    expect(markup).toContain("Download episode");
    expect(markup).toContain('href="/watch/episode/42/?fromStart=1&amp;media=7"');
    expect(markup).toContain("Start from beginning");
    expect(markup).toContain("Mark as watched");
  });

  it("hides restart when there is no progress and flips the watched label", () => {
    const markup = renderToStaticMarkup(createElement(WebEpisodeActionSheet, {
      fileId: 42,
      mediaId: 7,
      seasonNumber: 1,
      episodeNumber: 3,
      episodeTitle: "The Claw of Shame",
      watched: true,
      canRestart: false,
      onToggleWatched: () => {},
      onClose: () => {},
    }));

    expect(markup).not.toContain("Start from beginning");
    expect(markup).toContain("Mark as unwatched");
  });
});
