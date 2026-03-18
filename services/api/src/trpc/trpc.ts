import { ADMIN_ROLES } from "@playa-os/shared";
import { initTRPC, TRPCError } from "@trpc/server";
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

/**
 * Auth enforcement middleware.
 * Ensures user and orgId are present in context.
 * Narrows context types so procedures can rely on non-null user/orgId.
 */
const enforceAuth = middleware(async ({ ctx, next }) => {
  if (!ctx.user || !ctx.orgId) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Not authenticated — valid Cognito token with org context required",
    });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
      orgId: ctx.orgId,
      profileId: ctx.user?.profileId ?? null,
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
  const role = ctx.user?.role;
  if (!role || !ADMIN_ROLES.includes(role)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Admin access required",
    });
  }
  return next({ ctx });
});

/** Admin procedure — requires admin or super_admin role */
export const adminProcedure = protectedProcedure.use(enforceAdminRole);
