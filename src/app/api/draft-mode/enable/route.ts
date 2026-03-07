import { draftMode } from "next/headers";

import { type NextRequest, NextResponse } from "next/server";

/**
 * Enable Next.js draft mode (previously used by Sanity Visual Editing).
 * Kept as a no-op route to avoid 404s from any existing bookmarks/tooling.
 */
export async function GET(_request: NextRequest) {
  const dm = await draftMode();
  dm.enable();
  return NextResponse.json({ enabled: true });
}
