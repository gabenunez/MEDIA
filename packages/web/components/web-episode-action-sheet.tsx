"use client";

import { useEffect, useRef } from "react";
import { Check, RotateCcw } from "lucide-react";
import { DirectDownloadButton } from "@/components/direct-download-button";
import { routes } from "@/lib/routes";
import { START_FROM_BEGINNING_LABEL } from "@/lib/utils";

export function WebEpisodeActionSheet({
  fileId,
  mediaId,
  seasonNumber,
  episodeNumber,
  episodeTitle,
  watched,
  canRestart,
  onToggleWatched,
  onClose,
}: {
  fileId: number;
  mediaId: number;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  watched: boolean;
  canRestart: boolean;
  onToggleWatched: () => void;
  onClose: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sheetRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="web-episode-sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="web-episode-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Episode ${episodeNumber} actions`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="web-episode-sheet-head">
          <p className="web-episode-sheet-kicker">
            Season {seasonNumber} · Episode {episodeNumber}
          </p>
          <p className="web-episode-sheet-title">{episodeTitle}</p>
        </div>
        <div className="web-episode-sheet-actions">
          <DirectDownloadButton
            fileId={fileId}
            type="episode"
            label="Download episode"
            onClick={onClose}
            className="web-episode-sheet-action is-primary"
          />
          {canRestart && (
            <a
              href={routes.watchFromStart("episode", fileId, mediaId)}
              className="web-episode-sheet-action"
              onClick={onClose}
            >
              <RotateCcw aria-hidden="true" />
              {START_FROM_BEGINNING_LABEL}
            </a>
          )}
          <button
            type="button"
            className="web-episode-sheet-action"
            onClick={() => {
              onToggleWatched();
              onClose();
            }}
          >
            <Check aria-hidden="true" />
            {watched ? "Mark as unwatched" : "Mark as watched"}
          </button>
        </div>
      </div>
    </div>
  );
}
