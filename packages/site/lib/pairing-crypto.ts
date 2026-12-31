/**
 * End-to-end pairing primitives shared by the phone page and tests.
 *
 * The pairing ID and TV public key arrive in the QR code's URL fragment or
 * through a short-lived manual-code lookup. Phone and TV derive a one-use
 * AES-GCM key with ephemeral P-256 ECDH; the relay never receives the server
 * address or password.
 */

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const PAIR_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
export const RAW_P256_PUBLIC_KEY_BYTES = 65;
export const IV_BYTES = 12;
export const MAX_ENVELOPE_CIPHERTEXT_CHARS = 6144;
export const MAX_PAIR_HOST_CHARS = 2048;
export const MAX_PAIR_PORT_CHARS = 10;
export const MAX_PAIR_PASSWORD_CHARS = 2048;
export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PAIRING_CODE_LENGTH = 4;
export const PAIRING_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;

export interface PairingInvite {
  id: string;
  /** Uncompressed P-256 point: 0x04 || X (32 bytes) || Y (32 bytes). */
  tvPublicKey: Uint8Array;
  /** Fixed four-character code generated for this TV setup screen. */
  pairingCode: string;
}

export interface PhonePublicKey {
  x: string;
  y: string;
}

export interface PairRequestEnvelope {
  v: 1;
  phonePublicKey: PhonePublicKey;
  iv: string;
  ciphertext: string;
}

export interface PairResultEnvelope {
  v: 1;
  iv: string;
  ciphertext: string;
}

export interface PhonePairingSession {
  invite: PairingInvite;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  aesKey: CryptoKey;
}

export interface TelevisionPairingKeys {
  publicKey: CryptoKey;
  publicKeyRaw: Uint8Array;
  privateKey: CryptoKey;
}

export interface PairHelloPayload {
  kind: "hello";
  /** Phone-generated short authentication string. Encrypted end to end; shown on both screens. */
  confirmationCode: string;
}

export interface PairRequestPayload {
  kind: "pair";
  host: string;
  port: string;
  password: string;
  /** Must match the code previously announced by this phone for the same pairing invite. */
  confirmationCode: string;
}

export interface PairResultPayload {
  ok: boolean;
  error?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64URL_ALPHABET[b0 >> 2];
    out += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) {
      out += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    }
    if (i + 2 < bytes.length) {
      out += BASE64URL_ALPHABET[b2 & 0x3f];
    }
  }
  return out;
}

/** Strict unpadded base64url decoding. Returns null for malformed or non-canonical input. */
export function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 8192 ||
    value.length % 4 === 1 ||
    !BASE64URL_PATTERN.test(value)
  ) {
    return null;
  }

  const outLength = Math.floor((value.length * 3) / 4);
  const out = new Uint8Array(outLength);
  let outIndex = 0;

  for (let i = 0; i < value.length; i += 4) {
    const c0 = BASE64URL_ALPHABET.indexOf(value[i]);
    const c1 = BASE64URL_ALPHABET.indexOf(value[i + 1]);
    const c2 = i + 2 < value.length ? BASE64URL_ALPHABET.indexOf(value[i + 2]) : -1;
    const c3 = i + 3 < value.length ? BASE64URL_ALPHABET.indexOf(value[i + 3]) : -1;
    if (c0 < 0 || c1 < 0 || (i + 2 < value.length && c2 < 0) || (i + 3 < value.length && c3 < 0)) {
      return null;
    }

    out[outIndex++] = (c0 << 2) | (c1 >> 4);
    if (c2 >= 0) {
      out[outIndex++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
    }
    if (c3 >= 0) {
      out[outIndex++] = ((c2 & 0x03) << 6) | c3;
    }
  }

  // Reject alternate encodings with non-zero unused trailing bits.
  if (encodeBase64Url(out) !== value) return null;
  return out;
}

export function decodeBase64UrlExact(value: unknown, byteLength: number): Uint8Array<ArrayBuffer> | null {
  if (typeof value !== "string") return null;
  const decoded = decodeBase64Url(value);
  return decoded && decoded.length === byteLength ? decoded : null;
}

