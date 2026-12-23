"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Search, X } from "lucide-react";
import { TMDB_IMAGE_BASE } from "@media-app/shared";
import {
  api,
  type MetadataSearchCandidate,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TvFocusButton, tvFocusRingClassName } from "@/components/tv/tv-focus-link";
import { TvWatchSideSheet } from "@/components/tv/tv-watch-settings-menu";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { cn } from "@/lib/utils";
import { focusFirstWatchMenuItem, focusTvItem } from "@/lib/tv-focus";
import { registerTvCatalogDialogBack } from "@/lib/tv-back";

function FixMatchPoster({
  poster,
  seed,
  mediaType,
}: {
  poster: string | null;
  seed: number;
  mediaType: "movie" | "tv";
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative h-[4.5rem] w-[3rem] shrink-0 overflow-hidden rounded-lg bg-muted">
      {poster && !failed ? (
        <MediaImage
          src={poster}
          alt=""
          width={48}
          height={72}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <MediaArtPlaceholder variant="poster" seed={seed} mediaType={mediaType} />
      )}
    </div>
  );
}

interface FixMatchDialogProps {
  open: boolean;
  onClose: () => void;
  mediaId: number;
  mediaType: "movie" | "tv";
  initialTitle: string;
  initialYear?: number | null;
  currentImdbId?: string | null;
  currentTmdbId?: number | null;
  onMatched: () => void;
  tv?: boolean;
}

function candidatePosterUrl(posterPath: string | null): string | null {
  if (!posterPath) return null;
  if (posterPath.startsWith("/api/") || posterPath.startsWith("http")) {
    return posterPath;
  }
  return `${TMDB_IMAGE_BASE}/w185${posterPath}`;
}

