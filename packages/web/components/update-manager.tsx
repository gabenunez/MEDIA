"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { formatReleaseDate, summarizeReleaseNotes } from "@/lib/update-utils";
import { useUpdateStatus } from "@/components/update-status-provider";
import { useApplyUpdate } from "@/components/use-apply-update";
import { UpdateProgressPanel } from "@/components/update-progress-panel";
import { ReleaseNotes } from "@/components/release-notes";
import { Button } from "@/components/ui/button";
import { SettingsSection } from "@/components/settings-shell";
import { cn } from "@/lib/utils";

export function UpdateManager() {
  const { status, loading, checking, refresh, setIncludeBetaReleases, dismissUpdateError } = useUpdateStatus();
  const { applying, message, error, applyUpdate } = useApplyUpdate();
  const [savingBetaPreference, setSavingBetaPreference] = useState(false);
  const [optimisticBetaPreference, setOptimisticBetaPreference] = useState<boolean | null>(null);
  const [betaPreferenceMessage, setBetaPreferenceMessage] = useState<string | null>(null);

  const releaseDate = formatReleaseDate(status?.publishedAt ?? null);
  const releasePreview = summarizeReleaseNotes(status?.releaseNotes ?? null);
  const releaseName = status?.latestReleaseName?.trim();
  const versionLabel = status?.latestVersion ? `v${status.latestVersion}` : null;
  const updateCardTitle = versionLabel
    ? releaseName && releaseName.toLowerCase().includes(versionLabel.toLowerCase())
      ? `${releaseName} is ready`
      : `${status?.latestIsPrerelease ? "Beta update" : "MEDIA!"} ${versionLabel} is ready`
    : "Update ready";
  const includeBetaReleases =
    optimisticBetaPreference ?? status?.includeBetaReleases ?? false;
  const onNewerBuild = Boolean(
    status?.latestVersion &&
    status.currentVersion !== status.latestVersion &&
    !status.updateAvailable,
  );
  const failedProgress = status?.updateProgress?.phase === "failed";
  const needsAttention = Boolean(
    error || status?.updateAvailable || status?.updateInProgress || failedProgress || status?.updateCheckWarning,
  );
  const updateStatus = loading
    ? "Checking…"
    : failedProgress
      ? "Update failed"
      : status?.updateInProgress
      ? "Updating"
      : status?.updateAvailable
        ? status.latestVersion
          ? `${status.latestIsPrerelease ? "Beta " : ""}v${status.latestVersion} available`
          : "Update available"
        : status?.updateCheckWarning
          ? "Check failed"
          : status?.latestVersion
            ? onNewerBuild
              ? "Newer build"
              : "Up to date"
            : "Unknown";

  useEffect(() => {
    setOptimisticBetaPreference(null);
  }, [status?.includeBetaReleases]);

  const handleBetaPreference = async (enabled: boolean) => {
    if (savingBetaPreference) return;
    setSavingBetaPreference(true);
    setOptimisticBetaPreference(enabled);
    setIncludeBetaReleases(enabled);
    setBetaPreferenceMessage(null);
    try {
      const result = await api.saveUpdateSettings(enabled);
      setOptimisticBetaPreference(result.includeBetaReleases);
      setIncludeBetaReleases(result.includeBetaReleases);
      setBetaPreferenceMessage(
        result.includeBetaReleases
          ? "Beta releases enabled. Checking for the newest beta build."
          : "Beta releases disabled. Showing stable releases only.",
      );
      await refresh(true);
    } catch (err) {
      setOptimisticBetaPreference(null);
      setIncludeBetaReleases(!enabled);
      setBetaPreferenceMessage(
        err instanceof Error ? err.message : "Failed to save update preference",
      );
    } finally {
      setSavingBetaPreference(false);
    }
  };

  return (
    <SettingsSection
      icon={ArrowUpCircle}
      title="Updates"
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
                  {status.latestIsPrerelease
                    ? "Latest beta"
                    : includeBetaReleases
                      ? "Latest release"
                      : "Latest stable release"}
                  : v{status.latestVersion}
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
              className="h-11 w-full sm:h-9 sm:w-auto"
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

          {status?.container ? (
            <div className="rounded-xl bg-muted/25 px-4 py-3 text-sm" data-docker-update-note>
              <p className="font-medium">Running in Docker</p>
              <p className="mt-1 text-muted-foreground">
                Update from the folder containing your compose file:
              </p>
              <code className="mt-2 block overflow-x-auto rounded-lg bg-background/70 px-3 py-2 font-mono text-xs text-foreground">
                docker compose pull &amp;&amp; docker compose up -d
              </code>
            </div>
          ) : null}

          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-muted/25 px-4 py-3 text-sm">
            <input
              type="checkbox"
              checked={includeBetaReleases}
              disabled={savingBetaPreference || loading || status?.updateInProgress}
              onChange={(event) => void handleBetaPreference(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Beta releases</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                Include prerelease builds when checking for updates. Beta builds may be less stable.
              </span>
            </span>
            {savingBetaPreference ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
            ) : null}
          </label>
          {betaPreferenceMessage ? (
            <p className="text-sm text-muted-foreground">{betaPreferenceMessage}</p>
          ) : null}

          {status?.updateProgress && (status.updateInProgress || failedProgress) ? (
            <UpdateProgressPanel
              progress={status.updateProgress}
              onDismiss={failedProgress ? () => void dismissUpdateError() : undefined}
            />
          ) : status?.updateInProgress ? (
            <div className="rounded-xl bg-primary/10 px-4 py-3 text-sm">
              <div className="flex items-center gap-2 font-medium text-primary">
                <Loader2 className="h-4 w-4 animate-spin" />
                Update in progress
              </div>
              <p className="mt-1 text-muted-foreground">
                MEDIA! is downloading, building, and promoting the new release. The current
                version stays online while this completes.
              </p>
            </div>
          ) : null}

          {status?.updateAvailable && !status.updateInProgress && (
            <div className="rounded-xl bg-accent/10 px-4 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{updateCardTitle}</p>
                <span className="inline-flex h-5 items-center rounded-full bg-accent/15 px-2 text-[10px] font-bold uppercase tracking-[0.08em] text-accent">
                  {status.latestIsPrerelease ? "Beta" : "Stable"}
                </span>
              </div>
              <ReleaseNotes
                notes={releasePreview}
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
                    Pull and recreate the Docker container using the command above.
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
            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span className="min-w-0 break-words">
                {status.latestVersion ? (
                  <>
                    {onNewerBuild
                      ? "You're on a newer build than the latest stable release."
                      : `You're on the latest ${includeBetaReleases ? "build" : "release"}.`}
                    {status.releaseUrl ? (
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
                    ) : null}
                  </>
                ) : (
                  "No published releases found yet."
                )}
              </span>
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
