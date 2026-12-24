import { lookup } from "node:dns/promises";
import { gunzipSync } from "node:zlib";

const BLOCKED_IPV4_RANGES: Array<[number, number]> = [
  [0, 8],
  [10, 8],
  [100, 6],
  [127, 8],
  [169, 8],
  [172, 4],
  [192, 7],
  [198, 2],
];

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
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

export function isPublicIpAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized.startsWith("::ffff:")) return false;
  if (normalized.includes(".")) {
    return !normalized.includes(":") && !isPrivateIpv4(normalized);
  }
  if (!normalized.includes(":")) return false;
  if (normalized === "::" || normalized === "::1") return false;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return false;
  if (/^fe[89ab]/.test(normalized)) return false;
  if (normalized.startsWith("ff")) return false;
  if (normalized.startsWith("2001:db8:")) return false;
  // Reject IPv4-mapped/embedded addresses rather than trying to normalize them.
  if (normalized.startsWith("::")) return false;
  return true;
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

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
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
