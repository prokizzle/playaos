import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const VALID_ROLES = ["applicant", "member", "admin"] as const;

/**
 * GET /api/admin/members
 *
 * Thin adapter over `members.listAdmin` (PLA-1189): the route only authenticates
 * and forwards the query params. The domain operation owns the data access for
 * both backends, so this file no longer touches `profiles` directly.
 *
 * Query params: role, status, q, attending, limit, offset, sortBy, sortOrder.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true, true);
    if (auth instanceof Response) return auth;
    try {
      const { searchParams } = new URL(request.url);
      const attending = searchParams.get("attending");
      return apiSuccess(
        await auth.domains.members.listAdmin({
          role: searchParams.get("role") ?? undefined,
          status: searchParams.get("status") ?? undefined,
          attending: attending === "true" || attending === "false" ? attending : "all",
          search: searchParams.get("q") ?? undefined,
          sortBy: searchParams.get("sortBy") ?? undefined,
          sortOrder: searchParams.get("sortOrder") === "asc" ? "asc" : "desc",
          limit: Math.min(Math.max(Number.parseInt(searchParams.get("limit") || "50", 10) || 50, 1), 100),
          offset: Math.max(Number.parseInt(searchParams.get("offset") || "0", 10) || 0, 0),
        }),
      );
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      logError(error, { action: "GET /api/admin/members" });
      return apiError("Failed to fetch members", 500);
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    // The acting member's Supabase JWT binds the façade (ADR-086).
    const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!bearer) return apiError("Unauthorized", 401);

    const { searchParams } = new URL(request.url);
    const attendingParam = searchParams.get("attending");
    const result = await getPlayaos(bearer).members.listAdmin({
      role: searchParams.get("role") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      attending: attendingParam === "true" || attendingParam === "false" ? attendingParam : "all",
      search: searchParams.get("q") ?? undefined,
      sortBy: searchParams.get("sortBy") ?? undefined,
      sortOrder: searchParams.get("sortOrder") === "asc" ? "asc" : "desc",
      limit: Math.min(parseInt(searchParams.get("limit") || "50", 10), 100),
      offset: parseInt(searchParams.get("offset") || "0", 10),
    });

    return apiSuccess(result);
  } catch (err) {
    logError(err, { action: "GET /api/admin/members" });
    return apiError("Failed to fetch members", 500);
  }
}

/**
 * POST /api/admin/members
 * Invite a new user to the platform.
 * Body: { firstName, lastName, email, phone?, role?, status?, sendInvite? }
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const body = await request.json();
    const { firstName, lastName, email, phone, role, status: memberStatus, sendInvite } = body;

    if (!firstName || !lastName || !email) {
      return apiError("firstName, lastName, and email are required", 400);
    }

    if (role && !VALID_ROLES.includes(role)) {
      return apiError(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`, 400);
    }

    const serviceClient = createServiceClient();

    const userData = {
      name: `${firstName} ${lastName}`.trim(),
      phone: phone || null,
    };

    const { data: newUser, error: createError } = sendInvite
      ? await serviceClient.auth.admin.inviteUserByEmail(email, { data: userData })
      : await serviceClient.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: userData,
        });

    if (createError) {
      if (createError.message.includes("already been registered")) {
        return apiError("A user with this email already exists", 409);
      }
      throw createError;
    }

    if (newUser.user) {
      await serviceClient
        .from("profiles")
        .update({
          first_name: firstName,
          last_name: lastName,
          phone: phone || null,
          role: role || "member",
          status: memberStatus || "active",
        } as never)
        .eq("id", newUser.user.id);
    }

    return apiSuccess(
      {
        id: newUser.user?.id,
        email,
        name: userData.name,
      },
      201,
    );
  } catch (err) {
    logError(err, { action: "POST /api/admin/members" });
    const message = err instanceof Error ? err.message : "Failed to invite user";
    return apiError(message, 500);
  }
}
