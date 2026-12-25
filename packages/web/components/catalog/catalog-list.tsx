"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  TvEmptyState,
  TvPageHeader,
  TvPageShell,
  TvPagination,
} from "@/components/tv/tv-page-header";
import { TvFocusButton, TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvGrid } from "@/components/tv/tv-row";
import { CatalogGridCardsSkeleton } from "@/lib/route-loading";
import { useTvMode } from "@/lib/tv-mode";
import { focusTvItem } from "@/lib/tv-focus";
import { routes } from "@/lib/routes";
import type { PaginatedPageData } from "@/lib/server-api";
import { useOptionalScanStatus } from "@/components/scan-status-provider";

interface CatalogListProps<T> {
  title: string;
  backHref?: string;
  initialPage?: PaginatedPageData<T> | null;
  /** Temporary cards (for example active downloads) shown before persisted rows. */
  leadingItems?: T[];
  loadPage: (page: number) => Promise<PaginatedPageData<T>>;
  renderItem: (item: T, index: number) => ReactNode;
  describe?: (total: number) => string | undefined;
  before?: ReactNode;
  empty: string;
  emptyAction?: { href: string; label: string };
}

export function CatalogList<T extends { id: number }>({
  title,
  backHref = routes.home(),
  initialPage,
  leadingItems = [],
  loadPage,
  renderItem,
  describe,
  before,
  empty,
  emptyAction,
}: CatalogListProps<T>) {
  const isTv = useTvMode();
  const scanStatus = useOptionalScanStatus();
  const catalogRevision = scanStatus?.catalogRevision ?? 0;
  const seenRevision = useRef(catalogRevision);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    page: number;
    attempt: number;
    data: PaginatedPageData<T> | null;
  } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const paginationTrigger = useRef<Element | null>(null);
  const loadMarker = useRef<HTMLDivElement>(null);
  const moreRetryButton = useRef<HTMLButtonElement>(null);
  const focusAfterRetry = useRef<number | null>(null);
  const [moreAttempt, setMoreAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [appended, setAppended] = useState<{
    base: PaginatedPageData<T>;
    items: T[];
    nextPage: number | null;
    failedAttempt?: number;
  } | null>(null);

  useEffect(() => {
    if (seenRevision.current === catalogRevision) return;
    seenRevision.current = catalogRevision;
    setPage(1);
    setAppended(null);
    setAttempt((count) => count + 1);
  }, [catalogRevision]);
  const seed = page === 1 ? initialPage : null;
  const current = response?.page === page && response.attempt === attempt ? response : null;
  // Keep the current page visible while a scan-triggered refresh is in flight.
  const previousFirstPage = page === 1 ? response?.data ?? null : null;
  const data = seed ?? current?.data ?? previousFirstPage;
  const loading = !seed && !current && !previousFirstPage;
  const totalPages = data?.totalPages ?? response?.data?.totalPages ?? initialPage?.totalPages ?? 1;
  const more = appended?.base === data ? appended : null;
  const items = more?.items ?? data?.items ?? [];
  const nextPage = more ? more.nextPage : totalPages > 1 ? page + 1 : null;
  const moreFailed = more?.failedAttempt !== undefined;
  const visibleLeading = page === 1 ? leadingItems : [];
  const displayItems = [...visibleLeading, ...items];

  useEffect(() => {
    const marker = loadMarker.current;
    const viewport = marker?.closest("main[data-tv-scroll-viewport]");
    if (!isTv || !data || !nextPage || !marker || !viewport || more?.failedAttempt === moreAttempt) return;

    let active = true;
    let requested = false;
    let observer: IntersectionObserver | undefined;
    const existing = more?.items ?? data.items;
    const load = () => {
      if (requested) return;
      requested = true;
      observer?.disconnect();
      setLoadingMore(true);
      void loadPage(nextPage).then(
        (batch) => {
          if (!active) return;
          const seen = new Set(existing.map((item) => item.id));
          const added = batch.items.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
          if (moreRetryButton.current === document.activeElement) {
            focusAfterRetry.current = added.length ? existing.length : existing.length - 1;
          }
          setAppended({
            base: data,
            items: [...existing, ...added],
            nextPage: batch.items.length && nextPage < batch.totalPages ? nextPage + 1 : null,
          });
          setLoadingMore(false);
        },
        () => {
          if (!active) return;
          setAppended({ base: data, items: existing, nextPage, failedAttempt: moreAttempt });
          setLoadingMore(false);
        },
      );
    };

    if (more?.failedAttempt !== undefined) {
      load();
    } else {
      observer = new IntersectionObserver(([entry]) => {
        if (active && entry.isIntersecting) load();
      }, { root: viewport, rootMargin: `0px 0px ${Math.max(240, Math.round(viewport.clientHeight / 2))}px 0px` });
      observer.observe(marker);
    }
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [data, isTv, loadPage, more, moreAttempt, nextPage]);

  useLayoutEffect(() => {
    const index = focusAfterRetry.current;
    if (index === null) return;
    focusAfterRetry.current = null;
    const item = grid.current?.children[index]?.querySelector<HTMLElement>("[data-tv-item]");
    if (item) focusTvItem(item);
  }, [more]);

  useEffect(() => {
    if (seed) return;
    let active = true;
    void loadPage(page).then(
      (data) => { if (active) setResponse({ page, attempt, data }); },
      () => { if (active) setResponse({ page, attempt, data: null }); },
    );
    return () => { active = false; };
  }, [attempt, loadPage, page, seed]);

  useEffect(() => {
    if (loading) return;
    if (isTv) {
      const firstItem = grid.current?.querySelector<HTMLElement>("[data-tv-item]") ??
        results.current?.closest(".tv-page")?.querySelector<HTMLElement>("[data-tv-item][aria-current='page']") ??
        results.current?.querySelector<HTMLElement>("[data-tv-item]");
      if (firstItem) focusTvItem(firstItem);
    } else if (paginationTrigger.current && paginationTrigger.current === document.activeElement) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    }
    paginationTrigger.current = null;
  }, [isTv, loading, page]);

  return (
    <TvPageShell className="tv-collection-page">
      <TvPageHeader
        title={title}
        backHref={backHref}
        titleRef={heading}
        subtitle={data
          ? describe?.((data.total ?? data.items.length) + visibleLeading.length)
          : undefined}
      />
      {before}
      <div ref={results} aria-busy={loading}>
        {loading ? (
          <div role="status" aria-label="Loading titles">
            <CatalogGridCardsSkeleton />
          </div>
        ) : !data ? (
          <TvEmptyState action={
            <TvFocusButton className="min-h-11 px-4 font-semibold" onClick={() => setAttempt((count) => count + 1)}>
              Try again
            </TvFocusButton>
          }>
            Couldn’t load titles.
          </TvEmptyState>
        ) : displayItems.length === 0 ? (
          <TvEmptyState action={emptyAction || isTv ? (
            <TvFocusLink href={emptyAction?.href ?? backHref} className="inline-flex min-h-11 items-center px-4 font-semibold">
              {emptyAction?.label ?? (backHref === routes.home() ? "Back to Home" : "Browse collections")}
            </TvFocusLink>
          ) : undefined}>{empty}</TvEmptyState>
        ) : (
          <TvGrid ref={grid}>{displayItems.map(renderItem)}</TvGrid>
        )}
      </div>
      {isTv && displayItems.length > 0 && nextPage !== null && (
        <div ref={loadMarker} className="min-h-px">
          {moreFailed ? (
            <div data-tv-row="" data-tv-content-row="" data-tv-whole-row="" className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-muted-foreground">Couldn’t load more titles.</p>
              <TvFocusButton
                ref={moreRetryButton}
                aria-disabled={loadingMore || undefined}
                onClick={() => {
                  if (!loadingMore) setMoreAttempt((count) => count + 1);
                }}
                className="min-h-11 px-4 font-semibold"
              >
                {loadingMore ? "Retrying…" : "Try again"}
              </TvFocusButton>
            </div>
          ) : loadingMore ? (
            <p role="status" className="mt-3 text-muted-foreground">Loading more titles…</p>
          ) : null}
        </div>
      )}
      {!isTv && <TvPagination
        page={page}
        totalPages={totalPages}
        onPageChange={(nextPage) => {
          paginationTrigger.current = document.activeElement;
          setPage(nextPage);
        }}
      />}
    </TvPageShell>
  );
}
