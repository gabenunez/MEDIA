"use client";

import { useEffect, useRef, useState } from "react";
import type { WatchPartyHost, WatchPartyPlayback, WatchType } from "@media-app/shared";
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
        await watchPartyApi.update(host, readRef.current());
        if (!stopped) setReconnecting(false);
      } catch (error) {
        if (stopped || hostRef.current !== host) return;
        if (error instanceof WatchPartyError && error.unavailable) {
          hostRef.current = null;
          setHost(null);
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
    setReconnecting(false);
  }

  return { host, pending, message, reconnecting, start, end };
}

export function useWatchPartyGuest(initial: TimedWatchParty | undefined) {
  const [room, setRoom] = useState(initial);
  const [status, setStatus] = useState<"connected" | "reconnecting" | "ended">("connected");
  const id = initial?.snapshot.id;
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    const stop = pollParty(async () => {
      try {
        const latest = await watchPartyApi.read(id);
        if (stopped) return;
        setRoom(latest);
        setStatus(latest.snapshot.hostConnected ? "connected" : "reconnecting");
      } catch (error) {
        if (stopped) return;
        if (error instanceof WatchPartyError && error.unavailable) {
          setStatus("ended");
          stop();
        } else {
          setStatus("reconnecting");
        }
      }
    });
    return () => { stopped = true; stop(); };
  }, [id]);
  return { room, status };
}
