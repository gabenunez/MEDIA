export const CLIENT_CAPABILITIES_VERSION = 1 as const;

export interface ClientCapabilities {
  version: typeof CLIENT_CAPABILITIES_VERSION;
  /** Normalized codec names the client can decode, e.g. h264, hevc, aac. */
  videoCodecs: string[];
  audioCodecs: string[];
  /** Container extensions the client can feed to its media element. */
  containers: string[];
  hls: boolean;
  mediaSource: boolean;
  mediaCapabilities: boolean;
  /** Highest video height the runtime probed successfully (optional). */
  maxVideoHeight?: number | null;
  platform?: "web" | "tv";
}

function normalizedList(
  value: unknown,
  maxEntries = 32,
): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const normalized = entry.trim().toLowerCase().replace(/^[.]/, "");
    if (!normalized || normalized.length > 32) continue;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(normalized)) continue;
    seen.add(normalized);
    if (seen.size >= maxEntries) break;
  }
  return [...seen];
}

export function createClientCapabilities(
  input: Partial<Omit<ClientCapabilities, "version">> & { version?: number },
): ClientCapabilities {
  const maxHeightRaw = input.maxVideoHeight;
  const maxVideoHeight =
    typeof maxHeightRaw === "number" && Number.isFinite(maxHeightRaw)
      ? Math.max(240, Math.min(8640, Math.round(maxHeightRaw)))
      : null;
  return {
    version: CLIENT_CAPABILITIES_VERSION,
    videoCodecs: normalizedList(input.videoCodecs),
    audioCodecs: normalizedList(input.audioCodecs),
    containers: normalizedList(input.containers),
    hls: Boolean(input.hls),
    mediaSource: Boolean(input.mediaSource),
    mediaCapabilities: Boolean(input.mediaCapabilities),
    maxVideoHeight,
    platform: input.platform === "tv" ? "tv" : "web",
  };
}

/** Parse untrusted capability JSON from an API query parameter. */
export function parseClientCapabilities(value: unknown): ClientCapabilities | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    if (!value.trim() || value.length > 4096) return null;
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const candidate = parsed as Partial<ClientCapabilities>;
  if (candidate.version !== CLIENT_CAPABILITIES_VERSION) return null;
  return createClientCapabilities(candidate);
}

export function serializeClientCapabilities(capabilities: ClientCapabilities): string {
  return JSON.stringify(createClientCapabilities(capabilities));
}
