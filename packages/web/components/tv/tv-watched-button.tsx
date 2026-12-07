"use client";

import { Check, Loader2 } from "lucide-react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function TvWatchedButton({
  watched,
  saving,
  onToggle,
}: {
  watched: boolean;
  saving: boolean;
  onToggle: () => void;
}) {
  return (
    <TvFocusButton
      type="button"
      aria-disabled={saving || undefined}
      aria-busy={saving || undefined}
      onClick={onToggle}
      aria-pressed={watched}
      aria-label="Watched"
      className="inline-flex min-w-40 items-center whitespace-nowrap !gap-2 !px-4 !py-2 !text-sm"
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full",
          saving ? "text-muted-foreground" : watched
            ? "bg-accent text-accent-foreground"
            : "border-2 border-muted-foreground/75",
        )}
      >
        {saving ? <Loader2 className="size-4 motion-safe:animate-spin" /> : watched
          ? <Check className="size-3.5" strokeWidth={3} />
          : null}
      </span>
      {saving ? "Saving…" : watched ? "Watched" : "Mark watched"}
    </TvFocusButton>
  );
}
