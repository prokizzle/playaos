import { NextResponse } from "next/server";

/**
 * Retired. This was a Sanity Visual Editing leftover that issued a `__prerender_bypass` cookie to
 * anyone, letting an attacker force uncached, billed renders (TOB-PLAYA-4). Nothing reads
 * `draftMode()`. If draft mode returns, gate it behind a secret compared in constant time.
 */
export async function GET() {
  return new NextResponse(null, { status: 404 });
}
