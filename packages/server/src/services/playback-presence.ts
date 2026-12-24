export type PlaybackPresenceState = "playing" | "paused";

export interface PlaybackPresenceInput {
  sessionId: string;
  profileId: number;
  itemType: "movie" | "episode";
  itemId: number;
  state: PlaybackPresenceState;
  nowMs?: number;
}

export interface PlaybackPresenceSession {
  sessionId: string;
  profileId: number;
  itemType: "movie" | "episode";
  itemId: number;
  state: PlaybackPresenceState;
  lastSeenAtMs: number;
}

export const PLAYBACK_PRESENCE_TTL_MS = 120_000;

export class PlaybackPresenceTracker {
  private sessions = new Map<string, PlaybackPresenceSession>();
  private closedSessions = new Map<string, { profileId: number; closedAtMs: number }>();

  constructor(
    private readonly ttlMs = PLAYBACK_PRESENCE_TTL_MS,
    private readonly clock: () => number = Date.now,
  ) {}

  heartbeat(input: PlaybackPresenceInput): PlaybackPresenceSession | null {
    const nowMs = input.nowMs ?? this.clock();
    this.prune(nowMs);
    if (this.closedSessions.has(this.sessionKey(input.sessionId, input.profileId))) {
      return null;
    }
    const existing = this.sessions.get(input.sessionId);
    if (
      existing &&
      (existing.profileId !== input.profileId ||
        existing.itemType !== input.itemType ||
        existing.itemId !== input.itemId)
    ) {
      return null;
    }

    const session: PlaybackPresenceSession = {
      sessionId: input.sessionId,
      profileId: input.profileId,
      itemType: input.itemType,
      itemId: input.itemId,
      state: input.state,
      lastSeenAtMs: nowMs,
    };
    this.sessions.set(input.sessionId, session);
    return session;
  }

  close(sessionId: string, profileId?: number): boolean {
    const existing = this.sessions.get(sessionId);
    if (existing && profileId != null && existing.profileId !== profileId) return false;
    const ownerProfileId = profileId ?? existing?.profileId;
    if (ownerProfileId == null) return false;

    // Remember closes briefly so a heartbeat that raced an unload cannot
    // recreate a session after its close request won.
    this.closedSessions.set(this.sessionKey(sessionId, ownerProfileId), {
      profileId: ownerProfileId,
      closedAtMs: this.clock(),
    });
    if (!existing) return false;
    return this.sessions.delete(sessionId);
  }

  list(nowMs = this.clock()): PlaybackPresenceSession[] {
    this.prune(nowMs);
    return [...this.sessions.values()].sort(
      (left, right) =>
        right.lastSeenAtMs - left.lastSeenAtMs || right.sessionId.localeCompare(left.sessionId),
    );
  }

  clear(): void {
    this.sessions.clear();
    this.closedSessions.clear();
  }

  private sessionKey(sessionId: string, profileId: number): string {
    return `${sessionId}:${profileId}`;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.ttlMs;
    for (const [sessionId, session] of this.sessions) {
      if (session.lastSeenAtMs < cutoff) this.sessions.delete(sessionId);
    }
    for (const [key, closed] of this.closedSessions) {
      if (closed.closedAtMs < cutoff) this.closedSessions.delete(key);
    }
  }
}

export const playbackPresenceTracker = new PlaybackPresenceTracker();
