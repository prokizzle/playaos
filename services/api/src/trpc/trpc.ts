import { profiles } from "@playa-os/db/schema";
import type { Role } from "@playa-os/shared";
import { ADMIN_ROLES } from "@playa-os/shared";
import { initTRPC, TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import superjson from "superjson";

import type { TRPCContext } from "./context.js";

/**
 * tRPC instance initialization.
 *
 * Uses superjson transformer for Date, Map, Set, etc. serialization.
 * Defines public and protected base procedures.
 */
const t = initTRPC.context<TRPCContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        code: error.code,
      },
    };
  },
});

/** Router factory */
export const router = t.router;

/** Middleware factory */
export const middleware = t.middleware;

/** Public procedure — no auth required */
export const publicProcedure = t.procedure;

function isAdminRole(role: string | null | undefined): role is Role {
  return role != null && ADMIN_ROLES.includes(role as Role);
}

/**
 * Auth enforcement middleware.
 * Ensures user and orgId are present in context.
 * Narrows context types so procedures can rely on non-null user/orgId.
 */
const enforceAuth = middleware(async ({ ctx, next }) => {
  if (!ctx.user || !ctx.orgId) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Not authenticated — valid Supabase token with org context required",
    });
  }

  // Rebuild ctx explicitly without spreading TRPCContext's nullable types so
  // TypeScript sees orgId: string (not string | null) in procedure handlers.
  return next({
    ctx: {
      db: ctx.db,
      user: ctx.user,
      orgId: ctx.orgId,
      profileId: ctx.user.profileId ?? null,
    },
  });
});

/** Protected procedure — requires authenticated user with org context */
export const protectedProcedure = t.procedure.use(enforceAuth);

/**
 * Admin role enforcement middleware.
 * Checks that the (already-authenticated) user has an admin role.
 * Composed on top of protectedProcedure so auth is already guaranteed.
 */
const enforceAdminRole = middleware(async ({ ctx, next }) => {
  const profileId = ctx.profileId;
  if (!profileId || !ctx.orgId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Admin access required",
    });
  }

  const profile = await ctx.db.query.profiles.findFirst({
    columns: { role: true },
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, ctx.orgId)),
  });

  if (!isAdminRole(profile?.role)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Admin access required",
    });
  }
  // Call next() without ctx to preserve the narrowed context from enforceAuth.
  // Passing ctx here would re-widen orgId back to string | null.
  return next();
});

/** Admin procedure — requires admin or super_admin role */
export const adminProcedure = protectedProcedure.use(enforceAdminRole);
