"use client";

import { useEffect, useRef } from "react";
import { api, type PlaybackPresenceState } from "@/lib/api";

export const PLAYBACK_PRESENCE_HEARTBEAT_MS = 20_000;

interface PlaybackPresenceOptions {
  enabled: boolean;
  itemType: "movie" | "episode";
  itemId: number;
  state: PlaybackPresenceState;
}

export function createPlaybackPresenceSessionId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Keep one open playback session attached to its profile until this watch page
 * closes. The server expires abandoned sessions if a device disappears.
 */
export function usePlaybackPresence(options: PlaybackPresenceOptions): void {
  const { enabled, itemType, itemId, state } = options;
  const validItem = enabled && Number.isSafeInteger(itemId) && itemId > 0;
  const sessionIdRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const pageHiddenRef = useRef(false);
  const lastReportedSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (!validItem) {
      sessionIdRef.current = null;
      pageHiddenRef.current = false;
      lastReportedSignatureRef.current = null;
      return;
    }

    let sessionId = createPlaybackPresenceSessionId();
    sessionIdRef.current = sessionId;
    pageHiddenRef.current = false;
    let closed = false;
    const report = (force = false) => {
      if (pageHiddenRef.current) return;
      const signature = `${sessionId}:${stateRef.current}`;
      if (!force && lastReportedSignatureRef.current === signature) return;
      lastReportedSignatureRef.current = signature;
      closed = false;
      void api
        .updatePlaybackPresence(sessionId, {
          itemType,
          itemId,
          state: stateRef.current,
        })
        .catch(() => {});
    };
    const close = () => {
      if (closed) return;
      closed = true;
      void api.clearPlaybackPresence(sessionId).catch(() => {});
    };
    const onPageHide = () => {
      pageHiddenRef.current = true;
      close();
    };
    const onPageShow = () => {
      pageHiddenRef.current = false;
      sessionId = createPlaybackPresenceSessionId();
      sessionIdRef.current = sessionId;
      report(true);
    };

    report(true);
    const timer = window.setInterval(() => {
      lastReportedSignatureRef.current = null;
      report();
    }, PLAYBACK_PRESENCE_HEARTBEAT_MS);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      if (sessionIdRef.current === sessionId) sessionIdRef.current = null;
      pageHiddenRef.current = false;
      lastReportedSignatureRef.current = null;
      close();
    };
  }, [validItem, itemType, itemId]);

  useEffect(() => {
    if (!validItem) return;
    const sessionId = sessionIdRef.current;
    if (!sessionId || pageHiddenRef.current) return;
    const signature = `${sessionId}:${state}`;
    if (lastReportedSignatureRef.current === signature) return;
    lastReportedSignatureRef.current = signature;
    void api
      .updatePlaybackPresence(sessionId, { itemType, itemId, state })
      .catch(() => {});
  }, [validItem, itemType, itemId, state]);
}
