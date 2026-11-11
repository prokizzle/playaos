import type { NextRequest, NextResponse } from "next/server";

import { PACKING_ITEM_STATUSES } from "@playa-os/db/schema";
import {
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  isKnownPackingSlug,
  type PackingShelterScope,
  personalItemIdFromSlug,
  setPackingItemStatus,
  toPortalPackingList,
} from "@playa-os/portal-data/queries/packing";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

import { getMemberApiEventScope, type MemberApiUser } from "@/lib/member-api-scope";
import { packingShelterScope } from "@/lib/packing-shelter-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";

const addCustomItemSchema = z.object({
  name: z.string().min(1, "Name is required").max(200),
  category: z.string().min(1, "Category is required").max(200),
  notes: z.string().nullish(),
});

const updateStatusSchema = z.object({
  slug: z.string().min(1).max(200),
  status: z.enum(PACKING_ITEM_STATUSES),
});

const deleteSlugSchema = z.string().min(1).max(200);

/**
 * The camp year this request's packing status is read and written at (ADR-132,
 * playa-0i3qp.11.3.10): the year of the request's event scope, the one `/member/packing` uses, so
 * web and mobile read and write the same rows. Packing status is keyed by year, so an active year
 * shared by several events still answers with that year, as before. An `eventId` the member cannot
 * use is refused.
 *
 * The shelter filter follows the same scope (playa-0i3qp.11.5.12): the scope's event, or the annual
 * year. A year shared by several events names no one event, so it reads no assignment.
 */
async function packingScope(
  user: MemberApiUser,
): Promise<{ year: number; shelterScope: PackingShelterScope } | NextResponse> {
  const scope = await getMemberApiEventScope(user);
  if (scope.kind === "event" || scope.kind === "annual" || scope.kind === "event_required") {
    return { year: scope.year, shelterScope: packingShelterScope(scope) };
  }
  return apiEventScopeError(scope) ?? apiError("Failed to resolve the packing year", 500);
}

/**
 * GET /api/member/packing
 * Three-layer composed packing list for the authenticated member (ADR-071).
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }
  if (!user.supabaseUserId) {
    return apiError("Unauthorized", 401);
  }

  try {
    const scope = await packingScope(user);
    if (!("year" in scope)) return scope;
    const { year, shelterScope } = scope;
    const resolved = await getResolvedPackingList({
      supabaseUserId: user.supabaseUserId,
      orgId: user.orgId,
      year,
      shelterScope,
    });
    const { categories, items } = toPortalPackingList(resolved);

    return apiSuccess({ categories, items, year });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to fetch packing list", 500);
  }
}

/**
 * POST /api/member/packing
 * Adds a personal packing item for the authenticated member.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }
  if (!user.supabaseUserId) {
    return apiError("Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = addCustomItemSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { name, category, notes } = validated.data;
    const { id } = await createPersonalItem(user.supabaseUserId, {
      name: name.trim(),
      category: category.trim(),
      notes: notes ?? null,
    });

    return apiSuccess({ id: `me:${id}`, status: "need" }, 201);
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to add custom item", 500);
  }
}

/**
 * PATCH /api/member/packing
 * Upserts packing status. Slug lives in the body so slashes never hit the path.
 */
export async function PATCH(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }
  if (!user.supabaseUserId) {
    return apiError("Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = updateStatusSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { slug, status } = validated.data;
    const scope = await packingScope(user);
    if (!("year" in scope)) return scope;
    const { year, shelterScope } = scope;
    if (
      !(await isKnownPackingSlug({ supabaseUserId: user.supabaseUserId, orgId: user.orgId, year, shelterScope, slug }))
    ) {
      return apiError("Unknown packing item", 400);
    }

    if (!(await setPackingItemStatus(user.supabaseUserId, slug, year, status))) {
      return apiError("Packing item not found", 404);
    }
    return apiSuccess({ id: slug, status });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to update packing item", 500);
  }
}

/**
 * DELETE /api/member/packing?slug=me:<uuid>
 * Deletes a personal packing item. Slug is a query param so DELETE needs no body.
 */
export async function DELETE(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }
  if (!user.supabaseUserId) {
    return apiError("Unauthorized", 401);
  }

  try {
    const slug = new URL(request.url).searchParams.get("slug") ?? "";
    const validated = deleteSlugSchema.safeParse(slug);

    if (!validated.success) {
      return apiError("slug is required", 400);
    }

    const itemId = personalItemIdFromSlug(validated.data);
    if (!itemId) {
      return apiError("Only personal items can be deleted", 400);
    }

    await deletePersonalItem(user.supabaseUserId, itemId);
    return apiSuccess({ deleted: true });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to delete packing item", 500);
  }
}
