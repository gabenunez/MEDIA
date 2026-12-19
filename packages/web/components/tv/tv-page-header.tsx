"use client";

import { useId, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TvFocusButton, TvFocusLink } from "@/components/tv/tv-focus-link";
import { PendingDownloadsStatus } from "@/components/pending-downloads-status";
import { ScanProgressBanner } from "@/components/scan-progress";
import { useOptionalScanStatus } from "@/components/scan-status-provider";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { focusTvItem, resetTvScrollPosition } from "@/lib/tv-focus";
import { routes } from "@/lib/routes";
import { useTvMode } from "@/lib/tv-mode";
import { cn } from "@/lib/utils";

/** Shared page frame — gutters match home rows. */
export function TvPageShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  // Collection content mounts after auth. Make it visible before a page
  // tries to focus the first tile on a cold launch or deep link.
  useLayoutEffect(() => markTvBootContentReady(), []);

  return <div className={cn("tv-page", className)}>{children}</div>;
}

export function TvEmptyState({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      data-tv-row=""
      data-tv-content-row=""
      className="tv-empty-state flex min-h-[40vh] flex-col items-center justify-center px-8 text-center"
    >
      <p className="text-xl font-semibold leading-snug text-muted-foreground">{children}</p>
      {action ? <div className="tv-empty-state-action mt-8 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function TvInfoPage({ title, children, browse = false }: {
  title: string;
  children: ReactNode;
  browse?: boolean;
}) {
  const home = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    markTvBootContentReady();
    if (home.current) focusTvItem(home.current);
  }, []);

  return (
    <TvPageShell>
      <TvPageHeader title={title} />
      <div data-tv-whole-row="" className="max-w-2xl space-y-3 rounded-2xl bg-card/80 p-5 text-lg leading-snug">
        {children}
        <nav data-tv-row="" data-tv-content-row="" data-tv-wrap-nav="" className="flex flex-wrap gap-2">
          <TvFocusLink ref={home} href={routes.home()} className="inline-flex min-h-11 items-center px-4">Back to Home</TvFocusLink>
          {browse && (
            <TvFocusLink href={routes.browse()} className="inline-flex min-h-11 items-center px-4">Browse collections</TvFocusLink>
          )}
        </nav>
      </div>
    </TvPageShell>
  );
}

/** Join header meta pieces ("208 titles"). */
export function tvPageMeta(
  parts: Array<string | false | null | undefined>,
): string | undefined {
  const text = parts.filter(Boolean).join(" · ");
  return text || undefined;
}

interface TvPageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  className?: string;
  backHref?: string;
  titleRef?: Ref<HTMLHeadingElement>;
  hideScanStatus?: boolean;
}

/** Catalog chrome: page title. Remote Back leaves the page. */
export function TvPageHeader({
  title,
  subtitle,
  className,
  backHref,
  titleRef,
  hideScanStatus = false,
}: TvPageHeaderProps) {
  const isTv = useTvMode();
  const scanStatus = useOptionalScanStatus();
  const activeScan = scanStatus?.activeScan ?? null;
  const pendingDownloads = scanStatus?.pendingDownloads ?? [];
  const showScanStatus = isTv && !hideScanStatus && Boolean(activeScan);
  return (
    <header data-tv-whole-row="" className={cn("mb-6", className)}>
      {!isTv && backHref && (
        <Link
          href={backHref}
          className="mb-3 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          {backHref === routes.home() ? "Home" : "Browse"}
        </Link>
      )}
      <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="tv-page-title">{title}</h1>
      {subtitle ? (
        <p className="mt-2 break-words text-base text-muted-foreground">{subtitle}</p>
      ) : null}
      {showScanStatus || pendingDownloads.length > 0 ? (
        <div className="tv-activity-inline-stack">
          {showScanStatus && activeScan ? (
            <ScanProgressBanner variant="inline" scan={activeScan} />
          ) : null}
          {pendingDownloads.length > 0 ? (
            <PendingDownloadsStatus variant="inline" items={pendingDownloads} />
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

interface TvSectionHeadingProps {
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
  id?: string;
  meta?: ReactNode;
}

export function TvSectionHeading({ children, className, icon, id, meta }: TvSectionHeadingProps) {
  return (
    <h2 id={id} className={cn("tv-section-heading", className)}>
      <span className="tv-section-heading-label">
        {icon ? <span className="tv-section-heading-icon" aria-hidden>{icon}</span> : null}
        <span className="min-w-0">{children}</span>
      </span>
      {meta ? <span className="tv-section-heading-meta">{meta}</span> : null}
    </h2>
  );
}

interface TvPaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
}

export function TvPagination({ page, totalPages, onPageChange, className }: TvPaginationProps) {
  const isTv = useTvMode();
  const statusId = useId();
  if (totalPages <= 1) return null;

  const changePage = (next: number) => {
    const viewport = isTv ? document.querySelector<HTMLElement>("main[data-tv-scroll-viewport]") : null;
    if (viewport) resetTvScrollPosition(viewport);
    onPageChange(next);
  };

  return (
    <nav
      aria-label="Pagination"
      data-tv-row=""
      data-tv-content-row=""
      data-tv-pagination=""
      className={cn("mt-8 flex flex-wrap items-center justify-center gap-2 pb-4 sm:gap-4", className)}
    >
      <TvFocusButton
        disabled={isTv && page <= 1}
        aria-disabled={page <= 1}
        aria-describedby={statusId}
        onClick={() => { if (page > 1) changePage(page - 1); }}
        className="inline-flex h-12 items-center justify-center gap-2 px-3 text-base font-semibold aria-disabled:opacity-40 sm:min-w-[9rem] sm:px-5"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" /> Previous
      </TvFocusButton>
      <span id={statusId} aria-live="polite" className="min-w-[3rem] text-center text-base tabular-nums text-muted-foreground sm:min-w-[5rem]">
        <span className="sr-only">Page </span>{page}<span aria-hidden="true"> / </span><span className="sr-only"> of </span>{totalPages}
      </span>
      <TvFocusButton
        disabled={isTv && page >= totalPages}
        aria-disabled={page >= totalPages}
        aria-describedby={statusId}
        onClick={() => { if (page < totalPages) changePage(page + 1); }}
        className="inline-flex h-12 items-center justify-center gap-2 px-3 text-base font-semibold aria-disabled:opacity-40 sm:min-w-[9rem] sm:px-5"
      >
        Next <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </TvFocusButton>
    </nav>
  );
}
