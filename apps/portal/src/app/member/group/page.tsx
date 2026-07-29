import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getLeadGroup, listGroupMembers } from "@playa-os/portal-data/queries/member-groups";
import { Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";

import { addGroupMemberAction, updateGroupMemberAction } from "./actions";
import { AddGroupMemberForm } from "./add-group-member-form";
import { EditGroupMemberForm } from "./edit-group-member-form";

export const dynamic = "force-dynamic";

function statusLabel(status: string): string {
  if (status === "active") return "Active";
  if (status === "pending") return "Invite pending";
  return status;
}

export default async function MemberGroupPage() {
  const { orgId, profileId } = await requireOrgContext();

  const group = await getLeadGroup(profileId, orgId);
  if (!group) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-2xl">My group</h1>
          <p className="text-base-content/60">Households, RVs, and crews that join camp as a unit.</p>
        </div>
        <Card>
          <p className="text-base-content/60">
            You don't lead a member group in this camp. Ask a camp admin to set one up if your household or crew should
            join as a unit.
          </p>
        </Card>
      </div>
    );
  }

  const memberships = await listGroupMembers(group.id, orgId);
  const memberProfileIds = memberships.map((m) => m.profileId);
  // Org-scope the profile read too — never trust the membership row's denormalized org_id alone.
  const memberProfiles = memberProfileIds.length
    ? await dbAdmin.query.profiles.findMany({
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, memberProfileIds)),
        columns: {
          id: true,
          name: true,
          firstName: true,
          lastName: true,
          email: true,
          status: true,
          // email/status above are DISPLAY-only (roster column + invite-pending state). The
          // leader-edit boundary is enforced in updateGroupMemberProfile's allowlist, not by this
          // select — reading a column here never implies it can be written.
          phone: true,
          dietaryRestrictions: true,
          hasEpipen: true,
          tshirtSize: true,
          emergencyContactName: true,
          emergencyContactRelationship: true,
          emergencyContactPhone: true,
        },
      })
    : [];
  const profileById = new Map(memberProfiles.map((p) => [p.id, p]));

  // Year-scoped travel logistics live on member_camp_years, not profiles.
  const activeYear = await getActiveYear(orgId);
  const campYearRows =
    activeYear && memberProfileIds.length
      ? await dbAdmin.query.memberCampYears.findMany({
          where: and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, activeYear.year),
            inArray(memberCampYears.userId, memberProfileIds),
          ),
          columns: { userId: true, arrivalDate: true, departureDate: true },
        })
      : [];
  const campYearByUser = new Map(campYearRows.map((r) => [r.userId, r]));

  const displayName = (id: string): string => {
    const p = profileById.get(id);
    if (!p) return "Unknown member";
    // `""` is not nullish, so `??` would never fall through to the email — check emptiness.
    const full = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
    return p.name?.trim() || full || p.email;
  };

  /**
   * A freshly ingested member's MEMBERSHIP is `active` immediately, but their PROFILE is
   * `registered` until they claim the account — so membership status alone would show
   * "Active" for someone who has never signed in. Surface the invite state from the profile.
   */
  const rosterStatus = (membershipStatus: string, profileStatus: string | null | undefined): string => {
    if (membershipStatus !== "active") return statusLabel(membershipStatus);
    if (profileStatus === "registered" || profileStatus === "invite_sent") return "Invite pending";
    return "Active";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">{group.name}</h1>
        <p className="text-base-content/60">
          You lead this group — add the rest of your crew here instead of each person onboarding separately.
        </p>
      </div>

      <Card title="Add a member">
        <AddGroupMemberForm action={addGroupMemberAction} />
      </Card>

      <Card title={`Group members (${memberships.length})`}>
        {memberships.length === 0 ? (
          <p className="text-base-content/60 text-sm">No one in the group yet — add your first member above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {memberships.map((m) => {
                  const p = profileById.get(m.profileId);
                  const cy = campYearByUser.get(m.profileId);
                  return (
                    <tr key={m.id}>
                      <td className="font-medium">{displayName(m.profileId)}</td>
                      <td className="text-sm">{p?.email ?? "—"}</td>
                      <td className="text-sm">{m.role}</td>
                      <td className="text-sm">{rosterStatus(m.status, p?.status)}</td>
                      <td>
                        {p && (
                          <details>
                            <summary className="cursor-pointer text-primary text-sm">Edit info</summary>
                            <div className="mt-3">
                              <EditGroupMemberForm
                                action={updateGroupMemberAction}
                                member={{
                                  profileId: p.id,
                                  name: displayName(m.profileId),
                                  phone: p.phone ?? null,
                                  dietaryRestrictions: p.dietaryRestrictions ?? null,
                                  hasEpipen: p.hasEpipen ?? null,
                                  tshirtSize: p.tshirtSize ?? null,
                                  emergencyContactName: p.emergencyContactName ?? null,
                                  emergencyContactRelationship: p.emergencyContactRelationship ?? null,
                                  emergencyContactPhone: p.emergencyContactPhone ?? null,
                                  arrivalDate: cy?.arrivalDate ?? null,
                                  departureDate: cy?.departureDate ?? null,
                                }}
                              />
                            </div>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
