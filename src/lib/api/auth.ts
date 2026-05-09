import { type NextRequest, NextResponse } from "next/server";

import { verifyToken } from "@clerk/backend";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

/**
 * Validates Clerk JWT from Authorization header and returns the authenticated profile.
 * Used by API routes that serve the mobile app.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const authHeader = request.headers.get("authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return { user: null, error: "Missing or invalid authorization header" };
  }

  const token = authHeader.substring(7);

  try {
    const payload = await verifyToken(token, {
      // biome-ignore lint/style/noNonNullAssertion: CLERK_SECRET_KEY is required at startup
      secretKey: process.env.CLERK_SECRET_KEY!,
    });

    const clerkUserId = payload.sub;
    if (!clerkUserId) {
      return { user: null, error: "Invalid token: no subject" };
    }

    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkUserId),
    });

    if (!profile) {
      return { user: null, error: "Profile not found" };
    }

    return { user: profile, error: null };
  } catch {
    return { user: null, error: "Invalid or expired token" };
  }
}

/**
 * Standard error response for API routes
 */
export function apiError(message: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers });
}

/**
 * Standard success response for API routes
 */
export function apiSuccess<T>(data: T, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers });
}