export function parsePairingFragment(hash: string): PairingInvite | null {
  if (typeof hash !== "string" || hash.length > 512) return null;
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!fragment) return null;

  const params = new URLSearchParams(fragment);
  if (Array.from(params.keys()).length !== 4) return null;
  const version = params.get("v");
  const id = params.get("id");
  const key = params.get("key");
  const pairingCode = params.get("code");
  if (version !== "1" || id === null || key === null || pairingCode === null || !PAIR_ID_PATTERN.test(id)) {
    return null;
  }
  return buildPairingInvite(id, key, pairingCode);
}

function buildPairingInvite(id: unknown, key: unknown, pairingCodeInput: unknown): PairingInvite | null {
  if (typeof id !== "string" || !PAIR_ID_PATTERN.test(id)) return null;
  if (typeof pairingCodeInput !== "string") return null;
  const pairingCode = normalizePairingCode(pairingCodeInput);
  if (!pairingCode) return null;
  const tvPublicKey = decodeBase64UrlExact(key, RAW_P256_PUBLIC_KEY_BYTES);
  if (!tvPublicKey || tvPublicKey[0] !== 0x04) return null;
  return { id, tvPublicKey, pairingCode };
}

export function parsePairingLookup(value: unknown, pairingCode: string): PairingInvite | null {
  if (!isRecord(value) || Object.keys(value).length !== 3 || value.v !== 1) return null;
  return buildPairingInvite(value.id, value.key, pairingCode);
}

function rawPublicKeyToJwk(raw: Uint8Array): JsonWebKey | null {
  if (raw.length !== RAW_P256_PUBLIC_KEY_BYTES || raw[0] !== 0x04) return null;
  return {
    kty: "EC",
    crv: "P-256",
    x: encodeBase64Url(raw.slice(1, 33)),
    y: encodeBase64Url(raw.slice(33, 65)),
    ext: true,
  };
}

function validCoordinate(value: unknown): value is string {
  return decodeBase64UrlExact(value, 32) !== null;
}

function publicKeyFromCoordinates(publicKey: PhonePublicKey): JsonWebKey | null {
  if (!validCoordinate(publicKey.x) || !validCoordinate(publicKey.y)) return null;
  return { kty: "EC", crv: "P-256", x: publicKey.x, y: publicKey.y, ext: true };
}

async function derivePairingKey(
  privateKey: CryptoKey,
  peerPublicKey: CryptoKey,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function createTelevisionPairingKeys(): Promise<TelevisionPairingKeys> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  if (!validCoordinate(jwk.x) || !validCoordinate(jwk.y)) {
    throw new Error("Could not export the pairing public key");
  }
  const x = decodeBase64UrlExact(jwk.x, 32)!;
  const y = decodeBase64UrlExact(jwk.y, 32)!;
  const raw = new Uint8Array(RAW_P256_PUBLIC_KEY_BYTES);
  raw[0] = 0x04;
  raw.set(x, 1);
  raw.set(y, 33);
  return { publicKey: pair.publicKey, publicKeyRaw: raw, privateKey: pair.privateKey };
}

export function createPairingId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return encodeBase64Url(bytes);
}

export async function createPhoneSession(invite: PairingInvite): Promise<PhonePairingSession> {
  if (!PAIR_ID_PATTERN.test(invite.id)) throw new Error("Invalid pairing ID");
  const tvJwk = rawPublicKeyToJwk(invite.tvPublicKey);
  if (!tvJwk) throw new Error("Invalid TV public key");
  const tvPublicKey = await crypto.subtle.importKey(
    "jwk",
    tvJwk,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  )) as CryptoKeyPair;
  const aesKey = await derivePairingKey(pair.privateKey, tvPublicKey);
  return { invite, privateKey: pair.privateKey, publicKey: pair.publicKey, aesKey };
}

async function sealPayload(
  session: PhonePairingSession,
  payload: Record<string, unknown>,
): Promise<PairRequestEnvelope> {
  const { invite, publicKey, aesKey } = session;
  const publicJwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
  if (!validCoordinate(publicJwk.x) || !validCoordinate(publicJwk.y)) {
    throw new Error("Could not export the phone public key");
  }
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plaintext = encoder.encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(invite.id), tagLength: 128 },
    aesKey,
    plaintext,
  );
  return {
    v: 1,
    phonePublicKey: { x: publicJwk.x, y: publicJwk.y },
    iv: encodeBase64Url(iv),
    ciphertext: encodeBase64Url(new Uint8Array(encrypted)),
  };
}

