import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, shelters } from "@playa-os/db/schema";
import { Badge, Button, Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getOperationsPageScope, OPERATIONS_ROLE_REQUIRED } from "@/lib/operations-event-scope";
import { eventScopeToken } from "@/lib/request-event-scope";

import { shelterScopeWhere, toShelterScope } from "../shelter-scope";
import { ShelterMap } from "./shelter-map";

function MapHeader() {
  return (
    <div className="flex items-center gap-4">
      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/shelters" aria-label="Back to shelters">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
      </Button>
      <h1 className="font-bold text-3xl">Shelter Placement Map</h1>
    </div>
  );
}

export default async function ShelterMapPage() {
  const page = await getOperationsPageScope();
  if (!page) {
    return (
      <div className="space-y-6">
        <MapHeader />
        <Card>
          <p className="text-base-content/60">{OPERATIONS_ROLE_REQUIRED} to manage shelters.</p>
        </Card>
      </div>
    );
  }
  const { orgId, scope } = page;
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <MapHeader />
        <AdminScopeUnavailable scope={scope} action="/admin/shelters/map" feature="the map" />
      </div>
    );
  }
  const shelterScope = toShelterScope(scope);
  // ADR-132: an archived event loads read-only; every action re-resolves with write access and is
  // refused centrally, so this flag only hides controls.
  const readOnly = scope.kind === "event" && scope.event.status === "archived";
  const label = scope.kind === "event" ? scope.event.name : String(scope.year);

  // V1: scope JOIN to orgId so a cross-tenant ownerUserId cannot leak owner_name.
  const shelterRows = await dbAdmin
    .select({
      id: shelters.id,
      name: shelters.name,
      shelter_type: shelters.shelterType,
      rv_length_ft: shelters.rvLengthFt,
      map_x: shelters.mapX,
      map_y: shelters.mapY,
      owner_name: profiles.name,
    })
    .from(shelters)
    .leftJoin(profiles, and(eq(shelters.ownerUserId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(shelterScopeWhere(shelterScope), eq(shelters.orgId, orgId)))
    .orderBy(asc(shelters.shelterType), asc(shelters.name));

  const transformedShelters = shelterRows.map((s) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelter_type,
    rv_length_ft: s.rv_length_ft,
    map_x: s.map_x,
    map_y: s.map_y,
    owner_name: s.owner_name || "Unknown",
  }));

  const token = eventScopeToken(scope);
  // Keyed by scope: switching events remounts the map, so no drag state from event A survives into B.
  return (
    <div key={token} className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm" className="print:hidden">
          <Link href="/admin/shelters" aria-label="Back to shelters">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        <div>
          <h1 className="font-bold text-3xl">Shelter Placement Map</h1>
          <p className="text-base-content/60">
            {readOnly ? `Camp layout for ${label}` : `Drag shelters onto the grid to plan camp layout for ${label}`}
          </p>
        </div>
        {readOnly && <Badge tone="neutral">Archived · read-only</Badge>}
      </div>

      <Card noPadding>
        <ShelterMap shelters={transformedShelters} scopeToken={readOnly ? null : token} />
      </Card>
    </div>
  );
}
