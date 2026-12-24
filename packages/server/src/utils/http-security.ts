import type { FastifyReply, FastifyRequest } from "fastify";

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=()",
  "Content-Security-Policy":
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
} as const;

export const CAST_CORS_EXPOSED_HEADERS =
  "Content-Length, Content-Range, Date, Accept-Ranges, Content-Type, Retry-After";

export function applySecurityHeaders(reply: FastifyReply, https: boolean): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    reply.header(name, value);
  }
  if (https) {
    reply.header("Strict-Transport-Security", "max-age=31536000");
  }
}

/** Media responses need credential-free wildcard CORS for Chromecast and AirPlay. */
export function applyCastCorsHeaders(reply: FastifyReply): void {
  reply
    .header("Access-Control-Allow-Origin", "*")
    .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
    .header(
      "Access-Control-Allow-Headers",
      "Content-Type, Range, Origin, Accept-Encoding",
    )
    .header("Access-Control-Expose-Headers", CAST_CORS_EXPOSED_HEADERS);
  reply.removeHeader("access-control-allow-credentials");
}

function firstHeader(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return firstHeader(value[0]);
  if (typeof value !== "string") return null;
  return value.split(",")[0]?.trim() || null;
}

function isMutatingMethod(method: string): boolean {
  return method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
}

/**
 * Reject browser-initiated cross-site writes while allowing native clients
 * (which send neither Sec-Fetch-Site nor Origin) and ordinary curl/API clients.
 */
export function isCrossSiteWrite(request: Pick<FastifyRequest, "method" | "headers" | "protocol">): boolean {
  if (!isMutatingMethod(request.method)) return false;

  const fetchSite = firstHeader(request.headers["sec-fetch-site"]);
  if (fetchSite === "cross-site" || fetchSite === "same-site") return true;
  // Fetch Metadata is browser-controlled and survives reverse proxies that
  // rewrite Host without forwarding X-Forwarded-Host.
  if (fetchSite === "same-origin") return false;

  const originHeader = firstHeader(request.headers.origin);
  if (!originHeader) return false;

  let origin: URL;
  try {
    origin = new URL(originHeader);
  } catch {
    return true;
  }
  if (origin.protocol !== "http:" && origin.protocol !== "https:") return true;

  const forwardedHost = firstHeader(request.headers["x-forwarded-host"]);
  const host = forwardedHost ?? firstHeader(request.headers.host);
  if (!host) return true;
  const forwardedProto = firstHeader(request.headers["x-forwarded-proto"]);
  const protocol = forwardedProto ?? request.protocol;
  try {
    const expected = new URL(`${protocol}://${host}`);
    return origin.protocol !== expected.protocol || origin.host !== expected.host;
  } catch {
    return true;
  }
}


/** Remove bearer-like query credentials before request URLs reach logs. */
export function redactSensitiveUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl, "http://localhost");
    for (const key of ["castToken", "token", "key", "api_key"]) {
      if (url.searchParams.has(key)) url.searchParams.set(key, "REDACTED");
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return rawUrl.split("?")[0] ?? rawUrl;
  }
}
