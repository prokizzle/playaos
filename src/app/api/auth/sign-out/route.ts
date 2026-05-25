import { NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";

import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    logError(error, { action: "auth.signOut" });
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
