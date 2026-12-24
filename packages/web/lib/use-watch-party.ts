"use client";

import { useEffect, useRef, useState } from "react";
import type { WatchPartyHost, WatchPartyPlayback, WatchType } from "@media-app/shared";
import { createPlaybackPresenceSessionId } from "./use-playback-presence";
import {
  PARTY_POLL_MS,
  type TimedWatchParty,
  watchPartyApi,
  WatchPartyError,
} from "./watch-party";

function pollParty(tick: () => Promise<void>) {
  let stopped = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout>;
  async function poll() {
    if (stopped || busy) return;
    clearTimeout(timer);
    busy = true;
    try {
      await tick();
    } finally {
      busy = false;
      if (!stopped) timer = setTimeout(poll, PARTY_POLL_MS);
    }
  }
  const onVisible = () => {
    if (document.visibilityState === "visible") void poll();
  };
  document.addEventListener("visibilitychange", onVisible);
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function useWatchPartyHost(readPlayback: () => WatchPartyPlayback) {
  const [host, setHost] = useState<WatchPartyHost | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [reconnecting, setReconnecting] = useState(false);
  const [guestCount, setGuestCount] = useState<number | null>(null);
  const hostRef = useRef<WatchPartyHost | null>(null);
  const readRef = useRef(readPlayback);
  const lifetime = useRef<AbortSignal | null>(null);
  readRef.current = readPlayback;

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller.signal;
    const close = () => {
      const active = hostRef.current;
      if (active) void watchPartyApi.end(active, true).catch(() => {});
    };
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) close();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      controller.abort();
      window.removeEventListener("pagehide", onPageHide);
      close();
    };
  }, []);

  useEffect(() => {
    if (!host) return;
    let stopped = false;
    const stop = pollParty(async () => {
      try {
        const result = await watchPartyApi.update(host, readRef.current());
        if (!stopped && hostRef.current === host) {
          setGuestCount(result.guestCount);
          setReconnecting(false);
        }
      } catch (error) {
        if (stopped || hostRef.current !== host) return;
        if (error instanceof WatchPartyError && error.unavailable) {
          hostRef.current = null;
          setHost(null);
          setGuestCount(null);
          setMessage(error.message);
          setReconnecting(false);
        } else {
          setReconnecting(true);
        }
      }
    });
    return () => { stopped = true; stop(); };
  }, [host]);

  async function start(type: WatchType, fileId: number) {
    const signal = lifetime.current;
    if (!signal || pending || hostRef.current) return false;
    setPending(true);
    setMessage("");
    try {
      const room = await watchPartyApi.create(type, fileId, readRef.current());
      if (signal.aborted) {
        void watchPartyApi.end(room, true).catch(() => {});
        return false;
      }
      hostRef.current = room;
      setGuestCount(null);
      setHost(room);
      return true;
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof WatchPartyError ? error.message : "Could not start a watch party. Try again.");
      return false;
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  async function end() {
    const active = hostRef.current;
    if (!active || pending) return;
    setPending(true);
    setMessage("");
    try {
      await watchPartyApi.end(active);
    } catch (error) {
      if (!(error instanceof WatchPartyError && error.unavailable)) {
        setMessage("Could not end the watch party. Try again.");
        return;
      }
    } finally {
      setPending(false);
    }
    hostRef.current = null;
    setHost(null);
    setGuestCount(null);
    setReconnecting(false);
  }

  const guestCountLabel = guestCount === null || reconnecting
    ? null
    : `${guestCount} ${guestCount === 1 ? "guest" : "guests"}`;
  return { host, pending, message, reconnecting, guestCountLabel, start, end };
}

export function useWatchPartyGuest(initial: TimedWatchParty | undefined) {
  const [room, setRoom] = useState(initial);
  const [status, setStatus] = useState<"connected" | "reconnecting" | "ended">("connected");
  const id = initial?.snapshot.id;
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let guestId: string | null = createPlaybackPresenceSessionId();
    const leave = () => {
      const previous = guestId;
      guestId = null;
      if (previous) void watchPartyApi.leave(id, previous).catch(() => {});
    };
    const onPageShow = () => {
      if (!stopped && guestId === null) guestId = createPlaybackPresenceSessionId();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", onPageShow);
    const stop = pollParty(async () => {
      const joining = guestId;
      if (!joining) return;
      try {
        const latest = await watchPartyApi.syncGuest(id, joining);
        if (joining !== guestId) {
          // A heartbeat already in flight can arrive after the first leave.
          void watchPartyApi.leave(id, joining).catch(() => {});
          return;
        }
        setRoom(latest);
        setStatus(latest.snapshot.hostConnected ? "connected" : "reconnecting");
      } catch (error) {
        if (stopped || joining !== guestId) return;
        if (error instanceof WatchPartyError && error.unavailable) {
          stopped = true;
          guestId = null;
          setStatus("ended");
          stop();
        } else {
          setStatus("reconnecting");
        }
      }
    });
    return () => {
      stopped = true;
      stop();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", onPageShow);
      leave();
    };
  }, [id]);
  return { room, status };
}
