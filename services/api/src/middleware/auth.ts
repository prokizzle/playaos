import { verifyToken } from "@clerk/backend";
import type { Role } from "@playa-os/shared";
import type { Context, MiddlewareHandler } from "hono";

import { UnauthenticatedError } from "../lib/errors.js";

export interface AuthUser {
  sub: string;
  email: string;
  orgId: string | null;
  role: Role | null;
  profileId: string | null;
}

/**
 * Auth middleware for Hono REST routes.
 *
 * Validates Clerk Bearer token from Authorization header.
 * Extracts user info from Clerk session claims.
 */
export function authMiddleware(): MiddlewareHandler {
  return async (c: Context, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      throw new UnauthenticatedError("Missing or invalid Authorization header");
    }

    const token = authHeader.slice(7);
    const user = await validateToken(token);
    c.set("user", user);

    await next();
  };
}

export async function validateToken(token: string): Promise<AuthUser> {
  const secretKey = process.env.CLERK_SECRET_KEY;

  if (!secretKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CLERK_SECRET_KEY must be set in production");
    }
    // Dev fallback: decode without verification
    return decodeWithoutVerification(token);
  }

  try {
    const session = await verifyToken(token, { secretKey });

    return {
      sub: session.sub,
      email: ((session as Record<string, unknown>).email as string) ?? "",
      orgId: ((session as Record<string, unknown>).org_id as string) ?? null,
      role: ((session as Record<string, unknown>).role as Role) ?? null,
      profileId: ((session as Record<string, unknown>).profile_id as string) ?? null,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown";
    throw new UnauthenticatedError(`Token validation failed: ${detail}`);
  }
}

function decodeWithoutVerification(token: string): AuthUser {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Invalid JWT format");
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return {
      sub: payload.sub ?? "dev-user",
      email: payload.email ?? "dev@example.com",
      orgId: payload.org_id ?? null,
      role: payload.role ?? null,
      profileId: payload.profile_id ?? null,
    };
  } catch {
    throw new UnauthenticatedError("Invalid token: failed to decode JWT");
  }
}

export function getUser(c: Context): AuthUser {
  const user = c.get("user") as AuthUser | undefined;
  if (!user) throw new UnauthenticatedError("No authenticated user in context");
  return user;
}
