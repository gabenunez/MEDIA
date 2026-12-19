import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ActivityStatusVariant = "web" | "tv" | "inline";

/**
 * Shared read-only activity notice used by downloads and library scans.
 * TV variants deliberately stay outside the D-pad focus graph.
 */
export function ActivityStatusNotice({
  variant,
  statusLabel,
  title,
  titleSuffix,
  progress,
  className,
}: {
  variant: ActivityStatusVariant;
  statusLabel: string;
  title: ReactNode;
  titleSuffix?: ReactNode;
  progress?: number;
  className?: string;
}) {
  if (variant === "inline") {
    return (
      <div
        className={cn("tv-activity-inline", className)}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <LoaderCircle
          className="tv-activity-icon motion-safe:animate-spin"
          aria-hidden="true"
        />
        <span>{statusLabel}</span>
        <span className="tv-activity-inline-title">
          {title}
          {titleSuffix}
        </span>
      </div>
    );
  }

  if (variant === "tv") {
    return (
      <div
        className={cn("tv-activity-notice", className)}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <LoaderCircle
          className="tv-activity-icon motion-safe:animate-spin"
          aria-hidden="true"
        />
        <div className="tv-activity-copy">
          <p className="tv-activity-status">{statusLabel}</p>
          <p className="tv-activity-title">
            {title}
            {titleSuffix ? <span>{titleSuffix}</span> : null}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl bg-card/70 text-card-foreground",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {title}
            {titleSuffix ? (
              <span className="font-normal text-muted-foreground">{titleSuffix}</span>
            ) : null}
          </p>
          <p className="truncate text-xs text-muted-foreground">{statusLabel}</p>
        </div>
      </div>
      {progress !== undefined ? (
        <div className="h-1 bg-primary/15" aria-hidden="true">
          <div
            className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out"
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
