"use client";

import { useCallback, useEffect, useState } from "react";
import { useLibraryRouteContext } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import { api } from "@/lib/api";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";
import { CatalogList } from "@/components/catalog/catalog-list";
import { TvEmptyState, TvPageHeader, TvPageShell, tvPageMeta } from "@/components/tv/tv-page-header";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvPoster } from "@/components/tv/tv-poster";
import { useDocumentTitle } from "@/lib/use-document-title";
import { routes } from "@/lib/routes";
import { useOptionalScanStatus } from "@/components/scan-status-provider";
import { pendingDownloadTile } from "@/lib/pending-downloads";
import { titleCountLabel } from "@/lib/pluralize";

export function LibraryView() {
  const isClient = useIsClient();
  const { libraryId, deckId } = useLibraryRouteContext();
  if (deckId > 0) return <Collection key={`deck:${deckId}`} kind="deck" id={deckId} />;
  if (libraryId > 0) return <Collection key={`library:${libraryId}`} kind="library" id={libraryId} />;
  if (!isClient) return <PosterGridLoadingSkeleton />;
  return (
    <TvPageShell>
      <TvPageHeader title="Collection not found" backHref={routes.browse()} />
      <TvEmptyState action={
        <TvFocusLink href={routes.browse()} className="inline-flex min-h-11 items-center px-4 font-semibold">
          Browse collections
        </TvFocusLink>
      }>This library or deck does not exist.</TvEmptyState>
    </TvPageShell>
  );
}

function Collection({ kind, id }: { kind: "deck" | "library"; id: number }) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState("");
  const scanStatus = useOptionalScanStatus();
  const pendingDownloads = scanStatus?.pendingDownloads ?? [];
  const label = kind === "deck" ? "Deck" : "Library";
  const title = name || label;
  useDocumentTitle(title);

  useEffect(() => {
    let active = true;
    if (kind === "deck") {
      void api.getDeck(id).then((deck) => {
        if (!active) return;
        setName(deck.name);
        setMembers(deck.libraryNames.join(", "));
      }, () => {});
    } else {
      void api.getLibraries().then((libraries) => {
        if (active) setName(libraries.find((library) => library.id === id)?.name ?? "");
      }, () => {});
    }
    return () => { active = false; };
  }, [id, kind]);

  const load = useCallback(
    (page: number) => kind === "deck" ? api.getDeckItems(id, page) : api.getLibraryItems(id, page),
    [id, kind],
  );
  const pendingTiles = kind === "library"
    ? pendingDownloads
      .filter((item) => item.libraryId === id)
      .map(pendingDownloadTile)
    : [];

  return (
    <CatalogList
      title={title}
      backHref={routes.browse()}
      leadingItems={pendingTiles}
      loadPage={load}
      describe={(total) => tvPageMeta([label, members, titleCountLabel(total)])}
      empty="No titles here yet."
      renderItem={(item, index) => <TvPoster key={item.id} item={item} layout="grid" priority={index < 8} />}
    />
  );
}
