"use client";

import { Loader2 } from "lucide-react";
import { useUpdateStatus } from "@/components/update-status-provider";
import { useProfiles } from "@/components/profile-provider";
import { isServerOwner } from "@/lib/profile-owner";
import { cn } from "@/lib/utils";

export function UpdateAvailableButton({ tvItem = false }: { tvItem?: boolean }) {
  const { status, loading, openModal } = useUpdateStatus();
  const { currentProfile } = useProfiles();

  if (
    !isServerOwner(currentProfile) ||
    loading ||
    !status?.updateAvailable ||
    !status.updateInProgress
  ) {
    return null;
  }

  const tvProps = tvItem
    ? ({ "data-tv-item": "", tabIndex: 0 } as const)
    : {};
  const label = status.updateProgress?.message ?? "Updating";

  return (
    <button
      type="button"
      onClick={openModal}
      {...tvProps}
      className={cn(
        "flex h-9 max-w-[12rem] items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/15",
        tvItem && "tv-focus-button outline-none",
      )}
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      <span className="truncate hidden sm:inline">{label}</span>
    </button>
  );
}
