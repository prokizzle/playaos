import { type NextRequest, NextResponse } from "next/server";

import { createClient } from "@supabase/supabase-js";

import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/**
 * Validates JWT from Authorization header and returns the authenticated user.
 * Used by API routes that serve the mobile app.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const authHeader = request.headers.get("authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return { user: null, error: "Missing or invalid authorization header" };
  }

  const token = authHeader.substring(7);

  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = getSupabasePublishableKey();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { user: null, error: "Supabase environment variables not configured" };
  }

  // Create a client with the user's JWT to respect RLS
  const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (error || !user) {
    return { user: null, error: "Invalid or expired token" };
  }

  return { user, supabase, error: null };
}

/**
 * Standard error response for API routes.
 *
 * Pass the upstream error as `source` when proxying a PlayaOS API error: on a 429 its `retryAfter`
 * (parsed from the API's Retry-After header) goes out as Retry-After, so the browser and mobile
 * clients can back off instead of keeping the org over its rate limit.
 */
export function apiError(message: string, status: number, source?: { retryAfter?: number }) {
  const retryAfter = status === 429 ? source?.retryAfter : undefined;
  return NextResponse.json(
    { error: message },
    { status, ...(retryAfter === undefined ? {} : { headers: { "Retry-After": String(retryAfter) } }) },
  );
}

/**
 * Standard success response for API routes
 */
export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}
