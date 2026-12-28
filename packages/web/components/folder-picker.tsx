"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Folder, FolderOpen, Home, HardDrive } from "lucide-react";
import { api, type BrowseResult, type BrowseShortcut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface FolderPickerProps {
  inputId?: string;
  value: string;
  onChange: (path: string) => void;
  onSelect?: (path: string) => void;
  /** Restrict browsing to this folder and its subfolders. */
  rootPath?: string;
  validateScope?: "library" | "deck";
  libraryId?: number;
  placeholder?: string;
  defaultPath?: string;
  pinnedShortcuts?: BrowseShortcut[];
  onValidationChange?: (state: "checking" | "valid" | "invalid" | null) => void;
}

export function FolderPicker({
  inputId,
  value,
  onChange,
  onSelect,
  rootPath,
  validateScope = "library",
  libraryId,
  placeholder = "/Users/you/Movies",
  defaultPath,
  pinnedShortcuts = [],
  onValidationChange,
}: FolderPickerProps) {
  const [open, setOpen] = useState(false);
  const [browse, setBrowse] = useState<BrowseResult | null>(null);
  const [settingsShortcuts, setSettingsShortcuts] = useState<BrowseShortcut[]>([]);
  const [loading, setLoading] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const validationCallback = useRef(onValidationChange);

  useEffect(() => {
    validationCallback.current = onValidationChange;
  }, [onValidationChange]);

  const visibleShortcuts = [
    ...pinnedShortcuts,
    ...settingsShortcuts.filter(
      (shortcut) => !pinnedShortcuts.some((pinned) => pinned.path === shortcut.path),
    ),
  ];

  const loadBrowse = async (path?: string) => {
    setLoading(true);
    try {
      const [result, settings] = await Promise.all([
        api.browse((path ?? value) || undefined),
        pinnedShortcuts.length || settingsShortcuts.length ? Promise.resolve(null) : api.getSettings(),
      ]);
      setBrowse(result);
      if (settings?.browseShortcuts) {
        setSettingsShortcuts(settings.browseShortcuts);
      }
    } catch {
      setValidation("Could not browse this location");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!value.trim()) {
      setValidation(null);
      validationCallback.current?.(null);
      return;
    }
    setValidation(null);
    validationCallback.current?.("checking");
    const timer = setTimeout(async () => {
      const result = await api
        .validatePath(value, {
          scope: validateScope,
          libraryId,
        })
        .catch(() => null);
      setValidation(result?.valid ? null : result?.error ?? null);
      validationCallback.current?.(
        result ? (result.valid ? "valid" : "invalid") : null,
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [value, validateScope, libraryId]);

  const normalizedRoot = rootPath?.replace(/[/\\]+$/, "");

  const isWithinRoot = (target: string, root: string) => {
    const normalized = target.replace(/[/\\]+$/, "");
    return (
      normalized === root ||
      normalized.startsWith(`${root}/`) ||
      normalized.startsWith(`${root}\\`)
    );
  };

  const canGoUp =
    browse?.parent &&
    (!normalizedRoot || isWithinRoot(browse.parent, normalizedRoot));

  const openPicker = async () => {
    setOpen(true);
    await loadBrowse(value || rootPath || defaultPath || undefined);
  };

  const navigate = async (nextPath: string) => {
    onChange(nextPath);
    await loadBrowse(nextPath);
  };

  const goUp = async () => {
    if (!browse?.parent || !canGoUp) return;
    await navigate(browse.parent);
  };

  const selectCurrent = () => {
    if (browse?.current) {
      onChange(browse.current);
      onSelect?.(browse.current);
      setOpen(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={inputId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(validation && "ring-2 ring-red-400/50")}
        />
        <Button type="button" variant="outline" className="h-11 w-full sm:h-10 sm:w-auto" onClick={openPicker}>
          <FolderOpen className="h-4 w-4" />
          Browse
        </Button>
      </div>
      {validation && (
        <p className="text-xs text-red-400">{validation}</p>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="media-dialog flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <h3 className="text-lg font-semibold">Choose a folder</h3>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {browse?.current ?? "Loading..."}
              </p>
            </div>

            <div className="mx-5 mb-2 flex flex-wrap gap-2 rounded-xl bg-muted/30 p-2">
              {visibleShortcuts.map((shortcut) => (
                <Button
                  key={shortcut.path}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(shortcut.path)}
                >
                  {shortcut.label === "Home" ? (
                    <Home className="h-3.5 w-3.5" />
                  ) : (
                    <HardDrive className="h-3.5 w-3.5" />
                  )}
                  {shortcut.label}
                </Button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
              {loading ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Loading folders...
                </p>
              ) : browse?.entries.length ? (
                browse.entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => navigate(entry.path)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted"
                  >
                    <Folder className="h-5 w-5 shrink-0 text-primary" />
                    <span className="truncate">{entry.name}</span>
                    <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
                  </button>
                ))
              ) : (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No subfolders here
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 bg-muted/20 px-4 py-4 sm:flex sm:items-center sm:justify-between sm:px-5">
              <Button
                type="button"
                variant="ghost"
                className="col-span-2 h-11 sm:col-span-1 sm:h-10"
                disabled={!canGoUp}
                onClick={goUp}
              >
                Up
              </Button>
              <div className="contents sm:flex sm:gap-2">
                <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="button" className="h-11 sm:h-10" onClick={selectCurrent} disabled={!browse?.isDirectory}>
                  Select folder
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
