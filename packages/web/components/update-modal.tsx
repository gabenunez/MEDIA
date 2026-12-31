"use client";

import {
  ArrowUpCircle,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { formatReleaseDate } from "@/lib/update-utils";
import { useUpdateStatus } from "@/components/update-status-provider";
import { useApplyUpdate } from "@/components/use-apply-update";
import { useProfiles } from "@/components/profile-provider";
import { isServerOwner } from "@/lib/profile-owner";
import { UpdateProgressPanel } from "@/components/update-progress-panel";
import { ReleaseNotes } from "@/components/release-notes";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function UpdateModal() {
  const { status, checking, refresh, dismissUpdateError, modalOpen, closeModal } = useUpdateStatus();
  const { applying, message, error, applyUpdate } = useApplyUpdate();
  const { currentProfile } = useProfiles();

  if (!isServerOwner(currentProfile) || !modalOpen) return null;

  const releaseDate = formatReleaseDate(status?.publishedAt ?? null);
  const progress = status?.updateProgress ?? null;
  const failed = progress?.phase === "failed";
  const showProgress = Boolean(progress && (status?.updateInProgress || failed));

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
      onClick={status?.updateInProgress ? undefined : closeModal}
    >
      <div
        className="media-dialog flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-5">
          <div>
            <h3 className="text-lg font-semibold">
              {failed ? "Update failed" : showProgress ? "Updating MEDIA!" : "Update available"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {failed
                ? "Your current version is still online. Copy the error below if you need help."
                : showProgress
                ? "MEDIA! stays online while the new release is built and promoted."
                : status?.latestVersion
                  ? `MEDIA! v${status.latestVersion} is ready to install`
                  : "Checking for the latest release..."}
            </p>
          </div>
          {!status?.updateInProgress ? (
            <Button variant="ghost" size="icon" onClick={closeModal}>
              <X className="h-4 w-4" />
            </Button>
          ) : null}
        </div>

        {showProgress && progress ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <UpdateProgressPanel
              progress={progress}
              onDismiss={failed ? () => {
                void dismissUpdateError().then(() => closeModal());
              } : undefined}
            />
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    Current:{" "}
                    <span className="text-primary">v{status?.currentVersion ?? "unknown"}</span>
                  </p>
                  {status?.latestVersion && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Latest: v{status.latestVersion}
                      {releaseDate ? ` · ${releaseDate}` : ""}
                    </p>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refresh(true)}
                  disabled={checking || applying}
                >
                  {checking ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  Refresh
                </Button>
              </div>

              {status?.latestReleaseName && (
                <p className="text-sm font-medium">{status.latestReleaseName}</p>
              )}

              <ReleaseNotes notes={status?.releaseNotes ?? null} scrollable />
            </div>

            <div className="shrink-0 space-y-3 bg-muted/20 px-5 py-4">
              {status?.updateAvailable && !status.updateInProgress && (
                <div className="flex flex-wrap gap-2">
                  {status.updateSupported ? (
                    <Button onClick={applyUpdate} disabled={applying}>
                      {applying ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowUpCircle className="h-4 w-4" />
                      )}
                      Update now
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      In-app updates are not available on this install. Use the shell updater or
                      Settings for manual upgrade steps.
                    </p>
                  )}
                  {status.releaseUrl && (
                    <Button variant="outline" asChild>
                      <a href={status.releaseUrl} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-4 w-4" />
                        Release notes
                      </a>
                    </Button>
                  )}
                </div>
              )}

              {message && <p className={cn("text-sm text-muted-foreground")}>{message}</p>}
              {error && <p className="text-sm text-red-400">{error}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
