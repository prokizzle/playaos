import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const SORTABLE_COLUMNS = ["first_name", "last_name", "email", "phone", "sync_status", "birthday", "synced_at"] as const;
type SortableColumn = (typeof SORTABLE_COLUMNS)[number];

const VALID_SYNC_STATUSES = ["synced", "not_synced", "failed", "deleted"] as const;
const VALID_PROFILE_STATUSES = ["active"] as const;

/**
 * GET /api/admin/contacts
 * Requires admin role. Returns paginated contact sync data for the current admin user.
 * Query params:
 *   - limit: max results (default 20, max 100)
 *   - offset: pagination offset (default 0)
 *   - sortBy: column to sort by (default "first_name")
 *   - sortOrder: "asc" | "desc" (default "asc")
 *   - q: search query (first_name, last_name, email, phone)
 *   - syncStatus: "synced" | "not_synced" | "failed" | "deleted"
 *   - profileStatus: "active"
 */
export async function GET(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { searchParams } = new URL(request.url);
    const parsedLimit = Number.parseInt(searchParams.get("limit") || "20", 10);
    const parsedOffset = Number.parseInt(searchParams.get("offset") || "0", 10);
    const limit = Math.min(Math.max(Number.isNaN(parsedLimit) ? 20 : parsedLimit, 1), 100);
    const offset = Math.max(Number.isNaN(parsedOffset) ? 0 : parsedOffset, 0);
    const sortByParam = searchParams.get("sortBy");
    const sortOrder = searchParams.get("sortOrder") === "desc" ? "desc" : "asc";
    const sortBy: SortableColumn = SORTABLE_COLUMNS.includes(sortByParam as SortableColumn)
      ? (sortByParam as SortableColumn)
      : "first_name";
    const searchQuery = searchParams.get("q");
    const syncStatus = searchParams.get("syncStatus");
    const profileStatus = searchParams.get("profileStatus");

    const admin = createServiceClient();

    // Columns sorted directly on profiles table
    const profileSortColumns = new Set(["first_name", "last_name", "email", "phone", "birthday"]);
    const isProfileSort = profileSortColumns.has(sortBy);
    const ascending = sortOrder === "asc";

    // Build base query — embed google_contact_sync as a nested select filtered by admin_user_id
    let query = admin
      .from("profiles")
      .select(
        `
        id,
        first_name,
        last_name,
        email,
        phone,
        birthday,
        status,
        google_contact_sync!left(sync_status, synced_at, google_resource_name, error_message, admin_user_id)
        `,
        { count: "exact" },
      )
      .in("role", ["member", "admin"])
      .eq("is_test_account", false);

    // Profile status filter
    if (profileStatus && VALID_PROFILE_STATUSES.includes(profileStatus as (typeof VALID_PROFILE_STATUSES)[number])) {
      query = query.eq("status", profileStatus);
    } else {
      query = query.in("status", ["active"]);
    }

    // Search filter
    if (searchQuery) {
      const pattern = `%${searchQuery}%`;
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern}`,
      );
    }

    // Sorting on profile columns
    if (isProfileSort) {
      query = query.order(sortBy, { ascending });
    } else {
      // For sync_status / synced_at we sort after fetching (Supabase can't order by related table columns)
      query = query.order("first_name", { ascending: true });
    }

    query = query.range(offset, offset + limit - 1);

    const { data: rows, error: queryError, count } = await query;

    if (queryError) throw queryError;

    // Filter google_contact_sync rows to only those belonging to the current admin user,
    // then flatten the result shape to match the original API contract.
    const data = (rows ?? []).map((row) => {
      const syncs = Array.isArray(row.google_contact_sync) ? row.google_contact_sync : [];
      const sync = syncs.find((s: { admin_user_id: string }) => s.admin_user_id === user.id) ?? null;
      return {
        profileId: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email,
        phone: row.phone,
        birthday: row.birthday,
        profileStatus: row.status,
        syncStatus: sync?.sync_status ?? null,
        syncedAt: sync?.synced_at ?? null,
        googleResourceName: sync?.google_resource_name ?? null,
        errorMessage: sync?.error_message ?? null,
      };
    });

    // Apply sync status filter post-fetch (since it filters on the joined table)
    let filtered = data;
    if (syncStatus && VALID_SYNC_STATUSES.includes(syncStatus as (typeof VALID_SYNC_STATUSES)[number])) {
      if (syncStatus === "not_synced") {
        filtered = data.filter((r) => r.syncStatus === null || r.syncStatus === "deleted");
      } else {
        filtered = data.filter((r) => r.syncStatus === syncStatus);
      }
    }

    // Apply post-fetch sort for sync-related columns
    if (!isProfileSort) {
      filtered = [...filtered].sort((a, b) => {
        const aVal = sortBy === "sync_status" ? (a.syncStatus ?? "") : (a.syncedAt ?? "");
        const bVal = sortBy === "sync_status" ? (b.syncStatus ?? "") : (b.syncedAt ?? "");
        const cmp = aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
        return ascending ? cmp : -cmp;
      });
    }

    return apiSuccess({
      data: filtered,
      total: count ?? 0,
    });
  } catch (err) {
    logError(err, { action: "GET /api/admin/contacts" });
    return apiError("Failed to fetch contacts", 500);
  }
}
