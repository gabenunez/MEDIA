import type { WatchType } from "./routes.js";

export const WATCH_PARTY_ID_PATTERN = /^[a-f0-9]{32}$/;
export const WATCH_PARTY_HOST_HOLD_MS = 8_000;

export interface WatchPartyPlayback {
  positionSeconds: number;
  playing: boolean;
}

export interface WatchPartySnapshot extends WatchPartyPlayback {
  id: string;
  type: WatchType;
  fileId: number;
  mediaId: number;
  title: string;
  hostConnected: boolean;
}

export interface WatchPartyHost {
  id: string;
  hostKey: string;
}

export interface WatchPartyHostStatus {
  guestCount: number;
}
