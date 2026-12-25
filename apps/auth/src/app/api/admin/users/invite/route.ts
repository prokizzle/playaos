import { NextResponse } from "next/server";

import { z } from "zod";

import { hasValidAdminToken } from "../../../../../lib/admin-token";
import { inviteSupabaseUser } from "../../../../../lib/supabase/user-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = { "Cache-Control": "no-store", Pragma: "no-cache" };
const inviteUserSchema = z.object({ email: z.string().email(), redirectTo: z.string().url().optional() });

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
