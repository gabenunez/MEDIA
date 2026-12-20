"use client";

import { Download } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTvMode } from "@/lib/tv-mode";
import type { OfflineWatchType } from "@/lib/offline-storage";

export function DirectDownloadButton({
  fileId,
  type,
  size = "lg",
  className,
}: {
  fileId: number;
  type: OfflineWatchType;
  size?: "sm" | "lg" | "icon";
  className?: string;
}) {
  const isTvMode = useTvMode();
  if (isTvMode) return null;

  return (
    <Button
      variant="ghost"
      size={size}
      asChild
      className={cn("relative z-10", className)}
    >
      <a
        href={api.originalDownloadUrl(fileId, type)}
        download
        onClick={(event) => event.stopPropagation()}
        aria-label="Download original video"
        title="Download original video"
      >
        <Download className="h-4 w-4" />
        {size !== "icon" ? <span className="hidden sm:inline">Download</span> : null}
      </a>
    </Button>
  );
}
