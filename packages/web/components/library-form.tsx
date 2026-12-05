"use client";

import { useId, useState, type FormEvent } from "react";
import { Film, Loader2, Tv } from "lucide-react";
import { api, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FolderPicker } from "@/components/folder-picker";

const libraryNames = { movies: "Movies", tv: "TV Shows" } as const;

export function LibraryForm({
  library,
  onSaved,
  onCancel,
}: {
  library?: SettingsLibrary;
  onSaved: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [type, setType] = useState(library?.type ?? "movies");
  const [customName, setCustomName] = useState(library?.name ?? "");
  const [path, setPath] = useState(library?.path ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = customName.trim() || libraryNames[type];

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
          <label htmlFor={`${id}-path`} className="mb-1.5 block text-sm font-medium">Media folder</label>
          <FolderPicker inputId={`${id}-path`} value={path} onChange={setPath} />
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
