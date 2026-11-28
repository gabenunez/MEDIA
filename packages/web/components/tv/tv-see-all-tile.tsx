"use client";

import type { ReactNode } from "react";
import { LayoutGrid } from "lucide-react";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

interface TvSeeAllTileProps {
  href: string;
  label: string;
  detail?: string;
  className?: string;
  layout?: "poster" | "landscape";
}

/** Match the shelf's card shape and keep the shortcut in the remote's row order. */
export function TvSeeAllTile({ href, label, detail, className, layout = "poster" }: TvSeeAllTileProps) {
  return (
    <div className={cn("tv-poster-tile shrink-0", className)} data-tv-poster-layout={layout}>
      <TvFocusLink
        href={href}
        variant="poster"
        aria-label={label}
        className={layout === "landscape" ? "tv-landscape-link" : "w-[var(--tv-poster-width,7rem)]"}
      >
        <div className="tv-poster-art tv-see-all-art relative overflow-hidden rounded-lg">
          <div className="absolute inset-0 grid place-items-center" aria-hidden="true">
            <LayoutGrid className="h-8 w-8 text-primary" />
          </div>
        </div>
        <p className="tv-poster-title mt-2 line-clamp-2 font-semibold leading-snug">
          {label}
        </p>
        {detail ? (
          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{detail}</p>
        ) : null}
      </TvFocusLink>
    </div>
  );
}

interface TvBrowseCardProps {
  href: string;
  title: string;
  detail?: string;
  icon?: ReactNode;
  className?: string;
  layout?: "row" | "grid";
}

/** Wide browse card used in the home collections row and Browse grid. */
export function TvBrowseCard({
  href,
  title,
  detail,
  icon,
  className,
  layout = "row",
}: TvBrowseCardProps) {
  return (
    <TvFocusLink
      href={href}
      variant="card"
      className={cn(
        "rounded-xl bg-card p-4",
        layout === "grid" ? "flex min-h-[7rem] min-w-0 w-full flex-col justify-end" : "w-[14.5rem] shrink-0",
        className,
      )}
    >
      {icon ? <div className={cn("mb-2", layout === "grid" && "mr-auto")}>{icon}</div> : null}
      <p className={cn("text-base font-semibold", layout === "grid" ? "tv-catalog-title min-h-[2.6em]" : "truncate leading-snug")}>
        {title}
      </p>
      {detail ? (
        <p className="tv-catalog-meta mt-1 text-muted-foreground">{detail}</p>
      ) : null}
    </TvFocusLink>
  );
}
