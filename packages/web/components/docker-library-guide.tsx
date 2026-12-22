"use client";

import { useState } from "react";
import { HardDrive, Terminal } from "lucide-react";
import type { LibraryEnvironment } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type MediaFolder = LibraryEnvironment["mediaFolders"][number];

export function DockerLibraryGuide({
  folders,
  selectedPath = "",
  selectedPaths,
  onSelect,
  compact = false,
}: {
  folders: MediaFolder[];
  selectedPath?: string;
  selectedPaths?: string[];
  onSelect: (folder: MediaFolder) => void;
  compact?: boolean;
}) {
  const [instructionsOpen, setInstructionsOpen] = useState(folders.length === 0);
  const selectedSet = new Set(selectedPaths ?? (selectedPath ? [selectedPath] : []));
  const compactWithFolders = compact && folders.length > 0;

  return (
    <section
      className="rounded-xl border border-primary/20 bg-primary/[0.06] p-3.5"
      aria-labelledby="docker-library-guide-title"
      data-testid="docker-library-guide"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
          <HardDrive className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="docker-library-guide-title" className="text-sm font-semibold">
            {compactWithFolders ? "Folders shared with MEDIA!" : "MEDIA! is running in Docker"}
          </h3>
          {compactWithFolders ? null : (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Docker can only see folders you share with its container. A path such as
              {" "}<code className="text-foreground/80">D:/Movies</code> or
              {" "}<code className="text-foreground/80">/Users/you/Movies</code> will not
              work here until it is added as a Docker volume.
            </p>
          )}
        </div>
      </div>

      {folders.length > 0 ? (
        <div className="mt-3 rounded-lg border border-border/70 bg-background/45 p-2.5">
          {!compactWithFolders ? (
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Folders already shared with MEDIA!
            </p>
          ) : null}
          <div className={cn("flex flex-wrap gap-2", !compactWithFolders && "mt-2")}>
            {folders.map((folder) => {
              const selected = selectedSet.has(folder.path);
              return (
                <Button
                  key={folder.path}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  className="h-auto max-w-full justify-start gap-2 px-2.5 py-2"
                  onClick={() => onSelect(folder)}
                >
                  <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{folder.label}</span>
                  <code className={cn(
                    "truncate text-[11px] font-normal",
                    selected ? "text-primary-foreground/75" : "text-muted-foreground",
                  )}>
                    {folder.path}
                  </code>
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      <details
        className="group mt-3"
        open={instructionsOpen}
        onToggle={(event) => setInstructionsOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer list-none text-xs font-semibold text-primary hover:underline">
          {folders.length > 0 ? "Need to share another drive?" : "Show me how to share a drive"}
        </summary>
        <ol className="mt-3 space-y-3 pl-4 text-xs leading-relaxed text-muted-foreground [list-style:decimal]">
          <li>
            On the computer running Docker, open the folder containing MEDIA!’s
            {" "}<code className="text-foreground/85">compose.yaml</code> or
            {" "}<code className="text-foreground/85">docker-compose.yml</code>.
          </li>
          <li>
            Find <code className="text-foreground/85">volumes:</code> and add your drive:
            <pre className="mt-1.5 overflow-x-auto rounded-lg bg-black/35 p-2.5 text-[11px] leading-relaxed text-foreground/85"><code>{`# macOS or Linux\n- /Users/you/Movies:/media/movies:ro\n# Windows\n- D:/Movies:/media/movies:ro`}</code></pre>
            Replace the part before the colon with the folder on your computer.
          </li>
          <li>
            Open a terminal in that folder and recreate MEDIA! so Docker applies the change:
            <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-black/35 px-2.5 py-2 text-[11px] text-foreground/85">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <code className="overflow-x-auto">docker compose up -d --force-recreate</code>
            </div>
            A plain restart will not add the new drive.
          </li>
          <li>
            Reload this page, then choose <code className="text-foreground/85">/media/movies</code>.
          </li>
        </ol>
      </details>
    </section>
  );
}
