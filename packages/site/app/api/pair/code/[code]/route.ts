import { NextResponse } from "next/server";
import { deleteManualPairing, readManualPairing } from "@/lib/pairing-relay";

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

type Context = { params: Promise<{ code: string }> };

/** The browser resolves a manually entered pairing code to the TV invitation. */
export async function GET(_request: Request, context: Context) {
  const { code } = await context.params;
  try {
    const registration = await readManualPairing(code);
    if (!registration) return json({ error: "Pairing code not found or expired" }, 404);
    return json({ v: 1, id: registration.id, key: registration.key }, 200);
  } catch {
    return json({ error: "Pairing relay unavailable. Please try again." }, 503);
  }
}

/** The TV removes its lookup after a successful pairing. */
export async function DELETE(_request: Request, context: Context) {
  const { code } = await context.params;
  try {
    await deleteManualPairing(code);
    return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
  } catch {
    return json({ error: "Pairing relay unavailable. Please try again." }, 503);
  }
}
