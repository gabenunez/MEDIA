"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "@/lib/api";
import { ensureAudioUnlocked } from "@/lib/audio-unlock";
import { isThemeMusicEnabled, useThemeMusicSettings } from "@/components/theme-music-settings";

const TARGET_VOLUME = 0.38;
const FADE_MS = 1800;
const MAX_PLAY_MS = 42_000;

const themeBlobCache = new Map<number, Blob>();
const themeBlobInflight = new Map<number, Promise<Blob | null>>();

function fadeVolume(
  audio: HTMLAudioElement,
  from: number,
  to: number,
  durationMs: number,
  onDone?: () => void,
): () => void {
  const started = performance.now();
  let frame = 0;

  const step = (now: number) => {
    const t = Math.min(1, (now - started) / durationMs);
    audio.volume = from + (to - from) * t;
    if (t < 1) {
      frame = requestAnimationFrame(step);
    } else {
      onDone?.();
    }
  };

  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

async function loadThemeBlob(mediaId: number, signal: AbortSignal): Promise<Blob | null> {
  const cached = themeBlobCache.get(mediaId);
  if (cached) return cached;

  const pending = themeBlobInflight.get(mediaId);
  if (pending) return pending;

  const request = (async () => {
    const res = await fetch(api.themeMusicUrl(mediaId), {
      credentials: "include",
      signal,
    });
    if (res.status === 204) return null;
    if (!res.ok) throw new Error("Theme unavailable");

    const blob = await res.blob();
    themeBlobCache.set(mediaId, blob);
    return blob;
  })();

  themeBlobInflight.set(mediaId, request);
  try {
    return await request;
  } finally {
    themeBlobInflight.delete(mediaId);
  }
}

/** Warm theme audio on carousel hover/focus without creating playback state. */
export function prefetchThemeMusic(mediaId: number): void {
  if (!Number.isFinite(mediaId)) return;
  if (!isThemeMusicEnabled()) return;
  void loadThemeBlob(mediaId, new AbortController().signal).catch(() => {});
}

type ThemeMusicContextValue = {
  isPlaying: boolean;
  requestPlay: () => void;
};

const ThemeMusicContext = createContext<ThemeMusicContextValue>({
  isPlaying: false,
  requestPlay: () => {},
});

export function useThemeMusic() {
  return useContext(ThemeMusicContext);
}

interface ThemeMusicProviderProps {
  mediaId: number;
  enabled?: boolean;
  children: ReactNode;
}

export function ThemeMusicProvider({
  mediaId,
  enabled = true,
  children,
}: ThemeMusicProviderProps) {
  const { enabled: themeMusicEnabled } = useThemeMusicSettings();
  const playThemeMusic = themeMusicEnabled;
  const [isPlaying, setIsPlaying] = useState(false);
  const [sessionNonce, setSessionNonce] = useState(0);
  const stopFadeRef = useRef<(() => void) | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const requestPlayRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!playThemeMusic) {
      cleanupRef.current?.();
    }
  }, [playThemeMusic]);

  useEffect(() => {
    if (!enabled || !mediaId || !playThemeMusic) return;

    const session = Symbol("theme-session");
    let activeSession: symbol | null = session;
    let objectUrl: string | null = null;
    let audio: HTMLAudioElement | null = null;
    let readyHandler: (() => void) | null = null;
    let playbackStarted = false;
    let playbackQueued = false;
    let retryListenersAttached = false;
    const abortController = new AbortController();

    const isActive = () => activeSession === session;

    const cleanup = () => {
      activeSession = null;
      setIsPlaying(false);
      stopFadeRef.current?.();
      stopFadeRef.current = null;
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      if (audio) {
        if (readyHandler) {
          audio.removeEventListener("loadeddata", readyHandler);
          audio.removeEventListener("canplay", readyHandler);
          audio.removeEventListener("canplaythrough", readyHandler);
          readyHandler = null;
        }
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        audio = null;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      abortController.abort();
    };

    cleanupRef.current = cleanup;

    const removeRetryListeners = (handler: () => void) => {
      document.removeEventListener("pointerdown", handler, true);
      document.removeEventListener("keydown", handler, true);
      retryListenersAttached = false;
    };

    const scheduleStop = () => {
      if (!audio) return;
      const playForMs = Math.min(
        MAX_PLAY_MS,
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000
          : MAX_PLAY_MS,
      );

      stopTimerRef.current = setTimeout(() => {
        if (!isActive() || !audio) return;
        stopFadeRef.current = fadeVolume(audio, audio.volume, 0, FADE_MS, () => {
          cleanup();
        });
      }, playForMs);
    };

    const beginAudiblePlayback = () => {
      if (!audio || !isActive()) return;

      audio.muted = false;
      setIsPlaying(true);
      stopFadeRef.current = fadeVolume(audio, 0, TARGET_VOLUME, FADE_MS);
      scheduleStop();

      window.setTimeout(() => {
        if (!isActive() || !audio || !audio.paused) return;
        void audio.play().catch(() => {});
      }, 400);
    };

    const attemptPlay = async () => {
      if (!isActive() || !audio || playbackStarted) return;
      playbackStarted = true;

      audio.muted = true;
      audio.volume = 0;

      await ensureAudioUnlocked();

      try {
        await audio.play();
      } catch {
        playbackStarted = false;
        throw new Error("play blocked");
      }

      if (!isActive() || !audio) return;
      beginAudiblePlayback();
    };

    const queueGestureRetry = () => {
      if (!isActive() || retryListenersAttached) return;
      retryListenersAttached = true;

      const retry = () => {
        removeRetryListeners(retry);
        if (!isActive() || !audio) return;
        void attemptPlay().catch(() => {
          playbackStarted = false;
        });
      };

      document.addEventListener("pointerdown", retry, { once: true, capture: true });
      document.addEventListener("keydown", retry, { once: true, capture: true });
    };

    const queuePlayback = () => {
      if (!isActive() || !audio || playbackStarted || playbackQueued) return;
      playbackQueued = true;
      void attemptPlay().catch(() => {
        playbackStarted = false;
        playbackQueued = false;
        queueGestureRetry();
      });
    };

    requestPlayRef.current = () => {
      if (!isActive() || !audio) {
        setSessionNonce((value) => value + 1);
        return;
      }
      if (playbackStarted) return;
      playbackQueued = false;
      void attemptPlay().catch(() => {
        playbackStarted = false;
        playbackQueued = false;
        queueGestureRetry();
      });
    };

    void loadThemeBlob(mediaId, abortController.signal)
      .then((blob) => {
        if (!isActive() || !blob) return;

        objectUrl = URL.createObjectURL(blob);
        audio = new Audio(objectUrl);
        audio.preload = "auto";
        audio.volume = 0;

        let readyHandled = false;
        readyHandler = () => {
          if (readyHandled) return;
          readyHandled = true;
          queuePlayback();
        };
        audio.addEventListener("loadeddata", readyHandler);
        audio.addEventListener("canplay", readyHandler);
        audio.addEventListener("canplaythrough", readyHandler);
        audio.addEventListener("ended", () => {
          if (isActive()) cleanup();
        });
        audio.addEventListener("error", () => {
          if (isActive()) cleanup();
        }, { once: true });

        audio.load();

        if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
          queuePlayback();
        }
      })
      .catch(() => {
        if (isActive()) cleanup();
      });

    return () => {
      cleanup();
      cleanupRef.current = null;
    };
  }, [mediaId, enabled, playThemeMusic, sessionNonce]);

  const requestPlay = useCallback(() => {
    requestPlayRef.current();
  }, []);

  return (
    <ThemeMusicContext.Provider value={{ isPlaying, requestPlay }}>
      {children}
    </ThemeMusicContext.Provider>
  );
}
