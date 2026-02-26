import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const VALID_ROLES = ["applicant", "member", "admin", "super_admin"] as const;
const SORTABLE_COLUMNS = ["name", "email", "role", "status", "created_at"] as const;
type SortableColumn = (typeof SORTABLE_COLUMNS)[number];

/**
 * GET /api/admin/members
 * Returns paginated member list for admin management.
 * Query params:
 *   - role: filter by role (applicant, member, admin, super_admin)
 *   - status: filter by profile status
 *   - q: search query (name/email)
 *   - attending: filter by is_attending_this_year (true/false)
 *   - limit: max results (default 50, max 100)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const status = searchParams.get("status");
    const searchQuery = searchParams.get("q");
    const attending = searchParams.get("attending");
    const sortByParam = searchParams.get("sortBy");
    const sortOrder = searchParams.get("sortOrder") === "asc" ? "asc" : "desc";
    const sortBy: SortableColumn = SORTABLE_COLUMNS.includes(sortByParam as SortableColumn)
      ? (sortByParam as SortableColumn)
      : "created_at";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    const serviceClient = createServiceClient();

    const currentYear = new Date().getFullYear();

    // If filtering by attending, get user IDs from member_camp_years first
    let attendingUserIds: string[] | null = null;
    if (attending === "true" || attending === "false") {
      const { data: campYears } = await serviceClient
        .from("member_camp_years")
	        .select("user_id")
	        .eq("year", currentYear)
	        .eq("attendance_response", "attending");
      attendingUserIds = (campYears || []).map((r: { user_id: string }) => r.user_id);
    }

    let query = serviceClient
      .from("profiles")
      .select("id, name, first_name, last_name, email, phone, role, status, admin_roles, invited_at, created_at", {
        count: "exact",
      })
      .order(sortBy, { ascending: sortOrder === "asc" });

    if (role && role !== "all") {
      query = query.eq("role", role);
    }

    if (status && status !== "all") {
      query = query.eq("status", status);
    }

    if (attending === "true" && attendingUserIds) {
      query = query.in("id", attendingUserIds);
    } else if (attending === "false" && attendingUserIds) {
      // Client-side exclusion handled below
    }

    if (searchQuery) {
      query = query.or(`name.ilike.%${searchQuery}%,email.ilike.%${searchQuery}%`);
    }

    query = query.range(offset, offset + limit - 1);

    const { data: members, error: queryError, count } = await query;

    if (queryError) throw queryError;

    const attendingSet = attendingUserIds ? new Set(attendingUserIds) : null;

    let transformed = (members || []).map((m) => ({
      id: m.id,
      name: m.name,
      firstName: m.first_name,
      lastName: m.last_name,
      email: m.email,
      phone: m.phone,
      role: m.role,
      status: m.status,
      adminRoles: m.admin_roles,
      isAttendingThisYear: attendingSet ? attendingSet.has(m.id) : null,
      invitedAt: m.invited_at,
      createdAt: m.created_at,
    }));

    // Client-side exclusion for attending=false
    if (attending === "false" && attendingSet) {
      transformed = transformed.filter((m) => !attendingSet.has(m.id));
    }

    return apiSuccess({
      members: transformed,
      total: count || 0,
      limit,
      offset,
    });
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
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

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
