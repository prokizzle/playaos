import { type NextRequest, NextResponse } from "next/server";

import { logError } from "@/lib/errors/logger";

import { timingSafeEqual } from "node:crypto";

const timingSafeStringEqual = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};

export const authorizeCron = (request: NextRequest, action: string): NextResponse | null => {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  const expectedAuthHeader = `Bearer ${cronSecret}`;
  if (!authHeader || !timingSafeStringEqual(authHeader, expectedAuthHeader)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
};
