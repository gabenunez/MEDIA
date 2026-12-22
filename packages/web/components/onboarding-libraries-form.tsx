"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Film, FolderPlus, Loader2, Tv, X } from "lucide-react";
import { api, type Library, type LibraryEnvironment } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FolderPicker } from "@/components/folder-picker";
import { DockerLibraryGuide } from "@/components/docker-library-guide";

type LibraryKind = "movies" | "tv";
type ExistingLibrary = Pick<Library, "id" | "name" | "type" | "path">;

interface FolderEntry {
  key: string;
  id?: number;
  path: string;
  name: string;
  type: LibraryKind;
}

interface DraftEntry {
  path: string;
  name: string;
  type: LibraryKind;
}

const libraryNames = { movies: "Movies", tv: "TV Shows" } as const;

function readDraft(key?: string): DraftEntry[] | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as
      | { entries?: unknown }
      | Partial<DraftEntry>
      | null;
    if (!value) return null;
    if (Array.isArray((value as { entries?: unknown }).entries)) {
      const entries = (value as { entries: Array<Partial<DraftEntry>> }).entries
        .filter((entry) => entry && (entry.type === "movies" || entry.type === "tv"))
        .map((entry) => ({
          path: typeof entry.path === "string" ? entry.path : "",
          name: typeof entry.name === "string" ? entry.name : "",
          type: entry.type === "tv" ? "tv" as const : "movies" as const,
        }));
      return entries.length ? entries : null;
    }
    const legacy = value as Partial<DraftEntry>;
    if (legacy.type === "movies" || legacy.type === "tv") {
      return [{
        path: typeof legacy.path === "string" ? legacy.path : "",
        name: typeof legacy.name === "string" ? legacy.name : "",
        type: legacy.type,
      }];
    }
    return null;
  } catch {
    return null;
  }
}

function sharedFolderParent(folders: LibraryEnvironment["mediaFolders"]): string | undefined {
  const parents = new Set(folders.map((folder) => {
    const normalized = folder.path.replace(/[/\\]+$/, "");
    const separator = normalized.lastIndexOf("/");
    return separator <= 0 ? "/" : normalized.slice(0, separator);
  }));
  return parents.size === 1 ? [...parents][0] : undefined;
}

function defaultEntryName(
  pathValue: string,
  type: LibraryKind,
  dockerFolders: LibraryEnvironment["mediaFolders"],
): string {
  const normalized = pathValue.trim().replace(/[/\\]+$/, "");
  const dockerFolder = dockerFolders.find(
    (folder) => folder.path.replace(/[/\\]+$/, "") === normalized,
  );
  if (dockerFolder) {
    return dockerFolder.kind === "movies" || dockerFolder.kind === "tv"
      ? libraryNames[type]
      : dockerFolder.label;
  }
  const base = normalized.split(/[/\\]/).pop() ?? "";
  if (!base) return libraryNames[type];
  const cleaned = base.replace(/[-_]+/g, " ").trim();
  if (!cleaned) return libraryNames[type];
  const lower = cleaned.toLowerCase();
  if (lower === "tv" || lower === "shows" || lower === "tv shows") return "TV Shows";
  if (lower === "movie" || lower === "movies" || lower === "films") return "Movies";
  return cleaned.replace(/\b\w/g, (character) => character.toUpperCase());
}

