import { NextResponse } from "next/server";
import { parsePairRequestEnvelope, readLimitedBody, readPairRequest, deletePairRequest, savePairRequest, isValidPairingId } from "@/lib/pairing-relay";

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

type Context = { params: Promise<{ id: string }> };

/** The TV polls this endpoint for its encrypted pairing request. Requests are single-use. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  if (!isValidPairingId(id)) return json({ error: "Not found" }, 404);
  try {
    const envelope = await readPairRequest(id);
    if (!envelope) return json({ error: "Not found" }, 404);
    await deletePairRequest(id);
    return json(envelope, 200);
  } catch {
    return json({ error: "Pairing relay unavailable" }, 503);
  }
}

/** The phone posts an end-to-end encrypted request here after scanning the TV's QR code. */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  if (!isValidPairingId(id)) return json({ error: "Invalid pairing code" }, 400);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json({ error: "Expected JSON" }, 415);
  }
  let text: string | null;
  try {
    text = await readLimitedBody(request);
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
  const envelope = parsePairRequestEnvelope(raw);
  if (!envelope) return json({ error: "Invalid encrypted pairing request" }, 400);
  try {
    const saved = await savePairRequest(id, envelope);
    if (saved === "exists") {
      return json({ error: "This QR code was already used. Scan the current QR code on your TV." }, 409);
    }
    return json({ ok: true }, 201);
  } catch {
    return json({ error: "Pairing relay unavailable. Please try again." }, 503);
  }
}
