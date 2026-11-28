import { describe, expect, it } from "vitest";
import type { ContinueWatchingItem, MediaItem } from "./api";
import { selectTvHomeSpotlight } from "./tv-home-spotlight";

const latest: MediaItem = { id: 18, libraryId: 2, title: "Northbound", type: "movie" };
const favorite: MediaItem = { id: 19, libraryId: 2, title: "Blue Hour", type: "movie" };
const inProgress: ContinueWatchingItem = {
  id: 1,
  itemType: "movie",
  itemId: 4,
  mediaId: 17,
  title: "Signal at Dawn",
  backdropPath: "/api/images/backdrops/signal.jpg",
  positionMs: 63 * 60_000,
  durationMs: 105 * 60_000,
  percent: 60,
};

describe("TV home spotlight", () => {
  it("leads with an unfinished title and points Resume at the same file", () => {
    expect(selectTvHomeSpotlight(inProgress, latest, favorite)).toMatchObject({
      action: "Resume",
      href: "/watch/movie/4/?media=17",
      detailsHref: "/media/17/",
      backdropPath: inProgress.backdropPath,
      progress: { percent: 60, timeLeft: "42 min left" },
    });
  });

  it("labels an unwatched next episode without showing resume progress", () => {
    const episode = { ...inProgress, itemType: "episode" as const, positionMs: 0, percent: 0, subtitle: "S2E1 · Arrival" };
    expect(selectTvHomeSpotlight(episode, latest, favorite)).toMatchObject({
      heading: "Next episode",
      action: "Play episode",
      subtitle: "S2E1 · Arrival",
      href: "/watch/episode/4/?media=17",
      progress: null,
    });
  });

  it("offers a title page for the latest addition or a favorite when there is nothing to resume", () => {
    expect(selectTvHomeSpotlight(undefined, latest, favorite)).toMatchObject({
      heading: "Recently added",
      href: "/media/18/",
      detailsHref: null,
      progress: null,
    });
    expect(selectTvHomeSpotlight(undefined, undefined, favorite)).toMatchObject({
      heading: "From your favorites",
      href: "/media/19/",
    });
    expect(selectTvHomeSpotlight(undefined, undefined, undefined)).toBeNull();
  });
});
