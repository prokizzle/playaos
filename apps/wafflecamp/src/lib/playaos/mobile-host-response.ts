import { NextResponse } from "next/server";

/** Web deployment disposition; the retained mobile deployment runs the legacy backend. */
export function legacyMobileHostRequired() {
  return NextResponse.json(
    {
      error:
        "This mobile API is available only on the retained legacy mobile host. Contact camp support for mobile access; use the PlayaOS portal for web workflows.",
      code: "LEGACY_MOBILE_HOST_REQUIRED",
    },
    { status: 410 },
  );
}
