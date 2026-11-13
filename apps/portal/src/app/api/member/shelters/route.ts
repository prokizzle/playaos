import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { getMemberApiEventScope } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";

/**
 * GET /api/member/shelters?ownerId=<profileId>
 * Returns shelters owned by a given member for the event the member shell rendered.
 * Used by the onboarding wizard's "join a shelter" path.
 *
 * The event is the member's resolved scope (playa-0i3qp.11.124), the same rule as the layout: an
 * explicit `?eventId=` or remembered event, else the configured year's single event. A year
 * selection never reaches /api, so a year link that opened the year's event resolves to it here
 * too. Shelters belong to an event, so an annual year is still "Select an event first".
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireOrgContext();
    const scope = await getMemberApiEventScope({ id: auth.profileId, orgId: auth.orgId, role: auth.role });
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event") return apiError("Select an event first", 400);
    const selectedEvent = scope.event;
    const { searchParams } = new URL(request.url);
    const ownerId = searchParams.get("ownerId");

    if (!ownerId) {
      return apiError("ownerId is required", 400);
    }

    const orgId = auth.orgId;

    const rows = await dbAdmin
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
      })
      .from(shelters)
      .where(and(eq(shelters.ownerUserId, ownerId), eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)));

    return apiSuccess({
      shelters: rows.map((s) => ({
        id: s.id,
        name: s.name ?? null,
        shelterType: s.shelterType,
      })),
    });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.message, 401);

    logError(err, { action: "member/shelters" });
    return apiError("Failed to fetch shelters", 500);
  }
}
