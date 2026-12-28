"use client";

import { Music2, Volume2 } from "lucide-react";
import { SettingsSection } from "@/components/settings-shell";
import { useThemeMusicSettings } from "@/components/theme-music-settings";
import { cn } from "@/lib/utils";

export function ThemeMusicSettingsPanel() {
  const { enabled, volume, setEnabled, setVolume } = useThemeMusicSettings();
  const percent = Math.round(volume * 100);

  return (
    <SettingsSection
      icon={Music2}
      title="Theme music"
      status={enabled ? `On · ${percent}%` : "Off"}
      statusTone={enabled ? "positive" : "neutral"}
      description="Play a title's theme music while viewing its media page. These preferences are stored on this device."
    >
      <div className="flex items-center justify-between gap-4 rounded-xl bg-muted/25 px-3 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Enable theme music</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {enabled
              ? "Theme music starts automatically when a title has one."
              : "Theme music is disabled on this device."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="Enable theme music"
          aria-checked={enabled}
          onClick={() => setEnabled(!enabled)}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors after:absolute after:-inset-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
            enabled ? "bg-primary" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "block h-5 w-5 rounded-full bg-background shadow transition-transform",
              enabled ? "translate-x-5" : "translate-x-0",
            )}
          />
        </button>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label htmlFor="theme-music-volume" className="flex items-center gap-2 text-sm font-medium">
            <Volume2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Default volume
          </label>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">{percent}%</span>
        </div>
        <input
          id="theme-music-volume"
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent}
          disabled={!enabled}
          aria-label="Default theme music volume"
          onChange={(event) => setVolume(Number(event.target.value) / 100)}
          className={cn(
            "w-full cursor-pointer accent-primary",
            !enabled && "cursor-not-allowed opacity-40",
          )}
        />
      </div>
    </SettingsSection>
  );
}
