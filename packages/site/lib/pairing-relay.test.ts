import { describe, expect, it } from "vitest";
import { encodeBase64Url } from "./pairing-crypto";
import {
  MANUAL_PAIRING_TTL_MS,
  isAlreadyExistsError,
  isManualPairingActive,
  parseManualPairingRecord,
  parseManualPairingRegistration,
} from "./pairing-relay";

const pairingKey = encodeBase64Url(Uint8Array.from({ length: 65 }, (_, index) => (index === 0 ? 4 : index)));
const registration = { v: 1 as const, code: "K7M2", id: "ABCDEFGHIJKLMNOPQRSTUV", key: pairingKey };

describe("pairing relay conflict detection", () => {
  it("recognizes Vercel Blob's existing-path error even when it is a generic BlobError", () => {
    expect(
      isAlreadyExistsError(
        new Error(
          "Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.",
        ),
      ),
    ).toBe(true);
    expect(isAlreadyExistsError(new Error("Vercel Blob: service unavailable"))).toBe(false);
  });

  it("validates manual pairing registrations and their expiry", () => {
    expect(parseManualPairingRegistration(registration)).toEqual(registration);
    expect(parseManualPairingRegistration({ ...registration, code: "K7M" })).toBeNull();
    expect(parseManualPairingRegistration({ ...registration, extra: true })).toBeNull();
    expect(parseManualPairingRegistration({ ...registration, key: encodeBase64Url(new Uint8Array(65)) })).toBeNull();

    const record = { ...registration, createdAt: 1_000_000 };
    expect(parseManualPairingRecord(record)).toEqual(record);
    expect(isManualPairingActive(record, record.createdAt + MANUAL_PAIRING_TTL_MS)).toBe(true);
    expect(isManualPairingActive(record, record.createdAt + MANUAL_PAIRING_TTL_MS + 1)).toBe(false);
    expect(isManualPairingActive(record, record.createdAt - 60_001)).toBe(false);
  });
});
