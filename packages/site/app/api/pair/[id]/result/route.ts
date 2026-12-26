import { NextResponse } from "next/server";
import { parsePairResultEnvelope, readLimitedBody, readPairResult, deletePairResult, savePairResult, isValidPairingId, deletePairRequest } from "@/lib/pairing-relay";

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

/** The TV posts the encrypted connection result after trying the phone's server details. */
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
  const envelope = parsePairResultEnvelope(raw);
  if (!envelope) return json({ error: "Invalid encrypted pairing result" }, 400);
  try {
    const saved = await savePairResult(id, envelope);
    // Retrying the same POST after a dropped response is safe; the first result stands.
    await deletePairRequest(id);
    return json(saved === "created" ? { ok: true } : { ok: true, duplicate: true }, saved === "created" ? 201 : 200);
  } catch {
    return json({ error: "Pairing relay unavailable. Please try again." }, 503);
  }
}

/** The phone polls once for the TV's encrypted success/error response, then it is deleted. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  if (!isValidPairingId(id)) return json({ error: "Not found" }, 404);
  try {
    const envelope = await readPairResult(id);
    if (!envelope) return json({ error: "Not found" }, 404);
    await deletePairResult(id);
    return json(envelope, 200);
  } catch {
    return json({ error: "Pairing relay unavailable" }, 503);
  }
}
