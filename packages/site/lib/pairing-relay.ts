import {
  BlobPreconditionFailedError,
  del,
  get,
  put,
  type PutBlobResult,
} from "@vercel/blob";
import {
  IV_BYTES,
  MAX_ENVELOPE_CIPHERTEXT_CHARS,
  PAIR_ID_PATTERN,
  decodeBase64Url,
  decodeBase64UrlExact,
  type PairRequestEnvelope,
  type PairResultEnvelope,
} from "@/lib/pairing-crypto";

export const MAX_RELAY_BODY_BYTES = 8192;
const RELAY_PREFIX = "media-pairing/v1";

function requestPath(id: string): string {
  return `${RELAY_PREFIX}/${id}/request.json`;
}

function resultPath(id: string): string {
  return `${RELAY_PREFIX}/${id}/result.json`;
}

export function isValidPairingId(value: unknown): value is string {
  return typeof value === "string" && PAIR_ID_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(record);
  return keys.length === expected.length && expected.every((key) => Object.prototype.hasOwnProperty.call(record, key));
}

function validIv(value: unknown): value is string {
  return decodeBase64UrlExact(value, IV_BYTES) !== null;
}

function validCiphertext(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_ENVELOPE_CIPHERTEXT_CHARS) return false;
  const decoded = decodeBase64Url(value);
  return decoded !== null && decoded.length >= 16;
}

export function parsePairRequestEnvelope(value: unknown): PairRequestEnvelope | null {
  if (!isRecord(value) || !hasExactKeys(value, ["v", "phonePublicKey", "iv", "ciphertext"])) return null;
  if (value.v !== 1 || !validIv(value.iv) || !validCiphertext(value.ciphertext)) return null;
  if (!isRecord(value.phonePublicKey) || !hasExactKeys(value.phonePublicKey, ["x", "y"])) return null;
  if (
    decodeBase64UrlExact(value.phonePublicKey.x, 32) === null ||
    decodeBase64UrlExact(value.phonePublicKey.y, 32) === null
  ) {
    return null;
  }
  return {
    v: 1,
    phonePublicKey: { x: value.phonePublicKey.x as string, y: value.phonePublicKey.y as string },
    iv: value.iv,
    ciphertext: value.ciphertext,
  };
}

export function parsePairResultEnvelope(value: unknown): PairResultEnvelope | null {
  if (!isRecord(value) || !hasExactKeys(value, ["v", "iv", "ciphertext"])) return null;
  if (value.v !== 1 || !validIv(value.iv) || !validCiphertext(value.ciphertext)) return null;
  return { v: 1, iv: value.iv, ciphertext: value.ciphertext };
}

export function isAlreadyExistsError(error: unknown): boolean {
  if (error instanceof BlobPreconditionFailedError) return true;
  if (!isRecord(error)) return false;
  if (error.name === "BlobPreconditionFailedError" || error.code === "blob_already_exists") return true;
  // Vercel Blob 3.x can surface an existing path as a generic BlobError with only this message.
  return typeof error.message === "string" && /already exists|allowOverwrite/i.test(error.message);
}

async function writeEnvelope(pathname: string, envelope: PairRequestEnvelope | PairResultEnvelope): Promise<"created" | "exists"> {
  try {
    const result: PutBlobResult = await put(pathname, JSON.stringify(envelope), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      ttlDays: 1,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    void result;
    return "created";
  } catch (error) {
    if (isAlreadyExistsError(error)) return "exists";
    throw error;
  }
}

export function savePairRequest(id: string, envelope: PairRequestEnvelope): Promise<"created" | "exists"> {
  return writeEnvelope(requestPath(id), envelope);
}

export function savePairResult(id: string, envelope: PairResultEnvelope): Promise<"created" | "exists"> {
  return writeEnvelope(resultPath(id), envelope);
}

async function readPrivateJson(pathname: string): Promise<unknown | null> {
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || result.blob.size > MAX_RELAY_BODY_BYTES) return null;
  const text = await new Response(result.stream).text();
  if (new TextEncoder().encode(text).length > MAX_RELAY_BODY_BYTES) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function readPairRequest(id: string): Promise<PairRequestEnvelope | null> {
  const raw = await readPrivateJson(requestPath(id));
  if (raw === null) return null;
  const envelope = parsePairRequestEnvelope(raw);
  // A malformed blob can never become valid later and should not linger.
  if (!envelope) await deletePairRequest(id);
  return envelope;
}

export async function readPairResult(id: string): Promise<PairResultEnvelope | null> {
  const raw = await readPrivateJson(resultPath(id));
  if (raw === null) return null;
  const envelope = parsePairResultEnvelope(raw);
  if (!envelope) await deletePairResult(id);
  return envelope;
}

async function bestEffortDelete(pathname: string): Promise<void> {
  try {
    await del(pathname);
  } catch {
    // The one-day blob TTL is the fallback when an immediate cleanup call fails.
  }
}

export function deletePairRequest(id: string): Promise<void> {
  return bestEffortDelete(requestPath(id));
}

export function deletePairResult(id: string): Promise<void> {
  return bestEffortDelete(resultPath(id));
}

/** Read a request body without buffering an unbounded upload. */
export async function readLimitedBody(request: Request, maxBytes = MAX_RELAY_BODY_BYTES): Promise<string | null> {
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(merged);
}
