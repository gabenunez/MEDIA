"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { ArrowLeft, Film, Loader2, Tv } from "lucide-react";
import { api, type Library, type LibraryEnvironment, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FolderPicker } from "@/components/folder-picker";
import { DockerLibraryGuide } from "@/components/docker-library-guide";

const libraryNames = { movies: "Movies", tv: "TV Shows" } as const;

interface LibraryFormDraft {
  type: "movies" | "tv";
  name: string;
  path: string;
  libraryId?: number;
}

function readLibraryDraft(key?: string): LibraryFormDraft | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as Partial<LibraryFormDraft> | null;
    if (!value || (value.type !== "movies" && value.type !== "tv")) return null;
    return {
      type: value.type,
      name: typeof value.name === "string" ? value.name : "",
      path: typeof value.path === "string" ? value.path : "",
      ...(typeof value.libraryId === "number" ? { libraryId: value.libraryId } : {}),
    };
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

export function LibraryForm({
  library,
  libraryId,
  initialType,
  initialName,
  initialPath,
  draftStorageKey,
  onBack,
  onSaved,
  onCancel,
}: {
  library?: Pick<SettingsLibrary, "id" | "name" | "type" | "path">;
  libraryId?: number;
  initialType?: "movies" | "tv";
  initialName?: string;
  initialPath?: string;
  draftStorageKey?: string;
  onBack?: () => void;
  onSaved: (library?: Library) => void | Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [savedDraft] = useState(() => readLibraryDraft(draftStorageKey));
  const [type, setType] = useState<"movies" | "tv">(
    savedDraft?.type ?? initialType ?? library?.type ?? "movies",
  );
  const [customName, setCustomName] = useState(
    savedDraft?.name ?? initialName ?? library?.name ?? "",
  );
  const [path, setPath] = useState(savedDraft?.path ?? initialPath ?? library?.path ?? "");
  const [savedLibraryId, setSavedLibraryId] = useState<number | undefined>(
    savedDraft?.libraryId ?? libraryId ?? library?.id,
  );
  const [pathValidation, setPathValidation] = useState<
    "checking" | "valid" | "invalid" | null
  >(() => (path.trim() ? "checking" : null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<LibraryEnvironment | null>(null);
  const name = customName.trim() || libraryNames[type];
  const editingId = library?.id ?? savedLibraryId;
  const inDocker = environment?.container === true;
  const dockerBrowseStart = inDocker
    ? sharedFolderParent(environment?.mediaFolders ?? []) ??
      environment?.mediaFolders.find((folder) => folder.kind === type)?.path ??
      environment?.mediaFolders[0]?.path ??
      "/"
    : undefined;
  const dockerShortcuts = inDocker
    ? environment?.mediaFolders.map((folder) => ({ label: folder.label, path: folder.path }))
    : undefined;

  useEffect(() => {
    let cancelled = false;
    void api.getLibraryEnvironment()
      .then((result) => {
        if (!cancelled) setEnvironment(result);
      })
      .catch(() => {
        // Older servers and offline previews simply keep the standard path form.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!draftStorageKey || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(draftStorageKey, JSON.stringify({
        type,
        name: customName,
        path,
        ...(savedLibraryId ? { libraryId: savedLibraryId } : {}),
      } satisfies LibraryFormDraft));
    } catch {
      // Draft persistence is a convenience when storage is available.
    }
  }, [draftStorageKey, type, customName, path, savedLibraryId]);

  const chooseType = (next: "movies" | "tv") => {
    setType(next);
    setError(null);
  };

  const changePath = (nextPath: string) => {
    setPath(nextPath);
    setPathValidation(nextPath.trim() ? "checking" : null);
    setError(null);
  };

  const chooseDockerFolder = (folder: LibraryEnvironment["mediaFolders"][number]) => {
    changePath(folder.path);
    if (folder.kind === "movies" || folder.kind === "tv") setType(folder.kind);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !path.trim() || pathValidation === "checking" || pathValidation === "invalid") {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const values = { name, type, path: path.trim() };
      let saved: Library;
      if (editingId) {
        await api.updateLibrary(editingId, values);
        saved = { id: editingId, ...values };
      } else {
        const result = await api.createLibrary(values);
        saved = result.library ?? { id: 0, ...values };
        if (saved.id) setSavedLibraryId(saved.id);
      }
      await onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save library");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave}>
      <fieldset className="space-y-4" disabled={saving}>
        {environment?.container ? (
          <DockerLibraryGuide
            folders={environment.mediaFolders}
            selectedPath={path}
            onSelect={chooseDockerFolder}
          />
        ) : null}

        <div role="group" aria-label="Library type">
          <p className="mb-1.5 text-sm font-medium">Type</p>
          <div className="flex gap-2">
            {(["movies", "tv"] as const).map((option) => (
              <Button
                key={option}
                type="button"
                aria-pressed={type === option}
                variant={type === option ? "default" : "outline"}
                size="sm"
                className="h-11 sm:h-9"
                onClick={() => chooseType(option)}
              >
                {option === "movies" ? <Film /> : <Tv />}
                {libraryNames[option]}
              </Button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-path`} className="mb-1.5 block text-sm font-medium">
            {inDocker ? "Folder shared with MEDIA!" : "Media folder"}
          </label>
          <FolderPicker
            inputId={`${id}-path`}
            value={path}
            onChange={changePath}
            onValidationChange={setPathValidation}
            placeholder={inDocker ? "/media/movies" : undefined}
            defaultPath={dockerBrowseStart}
            pinnedShortcuts={dockerShortcuts}
          />
        </div>

        <div>
          <label htmlFor={`${id}-name`} className="mb-1.5 block text-sm font-medium">Library name (optional)</label>
          <Input
            id={`${id}-name`}
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
            placeholder={libraryNames[type]}
          />
        </div>

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={
              saving ||
              !path.trim() ||
              pathValidation === "checking" ||
              pathValidation === "invalid"
            }
          >
            {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
            {editingId
              ? draftStorageKey ? "Save and continue" : "Save changes"
              : "Add and scan"}
          </Button>
          {onBack && (
            <Button type="button" variant="ghost" onClick={onBack}>
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          )}
          {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        </div>
      </fieldset>
    </form>
  );
}
