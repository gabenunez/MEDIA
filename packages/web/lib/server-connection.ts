export type ServerConnectionStatus = "online" | "unreachable";

export interface ServerConnectionSnapshot {
  status: ServerConnectionStatus;
  source: string | null;
  changedAt: number;
  recoveryCount: number;
  playbackBuffered: boolean;
}

export const SERVER_UNREACHABLE_MESSAGE =
  "Can't reach MEDIA!. Check that the server is running and this TV is on the same network.";

export const SERVER_RECONNECTED_EVENT = "media-server-reconnected";

const RETRY_DELAYS_MS = [1_500, 2_500, 4_000, 5_000] as const;
export const PLAYBACK_BUFFER_HOLD_SECONDS = 0.25;

let snapshot: ServerConnectionSnapshot = {
  status: "online",
  source: null,
  changedAt: 0,
  recoveryCount: 0,
  playbackBuffered: false,
};
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function getServerConnectionSnapshot(): ServerConnectionSnapshot {
  return snapshot;
}

export function subscribeServerConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportServerUnreachable(source = "api"): void {
  if (snapshot.status === "unreachable") return;
  snapshot = {
    ...snapshot,
    status: "unreachable",
    source,
    changedAt: Date.now(),
  };
  emit();
}

export function reportServerReachable(): void {
  if (snapshot.status === "online") return;
  snapshot = {
    ...snapshot,
    status: "online",
    source: null,
    changedAt: Date.now(),
    recoveryCount: snapshot.recoveryCount + 1,
  };
  emit();
}

export function resetServerConnectionState(): void {
  snapshot = {
    status: "online",
    source: null,
    changedAt: 0,
    recoveryCount: 0,
    playbackBuffered: false,
  };
  emit();
}

/** Keep TV outage chrome hidden while the active player still has playable buffer. */
export function reportPlaybackBufferAhead(seconds: number): void {
  const playbackBuffered = Number.isFinite(seconds) && seconds > PLAYBACK_BUFFER_HOLD_SECONDS;
  if (snapshot.playbackBuffered === playbackBuffered) return;
  snapshot = { ...snapshot, playbackBuffered };
  if (snapshot.status === "unreachable") emit();
}

export function shouldShowServerOutage(snapshot: ServerConnectionSnapshot): boolean {
  return snapshot.status === "unreachable" && !snapshot.playbackBuffered;
}

function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return name === "AbortError";
}

/** HTTP gateway statuses that mean the web/API upstream is unavailable. */
export function isTemporaryUnavailableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** True for browser network failures, not application/HTTP errors or aborts. */
export function isServerUnreachableError(
  error: unknown,
  options?: { response?: Response | null; aborted?: boolean },
): boolean {
  if (options?.aborted || isAbortLikeError(error)) return false;
  if (options?.response && isTemporaryUnavailableStatus(options.response.status)) {
    return true;
  }
  if (!error) return false;
  if (error instanceof TypeError) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /failed to fetch|fetch failed|network\s?error|network request failed|load failed|connection refused|econnrefused|enotfound|econnreset|timed?\s?out|offline/i.test(
    message,
  );
}

export function nextServerRetryDelayMs(attempt: number): number {
  const index = Math.max(0, Math.min(RETRY_DELAYS_MS.length - 1, Math.floor(attempt)));
  return RETRY_DELAYS_MS[index]!;
}

/** Player pages recover in place; catalog/settings pages reload fresh data. */
export function shouldReloadAfterReconnect(pathname: string): boolean {
  return !/(?:^|\/)watch(?:\/|$)/.test(pathname);
}
