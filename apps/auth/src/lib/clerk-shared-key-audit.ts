import { LOOP_MAX } from "./loop-counter";

/**
 * Vercel projects that must share the same Clerk keys (I.env / CLAUDE.md).
 * Mismatch between auth and portal is the most common cause of the
 * /complete → portal → /login ping-pong that loop-counter detects.
 */
export const CLERK_SHARED_KEY_VERCEL_PROJECTS = [
  "playa-os-auth",
  "playa-os-portal",
  "playa-os-platform",
  "playa-os-api",
] as const;

export interface ClerkSharedKeyAuditResult {
  ok: boolean;
  missing: string[];
  warnings: string[];
}

type ClerkSharedKeyEnv = Record<string, string | undefined>;

/** Validates Clerk env vars required for cross-subdomain session sharing. */
export function auditClerkSharedKeyEnv(env: ClerkSharedKeyEnv): ClerkSharedKeyAuditResult {
  const missing: string[] = [];
  const warnings: string[] = [];

  if (!env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim()) {
    missing.push("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
  }
  if (!env.CLERK_SECRET_KEY?.trim()) {
    missing.push("CLERK_SECRET_KEY");
  }

  const publishableKey = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  if (publishableKey && !publishableKey.startsWith("pk_")) {
    warnings.push("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY does not look like a Clerk publishable key (expected pk_ prefix)");
  }

  const secretKey = env.CLERK_SECRET_KEY?.trim();
  if (secretKey && !secretKey.startsWith("sk_")) {
    warnings.push("CLERK_SECRET_KEY does not look like a Clerk secret key (expected sk_ prefix)");
  }

  return { ok: missing.length === 0, missing, warnings };
}

/** True when the auth-app /complete page should stop redirecting and show the loop-breaker UI. */
export function isAuthRedirectLoop(bounceCount: number): boolean {
  return bounceCount > LOOP_MAX;
}

export function authRedirectLoopLogMessage(args: {
  baseDomain: string;
  bounceCount: number;
  target: string;
  windowMs: number;
}): string {
  const projects = CLERK_SHARED_KEY_VERCEL_PROJECTS.join(", ");
  return (
    `Stopped after ${args.bounceCount} consecutive bounces to ${args.target} within ${args.windowMs}ms — ` +
    "portal is not recognizing the Clerk session " +
    `(check NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY + CLERK_SECRET_KEY parity across ${projects} ` +
    `and Clerk custom-domain cookie scope includes portal subdomains for ${args.baseDomain}).`
  );
}
