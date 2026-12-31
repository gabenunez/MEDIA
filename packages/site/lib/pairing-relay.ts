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
  RAW_P256_PUBLIC_KEY_BYTES,
  decodeBase64Url,
  decodeBase64UrlExact,
  normalizePairingCode,
  type PairRequestEnvelope,
  type PairResultEnvelope,
} from "@/lib/pairing-crypto";

export const MAX_RELAY_BODY_BYTES = 8192;
export const MANUAL_PAIRING_TTL_MS = 60 * 60 * 1000;
const RELAY_PREFIX = "media-pairing/v1";

function requestPath(id: string): string {
  return `${RELAY_PREFIX}/${id}/request.json`;
}

function resultPath(id: string): string {
  return `${RELAY_PREFIX}/${id}/result.json`;
}

function manualPairingPath(code: string): string {
  return `${RELAY_PREFIX}/codes/${code}.json`;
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

export interface ManualPairingRegistration {
  v: 1;
  code: string;
  id: string;
  key: string;
}

export interface ManualPairingRecord extends ManualPairingRegistration {
  createdAt: number;
}

function parseManualPairingFields(value: Record<string, unknown>): ManualPairingRegistration | null {
  if (value.v !== 1 || typeof value.code !== "string" || typeof value.id !== "string" || typeof value.key !== "string") {
    return null;
  }
  const code = normalizePairingCode(value.code);
  if (!code || code !== value.code || !isValidPairingId(value.id)) return null;
  const publicKey = decodeBase64UrlExact(value.key, RAW_P256_PUBLIC_KEY_BYTES);
  if (!publicKey || publicKey[0] !== 0x04) return null;
  return { v: 1, code, id: value.id, key: value.key };
}

export function parseManualPairingRegistration(value: unknown): ManualPairingRegistration | null {
  if (!isRecord(value) || !hasExactKeys(value, ["v", "code", "id", "key"])) return null;
  return parseManualPairingFields(value);
}

export function parseManualPairingRecord(value: unknown): ManualPairingRecord | null {
  if (!isRecord(value) || !hasExactKeys(value, ["v", "code", "id", "key", "createdAt"])) return null;
  if (typeof value.createdAt !== "number" || !Number.isSafeInteger(value.createdAt) || value.createdAt <= 0) return null;
  const registration = parseManualPairingFields(value);
  return registration ? { ...registration, createdAt: value.createdAt } : null;
}

export function isManualPairingActive(record: ManualPairingRecord, now = Date.now()): boolean {
  return now - record.createdAt <= MANUAL_PAIRING_TTL_MS && record.createdAt <= now + 60_000;
}

export function isAlreadyExistsError(error: unknown): boolean {
  if (error instanceof BlobPreconditionFailedError) return true;
  if (!isRecord(error)) return false;
  if (error.name === "BlobPreconditionFailedError" || error.code === "blob_already_exists") return true;
  // Vercel Blob 3.x can surface an existing path as a generic BlobError with only this message.
  return typeof error.message === "string" && /already exists|allowOverwrite/i.test(error.message);
}

async function writeEnvelope(
  pathname: string,
  envelope: PairRequestEnvelope | PairResultEnvelope | ManualPairingRecord,
): Promise<"created" | "exists"> {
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

export function saveManualPairing(record: ManualPairingRecord): Promise<"created" | "exists"> {
  return writeEnvelope(manualPairingPath(record.code), record);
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

export async function readManualPairing(codeInput: string, now = Date.now()): Promise<ManualPairingRecord | null> {
  const code = normalizePairingCode(codeInput);
  if (!code) return null;
  const raw = await readPrivateJson(manualPairingPath(code));
  if (raw === null) return null;
  const record = parseManualPairingRecord(raw);
  if (!record || record.code !== code || !isManualPairingActive(record, now)) {
    await deleteManualPairing(code);
    return null;
  }
  return record;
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

export function deleteManualPairing(codeInput: string): Promise<void> {
  const code = normalizePairingCode(codeInput);
  return code ? bestEffortDelete(manualPairingPath(code)) : Promise.resolve();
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
