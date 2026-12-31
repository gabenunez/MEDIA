"use client";

import { useEffect, useState } from "react";
import {
  Film,
  FolderPlus,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Tv,
  AlertTriangle,
} from "lucide-react";
import { api, type LibraryEnvironment, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { LibraryForm } from "@/components/library-form";
import { DockerLibraryGuide } from "@/components/docker-library-guide";
import { ScanProgressBanner } from "@/components/scan-progress";
import { useScanStatus } from "@/components/scan-status-provider";
import { scanActivityLabel, scanActivityShortLabel } from "@/lib/scan-activity";
import { cn } from "@/lib/utils";
import { itemCountLabel } from "@/lib/pluralize";

interface LibraryManagerProps {
  libraries: SettingsLibrary[];
  onChange: () => void;
}

export function LibraryManager({
  libraries,
  onChange,
}: LibraryManagerProps) {
  const { status, activeScan, refresh } = useScanStatus();
  const scans = status?.activeScans ?? (activeScan ? [activeScan] : []);
  const [environment, setEnvironment] = useState<LibraryEnvironment | null>(null);
  const [form, setForm] = useState<"create" | SettingsLibrary | null>(null);
  const [draft, setDraft] = useState<{
    type: "movies" | "tv";
    name: string;
    path: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [starting, setStarting] = useState<Record<number, boolean>>({});
  const [scanErrors, setScanErrors] = useState<Record<number, string | undefined>>({});

  useEffect(() => {
    let cancelled = false;
    void api.getLibraryEnvironment()
      .then((result) => {
        if (!cancelled) setEnvironment(result);
      })
      .catch(() => {
        // Standard Settings behavior remains available if detection fails.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openCreate = () => {
    setDraft(null);
    setForm("create");
  };
  const closeForm = () => {
    setForm(null);
    setDraft(null);
  };
  const openSharedFolder = (folder: LibraryEnvironment["mediaFolders"][number]) => {
    setDraft({
      type: folder.kind === "tv" ? "tv" : "movies",
      name: folder.kind === "tv" ? "TV Shows" : folder.label,
      path: folder.path,
    });
    setForm("create");
  };

  const handleScan = async (id: number) => {
    setStarting((current) => ({ ...current, [id]: true }));
    setScanErrors((current) => ({ ...current, [id]: undefined }));
    try {
      await api.scanLibrary(id);
      await refresh();
      onChange();
    } catch {
      setScanErrors((current) => ({ ...current, [id]: "Could not start the scan. Try again." }));
    } finally {
      setStarting((current) => ({ ...current, [id]: false }));
    }
  };

  const handleDelete = async (lib: SettingsLibrary) => {
    if (
      !confirm(
        `Remove "${lib.name}"? Media in this library will be removed from MEDIA! (your files stay on disk).`,
      )
    ) {
      return;
    }

    setDeleting(lib.id);
    try {
      await api.deleteLibrary(lib.id);
      onChange();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete library");
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Media Libraries</h2>
          <p className="text-sm text-muted-foreground">
            Movie and TV folders to scan into MEDIA!.
          </p>
        </div>
        {!form && (
          <Button onClick={openCreate} className="h-11 w-full sm:h-10 sm:w-auto">
            <FolderPlus className="h-4 w-4" />
            Add Library
          </Button>
        )}
      </div>

      {environment?.container && !form ? (
        <DockerLibraryGuide
          folders={environment.mediaFolders}
          selectedPath=""
          onSelect={openSharedFolder}
        />
      ) : null}

      {form && (
        <div className="rounded-2xl bg-primary/10 p-4 sm:p-5">
          <h3 className="mb-4 font-medium">{form === "create" ? "New Library" : "Edit Library"}</h3>
          <LibraryForm
            key={form === "create" ? `create-${draft?.path ?? ""}` : form.id}
            library={form === "create" ? undefined : form}
            initialType={form === "create" ? draft?.type : undefined}
            initialName={form === "create" ? draft?.name : undefined}
            initialPath={form === "create" ? draft?.path : undefined}
            onCancel={closeForm}
            onSaved={() => {
              closeForm();
              onChange();
            }}
          />
        </div>
      )}

      <div className="space-y-3">
        {libraries.map((lib) => {
          const scan = scans.find((item) => item.libraryId === lib.id);
          const isScanning = starting[lib.id] || Boolean(scan);
          const scanActivity = scan ? scanActivityLabel(scan.phase) : null;
          const scanShortActivity = scan ? scanActivityShortLabel(scan.phase) : null;
          return (
            <div
              key={lib.id}
              className={cn(
                "rounded-xl bg-muted/35 p-4",
                !lib.pathExists && "bg-accent/10",
              )}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {lib.type === "movies" ? (
                      <Film className="h-4 w-4 text-primary" />
                    ) : (
                      <Tv className="h-4 w-4 text-primary" />
                    )}
                    <p className="font-medium">{lib.name}</p>
                  </div>
                  <p className="mt-1 truncate text-sm text-muted-foreground">{lib.path}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {lib.type === "movies" ? "Movies" : "TV Shows"} / {itemCountLabel(lib.itemCount ?? 0)}
                    {lib.lastScannedAt &&
                      ` / Last scanned ${new Date(lib.lastScannedAt).toLocaleString()}`}
                  </p>
                  {!lib.pathExists && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-accent">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Folder not found - update the path
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 sm:h-9"
                    disabled={isScanning}
                    aria-label={scanActivity
                      ? `${scanActivity} for ${lib.name}`
                      : isScanning
                        ? `Starting scan for ${lib.name}`
                        : `Scan ${lib.name}`}
                    onClick={() => void handleScan(lib.id)}
                  >
                    {isScanning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {scanShortActivity ? `${scanShortActivity}…` : isScanning ? "Starting…" : "Scan"}
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Edit ${lib.name}`}
                    className="h-11 w-11 sm:h-10 sm:w-10"
                    onClick={() => setForm(lib)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Remove ${lib.name}`}
                    className="h-11 w-11 sm:h-10 sm:w-10"
                    disabled={deleting === lib.id}
                    onClick={() => handleDelete(lib)}
                  >
                    {deleting === lib.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
              {scan ? (
                <ScanProgressBanner scan={scan} className="mt-3" showLibraryName={false} />
              ) : starting[lib.id] ? (
                <p role="status" className="mt-3 text-sm text-muted-foreground">Starting scan…</p>
              ) : scanErrors[lib.id] ? (
                <p role="status" className="mt-3 text-sm text-accent">{scanErrors[lib.id]}</p>
              ) : lib.scanResult?.message ? (
                <p className={cn("mt-3 text-sm", lib.scanResult.status === "failed" ? "text-accent" : "text-muted-foreground")}>
                  {lib.scanResult.message}
                  {lib.scanResult.status === "failed" && lib.scanResult.completedAt && (
                    <> <time dateTime={lib.scanResult.completedAt}>{new Date(lib.scanResult.completedAt).toLocaleString()}</time></>
                  )}
                </p>
              ) : null}
            </div>
          );
        })}

        {!libraries.length && !form && (
          <div className="rounded-2xl bg-muted/30 px-6 py-10 text-center">
            <FolderPlus className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="mb-1 font-medium">No libraries yet</p>
            <p className="mb-4 text-sm text-muted-foreground">
              Add a folder to start building your media library.
            </p>
            <Button onClick={openCreate} className="h-11 sm:h-10">Add your first library</Button>
          </div>
        )}
      </div>
    </div>
  );
}
