import crypto from "node:crypto";

export type SubtitleDownloadProvider = "opensubtitles" | "wyzie";

export interface SubtitleDownloadGrant {
  profileId: number;
  provider: SubtitleDownloadProvider;
  targetFileId: number;
  targetType: "movie" | "episode";
  sourceFileId?: number;
  sourceUrl?: string;
  sourceId: string;
  language: string;
  release: string;
  expiresAtMs: number;
}

export const SUBTITLE_DOWNLOAD_GRANT_TTL_MS = 10 * 60 * 1000;
const MAX_DOWNLOAD_GRANTS = 2048;
const GRANT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

/**
 * Short-lived, one-time credentials bind a downloaded subtitle to the exact
 * search result and local media file the user selected.
 */
export class SubtitleDownloadGrantStore {
  private grants = new Map<string, SubtitleDownloadGrant>();

  constructor(private readonly now: () => number = Date.now) {}

  issue(
    input: Omit<SubtitleDownloadGrant, "expiresAtMs">,
  ): string {
    this.prune();
    while (this.grants.size >= MAX_DOWNLOAD_GRANTS) {
      const oldest = this.grants.keys().next().value as string | undefined;
      if (!oldest) break;
      this.grants.delete(oldest);
    }
    const token = crypto.randomBytes(24).toString("base64url");
    this.grants.set(token, {
      ...input,
      expiresAtMs: this.now() + SUBTITLE_DOWNLOAD_GRANT_TTL_MS,
    });
    return token;
  }

  take(
    token: string,
    expected: {
      profileId: number;
      provider?: SubtitleDownloadProvider;
      targetFileId: number;
      targetType: "movie" | "episode";
    },
  ): SubtitleDownloadGrant | null {
    if (!GRANT_TOKEN_PATTERN.test(token)) return null;
    const grant = this.grants.get(token);
    if (!grant) return null;
    if (grant.expiresAtMs <= this.now()) {
      this.grants.delete(token);
      return null;
    }
    if (
      grant.profileId !== expected.profileId ||
      grant.targetFileId !== expected.targetFileId ||
      grant.targetType !== expected.targetType ||
      (expected.provider !== undefined && grant.provider !== expected.provider)
    ) {
      return null;
    }
    this.grants.delete(token);
    return grant;
  }

  private prune(): void {
    const now = this.now();
    for (const [token, grant] of this.grants) {
      if (grant.expiresAtMs <= now) this.grants.delete(token);
    }
  }
}
