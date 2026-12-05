"use client";

import { useState } from "react";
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
import { api, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { LibraryForm } from "@/components/library-form";
import { ScanProgressBanner } from "@/components/scan-progress";
import { useScanStatus } from "@/components/scan-status-provider";
import { cn } from "@/lib/utils";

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
  const [form, setForm] = useState<"create" | SettingsLibrary | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [starting, setStarting] = useState<Record<number, boolean>>({});
  const [scanErrors, setScanErrors] = useState<Record<number, string | undefined>>({});

  const openCreate = () => setForm("create");
  const closeForm = () => setForm(null);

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
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Media Libraries</h2>
          <p className="text-sm text-muted-foreground">
            Movie and TV folders to scan into MEDIA!.
          </p>
        </div>
        {!form && (
          <Button onClick={openCreate}>
            <FolderPlus className="h-4 w-4" />
            Add Library
          </Button>
        )}
      </div>

      {form && (
        <div className="rounded-md border border-primary/35 bg-primary/10 p-5">
          <h3 className="mb-4 font-medium">{form === "create" ? "New Library" : "Edit Library"}</h3>
          <LibraryForm
            key={form === "create" ? "create" : form.id}
            library={form === "create" ? undefined : form}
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
          return (
            <div
              key={lib.id}
              className={cn(
                "rounded-md border border-border/80 bg-background/35 p-4",
                !lib.pathExists && "border-amber-400/35 bg-amber-400/10",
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
                    {lib.type === "movies" ? "Movies" : "TV Shows"} / {lib.itemCount ?? 0} items
                    {lib.lastScannedAt &&
                      ` / Last scanned ${new Date(lib.lastScannedAt).toLocaleString()}`}
                  </p>
                  {!lib.pathExists && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Folder not found - update the path
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isScanning}
                    aria-label={isScanning ? `Scanning ${lib.name}` : `Scan ${lib.name}`}
                    onClick={() => void handleScan(lib.id)}
                  >
                    {isScanning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {isScanning ? "Scanning…" : "Scan"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setForm(lib)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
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
                <p role="status" className="mt-3 text-sm text-amber-300">{scanErrors[lib.id]}</p>
              ) : lib.scanResult?.message ? (
                <p className={cn("mt-3 text-sm", lib.scanResult.status === "failed" ? "text-amber-300" : "text-muted-foreground")}>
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
          <div className="rounded-md border border-dashed border-border px-6 py-10 text-center">
            <FolderPlus className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="mb-1 font-medium">No libraries yet</p>
            <p className="mb-4 text-sm text-muted-foreground">
              Add a folder to start building your media library.
            </p>
            <Button onClick={openCreate}>Add your first library</Button>
          </div>
        )}
      </div>
    </div>
  );
}
