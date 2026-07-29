import { Suspense } from "react";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card } from "@playaos/ui-kit";
import { and, eq, isNull, or, sql } from "drizzle-orm";

import { PageSkeleton } from "@/components/skeletons";

import { updateVehiclePassStatus } from "./actions";
import { VehiclePassStatusSelect } from "./vehicle-pass-status-select";
import {
  VEHICLE_PASS_STATUSES,
  vehiclePassBadgeClass,
  vehiclePassLabel,
  vehiclePassStatusLabels,
} from "./vehicle-pass-statuses";

export default async function AdminVehiclePassesPage() {
  const { orgId } = await requireAdminContext();

  return (
    <Suspense fallback={<PageSkeleton />}>
      <VehiclePassesContent orgId={orgId} />
    </Suspense>
  );
}

async function VehiclePassesContent({ orgId }: { orgId: string }) {
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-3xl">Vehicle Passes</h1>
          <p className="text-base-content/60">Track member vehicle pass status for Burning Man entry</p>
        </div>
        <Card>
          <p className="text-base-content/60">
            No active camp year — set one in Bookkeeping to enable vehicle pass tracking.
          </p>
        </Card>
      </div>
    );
  }
  const currentYear = activeYear.year;

  const rowsRaw = await dbAdmin
    .select({
      vehiclePassStatus: memberCampYears.vehiclePassStatus,
      profileId: profiles.id,
      profileName: profiles.name,
      profileEmail: profiles.email,
      profileStatus: profiles.status,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)));

  const members = rowsRaw
    .filter((r) => r.profileId !== null)
    .map((r) => ({
      id: r.profileId ?? "",
      name: r.profileName ?? "",
      email: r.profileEmail ?? "",
      vehicle_pass_status: r.vehiclePassStatus,
    }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  const stats = {
    total: members.length,
    havePass: members.filter((m) => m.vehicle_pass_status === "have_pass").length,
    needPass: members.filter((m) => m.vehicle_pass_status === "need_pass").length,
    notSet: members.filter((m) => m.vehicle_pass_status === null).length,
  };

  const gapCountResult = await dbAdmin
    .select({ count: sql<number>`count(*)` })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
        or(eq(memberCampYears.vehiclePassStatus, "need_pass"), isNull(memberCampYears.vehiclePassStatus)),
      ),
    );
  const gapCount = Number(gapCountResult[0]?.count ?? 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Vehicle Passes</h1>
        <p className="text-base-content/60">Track member vehicle pass status for Burning Man entry</p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Members</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{stats.havePass}</div>
            <div className="text-base-content/60 text-sm">Have Pass</div>
          </div>
        </div>
        <div className="card border border-error/30 bg-error/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-error">{stats.needPass}</div>
            <div className="text-base-content/60 text-sm">Need Pass</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.notSet}</div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

      {gapCount > 0 && (
        <div className="alert alert-warning">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 stroke-current"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span>
            <strong>
              {gapCount} member{gapCount !== 1 ? "s" : ""}
            </strong>{" "}
            still need vehicle passes!
          </span>
        </div>
      )}

      <Card noPadding>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!members || members.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-base-content/60">
                  No members found
                </td>
              </tr>
            ) : (
              members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">{member.name}</td>
                  <td>{member.email ?? "No email on file"}</td>
                  <td>
                    <span className={`badge ${vehiclePassBadgeClass(member.vehicle_pass_status)}`}>
                      {vehiclePassLabel(member.vehicle_pass_status)}
                    </span>
                  </td>
                  <td>
                    <VehiclePassStatusSelect
                      userId={member.id}
                      currentStatus={member.vehicle_pass_status}
                      statuses={VEHICLE_PASS_STATUSES}
                      statusLabels={vehiclePassStatusLabels}
                      updateAction={updateVehiclePassStatus}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <p className="text-base-content/60 text-sm">Total: {members.length} members</p>
    </div>
  );
}
