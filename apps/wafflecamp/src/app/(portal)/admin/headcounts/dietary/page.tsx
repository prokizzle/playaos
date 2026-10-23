import Link from "next/link";

import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createServiceClient } from "@/lib/supabase/server";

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

export default async function DietaryHeadcountPage() {
  redirectToPlayaosPortal("/admin/headcounts/dietary");
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get attending user_ids from member_camp_years
  const { data: campYears } = await supabase.from("member_camp_years").select("user_id").eq("year", currentYear);
  const attendingIds = campYears?.map((cy) => cy.user_id) ?? [];

  const { data: members } =
    attendingIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email, dietary_restrictions")
          .in("role", ["member", "admin"])
          .in("id", attendingIds)
          .order("name")
      : { data: [] };

  const allMembers = members ?? [];
  const total = allMembers.length;

  // Aggregate restriction counts (normalize variants)
  const restrictionCounts = new Map<string, number>();
  const membersPerRestriction = new Map<string, Array<{ id: string; name: string | null }>>();

  for (const m of allMembers) {
    if (!m.dietary_restrictions || m.dietary_restrictions.length === 0) continue;
    for (const raw of m.dietary_restrictions) {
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
      m.dietary_restrictions && m.dietary_restrictions.length > 0 && !m.dietary_restrictions.every((r) => r === "none"),
  );

  const noRestrictions = total - membersWithRestrictions.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Headcounts
        </Link>
      </div>

      <PageHeader
        title="Dietary Restrictions"
        subtitle={`Restriction breakdown for ${total} confirmed attending members`}
      />

      {/* Summary stats */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{membersWithRestrictions.length}</div>
            <div className="text-base-content/60 text-sm">Members with restrictions</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{noRestrictions}</div>
            <div className="text-base-content/60 text-sm">No restrictions</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{restrictions.length}</div>
            <div className="text-base-content/60 text-sm">Distinct restriction types</div>
          </div>
        </div>
      </div>

      {/* Restriction breakdown */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Restriction Breakdown</h2>
          {restrictions.length === 0 ? (
            <p className="py-4 text-center text-base-content/60 text-sm">🥗 No dietary restrictions recorded yet.</p>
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
        </div>
      </div>

      {/* Members with restrictions */}
      {membersWithRestrictions.length > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Members with Dietary Needs ({membersWithRestrictions.length})</h2>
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
                          {m.dietary_restrictions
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
          </div>
        </div>
      )}
    </div>
  );
}
