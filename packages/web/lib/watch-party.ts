import type { WatchPartyHost, WatchPartyHostStatus, WatchPartyPlayback, WatchPartySnapshot, WatchType } from "@media-app/shared";
import { apiUrl } from "./api";

export const PARTY_POLL_MS = 850;

export class WatchPartyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }

  get unavailable() {
    return this.status === 401 || this.status === 403 || this.status === 404;
  }
}

async function partyRequest<T>(
  id: string | null,
  { host, guestId, body, ...options }: RequestInit & { host?: WatchPartyHost; guestId?: string; body?: string } = {},
): Promise<T> {
  const path = id ? `/api/watch-parties/${encodeURIComponent(id)}` : "/api/watch-parties";
  const res = await fetch(apiUrl(guestId ? `${path}/guest` : path), {
    cache: "no-store",
    credentials: "include",
    signal: AbortSignal.timeout(4500),
    ...options,
    body,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(host ? { "X-Media-Party-Host": host.hostKey } : {}),
      ...(guestId ? { "X-Media-Party-Guest": guestId } : {}),
    },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new WatchPartyError(data?.error ?? "Could not reach the watch party.", res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface TimedWatchParty {
  snapshot: WatchPartySnapshot;
  receivedAt: number;
  estimatedTransitSeconds: number;
}

async function readTimedParty(id: string, guestId?: string): Promise<TimedWatchParty> {
  const startedAt = performance.now();
  const snapshot = await partyRequest<WatchPartySnapshot>(id, guestId ? { method: "PUT", guestId } : {});
  const receivedAt = performance.now();
  return {
    snapshot,
    receivedAt,
    estimatedTransitSeconds: Math.min(0.5, (receivedAt - startedAt) / 2000),
  };
}

export const watchPartyApi = {
  create: (type: WatchType, fileId: number, playback: WatchPartyPlayback) =>
    partyRequest<WatchPartyHost>(null, {
      method: "POST",
      body: JSON.stringify({ type, fileId, playback }),
    }),
  read: (id: string) => readTimedParty(id),
  syncGuest: (id: string, guestId: string) => readTimedParty(id, guestId),
  leave: (id: string, guestId: string) =>
    partyRequest<void>(id, { method: "DELETE", guestId, keepalive: true }),
  update: (host: WatchPartyHost, playback: WatchPartyPlayback) =>
    partyRequest<WatchPartyHostStatus>(host.id, { method: "PUT", host, body: JSON.stringify(playback) }),
  end: (host: WatchPartyHost, keepalive = false) =>
    partyRequest<void>(host.id, { method: "DELETE", host, keepalive }),
};

export function projectedPartyPosition(room: TimedWatchParty, now = performance.now()): number {
  return room.snapshot.positionSeconds + (room.snapshot.playing
    ? room.estimatedTransitSeconds + Math.min(4, Math.max(0, now - room.receivedAt) / 1000)
    : 0);
}

export function partyPlaybackCorrection(drift: number, playing: boolean) {
  if (Math.abs(drift) >= (playing ? 1.25 : 0.25)) return { seek: true, rate: 1 };
  // Small differences converge without repeated jumps or transcode restarts.
  const rate = playing && Math.abs(drift) >= 0.2 ? (drift > 0 ? 1.05 : 0.95) : 1;
  return { seek: false, rate };
}
