import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SERVICE_NAME = "playa-os-platform";
const VERSION = process.env.APP_VERSION ?? "0.1.0";

export function GET() {
  const uptime = Math.floor(process.uptime());

  return NextResponse.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    service: SERVICE_NAME,
    version: VERSION,
    uptime,
    environment: process.env.NODE_ENV ?? "development",
    region: process.env.VERCEL_REGION ?? null,
  });
}
