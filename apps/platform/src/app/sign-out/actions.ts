"use server";

import { redirect } from "next/navigation";

import { invalidate } from "@/lib/cache/invalidate";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function signOut() {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    // biome-ignore lint/suspicious/noConsole: platform auth actions do not have a shared logger yet.
    console.error("[platform][sign-out]", error);
    throw new Error("Failed to sign out");
  }
  invalidate.platformSession();
  redirect("/login");
}
