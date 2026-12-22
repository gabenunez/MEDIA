"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { Film, Loader2, Tv } from "lucide-react";
import { api, type LibraryEnvironment, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FolderPicker } from "@/components/folder-picker";
import { DockerLibraryGuide } from "@/components/docker-library-guide";

const libraryNames = { movies: "Movies", tv: "TV Shows" } as const;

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
  initialType,
  initialName,
  initialPath,
  onSaved,
  onCancel,
}: {
  library?: SettingsLibrary;
  initialType?: "movies" | "tv";
  initialName?: string;
  initialPath?: string;
  onSaved: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [type, setType] = useState(library?.type ?? initialType ?? "movies");
  const [customName, setCustomName] = useState(library?.name ?? initialName ?? "");
  const [path, setPath] = useState(library?.path ?? initialPath ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<LibraryEnvironment | null>(null);
  const name = customName.trim() || libraryNames[type];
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

  const chooseDockerFolder = (folder: LibraryEnvironment["mediaFolders"][number]) => {
    setPath(folder.path);
    setError(null);
    if (folder.kind === "movies" || folder.kind === "tv") setType(folder.kind);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !path.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const values = { name, type, path: path.trim() };
      if (library) await api.updateLibrary(library.id, values);
      else await api.createLibrary(values);
      await onSaved();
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
                onClick={() => setType(option)}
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
            onChange={setPath}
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

        <div className="flex gap-2">
          <Button type="submit" disabled={saving || !path.trim()}>
            {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
            {library ? "Save changes" : "Add and scan"}
          </Button>
          {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        </div>
      </fieldset>
    </form>
  );
}
