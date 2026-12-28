import { lookup as dnsLookup } from "node:dns";
import { lookup } from "node:dns/promises";
import https, { type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { gunzipSync } from "node:zlib";

export interface PublicHttpsResponse {
  status: number;
  ok: boolean;
  body: Buffer;
}

type NodeLookup = NonNullable<RequestOptions["lookup"]>;

function ipv4Octets(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => Number(part));
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return octets;
}

function isPrivateIpv4(address: string): boolean {
  const octets = ipv4Octets(address);
  if (!octets) return false;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6(address: string): number[] | null {
  if (address.includes("%")) return null;
  let source = address.toLowerCase();
  const embedded = source.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (embedded) {
    const octets = ipv4Octets(embedded);
    if (!octets) return null;
    const high = ((octets[0]! << 8) | octets[1]!).toString(16);
    const low = ((octets[2]! << 8) | octets[3]!).toString(16);
    source = `${source.slice(0, -embedded.length)}${high}:${low}`;
  }

  const halves = source.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (!part) return [];
    const values: number[] = [];
    for (const group of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      values.push(Number.parseInt(group, 16));
    }
    return values;
  };
  const left = parse(halves[0] ?? "");
  const right = parse(halves[1] ?? "");
  if (!left || !right) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

/** Reject loopback, RFC1918, link-local, metadata, and non-public IPv6 ranges. */
export function isPublicIpAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(normalized);
  if (version === 4) return !isPrivateIpv4(normalized);
  if (version !== 6) return false;

  const groups = parseIpv6(normalized);
  if (!groups) return false;
  const [h0, h1, h2, h3, h4, h5, , h7] = groups;

  if (groups.every((group) => group === 0)) return false;
  if (groups.slice(0, 7).every((group) => group === 0) && h7 === 1) return false;
  // Reject IPv4-mapped and IPv4-compatible forms, including expanded spellings.
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) return false;
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) return false;
  if (h0 === 0x0064 && h1 === 0xff9b) return false;
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return false;
  if (h0 === 0x2001 && h1 === 0) return false;
  if (h0 === 0x2001 && h1 === 0x0002 && h2 === 0) return false;
  if (h0 === 0x2001 && h1 === 0x0db8) return false;
  if (h0 === 0x2001 && ((h1! & 0xfff0) === 0x0010 || (h1! & 0xfff0) === 0x0020)) return false;
  // 6to4 can embed a private IPv4 destination in its address.
  if (h0 === 0x2002) return false;
  // Only global unicast (2000::/3) is eligible after the exclusions above.
  return (h0! & 0xe000) === 0x2000;
}

/** Reject loopback, RFC1918, link-local, metadata, and non-HTTPS destinations. */
export async function assertPublicHttpsUrl(input: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Invalid external download URL");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Invalid external download URL");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Invalid external download URL");
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("Could not resolve the external download host");
  }
  if (addresses.length === 0 || addresses.some((entry) => !isPublicIpAddress(entry.address))) {
    throw new Error("Invalid external download URL");
  }
  return url;
}

/**
 * Resolve and validate every address at connection time, then use the validated
 * address for that socket. This prevents a second DNS lookup from rebinding a
 * checked hostname to a private destination between validation and connect.
 */
const guardedLookup: NodeLookup = (hostname, options, callback) => {
  const family = options.family === 4 || options.family === 6 ? options.family : undefined;
  dnsLookup(
    hostname,
    { all: true, verbatim: true, ...(family ? { family } : {}) },
    (error, addresses) => {
      if (error) {
        callback(error, "");
        return;
      }
      if (addresses.length === 0 || addresses.some((entry) => !isPublicIpAddress(entry.address))) {
        callback(new Error("Invalid external download URL"), "");
        return;
      }
      if (options.all) {
        callback(null, addresses);
        return;
      }
      const selected = addresses[0]!;
      callback(null, selected.address, selected.family);
    },
  );
};

/**
 * Download from a public HTTPS endpoint without following redirects. Requests
 * are pinned to the DNS result that passed the public-address check.
 */
export async function fetchPublicHttps(
  input: string,
  options: {
    headers?: ConstructorParameters<typeof Headers>[0];
    maxBytes: number;
    timeoutMs?: number;
  },
): Promise<PublicHttpsResponse> {
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) {
    throw new Error("Invalid external download size limit");
  }
  const url = await assertPublicHttpsUrl(input);
  const headers = new Headers(options.headers);
  headers.set("Accept-Encoding", "identity");
  const timeoutMs = options.timeoutMs ?? 15_000;

  return await new Promise<PublicHttpsResponse>((resolve, reject) => {
    let settled = false;
    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const request = https.request(
      url,
      {
        method: "GET",
        headers: Object.fromEntries(headers.entries()),
        agent: false,
        lookup: guardedLookup,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (response) => {
        const status = response.statusCode ?? 502;
        if (status < 200 || status >= 300) {
          response.resume();
          settled = true;
          resolve({ status, ok: false, body: Buffer.alloc(0) });
          return;
        }

        const chunks: Buffer[] = [];
        let length = 0;
        const fail = (error: Error) => {
          finishError(error);
          response.destroy();
          request.destroy();
        };
        response.on("data", (chunk: Buffer | string) => {
          if (settled) return;
          const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
          length += buffer.byteLength;
          if (length > options.maxBytes) {
            fail(new Error("External download exceeded the size limit"));
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({ status, ok: true, body: Buffer.concat(chunks, length) });
        });
        response.on("aborted", () => fail(new Error("External response was interrupted")));
        response.on("error", fail);
      },
    );

    request.on("error", (error) => {
      if (error.name === "AbortError" || error.name === "TimeoutError") {
        finishError(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`));
        return;
      }
      finishError(error);
    });
    request.end();
  });
}

export async function readResponseBytesLimited(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  if (!response.body) throw new Error("External response was empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        throw new Error("External download exceeded the size limit");
      }
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks, length);
}

export function gunzipLimited(buffer: Buffer, maxBytes: number): Buffer {
  return gunzipSync(buffer, { maxOutputLength: maxBytes });
}
