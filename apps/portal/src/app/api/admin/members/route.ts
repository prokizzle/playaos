import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/org-lock";
import { isActiveAdminProfileStatus, isActiveProfileStatus } from "@playa-os/db/profile-status";
import { escapeLikePattern, memberNameSearch } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext, requireFullAdminContext } from "@playa-os/portal-auth/context";
import { isAdminRole } from "@playa-os/portal-data/contracts";
import { PROFILE_ROLES } from "@playa-os/portal-data/contracts/profile-role";
import {
  MEMBER_ACCESS_STATUSES,
  PROFILE_STATUS,
  PROFILE_STATUSES,
} from "@playa-os/portal-data/contracts/profile-status";
import { checkPlanLimit } from "@playa-os/portal-data/gates/plan-limits";
import { decodeMemberCursor, encodeMemberCursor } from "@playa-os/portal-data/members/list-cursor";
import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { PlanLimitError } from "@playa-os/portal-infra/errors";
import { AuthError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, desc, eq, gt, ilike, inArray, lt, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { apiEventScopeError, getRequestEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { attendingProfileIds, memberScopeRows, memberShelterRows, participantCondition } from "./member-list-scope";

const VALID_ROLES = PROFILE_ROLES;
const DEFAULT_MEMBER_ROLES = VALID_ROLES;
const DEFAULT_MEMBER_STATUSES = [...MEMBER_ACCESS_STATUSES, PROFILE_STATUS.inactive] as const;
const VALID_QUERY_ROLES = new Set<string>(["all", ...VALID_ROLES]);
const VALID_QUERY_STATUSES = new Set<string>(["all", ...DEFAULT_MEMBER_STATUSES]);
const SORTABLE_COLUMNS = ["name", "email", "role", "status", "created_at"] as const;
type SortableColumn = (typeof SORTABLE_COLUMNS)[number];

const createMemberSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  email: z.string().trim().min(1),
  phone: z.string().nullish(),
  role: z.enum(PROFILE_ROLES).optional(),
  status: z.enum(PROFILE_STATUSES).optional(),
});

/**
 * GET /api/admin/members
 * Returns paginated member list for admin management, in the request's event scope (ADR-132):
 * `?eventId=` lists that event's participants with their attendance and shelter state; otherwise
 * the configured active camp year resolves to its one event, or to the annual path, where every
 * member is listed with that year's camp-year row. A year matching several events is 409
 * EVENT_REQUIRED with the candidates. The server clock is never consulted.
 * Query params:
 *   - eventId: the event to list (forwarded by portal middleware)
 *   - role: filter by role (member, admin, super_admin)
 *   - status: filter by profile status
 *   - q: search query (name/email)
 *   - attending: filter by attendance in the scope (true/false)
 *   - limit: max results (default 50, max 100)
 *   - cursor: opaque cursor for keyset pagination (PLA-347; preferred)
 *   - offset: legacy offset (used when sorting by non-created_at columns)
 */