/** Announces only the random comparison code; no server address or password is included. */
export async function sealPairHello(
  session: PhonePairingSession,
  confirmationCode: string,
): Promise<PairRequestEnvelope> {
  if (!PAIRING_CODE_PATTERN.test(confirmationCode)) {
    throw new Error("Invalid confirmation code");
  }
  return sealPayload(session, { kind: "hello", confirmationCode } satisfies PairHelloPayload);
}

export async function sealPairRequest(
  session: PhonePairingSession,
  payload: PairRequestPayload,
): Promise<PairRequestEnvelope> {
  if (payload.kind !== "pair") throw new Error("Invalid pairing request");
  if (!PAIRING_CODE_PATTERN.test(payload.confirmationCode)) {
    throw new Error("Invalid confirmation code");
  }
  return sealPayload(session, {
    kind: "pair",
    host: payload.host,
    port: payload.port,
    password: payload.password,
    confirmationCode: payload.confirmationCode,
  });
}

export async function openPairResult(
  session: PhonePairingSession,
  envelope: PairResultEnvelope,
): Promise<PairResultPayload | null> {
  const iv = decodeBase64UrlExact(envelope.iv, IV_BYTES);
  const ciphertext = decodeBase64Url(envelope.ciphertext);
  if (!iv || !ciphertext || ciphertext.length < 16 || envelope.ciphertext.length > MAX_ENVELOPE_CIPHERTEXT_CHARS) {
    return null;
  }
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(session.invite.id), tagLength: 128 },
      session.aesKey,
      ciphertext,
    );
    const parsed = JSON.parse(decoder.decode(new Uint8Array(decrypted))) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.ok !== "boolean") return null;
    if (parsed.ok) return { ok: true };
    const error = typeof parsed.error === "string" ? parsed.error.trim().slice(0, 300) : "";
    return { ok: false, error: error || "The TV could not connect to that server." };
  } catch {
    return null;
  }
}

async function openPayload(
  keys: TelevisionPairingKeys,
  envelope: PairRequestEnvelope,
  id: string,
): Promise<{ parsed: Record<string, unknown>; phonePublicKey: CryptoKey; aesKey: CryptoKey } | null> {
  const iv = decodeBase64UrlExact(envelope.iv, IV_BYTES);
  const ciphertext = decodeBase64Url(envelope.ciphertext);
  const phoneJwk = publicKeyFromCoordinates(envelope.phonePublicKey);
  if (!iv || !ciphertext || ciphertext.length < 16 || !phoneJwk) return null;
  try {
    const phonePublicKey = await crypto.subtle.importKey(
      "jwk",
      phoneJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const aesKey = await derivePairingKey(keys.privateKey, phonePublicKey);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(id), tagLength: 128 },
      aesKey,
      ciphertext,
    );
    const parsed = JSON.parse(decoder.decode(new Uint8Array(decrypted))) as Record<string, unknown>;
    return parsed && typeof parsed === "object" ? { parsed, phonePublicKey, aesKey } : null;
  } catch {
    return null;
  }
}

/** TV-side helpers used by interoperability tests; the Android client mirrors this format in Kotlin. */
export async function openPairHello(
  keys: TelevisionPairingKeys,
  envelope: PairRequestEnvelope,
  id: string,
): Promise<{ confirmationCode: string; phonePublicKey: CryptoKey; aesKey: CryptoKey } | null> {
  const opened = await openPayload(keys, envelope, id);
  if (
    !opened ||
    opened.parsed.kind !== "hello" ||
    typeof opened.parsed.confirmationCode !== "string" ||
    !PAIRING_CODE_PATTERN.test(opened.parsed.confirmationCode)
  ) {
    return null;
  }
  return {
    confirmationCode: opened.parsed.confirmationCode,
    phonePublicKey: opened.phonePublicKey,
    aesKey: opened.aesKey,
  };
}

