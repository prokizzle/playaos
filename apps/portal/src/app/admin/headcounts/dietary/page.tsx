import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listHeadcountEventRoster } from "@playa-os/portal-data/queries/event-logistics";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft, UtensilsCrossed } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { headcountScopeQuery } from "../headcount-scope";
export const metadata: Metadata = {
  title: "Dietary Restrictions Headcount | Admin",
  description: "Dietary restriction breakdown for meal planning",
};

const RESTRICTION_LABELS: Record<string, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  gluten_free: "Gluten-Free",
  "gluten-free": "Gluten-Free",
  dairy_free: "Dairy-Free",
  "dairy-free": "Dairy-Free",
  nut_allergy: "Nut Allergy",
  "nut-allergy": "Nut Allergy",
  shellfish: "Shellfish Allergy",
  egg_allergy: "Egg Allergy",
  kosher: "Kosher",
  halal: "Halal",
};

function normalizeRestriction(r: string): string {
  return r.replace(/-/g, "_");
}

function labelFor(r: string): string {
  return RESTRICTION_LABELS[r] ?? r.replace(/_/g, " ").replace(/-/g, " ");
}

interface DietaryMember {
  id: string;
  name: string | null;
  dietaryRestrictions: string[] | null;
}

/** Annual path (no event for the year): the year's member_camp_years rows, read by the scope's year. */
async function loadAnnualDietaryMembers(orgId: string, year: number): Promise<DietaryMember[]> {
  const campYears = await dbAdmin
    .select({ userId: memberCampYears.userId })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)));
  const attendingIds = campYears.map((cy) => cy.userId);
  if (attendingIds.length === 0) return [];
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      dietaryRestrictions: profiles.dietaryRestrictions,
    })
    .from(profiles)
    .where(
      and(
        inArray(profiles.role, ["member", "admin", "super_admin"]),
        inArray(profiles.id, attendingIds),
        eq(profiles.orgId, orgId),
      ),
    )
    .orderBy(profiles.name);
}

export default async function DietaryHeadcountPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: the year comes from the scope, never the server clock. requireAdminContext() admitted
  // the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <UtensilsCrossed className="h-8 w-8" />
          Dietary Restrictions
        </h1>
        <AdminScopeUnavailable scope={scope} action="/admin/headcounts/dietary" feature="dietary headcounts" />
      </div>
    );
  }

  // Event path: confirmed + attending participants with no role filter (the annual path keeps the
  // member/admin/super_admin roles), dietary answer = COALESCE(event answer, profile answer).
  const members: DietaryMember[] =
    scope.kind === "event"
      ? await listHeadcountEventRoster(orgId, scope.event.id)
      : await loadAnnualDietaryMembers(orgId, scope.year);
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);

  const allMembers = members;
  const total = allMembers.length;

  // Aggregate restriction counts (normalize variants)
  const restrictionCounts = new Map<string, number>();
  const membersPerRestriction = new Map<string, Array<{ id: string; name: string | null }>>();

  for (const m of allMembers) {
    if (!m.dietaryRestrictions || m.dietaryRestrictions.length === 0) continue;
    for (const raw of m.dietaryRestrictions) {
      if (raw === "none") continue;
      const key = normalizeRestriction(raw);
      restrictionCounts.set(key, (restrictionCounts.get(key) ?? 0) + 1);
      const list = membersPerRestriction.get(key) ?? [];
      list.push({ id: m.id, name: m.name });
      membersPerRestriction.set(key, list);
    }
  }

  const restrictions = Array.from(restrictionCounts.entries())
    .sort(([, a], [, b]) => b - a)
    .map(([key, count]) => ({
      key,
      label: labelFor(key),
      count,
      members: membersPerRestriction.get(key) ?? [],
    }));

  const membersWithRestrictions = allMembers.filter(
    (m) =>
      m.dietaryRestrictions && m.dietaryRestrictions.length > 0 && !m.dietaryRestrictions.every((r) => r === "none"),
  );

  const noRestrictions = total - membersWithRestrictions.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/headcounts${headcountScopeQuery(scope)}`}>
            <ArrowLeft className="h-4 w-4" />
            Headcounts
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <UtensilsCrossed className="h-8 w-8" />
          Dietary Restrictions
        </h1>
        <p className="text-base-content/60">
          Restriction breakdown for {total} confirmed attending members · {scopeLabel}
        </p>
      </div>

      {/* Summary stats */}
      <Card title="Summary">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="card bg-base-200 p-4">
            <div className="font-bold text-2xl">{membersWithRestrictions.length}</div>
            <div className="text-base-content/60 text-sm">Members with restrictions</div>
          </div>
          <div className="card bg-base-200 p-4">
            <div className="font-bold text-2xl">{noRestrictions}</div>
            <div className="text-base-content/60 text-sm">No restrictions</div>
          </div>
          <div className="card bg-base-200 p-4">
            <div className="font-bold text-2xl">{restrictions.length}</div>
            <div className="text-base-content/60 text-sm">Distinct restriction types</div>
          </div>
        </div>
      </Card>

      {/* Restriction breakdown */}
      <Card title="Restriction Breakdown" noPadding>
        {restrictions.length === 0 ? (
          <p className="px-6 py-4 text-center text-base-content/60">No dietary restrictions recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Restriction</th>
                  <th className="text-right">Count</th>
                  <th className="text-right">%</th>
                  <th>Distribution</th>
                </tr>
              </thead>
              <tbody>
                {restrictions.map((r) => {
                  const pct = total > 0 ? (r.count / total) * 100 : 0;
                  return (
                    <tr key={r.key}>
                      <td className="font-medium">{r.label}</td>
                      <td className="text-right font-mono">{r.count}</td>
                      <td className="text-right font-mono text-sm">{pct.toFixed(0)}%</td>
                      <td>
                        <div className="h-4 w-full max-w-xs rounded-full bg-base-200">
                          <div className="h-4 rounded-full bg-warning" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Members with restrictions */}
      {membersWithRestrictions.length > 0 && (
        <Card title={`Members with Dietary Needs (${membersWithRestrictions.length})`} noPadding>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Restrictions</th>
                </tr>
              </thead>
              <tbody>
                {membersWithRestrictions.map((m) => (
                  <tr key={m.id}>
                    <td className="font-medium">
                      <Link href={`/admin/members/${m.id}`} className="link">
                        {m.name ?? "Unknown"}
                      </Link>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {m.dietaryRestrictions
                          ?.filter((r) => r !== "none")
                          .map((r) => (
                            <span key={r} className="badge badge-sm badge-outline">
                              {labelFor(r)}
                            </span>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
