"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export const THEME_MUSIC_ENABLED_KEY = "media-theme-music-enabled";
export const THEME_MUSIC_VOLUME_KEY = "media-theme-music-volume";
export const DEFAULT_THEME_MUSIC_VOLUME = 0.38;
const THEME_MUSIC_CHANGED_EVENT = "media-theme-music-changed";

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THEME_MUSIC_VOLUME;
  return Math.min(1, Math.max(0, value));
}

function readEnabled(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(THEME_MUSIC_ENABLED_KEY) !== "0";
}

function readVolume(): number {
  if (typeof window === "undefined") return DEFAULT_THEME_MUSIC_VOLUME;
  const stored = localStorage.getItem(THEME_MUSIC_VOLUME_KEY);
  if (stored == null || stored.trim() === "") return DEFAULT_THEME_MUSIC_VOLUME;
  const percent = Number(stored);
  return Number.isFinite(percent) ? clampVolume(percent / 100) : DEFAULT_THEME_MUSIC_VOLUME;
}

type ThemeMusicSettingsContextValue = {
  enabled: boolean;
  volume: number;
  setEnabled: (enabled: boolean) => void;
  setVolume: (volume: number) => void;
};

const ThemeMusicSettingsContext = createContext<ThemeMusicSettingsContextValue>({
  enabled: true,
  volume: DEFAULT_THEME_MUSIC_VOLUME,
  setEnabled: () => {},
  setVolume: () => {},
});

export function useThemeMusicSettings() {
  return useContext(ThemeMusicSettingsContext);
}

export function isThemeMusicEnabled(): boolean {
  return readEnabled();
}

function notifyChange() {
  window.dispatchEvent(new Event(THEME_MUSIC_CHANGED_EVENT));
}

export function ThemeMusicSettingsProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabledState] = useState(readEnabled);
  const [volume, setVolumeState] = useState(readVolume);

  useEffect(() => {
    const sync = () => {
      setEnabledState(readEnabled());
      setVolumeState(readVolume());
    };
    window.addEventListener(THEME_MUSIC_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_MUSIC_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    if (next) localStorage.removeItem(THEME_MUSIC_ENABLED_KEY);
    else localStorage.setItem(THEME_MUSIC_ENABLED_KEY, "0");
    setEnabledState(next);
    notifyChange();
  }, []);

  const setVolume = useCallback((next: number) => {
    const percent = Math.round(clampVolume(next) * 100);
    localStorage.setItem(THEME_MUSIC_VOLUME_KEY, String(percent));
    setVolumeState(percent / 100);
    notifyChange();
  }, []);

  return (
    <ThemeMusicSettingsContext.Provider value={{ enabled, volume, setEnabled, setVolume }}>
      {children}
    </ThemeMusicSettingsContext.Provider>
  );
}
