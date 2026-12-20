"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { formatReleaseDate } from "@/lib/update-utils";
import { useUpdateStatus } from "@/components/update-status-provider";
import { useApplyUpdate } from "@/components/use-apply-update";
import { UpdateProgressPanel } from "@/components/update-progress-panel";
import { ReleaseNotes } from "@/components/release-notes";
import { Button } from "@/components/ui/button";
import { SettingsSection } from "@/components/settings-shell";
import { cn } from "@/lib/utils";

export function UpdateManager() {
  const { status, loading, checking, refresh } = useUpdateStatus();
  const { applying, message, error, applyUpdate } = useApplyUpdate();
  const [expanded, setExpanded] = useState(false);
  const hadAttention = useRef(false);

  const releaseDate = formatReleaseDate(status?.publishedAt ?? null);
  const needsAttention = Boolean(
    error || status?.updateAvailable || status?.updateInProgress || status?.updateCheckWarning,
  );
  const updateStatus = loading
    ? "Checking…"
    : status?.updateInProgress
      ? "Updating"
      : status?.updateAvailable
        ? status.latestVersion
          ? `v${status.latestVersion} available`
          : "Update available"
        : status?.updateCheckWarning
          ? "Check failed"
          : status?.latestVersion
            ? "Up to date"
            : "Unknown";

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  useEffect(() => {
    if (needsAttention && !hadAttention.current) setExpanded(true);
    hadAttention.current = needsAttention;
  }, [needsAttention]);

  return (
    <SettingsSection
      icon={ArrowUpCircle}
      title="Updates"
      collapsible
      open={expanded}
      onOpenChange={setExpanded}
      status={updateStatus}
      statusTone={needsAttention ? "attention" : status?.latestVersion ? "positive" : "neutral"}
    >
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking...
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">
                Current version:{" "}
                <span className="text-primary">v{status?.currentVersion ?? "unknown"}</span>
              </p>
              {status?.latestVersion && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Latest release: v{status.latestVersion}
                  {releaseDate ? ` · ${releaseDate}` : ""}
                </p>
              )}
              {status?.updateCheckWarning && (
                <p className="mt-1 text-xs text-accent">{status.updateCheckWarning}</p>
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
              Check for updates
            </Button>
          </div>

          {status?.updateInProgress && status.updateProgress ? (
            <UpdateProgressPanel progress={status.updateProgress} />
          ) : status?.updateInProgress ? (
            <div className="rounded-xl bg-primary/10 px-4 py-3 text-sm">
              <div className="flex items-center gap-2 font-medium text-primary">
                <Loader2 className="h-4 w-4 animate-spin" />
                Update in progress
              </div>
              <p className="mt-1 text-muted-foreground">
                MEDIA! is downloading, building, and restarting. This page may disconnect for a
                minute.
              </p>
            </div>
          ) : null}

          {status?.updateAvailable && !status.updateInProgress && (
            <div className="rounded-xl bg-accent/10 px-4 py-4">
              <p className="font-medium">
                Update available: v{status.latestVersion}
                {status.latestReleaseName ? `: ${status.latestReleaseName}` : ""}
              </p>
              <ReleaseNotes
                notes={status.releaseNotes ?? null}
                scrollable
                className="mt-3 bg-background/60"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                {status.updateSupported ? (
                  <Button onClick={applyUpdate} disabled={applying}>
                    {applying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowUpCircle className="h-4 w-4" />
                    )}
                    Update now
                  </Button>
                ) : status.container ? (
                  <p className="text-sm text-muted-foreground">
                    Running in Docker. Update with{" "}
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">
                      docker compose pull &amp;&amp; docker compose up -d
                    </code>
                    .
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    In-app updates are not available on this install. Use the shell updater
                    instead.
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
            </div>
          )}

          {status && !status.updateAvailable && !status.updateInProgress && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-accent" />
              {status.latestVersion ? (
                <>
                  You&apos;re on the latest release.
                  {status.releaseUrl && (
                    <>
                      {" "}
                      <a
                        href={status.releaseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:text-accent"
                      >
                        View release notes
                      </a>
                    </>
                  )}
                </>
              ) : (
                <>No published GitHub releases found yet.</>
              )}
            </div>
          )}

          {message && (
            <p className={cn("text-sm text-muted-foreground")}>{message}</p>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
      )}
    </SettingsSection>
  );
}
