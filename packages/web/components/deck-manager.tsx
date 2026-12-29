"use client";

import { useState } from "react";
import {
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { api, type LibraryDeck, type SettingsLibrary } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FolderPicker } from "@/components/folder-picker";
import { countLabel, titleCountLabel } from "@/lib/pluralize";

interface DeckManagerProps {
  libraries: SettingsLibrary[];
  decks: LibraryDeck[];
  onChange: () => void;
}

export function DeckManager({ libraries, decks, onChange }: DeckManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<LibraryDeck | null>(null);
  const [name, setName] = useState("");
  const [paths, setPaths] = useState<string[]>([]);
  const [draftPath, setDraftPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);

  const resetForm = () => {
    setShowForm(false);
    setEditing(null);
    setName("");
    setPaths([]);
    setDraftPath("");
    setError(null);
  };

  const openCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const openEdit = (deck: LibraryDeck) => {
    setEditing(deck);
    setShowForm(true);
    setName(deck.name);
    setPaths(deck.paths);
    setDraftPath("");
    setError(null);
  };

  const addPath = () => {
    const trimmed = draftPath.trim();
    if (!trimmed) return;
    if (paths.includes(trimmed)) {
      setError("This folder is already in the deck");
      return;
    }
    setPaths((current) => [...current, trimmed]);
    setDraftPath("");
    setError(null);
  };

  const removePath = (path: string) => {
    setPaths((current) => current.filter((entry) => entry !== path));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await api.updateDeck(editing.id, { name, paths });
      } else {
        await api.createDeck({ name, paths });
      }
      resetForm();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save deck");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (deck: LibraryDeck) => {
    if (!confirm(`Remove deck "${deck.name}"? Your files stay on disk.`)) return;

    setDeleting(deck.id);
    try {
      await api.deleteDeck(deck.id);
      onChange();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete deck");
    } finally {
      setDeleting(null);
    }
  };

  if (!libraries.length) {
    return (
      <div className="rounded-2xl bg-muted/30 px-6 py-8 text-center">
        <Layers className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <p className="mb-1 font-medium">Add a library first</p>
        <p className="text-sm text-muted-foreground">
          Decks are built from folders anywhere on your server. Titles must already
          be scanned from a library whose files live under the folder you pick.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Library Decks</h2>
          <p className="text-sm text-muted-foreground">
            Custom collections from selected folders.
          </p>
        </div>
        {!showForm && (
          <Button onClick={openCreate} className="h-11 w-full sm:h-10 sm:w-auto">
            <FolderPlus className="h-4 w-4" />
            Add Deck
          </Button>
        )}
      </div>

      {showForm && (
        <div className="rounded-2xl bg-primary/10 p-4 sm:p-5">
          <h3 className="mb-4 font-medium">
            {editing ? "Edit Deck" : "New Deck"}
          </h3>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Kids Movies"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium">Folders</label>
              <p className="mb-3 text-xs text-muted-foreground">
                Pick one or more folders anywhere on the server. Titles with files
                inside these paths appear in the deck.
              </p>

              {paths.length > 0 && (
                <div className="mb-3 space-y-2">
                  {paths.map((entry) => (
                    <div
                      key={entry}
                      className="flex items-center gap-2 rounded-xl bg-muted/35 px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm">{entry}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removePath(entry)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 rounded-xl bg-muted/25 p-4">
                {libraries.length > 0 && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium uppercase text-muted-foreground">
                      Quick jump
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {libraries.map((lib) => (
                        <Button
                          key={lib.id}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDraftPath(lib.path)}
                        >
                          {lib.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <FolderPicker
                  value={draftPath}
                  onChange={setDraftPath}
                  validateScope="deck"
                />

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!draftPath.trim()}
                  onClick={addPath}
                >
                  <Plus className="h-4 w-4" />
                  Add folder
                </Button>
              </div>
            </div>

            {error && <p className="text-sm text-red-400">{error}</p>}

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={handleSave}
                disabled={saving || !name.trim() || paths.length === 0}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Create deck"}
              </Button>
              <Button variant="outline" onClick={resetForm}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {decks.map((deck) => (
          <div
            key={deck.id}
            className="rounded-xl bg-muted/35 p-4"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-primary" />
                  <p className="font-medium">{deck.name}</p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {titleCountLabel(deck.itemCount ?? 0)} / {countLabel(deck.paths.length, "folder")}
                  {deck.libraryNames.length
                    ? ` / ${deck.libraryNames.join(", ")}`
                    : ""}
                </p>
                <div className="mt-2 space-y-1">
                  {deck.paths.map((entry) => (
                    <p key={entry} className="truncate text-xs text-muted-foreground">
                      {entry}
                    </p>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={`Edit ${deck.name}`}
                  className="h-11 w-11 sm:h-10 sm:w-10"
                  onClick={() => openEdit(deck)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={`Remove ${deck.name}`}
                  className="h-11 w-11 sm:h-10 sm:w-10"
                  disabled={deleting === deck.id}
                  onClick={() => handleDelete(deck)}
                >
                  {deleting === deck.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          </div>
        ))}

        {!decks.length && !showForm && (
          <div className="rounded-2xl bg-muted/30 px-6 py-10 text-center">
            <Layers className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="mb-1 font-medium">No custom decks yet</p>
            <p className="mb-4 text-sm text-muted-foreground">
              Create a deck to browse a hand-picked set of folders.
            </p>
            <Button onClick={openCreate} className="h-11 sm:h-10">Create your first deck</Button>
          </div>
        )}
      </div>
    </div>
  );
}
