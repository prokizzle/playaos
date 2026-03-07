import { type NextRequest, NextResponse } from "next/server";

/**
 * Sanity webhook handler — Sanity has been removed.
 * This route is kept as a stub to return a clear error if called.
 */
export async function POST(_request: NextRequest) {
  return NextResponse.json({ error: "Sanity integration has been removed" }, { status: 410 });
}
