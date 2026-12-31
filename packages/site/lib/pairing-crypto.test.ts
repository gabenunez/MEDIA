import { describe, expect, it } from "vitest";
import {
  createPairingCode,
  createPairingId,
  createPhoneSession,
  createTelevisionPairingKeys,
  decodeBase64Url,
  encodeBase64Url,
  formatPairingCode,
  normalizePairingCode,
  openPairHello,
  openPairRequest,
  openPairResult,
  pairingUrlFor,
  parsePairingFragment,
  parsePairingLookup,
  sealPairHello,
  sealPairRequest,
  sealPairResult,
  validateHttpsServerAddress,
} from "./pairing-crypto";

describe("pairing link and cryptography", () => {
  it("round-trips base64url without padding and rejects non-canonical input", () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, index) => (index * 37 + 11) & 0xff);
    const encoded = encodeBase64Url(bytes);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded).not.toContain("=");
    expect(decodeBase64Url(encoded)).toEqual(bytes);
    expect(decodeBase64Url(`${encoded}=`)).toBeNull();
    expect(decodeBase64Url("A")).toBeNull();
    expect(decodeBase64Url("AB")).toBeNull(); // non-zero unused trailing bits
  });

  it("puts only the pairing ID and TV public key in the URL fragment", async () => {
    const id = createPairingId();
    const tv = await createTelevisionPairingKeys();
    const url = new URL(pairingUrlFor("https://www.projectmedia.app", id, tv.publicKeyRaw, "K7M2"));
    expect(url.pathname).toBe("/link/");
    expect(url.search).toBe("");
    expect(url.hash).toContain("v=1");
    const parsed = parsePairingFragment(url.hash);
    expect(parsed?.id).toBe(id);
    expect(parsed?.tvPublicKey).toEqual(tv.publicKeyRaw);
    expect(parsed?.pairingCode).toBe("K7M2");

    expect(parsePairingFragment("#v=1&id=short&key=" + encodeBase64Url(tv.publicKeyRaw))).toBeNull();
    expect(parsePairingFragment("#v=2&id=" + id + "&key=" + encodeBase64Url(tv.publicKeyRaw))).toBeNull();
    expect(parsePairingFragment("#v=1&id=" + id + "&key=" + encodeBase64Url(tv.publicKeyRaw) + "&extra=1")).toBeNull();
  });

  it("resolves a manual pairing-code lookup into the same invitation", async () => {
    const id = createPairingId();
    const tv = await createTelevisionPairingKeys();
    const body = { v: 1, id, key: encodeBase64Url(tv.publicKeyRaw) };
    expect(parsePairingLookup(body, "k7m2")).toEqual({ id, tvPublicKey: tv.publicKeyRaw, pairingCode: "K7M2" });
    expect(parsePairingLookup({ ...body, extra: true }, "K7M2")).toBeNull();
    expect(parsePairingLookup({ ...body, key: encodeBase64Url(new Uint8Array(65)) }, "K7M2")).toBeNull();
  });

  it("encrypts the request end to end and returns an encrypted result", async () => {
    const id = createPairingId();
    const tv = await createTelevisionPairingKeys();
    const phone = await createPhoneSession({ id, tvPublicKey: tv.publicKeyRaw, pairingCode: "K7M2" });
    const secret = "correct horse battery staple — media!";
    const helloEnvelope = await sealPairHello(phone, "K7M2");
    expect(helloEnvelope.ciphertext).not.toContain("K7M2");
    expect(await openPairRequest(tv, helloEnvelope, id)).toBeNull();
    const hello = await openPairHello(tv, helloEnvelope, id);
    expect(hello?.confirmationCode).toBe("K7M2");
    expect(hello?.aesKey).toBeDefined();

    const requestEnvelope = await sealPairRequest(phone, {
      kind: "pair",
      host: "https://media.example.com/media-app",
      port: "",
      password: secret,
      confirmationCode: "K7M2",
    });

    expect(requestEnvelope.ciphertext).not.toContain(secret);
    expect(requestEnvelope.ciphertext).not.toContain("media.example.com");
    expect(requestEnvelope.ciphertext).not.toContain("K7M2");
    expect(requestEnvelope.v).toBe(1);
    expect(requestEnvelope.phonePublicKey.x).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const opened = await openPairRequest(tv, requestEnvelope, id);
    expect(opened?.payload).toEqual({
      kind: "pair",
      host: "https://media.example.com/media-app",
      port: "",
      password: secret,
      confirmationCode: "K7M2",
    });

    const resultEnvelope = await sealPairResult(opened!.aesKey, id, { ok: false, error: "Invalid password" });
    expect(resultEnvelope.ciphertext).not.toContain("Invalid password");
    expect(await openPairResult(phone, resultEnvelope)).toEqual({ ok: false, error: "Invalid password" });

    const successEnvelope = await sealPairResult(opened!.aesKey, id, { ok: true });
    expect(await openPairResult(phone, successEnvelope)).toEqual({ ok: true });
  });

  it("rejects tampered ciphertext and ciphertext moved to another pairing ID", async () => {
    const id = createPairingId();
    const tv = await createTelevisionPairingKeys();
    const phone = await createPhoneSession({ id, tvPublicKey: tv.publicKeyRaw, pairingCode: "K7M2" });
    const requestEnvelope = await sealPairRequest(phone, {
      kind: "pair",
      host: "https://media.example.com",
      port: "",
      password: "secret",
      confirmationCode: "A9B4",
    });

    const raw = decodeBase64Url(requestEnvelope.ciphertext)!;
    raw[3] ^= 0x40;
    const tampered = { ...requestEnvelope, ciphertext: encodeBase64Url(raw) };
    expect(await openPairRequest(tv, tampered, id)).toBeNull();

    expect(await openPairRequest(tv, requestEnvelope, createPairingId())).toBeNull();
  });

  it("generates a uniform four-character alphanumeric pairing code for display", () => {
    for (let index = 0; index < 100; index += 1) {
      const code = createPairingCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
      expect(formatPairingCode(code)).toBe(code);
    }
    expect(formatPairingCode("K7M2")).toBe("K7M2");
    expect(normalizePairingCode(" k7-m2 ")).toBe("K7M2");
    expect(normalizePairingCode("K7M")).toBeNull();
  });

  it("refuses to seal a malformed confirmation code", async () => {
    const id = createPairingId();
    const tv = await createTelevisionPairingKeys();
    const phone = await createPhoneSession({ id, tvPublicKey: tv.publicKeyRaw, pairingCode: "K7M2" });
    await expect(
      sealPairRequest(phone, {
        kind: "pair",
        host: "https://media.example.com",
        port: "",
        password: "",
        confirmationCode: "123",
      }),
    ).rejects.toThrow("Invalid confirmation code");
  });

  it("accepts public HTTPS hosts and rejects cleartext or private LAN targets", () => {
    expect(validateHttpsServerAddress("https://media.example.com/media-app", "999")).toEqual({
      ok: true,
      host: "https://media.example.com/media-app",
      port: "",
    });
    expect(validateHttpsServerAddress("media.example.com", "8443")).toEqual({
      ok: true,
      host: "media.example.com",
      port: "8443",
    });
    expect(validateHttpsServerAddress("http://media.example.com", "")).toMatchObject({ ok: false });
    expect(validateHttpsServerAddress("192.168.1.25", "1818")).toMatchObject({ ok: false });
    expect(validateHttpsServerAddress("media.local", "")).toMatchObject({ ok: false });
    expect(validateHttpsServerAddress("media.example.com", "70000")).toMatchObject({ ok: false });
  });
});
