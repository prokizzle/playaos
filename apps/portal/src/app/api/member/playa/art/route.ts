import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json(
    { error: "Burning Man discovery moved to MCP", code: "BURNING_MAN_DISCOVERY_RETIRED" },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
