import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe("shared web and TV media detail", () => {
  const client = readFileSync(path.join(webRoot, "app/media/client.tsx"), "utf8");
  const mediaView = readFileSync(
    path.join(webRoot, "components/tv/views/media-view.tsx"),
    "utf8",
  );
  const watchClient = readFileSync(
    path.join(webRoot, "app/watch/client.tsx"),
    "utf8",
  );

  it("renders the desktop detail page through the same view as TV", () => {
    expect(client).toContain("MediaDetailView");
    expect(client).not.toContain("MediaDesktopSeasons");
    expect(client).not.toContain("MediaHero");
    expect(mediaView).toContain("export function MediaDetailView");
  });

  it("keeps theme music out of the media page chrome while retaining playback", () => {
    expect(mediaView).toContain("ref={moreButton}");
    expect(mediaView).not.toContain("ThemeMusicPageControl");
    expect(mediaView).not.toContain("tv-media-theme-control");
    expect(mediaView).not.toContain("Theme music");
    expect(mediaView).toContain("<ThemeMusicProvider mediaId={media.id}>");
  });

  it("keeps episode still, title, and playback alternatives in the shared row", () => {
    const playAt = mediaView.indexOf("data-tv-episode-play=");
    const linkAt = mediaView.lastIndexOf("<TvFocusLink", playAt);
    const linkEnd = mediaView.indexOf("</TvFocusLink>", linkAt);
    const actionsAt = mediaView.indexOf("<TvEpisodeActions", linkEnd);
    expect(playAt).toBeGreaterThan(-1);
    expect(mediaView.slice(linkAt, linkEnd)).toContain("ep.stillPath");
    expect(mediaView.slice(linkAt, linkEnd)).toContain("<EpisodeStillArtwork");
    expect(mediaView.slice(linkAt, linkEnd)).toContain("episodeId={ep.id}");
    expect(mediaView.slice(linkAt, linkEnd)).toContain("{ep.title");
    expect(mediaView.slice(linkAt, linkEnd)).toContain("tv-media-episode-progress");
    expect(actionsAt).toBeGreaterThan(linkEnd);
    expect(mediaView.slice(actionsAt, actionsAt + 500)).toContain("interactive={web}");
    expect(mediaView.slice(actionsAt, actionsAt + 500)).toContain("episodeNumber={ep.episodeNumber}");
  });

  it("keeps Cast and the other watch utilities inside a two-row phone layout", () => {
    expect(watchClient).toContain("flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4");
    expect(watchClient).toContain("flex w-full shrink-0 flex-wrap items-center justify-between gap-1 sm:w-auto sm:flex-nowrap sm:justify-start");
    const castAt = watchClient.indexOf("<CastButton onCast={handleCast}");
    const airPlayAt = watchClient.indexOf("<AirPlayButton", castAt);
    const fullscreenAt = watchClient.indexOf('label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}', castAt);
    expect(castAt).toBeGreaterThan(-1);
    expect(airPlayAt).toBeGreaterThan(castAt);
    expect(watchClient.slice(airPlayAt, airPlayAt + 180)).toContain("videoRef={videoRef}");
    expect(watchClient.slice(airPlayAt, airPlayAt + 180)).toContain("slot={activeVideoSlot}");
    expect(fullscreenAt).toBeGreaterThan(airPlayAt);
  });

  it("shows Cast on phones only once the SDK reports a usable device", () => {
    const castButton = readFileSync(
      path.join(webRoot, "components/cast-button.tsx"),
      "utf8",
    );
    expect(castButton).toContain('(discovering || noDevices) && "hidden sm:block"');
    expect(castButton).toContain("disabled={disabled || loading || connecting || discovering || noDevices}");
  });

  it("places the web movie download inside the More menu", () => {
    const moreMenuAt = mediaView.indexOf('{titleMenu === "more" &&');
    const actionsAt = mediaView.indexOf('className="tv-media-actions"');
    const actionsEnd = mediaView.indexOf("{movieProgress &&", actionsAt);
    const movieDownloadAt = mediaView.indexOf("<DirectDownloadButton", moreMenuAt);
    expect(moreMenuAt).toBeGreaterThan(-1);
    expect(movieDownloadAt).toBeGreaterThan(moreMenuAt);
    expect(mediaView.slice(movieDownloadAt, movieDownloadAt + 300)).toContain("fileId={movieFile.id}");
    expect(mediaView.slice(movieDownloadAt, movieDownloadAt + 300)).toContain('type="movie"');
    expect(actionsEnd).toBeGreaterThan(actionsAt);
    expect(mediaView.slice(actionsAt, actionsEnd)).not.toContain("<DirectDownloadButton");
  });

  it("uses the shared 10-second and 30-second arrows in web player controls", () => {
    expect(watchClient).toContain('<TvWatchIcon icon="back" seconds={10} className="h-6 w-6" />');
    expect(watchClient).toContain('<TvWatchIcon icon="forward" seconds={30} className="h-6 w-6" />');
    expect(watchClient).not.toContain("SkipBack");
    expect(watchClient).not.toContain("SkipForward");
  });

  it("uses integrated episode actions and a touch overflow sheet on web", () => {
    const episodeActionsAt = mediaView.indexOf("<TvEpisodeActions");
    const episodeActionsEnd = mediaView.indexOf("/>", episodeActionsAt);
    const overflowAt = mediaView.indexOf('className="tv-episode-overflow"', episodeActionsEnd);
    expect(episodeActionsEnd).toBeGreaterThan(episodeActionsAt);
    expect(overflowAt).toBeGreaterThan(episodeActionsEnd);
    expect(mediaView.slice(overflowAt, overflowAt + 500)).toContain('aria-haspopup="dialog"');
    expect(mediaView).toContain("<WebEpisodeActionSheet");
    expect(mediaView).not.toContain('className="tv-episode-action tv-episode-download"');
  });

  it("does not render the direct download action in the player", () => {
    expect(watchClient).not.toContain("DirectDownloadButton");
    expect(watchClient).not.toContain("Download original video");
  });

  it("uses arrow-driven season navigation on web while keeping the TV row", () => {
    expect(mediaView).toContain("<WebSeasonPicker");
    expect(mediaView).toContain("completedSeasonIds={fullyWatchedSeasonIds}");
    expect(mediaView).toContain('data-tv-media-seasons=""');
    const picker = readFileSync(
      path.join(webRoot, "components/web-season-picker.tsx"),
      "utf8",
    );
    expect(picker).toContain("carouselFitLayout");
    expect(picker).toContain("fitCards: true");
    const css = readFileSync(path.join(webRoot, "app/globals.css"), "utf8");
    expect(css).toContain("[data-tv-choice][data-tv-complete] > .tv-choice-mark");
    expect(css).toContain(
      ".catalog-ui .web-season-row [data-tv-item].tv-focus-chip[data-tv-selected] {",
    );
    expect(css).toContain(
      ".catalog-ui .web-season-row [data-tv-choice][data-tv-selected]:not([data-tv-complete]) > .tv-choice-mark {",
    );
    expect(css).toContain(".catalog-ui [data-tv-episode-row]:hover .tv-media-episode");
    expect(css).not.toMatch(
      /\[data-tv-episode-row\]:is\(:hover,\s*:focus-within\)\s+\.tv-media-episode\s*\{/,
    );
  });
});
