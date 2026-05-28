import { NextResponse } from "next/server";

import { z } from "zod";

import { inviteSupabaseUser } from "../../../../../lib/supabase/user-admin";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = { "Cache-Control": "no-store", Pragma: "no-cache" };
const inviteUserSchema = z.object({ email: z.string().email(), redirectTo: z.string().url().optional() });

function hasValidAdminToken(request: Request): boolean {
  const expected = process.env.AUTH_ADMIN_API_TOKEN;
  if (!expected) return false;
  const actual = request.headers.get("authorization");
  if (!actual) return false;
  // Compare byte lengths, not string lengths: equal-length strings can differ in UTF-8
  // byte length, and timingSafeEqual throws RangeError on mismatched buffer sizes.
  const actualBuf = Buffer.from(actual);
  const expectedBuf = Buffer.from(`Bearer ${expected}`);
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

function json(data: unknown, init: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { ...noStoreHeaders, ...init.headers } });
}

export async function POST(request: Request) {
  if (!hasValidAdminToken(request)) return json({ error: "unauthorized" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const parsed = inviteUserSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }
  try {
    const result = await inviteSupabaseUser(parsed.data);
    return json(result, { status: 201 });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: server-side admin route observability
    console.error("[auth-app]", "user invite failed", err);
    return json({ error: "invite_failed" }, { status: 502 });
  }
}
