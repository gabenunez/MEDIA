"use client";

import { useEffect, useState } from "react";
import { Heart, Play, Sparkles } from "lucide-react";
import { api, type Library, type LibraryDeck } from "@/lib/api";
import { routes } from "@/lib/routes";
import { BrowseLoadingSkeleton } from "@/lib/route-loading";
import {
  TvPageHeader,
  TvPageShell,
  tvPageMeta,
} from "@/components/tv/tv-page-header";
import { TvBrowseCard } from "@/components/tv/tv-see-all-tile";
import { LibraryIcon } from "@/components/navbar";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstContentItem } from "@/lib/tv-focus";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { useTvMode } from "@/lib/tv-mode";
import { TvGrid } from "@/components/tv/tv-row";
import { useOptionalScanStatus } from "@/components/scan-status-provider";
import { pendingDownloadTiles } from "@/lib/pending-downloads";
import { titleCountLabel } from "@/lib/pluralize";

export function BrowseView() {
  const isTv = useTvMode();
  const scanStatus = useOptionalScanStatus();
  const catalogRevision = scanStatus?.catalogRevision ?? 0;
  const pendingDownloads = scanStatus?.pendingDownloads ?? [];
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [decks, setDecks] = useState<LibraryDeck[]>([]);
  const [continueCount, setContinueCount] = useState(0);
  const [recentCount, setRecentCount] = useState(0);
  const [favoritesCount, setFavoritesCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useMarkTvBootReadyWhen(true);

  useDocumentTitle("Browse");

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      api.getLibraries(),
      api.getDecks(),
      api.getContinueWatching(1),
      api.getRecentlyAdded(1),
      isTv ? Promise.resolve(null) : api.getFavorites(1),
    ])
      .then(([libs, deckList, ongoing, recent, favorites]) => {
        if (!active) return;
        if (libs.status === "fulfilled") setLibraries(libs.value);
        if (deckList.status === "fulfilled") setDecks(deckList.value);
        if (ongoing.status === "fulfilled") setContinueCount(ongoing.value.total ?? ongoing.value.items.length);
        if (recent.status === "fulfilled") setRecentCount(recent.value.total ?? recent.value.items.length);
        if (favorites.status === "fulfilled") setFavoritesCount(favorites.value?.total ?? null);
        setLoading(false);
      });
    return () => { active = false; };
  }, [catalogRevision, isTv]);

  useEffect(() => {
    if (!isTv || loading) return;
    focusFirstContentItem();
  }, [isTv, loading]);

  if (loading) {
    return <BrowseLoadingSkeleton />;
  }

  const pendingTiles = pendingDownloadTiles(pendingDownloads);
  const recentTitleCount = recentCount + pendingTiles.length;
  const shortcutCount =
    (continueCount > 0 ? 1 : 0) + (recentTitleCount > 0 ? 1 : 0) + 1;
  const totalEntries = shortcutCount + decks.length + libraries.length;

  return (
    <TvPageShell>
      <TvPageHeader
        title="Browse"
        backHref={routes.home()}
        subtitle={tvPageMeta([`${totalEntries} collections`])}
      />

      <TvGrid browse>
        {continueCount > 0 && (
          <TvBrowseCard
            layout="grid"
            href={routes.continueWatching()}
            title="Continue Watching"
            detail={`${continueCount} in progress`}
            icon={
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent/15 text-accent">
                <Play className="h-6 w-6 fill-current" />
              </div>
            }
          />
        )}
        {recentTitleCount > 0 && (
          <TvBrowseCard
            layout="grid"
            href={routes.recentlyAdded()}
            title="Recently Added"
            detail={titleCountLabel(recentTitleCount)}
            icon={
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Sparkles className="h-6 w-6" />
              </div>
            }
          />
        )}
        <TvBrowseCard
          layout="grid"
          href={routes.favorites()}
          title="Favorites"
          detail={favoritesCount === null ? "Saved titles" : `${favoritesCount} saved`}
          icon={
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Heart className="h-6 w-6" />
            </div>
          }
        />
        {decks.map((deck) => (
          <TvBrowseCard
            layout="grid"
            key={`deck-${deck.id}`}
            href={routes.deck(deck.id)}
            title={deck.name}
            detail={[`Deck · ${titleCountLabel(deck.itemCount ?? 0)}`, ...(!isTv ? deck.libraryNames : [])].join(" · ")}
          />
        ))}
        {libraries.map((lib) => (
          <TvBrowseCard
            layout="grid"
            key={`library-${lib.id}`}
            href={routes.library(lib.id)}
            title={lib.name}
            detail={`${lib.type === "movies" ? "Movies" : "TV Shows"} · ${titleCountLabel((lib.itemCount ?? 0) + pendingTiles.filter((item) => item.libraryId === lib.id).length)}`}
            icon={
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <LibraryIcon type={lib.type} />
              </div>
            }
          />
        ))}
      </TvGrid>
    </TvPageShell>
  );
}