export async function openPairRequest(
  keys: TelevisionPairingKeys,
  envelope: PairRequestEnvelope,
  id: string,
): Promise<{ payload: PairRequestPayload; phonePublicKey: CryptoKey; aesKey: CryptoKey } | null> {
  const opened = await openPayload(keys, envelope, id);
  if (
    !opened ||
    opened.parsed.kind !== "pair" ||
    typeof opened.parsed.host !== "string" ||
    typeof opened.parsed.port !== "string" ||
    typeof opened.parsed.password !== "string" ||
    typeof opened.parsed.confirmationCode !== "string" ||
    !PAIRING_CODE_PATTERN.test(opened.parsed.confirmationCode)
  ) {
    return null;
  }
  return {
    payload: {
      kind: "pair",
      host: opened.parsed.host,
      port: opened.parsed.port,
      password: opened.parsed.password,
      confirmationCode: opened.parsed.confirmationCode,
    },
    phonePublicKey: opened.phonePublicKey,
    aesKey: opened.aesKey,
  };
}

export async function sealPairResult(
  aesKey: CryptoKey,
  id: string,
  payload: PairResultPayload,
): Promise<PairResultEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plaintext = encoder.encode(JSON.stringify(payload.ok ? { ok: true } : { ok: false, error: payload.error ?? "Connection failed" }));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(id), tagLength: 128 },
    aesKey,
    plaintext,
  );
  return { v: 1, iv: encodeBase64Url(iv), ciphertext: encodeBase64Url(new Uint8Array(encrypted)) };
}

/** Uniform four-character code using unambiguous uppercase letters and digits. */
export function createPairingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PAIRING_CODE_LENGTH));
  return Array.from(bytes, (byte) => PAIRING_CODE_ALPHABET[byte & 31]).join("");
}

export function normalizePairingCode(value: string): string | null {
  const normalized = value.toUpperCase().replace(/[\s-]+/g, "");
  return PAIRING_CODE_PATTERN.test(normalized) ? normalized : null;
}

export function formatPairingCode(code: string): string {
  return normalizePairingCode(code) ?? "";
}

export function pairingUrlFor(origin: string, id: string, publicKeyRaw: Uint8Array, pairingCode: string): string {
  if (!PAIRING_CODE_PATTERN.test(pairingCode)) throw new Error("Invalid pairing code");
  return `${origin.replace(/\/$/, "")}/link/#v=1&id=${encodeURIComponent(id)}&key=${encodeURIComponent(encodeBase64Url(publicKeyRaw))}&code=${encodeURIComponent(pairingCode)}`;
}

export type ServerAddressValidation =
  | { ok: true; host: string; port: string }
  | { ok: false; error: string };

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".local")) return true;
  if (!host.includes(".") && !host.includes(":")) return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((part) => part > 255)) return false;
  const [a, b] = octets;
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** The Play release only accepts HTTPS; reject local/cleartext targets before encrypting anything. */
export function validateHttpsServerAddress(hostInput: string, portInput: string): ServerAddressValidation {
  const host = hostInput.trim();
  const port = portInput.trim();
  if (!host) return { ok: false, error: "Enter your MEDIA! server address." };
  if (host.length > MAX_PAIR_HOST_CHARS) return { ok: false, error: "That server address is too long." };
  if (port.length > MAX_PAIR_PORT_CHARS) return { ok: false, error: "Enter a valid port number." };
  if (port && (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
    return { ok: false, error: "Enter a port number from 1 to 65535." };
  }
  if (/^http:\/\//i.test(host)) {
    return { ok: false, error: "This TV release requires HTTPS. Enter your server’s https:// address." };
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(host) && !/^https:\/\//i.test(host)) {
    return { ok: false, error: "Enter an https:// server address." };
  }
  if (/\s/.test(host)) return { ok: false, error: "Remove spaces from the server address." };

  if (/^https:\/\//i.test(host)) {
    try {
      const parsed = new URL(host);
      if (!parsed.hostname || parsed.username || parsed.password) throw new Error("invalid");
      return { ok: true, host, port: "" };
    } catch {
      return { ok: false, error: "Enter a valid HTTPS server address." };
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(`https://${host}`);
  } catch {
    return { ok: false, error: "Enter a valid server address." };
  }
  if (parsed.username || parsed.password || !parsed.hostname) {
    return { ok: false, error: "Enter a valid server address." };
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    return {
      ok: false,
      error: "The Play release connects over HTTPS, so local and LAN-only addresses aren’t supported here. Enter your public HTTPS address.",
    };
  }
  return { ok: true, host, port };
}
