import { NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase-server";

const sessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const parsed = sessionSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid session payload" }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.setSession({
      access_token: parsed.data.accessToken,
      refresh_token: parsed.data.refreshToken,
    });
    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    logError(error, { action: "auth.session" });
    return NextResponse.json({ error: "Failed to set session" }, { status: 500 });
  }
}
