"use client";

import { Check, EyeOff, Loader2 } from "lucide-react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function TvWatchedButton({
  watched,
  saving,
  onToggle,
  compact = false,
}: {
  watched: boolean;
  saving: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <TvFocusButton
      type="button"
      aria-disabled={saving || undefined}
      aria-busy={saving || undefined}
      onClick={onToggle}
      aria-pressed={watched}
      aria-label="Watched"
      title={compact ? (watched ? "Mark as unwatched" : "Mark as watched") : undefined}
      className={cn(
        "inline-flex items-center whitespace-nowrap !gap-2 !text-sm",
        compact ? "justify-center" : "min-w-40 !px-4 !py-2",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full",
          saving && "text-muted-foreground",
          watched && !saving && "bg-accent text-accent-foreground",
        )}
      >
        {saving ? <Loader2 className="size-4 motion-safe:animate-spin" /> : watched
          ? <Check className="size-3.5" strokeWidth={3} />
          : <EyeOff className="size-5" />}
      </span>
      {saving ? "Saving…" : compact || watched ? "Watched" : "Mark watched"}
    </TvFocusButton>
  );
}
