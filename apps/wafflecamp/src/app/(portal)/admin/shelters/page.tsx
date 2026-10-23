import Link from "next/link";
import { redirect } from "next/navigation";

import { Map as MapIcon, SlidersHorizontal } from "lucide-react";

import {
  adminAssignToShelter,
  adminDeleteShelter,
  adminSetAssignmentStatus,
  adminTransferOwnership,
  removeShelterAssignment,
  updateShelter,
} from "@/app/(portal)/admin/shelters/actions";
import { SheltersTable } from "@/components/admin/shelters-table";
import { PageHeader } from "@/components/page-header";
import { SHELTER_TYPE_DISPLAY_ORDER, SHELTER_TYPE_LABELS } from "@/lib/contracts/shelters";
import { getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import {
  getShelterSlotLimitStatus,
  parseShelterSlotLimitsJson,
  SHELTER_SLOT_LIMITS_KEY,
} from "@/lib/settings/shelter-slot-limits";
import { createClient } from "@/lib/supabase/server";

export default async function AdminSheltersPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  const year = new Date().getFullYear();
  const playaos = getPlayaos(memberToken);

  const [shelters, slotLimits, memberOptions, duesStatus] = await (async () => {
    if (globalBackend() === "playaos") {
      const domains = await requirePlayaosAdmin();
      const activeYear = await domains.importantDates.getActiveYear();
      const [shelters, settings, members, dues] = await Promise.all([
        domains.shelters.listAdmin(activeYear),
        domains.campSettings.admin(),
        (async () => {
          const rows = [];
          let offset = 0;
          while (true) {
            const page = await domains.members.listAdmin({
              status: "active",
              includeAllRoles: true,
              sortBy: "name",
              sortOrder: "asc",
              limit: 100,
              offset,
            });
            rows.push(
              ...page.members.filter((member) => ["member", "admin", "super_admin"].includes(member.role ?? "")),
            );
            offset += page.members.length;
            if (!page.members.length || offset >= page.total) return rows;
          }
        })(),
        domains.dues.listStatus(),
      ]);
      return [
        shelters,
        settings.slotLimits,
        members.map((m) => ({ id: m.id, name: m.name?.trim() || m.email?.trim() || "Unknown" })),
        dues,
      ] as const;
    }
    const supabase = await createClient();
    const [shelters, { data: limits }, { data: members }, dues] = await Promise.all([
      playaos.shelters.listAdmin(year),
      supabase.from("camp_settings").select("value").eq("key", SHELTER_SLOT_LIMITS_KEY).maybeSingle(),
      supabase
        .from("profiles")
        .select("id, name, email")
        .in("role", ["member", "admin", "super_admin"])
        .eq("status", "active")
        .eq("is_test_account", false)
        .order("name", { ascending: true }),
      playaos.dues.listStatus(),
    ]);
    return [
      shelters,
      parseShelterSlotLimitsJson(limits?.value ?? null),
      (members ?? []).map((m) => ({ id: m.id, name: m.name?.trim() || m.email.trim() || "Unknown" })),
      dues,
    ] as const;
  })();

  const rvDuesMap = new Map(
    duesStatus
      .filter((d) => d.owns_rv_shelter && d.user_id !== null)
      .map((d) => [d.user_id, d.has_paid_rv_dues ?? false]),
  );

  const transformedShelters = shelters.map((s) => ({
    ...s,
    // Normalize null/unknown types to "other" so summary counts stay consistent with the table
    shelter_type: SHELTER_TYPE_DISPLAY_ORDER.includes(s.shelter_type as (typeof SHELTER_TYPE_DISPLAY_ORDER)[number])
      ? s.shelter_type
      : "other",
    rv_dues_paid:
      s.shelter_type === "rv" || s.shelter_type === "trailer" ? (rvDuesMap.get(s.owner_user_id ?? "") ?? false) : null,
  }));

  // Single-pass reduce to build per-type stats
  const typeSummaryMap = transformedShelters.reduce((summary, shelter) => {
    const existing = summary.get(shelter.shelter_type) ?? { count: 0, occupants: 0, capacity: 0 };
    existing.count += 1;
    existing.occupants += shelter.members.length;
    existing.capacity += shelter.max_occupants;
    summary.set(shelter.shelter_type, existing);
    return summary;
  }, new Map<string, { count: number; occupants: number; capacity: number }>());

  const typeSummary = SHELTER_TYPE_DISPLAY_ORDER.flatMap((type) => {
    const group = typeSummaryMap.get(type);
    const slotLimit = slotLimits[type];
    if (!group && slotLimit === undefined) return [];
    const count = group?.count ?? 0;
    return [
      {
        type,
        label: SHELTER_TYPE_LABELS[type] ?? type,
        count,
        occupants: group?.occupants ?? 0,
        capacity: group?.capacity ?? 0,
        slotLimit,
        limitStatus: getShelterSlotLimitStatus(count, slotLimit),
      },
    ];
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shelters"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/logistics" className="btn btn-ghost btn-sm">
              <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />
              Capacity limits
            </Link>
            <Link href="/admin/shelters/map" className="btn btn-primary btn-sm">
              <MapIcon className="mr-2 h-4 w-4" aria-hidden="true" />
              Placement Map
            </Link>
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {typeSummary.map(({ type, label, count, occupants, capacity, slotLimit, limitStatus }) => (
          <div
            key={type}
            className={`card bg-base-100 shadow ${
              limitStatus === "over"
                ? "border border-error/30 bg-error/10"
                : limitStatus === "at" || limitStatus === "near"
                  ? "border border-warning/30 bg-warning/10"
                  : ""
            }`}
          >
            <div className="card-body p-4">
              <p className="font-medium text-base-content/60 text-xs uppercase tracking-wide">{label}</p>
              <div className="flex items-baseline gap-1">
                <p className="font-bold text-2xl">{count}</p>
                {slotLimit !== undefined && <p className="text-base-content/60 text-sm">/ {slotLimit}</p>}
              </div>
              <p className="text-base-content/60 text-xs">
                {slotLimit !== undefined ? "assigned / configured slots" : "assigned shelters"}
              </p>
              <p className="text-base-content/60 text-xs">
                {occupants} / {capacity} occupant capacity
              </p>
              {(limitStatus === "near" || limitStatus === "at" || limitStatus === "over") && (
                <span className={`badge badge-sm mt-2 ${limitStatus === "over" ? "badge-error" : "badge-warning"}`}>
                  {limitStatus === "near" ? "Near limit" : limitStatus === "at" ? "At limit" : "Over limit"}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body p-0">
          <SheltersTable
            shelters={transformedShelters}
            memberOptions={memberOptions}
            actions={{
              updateShelter,
              adminDeleteShelter,
              removeShelterAssignment,
              adminAssignToShelter,
              adminTransferOwnership,
              adminSetAssignmentStatus,
            }}
          />
        </div>
      </div>
    </div>
  );
}