export function FixMatchDialog({
  open,
  onClose,
  mediaId,
  mediaType,
  initialTitle,
  initialYear,
  currentImdbId,
  currentTmdbId,
  onMatched,
  tv = false,
}: FixMatchDialogProps) {
  const [query, setQuery] = useState(initialTitle);
  const [year, setYear] = useState(
    initialYear != null ? String(initialYear) : "",
  );
  const [results, setResults] = useState<MetadataSearchCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && tv) return registerTvCatalogDialogBack(onClose);
  }, [open, tv, onClose]);

  useEffect(() => {
    if (!open) return;
    setQuery(initialTitle);
    setYear(initialYear != null ? String(initialYear) : "");
    setResults([]);
    setError(null);
    setApplyingId(null);
  }, [open, initialTitle, initialYear]);

  useEffect(() => {
    if (!open || !initialTitle.trim()) return;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.searchMetadata({
          query: initialTitle.trim(),
          year: initialYear ?? undefined,
          type: mediaType,
        });
        setResults(data.results);
        if (!data.results.length && initialYear != null) {
          // Wrong folder years (e.g. Beaches 1998) often miss — retry without year.
          const fallback = await api.searchMetadata({
            query: initialTitle.trim(),
            type: mediaType,
          });
          setResults(fallback.results);
          if (!fallback.results.length) {
            setError(
              "No listings found. Try another year, or paste an IMDb link (tt…).",
            );
          }
        } else if (!data.results.length) {
          setError(
            "No listings found. Try another year, or paste an IMDb link (tt…).",
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Search failed");
      } finally {
        setLoading(false);
      }
    })();
  }, [open, initialTitle, initialYear, mediaType]);

  useEffect(() => {
    if (!open || tv) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open, tv]);

  useEffect(() => {
    if (!open || !tv) return;
    requestAnimationFrame(() => {
      if (results.length > 0 && firstResultRef.current) {
        focusTvItem(firstResultRef.current);
        return;
      }
      if (!focusFirstWatchMenuItem()) {
        const button = searchButtonRef.current ?? closeButtonRef.current;
        if (button) focusTvItem(button);
      }
    });
  }, [open, tv, results.length, loading]);

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Enter a title or IMDb link");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const yearNum = year.trim() ? parseInt(year.trim(), 10) : undefined;
      const data = await api.searchMetadata({
        query: trimmed,
        year: yearNum && Number.isFinite(yearNum) ? yearNum : undefined,
        type: mediaType,
      });
      setResults(data.results);
      if (!data.results.length) {
        setError(
          "No listings found. Try another year, or paste an IMDb link (tt…).",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const applyMatch = async (candidate: MetadataSearchCandidate) => {
    setApplyingId(candidate.tmdbId);
    setError(null);
    try {
      await api.applyMediaMatch(mediaId, candidate.tmdbId);
      onMatched();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply match");
    } finally {
      setApplyingId(null);
    }
  };

  if (!open) return null;

  const currentLabel = [
    currentTmdbId ? `TMDB ${currentTmdbId}` : null,
    currentImdbId,
  ]
    .filter(Boolean)
    .join(" · ");
  const currentResult = results.find((result) => result.tmdbId === currentTmdbId) ??
    results.find((result) => result.imdbId != null && result.imdbId.toLowerCase() === currentImdbId?.toLowerCase());

  const form = (
    <>
      <p className={cn("text-muted-foreground", tv ? "text-base leading-relaxed" : "text-sm")}>
        Search by title, or paste an IMDb link / id to pin the correct listing.
        {currentLabel ? (
          <>
            {" "}
            Current: <span className="font-mono text-foreground/80">{currentLabel}</span>
          </>
        ) : (
          " This title isn’t matched yet."
        )}
      </p>

      <div
        className={cn("mt-4 grid gap-2", tv ? "grid-cols-1" : "sm:grid-cols-[1fr_6.5rem_auto]")}
        {...(tv ? { "data-tv-row": "", "data-tv-content-row": "", "data-tv-vertical": "", "data-tv-whole-list": "" } : {})}
      >
        <Input
          ref={searchInputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runSearch();
          }}
          placeholder="Beaches, or imdb.com/title/tt0094715"
          aria-label="Title or IMDb link"
          {...(tv
            ? {
                "data-tv-item": "",
                tabIndex: 0 as const,
                className: cn(tvFocusRingClassName, "h-14 text-lg"),
              }
            : {})}
        />
        <Input
          value={year}
          onChange={(e) => setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runSearch();
          }}
          placeholder="Year"
          inputMode="numeric"
          aria-label="Year"
          {...(tv
            ? {
                "data-tv-item": "",
                tabIndex: 0 as const,
                className: cn(tvFocusRingClassName, "h-14 text-lg"),
              }
            : {})}
        />
        {tv ? (
          <TvFocusButton
            ref={searchButtonRef}
            onClick={() => void runSearch()}
            disabled={loading}
            className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-semibold text-primary-foreground"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Search
          </TvFocusButton>
        ) : (
          <Button onClick={() => void runSearch()} disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Search
          </Button>
        )}
      </div>

      {error && (
        <p className="mt-3 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}

      <div
        className={cn("mt-4", !tv && "min-h-0 flex-1 overflow-y-auto")}
        {...(tv
          ? { "data-tv-row": "", "data-tv-content-row": "", "data-tv-vertical": "" }
          : {})}
      >
        {loading && results.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Searching…
          </div>
        ) : (
          <ul data-tv-whole-list={tv ? "" : undefined} className="flex flex-col gap-2 pb-2">
            {results.map((result, index) => {
              const poster = candidatePosterUrl(result.posterPath);
              const selected = result === currentResult;
              const applying = applyingId === result.tmdbId;
              const body = (
                <>
                  <FixMatchPoster poster={poster} seed={result.tmdbId} mediaType={result.type} />
                  <div className="min-w-0 flex-1 text-left">
                    <p className={cn("font-medium text-foreground", tv ? "break-words whitespace-normal" : "truncate")}>
                      {result.title}
                      {result.year != null ? (
                        <span className="ml-1.5 font-normal text-muted-foreground">
                          ({result.year})
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                      {result.imdbId ?? `TMDB ${result.tmdbId}`}
                    </p>
                    {result.overview && (
                      <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground/90">
                        {result.overview}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-muted-foreground">
                    {applying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : selected && !tv ? (
                      <Check className="h-4 w-4 text-primary" />
                    ) : null}
                  </div>
                </>
              );

              if (tv) {
                return (
                  <li key={result.tmdbId}>
                    <TvFocusButton
                      ref={index === 0 ? firstResultRef : undefined}
                      disabled={applyingId != null}
                      selected={selected}
                      onClick={() => void applyMatch(result)}
                      className="flex w-full items-start gap-4 rounded-xl border border-transparent bg-white/5 px-4 py-4"
                    >
                      {body}
                    </TvFocusButton>
                  </li>
                );
              }

              return (
                <li key={result.tmdbId}>
                  <button
                    type="button"
                    disabled={applyingId != null}
                    onClick={() => void applyMatch(result)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl bg-muted/30 px-3.5 py-3 text-left transition-colors hover:bg-muted/55",
                      selected && "bg-primary/12",
                      applyingId != null && "opacity-70",
                    )}
                  >
                    {body}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );

  if (tv) {
    return (
      <TvWatchSideSheet className="tv-media-side-sheet">
        <aside data-tv-watch-menu="" className="flex h-full min-h-0 flex-col">
          <div
            data-tv-row=""
            data-tv-watch-menu-header=""
            className="flex shrink-0 items-center justify-between gap-3 px-4 py-3"
          >
            <div>
              <h3 className="text-2xl font-semibold">Fix match</h3>
              <p className="mt-1 text-base text-muted-foreground">Pick the right listing</p>
            </div>
            <TvFocusButton
              ref={closeButtonRef}
              onClick={onClose}
              aria-label="Close"
              className="rounded-xl bg-muted/45 px-4 py-3"
            >
              <X className="h-5 w-5" />
            </TvFocusButton>
          </div>
          <div data-tv-scroll-viewport="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{form}</div>
        </aside>
      </TvWatchSideSheet>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-label="Fix match"
        className="media-dialog flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold">Fix match</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Correct the IMDb / TMDB listing for this file
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-5 py-4">{form}</div>
      </div>
    </div>
  );
}
