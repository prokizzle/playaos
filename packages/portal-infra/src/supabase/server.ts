import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Server-side Supabase client (service_role key).
 *
 * Uses service_role to bypass RLS — we handle tenant isolation via Drizzle.
 * This client is for Supabase platform features only (Realtime, Storage, Queues).
 * All database queries go through Drizzle, not this client.
 */
export function createServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be set");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
}

export const createServerSupabaseClient = createServiceClient;