export async function GET(request: NextRequest) {
  try {
    const { orgId, profileId, role: callerRole } = await requireAdminContext();
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const status = searchParams.get("status");
    const searchQuery = searchParams.get("q")?.trim();
    const attending = searchParams.get("attending");
    const sortByParam = searchParams.get("sortBy");
    const sortOrder = searchParams.get("sortOrder") === "asc" ? "asc" : "desc";
    const sortBy: SortableColumn = SORTABLE_COLUMNS.includes(sortByParam as SortableColumn)
      ? (sortByParam as SortableColumn)
      : "created_at";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);
    const cursor = decodeMemberCursor(searchParams.get("cursor"));
    // Keyset pagination for the default created_at sort (PLA-347).
    // Explicit `offset=` keeps legacy page-number clients working.
    const useCursor = sortBy === "created_at" && !searchParams.has("offset");

    // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
    const actor = delegatedScopeActor({ orgId, profileId, role: callerRole }, true);
    // `?scope=` is the token the members page rendered (#2352 review): the table re-authorizes it
    // rather than rereading the event cookie, which another tab may have switched. A stale token is
    // 403 (ForbiddenError, below). Without it, the request scope as before.
    const renderedToken = searchParams.get("scope");
    const scope = renderedToken
      ? await resolveRenderedEventScope(actor, renderedToken, "manage", { access: "read" })
      : await getRequestEventScope(actor, "manage");
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    // If filtering by attending, get the profiles attending in the scope first
    let attendingUserIds: string[] | null = null;
    if (attending === "true" || attending === "false") {
      attendingUserIds = await attendingProfileIds(orgId, scope);
    }

    // Build conditions
    const conditions = [eq(profiles.orgId, orgId)];
    const participants = participantCondition(orgId, scope);
    if (participants) conditions.push(participants);

    if (role && !VALID_QUERY_ROLES.has(role)) {
      return apiError(`Invalid role filter. Must be one of: ${Array.from(VALID_QUERY_ROLES).join(", ")}`, 400);
    }
    if (status && !VALID_QUERY_STATUSES.has(status)) {
      return apiError(`Invalid status filter. Must be one of: ${Array.from(VALID_QUERY_STATUSES).join(", ")}`, 400);
    }

    if (!role || role === "all") {
      conditions.push(inArray(profiles.role, [...DEFAULT_MEMBER_ROLES]));
    } else {
      conditions.push(eq(profiles.role, role));
    }

    if (!status || status === "all") {
      conditions.push(inArray(profiles.status, [...DEFAULT_MEMBER_STATUSES]));
    } else {
      // "active" and "approved" are consolidated — filtering by either should include both
      if ((MEMBER_ACCESS_STATUSES as readonly string[]).includes(status)) {
        conditions.push(inArray(profiles.status, [...MEMBER_ACCESS_STATUSES]));
      } else {
        conditions.push(eq(profiles.status, status));
      }
    }

    if (attending === "true" && attendingUserIds) {
      conditions.push(attendingUserIds.length > 0 ? inArray(profiles.id, attendingUserIds) : sql`false`);
    }
    if (attending === "false" && attendingUserIds && attendingUserIds.length > 0) {
      conditions.push(notInArray(profiles.id, attendingUserIds));
    }

    if (searchQuery) {
      const searchCondition = or(
        memberNameSearch(profiles.name, searchQuery),
        ilike(profiles.email, `%${escapeLikePattern(searchQuery)}%`),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    const filterWhere = and(...conditions);

    if (useCursor && cursor?.createdAt && cursor.id) {
      // (created_at, id) keyset — matches orderBy below
      const keyset =
        sortOrder === "desc"
          ? or(
              lt(profiles.createdAt, cursor.createdAt),
              and(eq(profiles.createdAt, cursor.createdAt), lt(profiles.id, cursor.id)),
            )
          : or(
              gt(profiles.createdAt, cursor.createdAt),
              and(eq(profiles.createdAt, cursor.createdAt), gt(profiles.id, cursor.id)),
            );
      // or() of defined conditions is always defined; the guard only narrows its type.
      if (keyset) conditions.push(keyset);
    }

    const whereClause = and(...conditions);

    // Map sort column
    const sortColumnMap = {
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
      created_at: profiles.createdAt,
    } as const;

    const orderColumn = sortColumnMap[sortBy];
    const orderFn = sortOrder === "asc" ? asc : desc;

    const pageLimit = useCursor ? limit + 1 : limit;

    const [rawMembers, countResult] = await Promise.all([
      dbAdmin.query.profiles.findMany({
        columns: {
          id: true,
          name: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          adminRoles: true,
          invitedAt: true,
          createdAt: true,
        },
        where: whereClause,
        // Tie-break on id so keyset cursors are stable (PLA-347).
        orderBy: useCursor ? [orderFn(profiles.createdAt), orderFn(profiles.id)] : [orderFn(orderColumn)],
        limit: pageLimit,
        ...(useCursor ? {} : { offset }),
      }),
      // Total for UI chrome — filter-only (no cursor).
      dbAdmin.select({ count: sql<number>`count(*)` }).from(profiles).where(filterWhere),
    ]);

    const total = Number(countResult[0]?.count ?? 0);

    const hasMore = useCursor ? rawMembers.length > limit : offset + rawMembers.length < total;
    const members = useCursor && hasMore ? rawMembers.slice(0, limit) : rawMembers;
    const last = members[members.length - 1];
    const nextCursor =
      useCursor && hasMore && last?.createdAt && last.id
        ? encodeMemberCursor({ createdAt: last.createdAt, id: last.id })
        : null;
    const attendingSet = attendingUserIds ? new Set(attendingUserIds) : null;

    // Batch-fetch the scope's attendance data and shelter assignments for returned members
    const memberIds = members.map((m) => m.id);
    const [campYearRows, shelterRows] =
      memberIds.length > 0
        ? await Promise.all([memberScopeRows(orgId, scope, memberIds), memberShelterRows(orgId, scope, memberIds)])
        : [[], []];

    const campYearByUserId = new Map(campYearRows.map((r) => [r.userId, r]));

    // Group shelter assignments by userId, preferring confirmed > pending > other
    const shelterByUserId = new Map<string, { status: string | null }>();
    for (const row of shelterRows) {
      const existing = shelterByUserId.get(row.userId);
      if (!existing || row.status === "confirmed" || (row.status === "pending" && existing.status !== "confirmed")) {
        shelterByUserId.set(row.userId, { status: row.status });
      }
    }

    const transformed = members.map((m) => {
      const campYear = campYearByUserId.get(m.id);
      const shelter = shelterByUserId.get(m.id);

      // Derive shelter status: confirmed assignment > pending assignment > shelterWizardDone > not_set_up
      let shelterStatus: "set_up" | "pending" | "not_set_up" | null = null;
      if (campYear !== undefined) {
        if (shelter?.status === "confirmed") {
          shelterStatus = "set_up";
        } else if (shelter?.status === "pending") {
          shelterStatus = "pending";
        } else if (campYear.shelterWizardDone) {
          shelterStatus = "set_up";
        } else {
          shelterStatus = "not_set_up";
        }
      }

      return {
        id: m.id,
        name: m.name,
        firstName: m.firstName,
        lastName: m.lastName,
        email: m.email,
        phone: m.phone,
        role: m.role,
        status: m.status,
        adminRoles: m.adminRoles,
        isAttendingThisYear: attendingSet ? attendingSet.has(m.id) : null,
        attendanceResponse: campYear?.attendanceResponse?.toLowerCase() ?? null,
        shelterWizardDone: campYear?.shelterWizardDone ?? null,
        shelterStatus,
        invitedAt: m.invitedAt,
        createdAt: m.createdAt,
      };
    });

    return apiSuccess({
      members: transformed,
      total,
      limit,
      offset: useCursor ? 0 : offset,
      nextCursor,
      hasMore,
    });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.message, 401);
    if (err instanceof ForbiddenError) return apiError(err.message, 403);

    logError(err, { action: "GET /api/admin/members" });
    return apiError("Failed to fetch members", 500);
  }
}

