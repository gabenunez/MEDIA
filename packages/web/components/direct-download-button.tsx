"use client";

import type { ComponentProps } from "react";
import { Download } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { OfflineWatchType } from "@/lib/offline-storage";

type DirectDownloadButtonProps = Omit<
  ComponentProps<"a">,
  "children" | "download" | "href"
> & {
  fileId: number;
  type: OfflineWatchType;
  label?: string;
  iconOnly?: boolean;
};

export function DirectDownloadButton({
  fileId,
  type,
  label = "Download",
  iconOnly = false,
  className,
  onClick,
  ...props
}: DirectDownloadButtonProps) {
  return (
    <a
      {...props}
      href={api.originalDownloadUrl(fileId, type)}
      download
      onClick={(event) => {
        event.stopPropagation();
        onClick?.(event);
      }}
      aria-label={props["aria-label"] ?? label}
      title={props.title ?? label}
      className={cn("relative z-10", className)}
    >
      <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
      {iconOnly ? null : <span>{label}</span>}
    </a>
  );
}
