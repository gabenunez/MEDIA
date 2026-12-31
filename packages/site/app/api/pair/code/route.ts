import { NextResponse } from "next/server";
import {
  MAX_RELAY_BODY_BYTES,
  parseManualPairingRegistration,
  readLimitedBody,
  readManualPairing,
  saveManualPairing,
} from "@/lib/pairing-relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

/** The TV publishes its short-lived invitation so the pairing page can resolve a manually entered code. */
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json({ error: "Expected JSON" }, 415);
  }
  let text: string | null;
  try {
    text = await readLimitedBody(request, MAX_RELAY_BODY_BYTES);
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  if (text === null) return json({ error: "Request too large" }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const registration = parseManualPairingRegistration(raw);
  if (!registration) return json({ error: "Invalid pairing registration" }, 400);

  try {
    const saved = await saveManualPairing({ ...registration, createdAt: Date.now() });
    if (saved === "created") return json({ ok: true }, 201);

    const existing = await readManualPairing(registration.code);
    if (existing && existing.id === registration.id && existing.key === registration.key) {
      return json({ ok: true }, 200);
    }
    if (!existing) {
      const retried = await saveManualPairing({ ...registration, createdAt: Date.now() });
      if (retried === "created") return json({ ok: true }, 201);
    }
    return json({ error: "Pairing code unavailable" }, 409);
  } catch {
    return json({ error: "Pairing relay unavailable. Please try again." }, 503);
  }
}