/**
 * POST /api/admin/members
 * Create a new member profile directly (without Supabase Auth).
 * Body: { firstName, lastName, email, phone?, role?, status? }
 */
export async function POST(request: NextRequest) {
  try {
    // Full admin, like the `inviteUser` action and the sibling PATCH/DELETE routes: a scoped
    // delegate must not add roster members (PORTAL-04).
    const ctx = await requireFullAdminContext();
    const { orgId, role: callerRole } = ctx;
    const parsed = createMemberSchema.safeParse(await request.json());
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400);
    }
    const { firstName, lastName, email, phone, role, status: memberStatus } = parsed.data;

    const requestedRole = role || "member";
    if (isAdminRole(requestedRole) && callerRole !== "super_admin") {
      return apiError("Only super admins can grant an admin role", 403);
    }

    // Check for existing profile with this email
    const existing = await dbAdmin.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
    });

    if (existing) {
      return apiError("A user with this email already exists", 409);
    }

    // Generate a referral code and a UUID for the new profile
    const referralCode = Math.random().toString(36).substring(2, 10).toUpperCase();
    const newId = crypto.randomUUID();

    // Gate: this route defaults to status "active" — counts against the org's
    // member (and, for admin-tier roles, admin) cap. Lock the org row and run
    // every applicable cap check inside the same transaction as the insert —
    // checking then inserting as separate statements lets two concurrent
    // requests both pass the check before either commits, exceeding the cap.
    const finalStatus = memberStatus || "active";
    let newProfile: { id: string };
    try {
      newProfile = await runWithOrgLock(orgId, async (tx) => {
        if (isActiveProfileStatus(finalStatus)) {
          await checkPlanLimit(orgId, "members", tx);
        }
        if (isAdminRole(requestedRole) && isActiveAdminProfileStatus(finalStatus)) {
          await checkPlanLimit(orgId, "admins", tx);
        }
        const [row] = await tx
          .insert(profiles)
          .values({
            id: newId,
            firstName,
            lastName,
            email,
            phone: phone || null,
            role: requestedRole,
            status: finalStatus,
            referralCode,
            orgId,
          })
          .returning({ id: profiles.id });
        return row;
      });
    } catch (err) {
      // 402 Payment Required: the org has hit its plan tier's cap, and the
      // remedy is upgrading the plan — semantically a billing-state response,
      // not 403 (you'd never be allowed) or 429 (rate-limit/time-based).
      if (err instanceof PlanLimitError) {
        return apiError(err.message, 402);
      }
      throw err;
    }

    return apiSuccess(
      {
        id: newProfile.id,
        email,
        name: `${firstName} ${lastName}`.trim(),
      },
      201,
    );
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.message, 401);
    if (err instanceof ForbiddenError) return apiError(err.message, 403);

    logError(err, { action: "POST /api/admin/members" });
    const message = err instanceof Error ? err.message : "Failed to create member";
    return apiError(message, 500);
  }
}