export function OnboardingLibrariesForm({
  libraries,
  draftStorageKey,
  onSaved,
}: {
  libraries?: ExistingLibrary[];
  draftStorageKey?: string;
  onSaved: () => void | Promise<void>;
}) {
  const idPrefix = useId();
  const nextKey = useRef(0);
  const makeKey = () => `library-${++nextKey.current}`;
  const [entries, setEntries] = useState<FolderEntry[]>(() => {
    if (libraries && libraries.length > 0) {
      return libraries.map((library) => ({
        key: makeKey(),
        id: library.id,
        path: library.path,
        name: library.name,
        type: library.type,
      }));
    }
    const draft = readDraft(draftStorageKey);
    if (draft?.length) {
      return draft.map((entry) => ({ key: makeKey(), ...entry }));
    }
    return [{ key: makeKey(), path: "", name: "", type: "movies" }];
  });
  const [environment, setEnvironment] = useState<LibraryEnvironment | null>(null);
  const [validation, setValidation] = useState<Record<string, "checking" | "valid" | "invalid" | null>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.getLibraryEnvironment()
      .then((result) => {
        if (!cancelled) setEnvironment(result);
      })
      .catch(() => {
        if (!cancelled) setEnvironment({ container: false, mediaFolders: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!draftStorageKey || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(draftStorageKey, JSON.stringify({
        entries: entries.map(({ path, name, type }) => ({ path, name, type })),
      }));
    } catch {
      // Draft persistence is optional when browser storage is unavailable.
    }
  }, [draftStorageKey, entries]);

  const dockerFolders = environment?.mediaFolders ?? [];
  const inDocker = environment?.container === true;
  const dockerBrowseStart = inDocker
    ? sharedFolderParent(dockerFolders) ??
      dockerFolders.find((folder) => folder.kind === "movies" || folder.kind === "tv")?.path ??
      dockerFolders[0]?.path ??
      "/"
    : undefined;
  const dockerShortcuts = inDocker
    ? dockerFolders.map((folder) => ({ label: folder.label, path: folder.path }))
    : undefined;
  const selectedPaths = entries.map((entry) => entry.path.trim()).filter(Boolean);
  const duplicatePath = new Set(selectedPaths).size !== selectedPaths.length;
  const hasEmptyPath = entries.length === 0 || entries.some((entry) => !entry.path.trim());
  const hasChecking = entries.some((entry) => validation[entry.key] === "checking");
  const hasInvalid = entries.some((entry) => validation[entry.key] === "invalid");
  const canSave = !saving && !hasEmptyPath && !hasChecking && !hasInvalid && !duplicatePath;
  const newCount = entries.filter((entry) => !entry.id).length;
  const submitLabel = newCount === 0
    ? "Save and continue"
    : newCount === 1
      ? "Add library and scan"
      : `Add ${newCount} libraries and scan`;

  const updateEntry = (
    key: string,
    patch: Partial<Pick<FolderEntry, "path" | "name" | "type">>,
  ) => {
    setEntries((current) => current.map((entry) => (
      entry.key === key ? { ...entry, ...patch } : entry
    )));
    if ("path" in patch) {
      setValidation((current) => ({ ...current, [key]: null }));
    }
  };

  const addDockerFolder = (folder: LibraryEnvironment["mediaFolders"][number]) => {
    if (saving) return;
    setError(null);
    setEntries((current) => {
      if (current.some((entry) => entry.path.trim() === folder.path)) return current;
      const blankIndex = current.findIndex((entry) => !entry.id && !entry.path.trim());
      const inferredType: LibraryKind = folder.kind === "tv" ? "tv" : "movies";
      if (blankIndex >= 0) {
        return current.map((entry, index) => (
          index === blankIndex ? { ...entry, path: folder.path, type: inferredType } : entry
        ));
      }
      return [...current, { key: makeKey(), path: folder.path, name: "", type: inferredType }];
    });
  };

  const addBlankEntry = () => {
    if (saving) return;
    setError(null);
    setEntries((current) => [...current, { key: makeKey(), path: "", name: "", type: "movies" }]);
  };

  const removeEntry = (key: string) => {
    if (saving) return;
    setEntries((current) => {
      const next = current.filter((entry) => entry.key !== key);
      return next.length ? next : [{ key: makeKey(), path: "", name: "", type: "movies" }];
    });
    setValidation((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      for (const entry of entries) {
        const folderPath = entry.path.trim();
        const name = entry.name.trim() || defaultEntryName(folderPath, entry.type, dockerFolders);
        if (entry.id) {
          await api.updateLibrary(entry.id, { name, type: entry.type, path: folderPath });
        } else {
          const result = await api.createLibrary({ name, type: entry.type, path: folderPath });
          const createdId = result.library?.id;
          if (createdId) {
            setEntries((current) => current.map((currentEntry) => (
              currentEntry.key === entry.key ? { ...currentEntry, id: createdId } : currentEntry
            )));
          }
        }
      }
      if (draftStorageKey && typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(draftStorageKey);
        } catch {
          // Storage is optional.
        }
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save folders");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSave(event)} className="space-y-3">
      {inDocker ? (
        <DockerLibraryGuide
          compact
          folders={dockerFolders}
          selectedPaths={selectedPaths}
          onSelect={addDockerFolder}
        />
      ) : null}

      <div className="space-y-3">
        {entries.map((entry, index) => {
          const defaultName = defaultEntryName(entry.path, entry.type, dockerFolders);
          const canRemove = !entry.id && (entries.length > 1 || Boolean(entry.path.trim()) || Boolean(entry.name.trim()));
          return (
            <div key={entry.key} className="rounded-xl border border-border/70 bg-background/45 p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`${idPrefix}-path-${entry.key}`}
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Folder {index + 1}
                </label>
                {canRemove ? (
                  <button
                    type="button"
                    onClick={() => removeEntry(entry.key)}
                    disabled={saving}
                    aria-label={`Remove folder ${index + 1}`}
                    className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted/65 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="mt-1.5">
                <FolderPicker
                  inputId={`${idPrefix}-path-${entry.key}`}
                  value={entry.path}
                  onChange={(nextPath) => updateEntry(entry.key, { path: nextPath })}
                  onValidationChange={(state) => setValidation((current) => ({
                    ...current,
                    [entry.key]: state,
                  }))}
                  placeholder={inDocker ? "/media/movies" : "/Users/you/Movies"}
                  defaultPath={dockerBrowseStart}
                  pinnedShortcuts={dockerShortcuts}
                />
              </div>

              <div className="mt-2.5 flex flex-wrap items-end gap-2">
                <div role="group" aria-label={`Scan as for folder ${index + 1}`}>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">Scan as</p>
                  <div className="flex gap-1.5">
                    {(["movies", "tv"] as const).map((option) => (
                      <Button
                        key={option}
                        type="button"
                        size="sm"
                        variant={entry.type === option ? "default" : "outline"}
                        aria-pressed={entry.type === option}
                        onClick={() => updateEntry(entry.key, { type: option })}
                        disabled={saving}
                        className="h-9 px-3"
                      >
                        {option === "movies"
                          ? <Film className="h-3.5 w-3.5" aria-hidden="true" />
                          : <Tv className="h-3.5 w-3.5" aria-hidden="true" />}
                        {libraryNames[option]}
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="min-w-[9rem] flex-1">
                  <label
                    htmlFor={`${idPrefix}-name-${entry.key}`}
                    className="mb-1 block text-xs font-semibold text-muted-foreground"
                  >
                    Library name
                  </label>
                  <Input
                    id={`${idPrefix}-name-${entry.key}`}
                    value={entry.name}
                    onChange={(event) => updateEntry(entry.key, { name: event.target.value })}
                    placeholder={defaultName}
                    aria-label={`Library name for folder ${index + 1}`}
                    disabled={saving}
                    className="h-9 bg-background/55"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addBlankEntry}
          disabled={saving}
        >
          <FolderPlus className="h-4 w-4" />
          Add another folder
        </Button>
      </div>

      {duplicatePath ? (
        <p role="alert" className="text-xs text-red-400">Each folder can only be added once.</p>
      ) : null}
      {error ? <p role="alert" className="text-xs text-red-400">{error}</p> : null}

      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" disabled={!canSave}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
