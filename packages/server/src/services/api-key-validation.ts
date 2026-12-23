const VALIDATION_TIMEOUT_MS = 8000;
const USER_AGENT = "MEDIA/1.0";

export class ApiKeyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiKeyValidationError";
  }
}

/** Empty values and placeholders clear a key instead of being verified. */
export function shouldValidateApiKey(apiKey: string): boolean {
  const trimmed = apiKey.trim();
  return Boolean(trimmed && trimmed !== "YOUR_KEY_HERE");
}

async function verifyRequest(
  url: URL,
  init: RequestInit,
  provider: string,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(VALIDATION_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new ApiKeyValidationError(`${provider} did not respond in time. Try again.`);
    }
    throw new ApiKeyValidationError(
      `Could not reach ${provider} to verify the key. Check your connection and try again.`,
    );
  }
  if (response.ok) return response;
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new ApiKeyValidationError(
      `${provider} rejected this API key. Check the key and try again.`,
    );
  }
  throw new ApiKeyValidationError(
    `${provider} could not verify the key right now (HTTP ${response.status}).`,
  );
}

export async function validateTmdbApiKey(apiKey: string): Promise<void> {
  const url = new URL("https://api.themoviedb.org/3/configuration");
  url.searchParams.set("api_key", apiKey.trim());
  await verifyRequest(url, { headers: { Accept: "application/json" } }, "TMDB");
}

export async function validateFanartApiKey(apiKey: string): Promise<void> {
  const url = new URL("https://webservice.fanart.tv/v3/movies/550");
  url.searchParams.set("api_key", apiKey.trim());
  await verifyRequest(
    url,
    { headers: { Accept: "application/json" }, redirect: "error" },
    "fanart.tv",
  );
}

export async function validateOpenSubtitlesApiKey(apiKey: string): Promise<void> {
  const url = new URL("https://api.opensubtitles.com/api/v1/subtitles");
  url.searchParams.set("query", "test");
  url.searchParams.set("languages", "en");
  await verifyRequest(
    url,
    {
      headers: {
        "Api-Key": apiKey.trim(),
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
    },
    "OpenSubtitles",
  );
}

export async function validateWyzieApiKey(apiKey: string): Promise<void> {
  const url = new URL("https://sub.wyzie.io/search");
  url.searchParams.set("id", "tt0133093");
  url.searchParams.set("key", apiKey.trim());
  url.searchParams.set("source", "all");
  url.searchParams.set("format", "srt");
  url.searchParams.set("encoding", "utf-8");
  const response = await verifyRequest(
    url,
    {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
    },
    "Wyzie",
  );
  const payload = await response.json().catch(() => null) as { error?: unknown } | unknown[] | null;
  if (payload && !Array.isArray(payload) && typeof payload === "object" && "error" in payload && payload.error) {
    throw new ApiKeyValidationError(`Wyzie rejected this API key: ${String(payload.error)}`);
  }
}
