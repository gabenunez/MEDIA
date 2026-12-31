"use client";

import { useEffect, useMemo, useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import {
  api,
  type AliasCandidate,
  type AliasScanResult,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { FolderPicker } from "@/components/folder-picker";
import { SettingsSection } from "@/components/settings-shell";
import { useScanStatus } from "@/components/scan-status-provider";
import {
  formatBytes,
  groupPendingDownloads,
  summarizePendingDownloads,
} from "@/lib/pending-downloads";

function candidateLabel(item: AliasCandidate): string {
  if (item.kind === "episode") {
    const season = String(item.season ?? 1).padStart(2, "0");
    const episode = String(item.episode ?? 0).padStart(2, "0");
    return `${item.title} · S${season}E${episode}`;
  }
  return item.year ? `${item.title} (${item.year})` : item.title;
}

export function AliasManager({
  initialPath,
  onPathChange,
}: {
  initialPath: string;
  onPathChange?: (path: string) => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [scanning, setScanning] = useState(false);
  const [creating, setCreating] = useState(false);
  const [scan, setScan] = useState<AliasScanResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const { pendingDownloads } = useScanStatus();
  const pendingGroups = useMemo(
    () => groupPendingDownloads(pendingDownloads),
    [pendingDownloads],
  );
  const pendingSummary = summarizePendingDownloads(pendingDownloads);
  const pendingStatus = pendingDownloads.length === 0
    ? "Optional"
    : pendingDownloads.length === 1
      ? pendingSummary.statusLabel
      : `${pendingDownloads.length} ${pendingSummary.statusLabel.toLowerCase()}`;

  useEffect(() => {
    setPath(initialPath);
  }, [initialPath]);

  const selectedCount = useMemo(
    () => scan?.candidates.filter((item) => selected.has(item.sourcePath)).length ?? 0,
    [scan, selected],
  );

  const handleScan = async () => {
    setScanning(true);
    setMessage(null);
    try {
      const result = await api.scanMissingAliases(path.trim() || undefined);
      setScan(result);
      setPath(result.downloadPath);
      onPathChange?.(result.downloadPath);
      setSelected(new Set(result.candidates.map((item) => item.sourcePath)));
      if (result.candidates.length === 0) {
        setMessage(
          result.scanned === 0
            ? "No media files found in that folder."
            : `Scan complete. ${result.alreadyAliased} already aliased; nothing left to add.`,
        );
      }
    } catch (err) {
      setScan(null);
      setSelected(new Set());
      setMessage(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  };

  const toggle = (sourcePath: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(sourcePath)) next.delete(sourcePath);
      else next.add(sourcePath);
      return next;
    });
  };

  const setAll = (on: boolean) => {
    if (!scan) return;
    setSelected(on ? new Set(scan.candidates.map((item) => item.sourcePath)) : new Set());
  };

  const handleCreate = async () => {
    if (!scan || selectedCount === 0) return;
    setCreating(true);
    setMessage(null);
    try {
      const result = await api.createAliases([...selected]);
      const createdSet = new Set(selected);
      for (const failure of result.failed) createdSet.delete(failure.sourcePath);
      setScan({
        ...scan,
        candidates: scan.candidates.filter((item) => !createdSet.has(item.sourcePath)),
        alreadyAliased: scan.alreadyAliased + result.created,
      });
      setSelected(new Set(result.failed.map((item) => item.sourcePath)));
      const parts = [
        result.created > 0 ? `${result.created} alias${result.created === 1 ? "" : "es"} created` : null,
        result.failed.length > 0 ? `${result.failed.length} failed` : null,
      ].filter(Boolean);
      const failureNote =
        result.failed[0] ? ` ${result.failed[0].error}` : "";
      setMessage(`${parts.join(", ") || "Nothing created."}${failureNote}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to create aliases");
    } finally {
      setCreating(false);
    }
  };

  return (
    <SettingsSection
      status={pendingStatus}
      statusTone={pendingDownloads.length > 0 ? "positive" : "neutral"}
      icon={Link2}
      title="Missing download aliases"
      description="Finished downloads are added automatically. Scan here to retry missing files or choose aliases manually; active downloads appear as cards until they are ready."
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">Download folder</label>
          <FolderPicker value={path} onChange={setPath} />
        </div>

        {pendingDownloads.length > 0 ? (
          <div className="space-y-2 rounded-lg bg-muted/25 p-3" role="status" aria-live="polite">
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 shrink-0 text-primary motion-safe:animate-spin" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{pendingSummary.statusLabel}</p>
                <p className="text-xs text-muted-foreground">
                  {pendingGroups.length} download card{pendingGroups.length === 1 ? "" : "s"} · {pendingDownloads.length} media file{pendingDownloads.length === 1 ? "" : "s"} · playable once complete.
                </p>
              </div>
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {pendingSummary.totalSizeLabel}
              </span>
            </div>
            <ul className="max-h-44 space-y-1 overflow-y-auto">
              {pendingGroups.map((group) => {
                const item = group.items[0];
                return (
                  <li key={group.key} className="flex min-w-0 items-center gap-2 px-1 py-1">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{group.label}</span>
                      {group.items.length === 1 ? (
                        <span className="block truncate font-mono text-[11px] text-muted-foreground">
                          {item.fileName}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-right text-xs text-muted-foreground">
                      <span className="block">{group.stateLabel}</span>
                      <span className="block">{group.sizeLabel}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={scanning || !path.trim()}
            onClick={() => void handleScan()}
          >
            {scanning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Scanning…
              </>
            ) : (
              "Scan for missing aliases"
            )}
          </Button>
          <Button
            type="button"
            disabled={creating || scanning || selectedCount === 0}
            onClick={() => void handleCreate()}
          >
            {creating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              `Create ${selectedCount} alias${selectedCount === 1 ? "" : "es"}`
            )}
          </Button>
        </div>

        {scan ? (
          <p className="text-xs text-muted-foreground">
            {scan.scanned} media file{scan.scanned === 1 ? "" : "s"} scanned
            {scan.alreadyAliased > 0 ? ` · ${scan.alreadyAliased} already aliased` : ""}
            {scan.incomplete > 0 ? ` · ${scan.incomplete} still downloading` : ""}
            {scan.skipped > 0 ? ` · ${scan.skipped} skipped` : ""}
            {scan.candidates.length > 0
              ? ` · ${scan.candidates.length} without an alias`
              : ""}
          </p>
        ) : null}

        {scan && scan.candidates.length > 0 ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" size="sm" className="h-11 sm:h-9" onClick={() => setAll(true)}>
                Select all
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-11 sm:h-9" onClick={() => setAll(false)}>
                Deselect all
              </Button>
            </div>
            <ul className="max-h-80 space-y-1 overflow-y-auto rounded-xl bg-muted/30 p-2">
              {scan.candidates.map((item) => (
                <li key={item.sourcePath}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2.5 hover:bg-muted/60">
                    <input
                      type="checkbox"
                      checked={selected.has(item.sourcePath)}
                      onChange={() => toggle(item.sourcePath)}
                      className="mt-1 accent-primary"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {candidateLabel(item)}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {item.fileName} · {formatBytes(item.size)} · {item.libraryName}
                      </span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground/80">
                        {item.aliasPath}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      </div>
    </SettingsSection>
  );
}
