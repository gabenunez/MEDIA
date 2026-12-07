"use client";

import { useCallback } from "react";
import { useFavoritesRouteFilter } from "@/lib/use-route-params";
import { api, type MediaItem } from "@/lib/api";
import type { PaginatedPageData } from "@/lib/server-api";
import { routes } from "@/lib/routes";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import { CatalogList } from "@/components/catalog/catalog-list";
import { TvPoster } from "@/components/tv/tv-poster";
import { useDocumentTitle } from "@/lib/use-document-title";

const filters = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "TV Shows" },
] as const;

export function FavoritesView({ initialPage }: { initialPage?: PaginatedPageData<MediaItem> | null }) {
  const filter = useFavoritesRouteFilter();
  useDocumentTitle(filter === "movie" ? "Favorite Films" : filter === "tv" ? "Favorite Series" : "Favorites");
  const load = useCallback((page: number) => api.getFavorites(page, filter === "all" ? undefined : filter), [filter]);

  return (
    <CatalogList
      key={filter}
      title="Favorites"
      initialPage={initialPage}
      loadPage={load}
      before={
        <nav aria-label="Filter favorites" data-tv-row="" data-tv-content-row="" data-tv-scroll-row="" data-tv-whole-row=""
          className="tv-collection-filters mb-5 flex flex-wrap gap-2 py-1">
          {filters.map((option) => (
            <TvFocusLink
              key={option.id}
              href={routes.favorites(option.id === "all" ? undefined : option.id)}
              variant="chip"
              selected={filter === option.id}
              aria-current={filter === option.id ? "page" : undefined}
              className="whitespace-nowrap px-5 py-2.5 text-base font-semibold"
            >
              {option.label}
            </TvFocusLink>
          ))}
        </nav>
      }
      describe={(total) => total ? `${total} saved` : undefined}
      empty={filter === "tv" ? "No favorite TV shows yet." : filter === "movie" ? "No favorite movies yet." : "No favorites yet."}
      emptyAction={{ href: routes.home(), label: "Browse home" }}
      renderItem={(item, index) => <TvPoster key={item.id} item={item} layout="grid" priority={index < 8} />}
    />
  );
}
