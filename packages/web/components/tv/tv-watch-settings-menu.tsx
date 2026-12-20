"use client";

import { Check } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function TvWatchSideSheet({
  children,
  className,
  onDismiss,
}: {
  children: ReactNode;
  className?: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div data-tv-watch-side-scrim="" className="absolute inset-0 bg-black/55" aria-hidden onClick={onDismiss} />
      <div
        data-tv-watch-side-sheet=""
        className={cn(
          "relative flex h-full w-[min(24rem,36vw)] min-w-[17rem] flex-col",
          "border-l-2 border-white/15 bg-[rgb(8_14_16)] shadow-2xl",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export interface TvWatchDrawerTab {
  id: string;
  label: string;
  icon?: ReactNode;
  selected: boolean;
  onSelect: () => void;
}

/** Full-height player menu used for audio, subtitles, appearance, and quality. */
export function TvWatchDrawer({
  title,
  description,
  currentLabel,
  backHint = "Back to close",
  tabs,
  leading,
  footer,
  children,
  className,
  onDismiss,
}: {
  title: string;
  description?: ReactNode;
  currentLabel?: ReactNode;
  backHint?: string;
  tabs?: TvWatchDrawerTab[];
  leading?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  onDismiss?: () => void;
}) {
  return (
    <TvWatchSideSheet className={cn("tv-watch-drawer", className)} onDismiss={onDismiss}>
      <aside
        data-tv-watch-menu=""
        data-tv-prefer-selected=""
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="tv-watch-drawer-panel flex h-full min-h-0 flex-col"
      >
        <header data-tv-watch-menu-header="" className="tv-watch-drawer-header">
          <div className="min-w-0">
            <h2>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <div className="tv-watch-drawer-header-meta">
            {currentLabel ? (
              <span className="tv-watch-drawer-current">
                <span className="tv-watch-drawer-current-dot" aria-hidden="true" />
                <span>{currentLabel}</span>
              </span>
            ) : null}
            <span className="tv-watch-drawer-back-hint">{backHint}</span>
          </div>
        </header>
        {tabs && tabs.length > 0 ? (
          <nav
            data-tv-row=""
            data-tv-content-row=""
            data-tv-wrap-nav=""
            data-tv-watch-tabs=""
            aria-label={`${title} sections`}
            className="tv-watch-drawer-tabs"
          >
            {tabs.map((tab) => (
              <TvFocusButton
                key={tab.id}
                variant="default"
                aria-current={tab.selected ? "page" : undefined}
                data-tv-watch-tab-active={tab.selected ? "" : undefined}
                onClick={tab.onSelect}
                className={cn("tv-watch-drawer-tab", tab.selected && "is-active")}
              >
                {tab.icon ? <span className="tv-watch-drawer-tab-icon" aria-hidden>{tab.icon}</span> : null}
                <span>{tab.label}</span>
                {tab.selected ? (
                  <Check className="tv-watch-drawer-tab-check" strokeWidth={2.5} aria-hidden="true" />
                ) : null}
              </TvFocusButton>
            ))}
          </nav>
        ) : null}
        {leading ? <div className="tv-watch-drawer-leading">{leading}</div> : null}
        <div data-tv-scroll-viewport="" className="tv-watch-drawer-scroll">
          {children}
        </div>
        {footer ? (
          <footer
            data-tv-row=""
            data-tv-content-row=""
            data-tv-wrap-nav=""
            className="tv-watch-drawer-footer"
          >
            {footer}
          </footer>
        ) : null}
      </aside>
    </TvWatchSideSheet>
  );
}

export function TvWatchMenuPanel({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <TvWatchSideSheet>
      <aside
        data-tv-watch-menu=""
        className={cn("flex h-full min-h-0 flex-col", className)}
      >
        <div
          data-tv-watch-menu-header=""
          className="shrink-0 border-b border-white/10 px-4 py-3"
        >
          <h2 className="watch-title truncate text-lg">{title}</h2>
          {description ? (
            <p className="mt-0.5 truncate text-sm text-white/55">{description}</p>
          ) : null}
        </div>
        <div data-tv-scroll-viewport="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {children}
        </div>
      </aside>
    </TvWatchSideSheet>
  );
}

export function TvWatchMenuSectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="tv-watch-menu-section-label px-1 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground first:pt-0">
      {children}
    </p>
  );
}

export function TvWatchMenuList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-tv-row=""
      data-tv-content-row=""
      data-tv-vertical=""
      data-tv-whole-list=""
      className={cn("flex flex-col gap-1", className)}
    >
      {children}
    </div>
  );
}

type TvWatchOptionProps = Omit<ComponentProps<typeof TvFocusButton>, "children"> & {
  code?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
};

/** Shared language/menu row: code tile, title, role badge, detail, checkmark. */
export function TvWatchOption({
  code,
  title,
  detail,
  badge,
  className,
  variant = "default",
  ...props
}: TvWatchOptionProps) {
  return (
    <TvFocusButton
      variant={variant}
      className={cn("tv-watch-option", className)}
      {...props}
    >
      {code != null ? <span className="tv-watch-option-code" aria-hidden="true">{code}</span> : null}
      <span className="tv-watch-option-copy">
        <span className="tv-watch-option-heading">
          <span className="tv-watch-option-title">{title}</span>
          {badge ? <span className="tv-watch-option-badge">{badge}</span> : null}
        </span>
        {detail ? <span className="tv-watch-option-detail">{detail}</span> : null}
      </span>
    </TvFocusButton>
  );
}

export function tvWatchMenuOptionClassName(extra?: string) {
  return cn("w-full rounded-xl px-4 py-3 text-left text-base", extra);
}

export function TvSubtitleTrackRow({
  code,
  title,
  detail,
  selected,
  removable,
  onSelect,
  onRemove,
}: {
  code: string;
  title: string;
  detail: string;
  selected: boolean;
  removable: boolean;
  onSelect: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      data-tv-row=""
      data-tv-subtitle-track-row=""
      className="tv-watch-track-row"
    >
      <TvWatchOption
        selected={selected}
        onClick={onSelect}
        data-tv-subtitle-track=""
        code={code}
        title={title}
        detail={detail}
        className="min-w-0 flex-1"
      />
      {removable ? (
        <TvFocusButton
          variant="default"
          onClick={onRemove}
          data-tv-subtitle-remove=""
          tabIndex={-1}
          aria-hidden="true"
          className="tv-subtitle-track-remove shrink-0"
        >
          Remove
        </TvFocusButton>
      ) : null}
    </div>
  );
}
