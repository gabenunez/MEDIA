"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  TvEmptyState,
  TvPageHeader,
  TvPageLoading,
  TvPageShell,
  TvPagination,
} from "@/components/tv/tv-page-header";
import { TvFocusButton, TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvGrid } from "@/components/tv/tv-row";
import { useTvMode } from "@/lib/tv-mode";
import { focusTvItem } from "@/lib/tv-focus";
import { routes } from "@/lib/routes";
import type { PaginatedPageData } from "@/lib/server-api";

interface CatalogListProps<T> {
  title: string;
  backHref?: string;
  initialPage?: PaginatedPageData<T> | null;
  loadPage: (page: number) => Promise<PaginatedPageData<T>>;
  renderItem: (item: T, index: number) => ReactNode;
  describe?: (total: number) => string | undefined;
  before?: ReactNode;
  empty: string;
  emptyAction?: { href: string; label: string };
}

export function CatalogList<T>({
  title,
  backHref = routes.home(),
  initialPage,
  loadPage,
  renderItem,
  describe,
  before,
  empty,
  emptyAction,
}: CatalogListProps<T>) {
  const isTv = useTvMode();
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
  const seed = page === 1 ? initialPage : null;
  const current = response?.page === page && response.attempt === attempt ? response : null;
  const data = seed ?? current?.data;
  const loading = !seed && !current;
  const totalPages = data?.totalPages ?? response?.data?.totalPages ?? initialPage?.totalPages ?? 1;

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
    <TvPageShell>
      <TvPageHeader
        title={title}
        backHref={backHref}
        titleRef={heading}
        subtitle={data ? describe?.(data.total ?? data.items.length) : undefined}
      />
      {before}
      <div ref={results} aria-busy={loading}>
        {loading ? (
          <TvPageLoading />
        ) : !data ? (
          <TvEmptyState action={
            <TvFocusButton className="min-h-11 px-4 font-semibold" onClick={() => setAttempt((count) => count + 1)}>
              Try again
            </TvFocusButton>
          }>
            Couldn’t load titles.
          </TvEmptyState>
        ) : data.items.length === 0 ? (
          <TvEmptyState action={emptyAction || isTv ? (
            <TvFocusLink href={emptyAction?.href ?? backHref} className="inline-flex min-h-11 items-center px-4 font-semibold">
              {emptyAction?.label ?? (backHref === routes.home() ? "Back to Home" : "Browse collections")}
            </TvFocusLink>
          ) : undefined}>{empty}</TvEmptyState>
        ) : (
          <TvGrid ref={grid}>{data.items.map(renderItem)}</TvGrid>
        )}
      </div>
      <TvPagination
        page={page}
        totalPages={totalPages}
        onPageChange={(nextPage) => {
          paginationTrigger.current = document.activeElement;
          setPage(nextPage);
        }}
      />
    </TvPageShell>
  );
}
