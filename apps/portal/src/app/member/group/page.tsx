import { dbAdmin } from "@playa-os/db/client";
import {
  memberCampYears,
  memberGroupMembers,
  memberGroups,
  profiles,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getLeadGroup, listGroupMembers } from "@playa-os/portal-data/queries/member-groups";
import { getGroupDashboard } from "@playa-os/portal-data/queries/member-groups-dashboard";
import { getMemberGroupMembership } from "@playa-os/portal-data/queries/member-groups-lifecycle";
import { SHIFT_TIMEZONE } from "@playa-os/portal-data/shifts/signup-guards";
import { Card } from "@playaos/ui-kit";
import { and, count, eq, gte, inArray, isNull } from "drizzle-orm";

import {
  addGroupMemberAction,
  inviteGroupMemberAction,
  leaveGroupAction,
  removeGroupMemberAction,
  signUpGroupMemberForShiftAction,
  updateGroupMemberAction,
} from "./actions";
import { AddGroupMemberForm } from "./add-group-member-form";
import { EditGroupMemberForm } from "./edit-group-member-form";
import { InviteGroupMemberButton } from "./invite-group-member-button";
import { LeaveGroupButton } from "./leave-group-button";
import { RemoveGroupMemberButton } from "./remove-group-member-button";
import { type OpenShiftOption, SignUpMemberForShiftForm } from "./sign-up-member-for-shift-form";

export const dynamic = "force-dynamic";

function statusLabel(status: string): string {
  if (status === "active") return "Active";
  if (status === "pending") return "Invite pending";
  return status;
}

/**
 * Published, not-yet-started shifts in the active year that still have room.
 *
 * This drives the leader's picker only — it is an affordance, not a guard. The server
 * re-checks capacity under a row lock, plus the target's attendance window, active
 * status and duplicates, so a stale list can never produce an over-capacity signup.
 */
async function listOpenShifts(orgId: string, year: number): Promise<OpenShiftOption[]> {
  // Camp-local date, not the server clock's. Uses the guard's exported constant so the
  // picker and the server can never disagree about what "today" is.
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });

  const rows = await dbAdmin
    .select({
      id: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      maxSlots: shifts.maxSlots,
      typeName: shiftTypes.name,
    })
    .from(shifts)
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(
      and(eq(shifts.orgId, orgId), eq(shifts.year, year), eq(shifts.isPublished, true), gte(shifts.shiftDate, today)),
    )
    .orderBy(shifts.shiftDate, shifts.startTime);
  if (rows.length === 0) return [];

  // Canceled and waitlisted signups do not occupy a slot — same rule the guard applies.
  const taken = await dbAdmin
    .select({ shiftId: shiftSignups.shiftId, taken: count(shiftSignups.id) })
    .from(shiftSignups)
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        inArray(
          shiftSignups.shiftId,
          rows.map((r) => r.id),
        ),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    )
    .groupBy(shiftSignups.shiftId);
  const takenByShift = new Map(taken.map((t) => [t.shiftId, Number(t.taken)]));

  return rows
    .map((r) => {
      const slotsLeft = r.maxSlots == null ? null : r.maxSlots - (takenByShift.get(r.id) ?? 0);
      return {
        id: r.id,
        label: `${r.shiftDate}${r.startTime ? ` ${r.startTime.slice(0, 5)}` : ""} — ${r.typeName ?? "Shift"}`,
        slotsLeft,
      };
    })
    .filter((s) => s.slotsLeft === null || s.slotsLeft > 0);
}

export default async function MemberGroupPage() {
  const { orgId, profileId } = await requireOrgContext();

  const group = await getLeadGroup(profileId, orgId);
  if (!group) {
    // A MANAGED member — someone in a group they don't lead — used to see the same
    // "you don't lead a group" dead end as a non-member, so they could not tell they
    // were being managed, by whom, or how to stop (PLA-976).
    const membership = await getMemberGroupMembership(profileId, orgId);
    if (membership) {
      const [memberGroup, leader] = await Promise.all([
        dbAdmin.query.memberGroups.findFirst({
          where: and(eq(memberGroups.id, membership.groupId), eq(memberGroups.orgId, orgId)),
        }),
        dbAdmin.query.memberGroupMembers
          .findFirst({
            columns: { profileId: true },
            where: and(
              eq(memberGroupMembers.groupId, membership.groupId),
              eq(memberGroupMembers.orgId, orgId),
              eq(memberGroupMembers.role, "leader"),
              eq(memberGroupMembers.status, "active"),
            ),
          })
          .then((row) =>
            row
              ? dbAdmin.query.profiles.findFirst({
                  columns: { name: true, firstName: true, lastName: true },
                  where: and(eq(profiles.id, row.profileId), eq(profiles.orgId, orgId)),
                })
              : null,
          ),
      ]);

      // `""` is not nullish, so `??` would not fall through to the name parts.
      const leaderName =
        leader?.name?.trim() || `${leader?.firstName ?? ""} ${leader?.lastName ?? ""}`.trim() || "your group leader";

      return (
        <div className="space-y-6">
          <div>
            <h1 className="font-bold text-2xl">{memberGroup?.name ?? "My group"}</h1>
            <p className="text-base-content/60">Households, RVs, and crews that join camp as a unit.</p>
          </div>
          <Card title="Your group">
            <p className="text-base-content/70">
              You're in this group, led by <span className="font-medium">{leaderName}</span>. They can update your
              contact and logistics details and sign you up for shifts on your behalf.
            </p>
            <p className="mt-2 text-base-content/60 text-sm">
              You can still manage everything yourself — nothing here replaces your own profile.
            </p>
            <div className="mt-4">
              <LeaveGroupButton action={leaveGroupAction} />
            </div>
          </Card>
        </div>
      );
    }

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
          invitedAt: true,
          supabaseUserId: true,
          // The four above are DISPLAY-only — the roster's email column plus the account
          // state (no account / invite sent / active). `profiles.status` is deliberately
          // NOT selected: the roster now derives account state from supabaseUserId and
          // invitedAt, and the membership status comes from the membership row. The
          // leader-edit boundary is enforced in updateGroupMemberProfile's allowlist, not
          // by this select — reading a column here never implies it can be written.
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
  type MemberProfile = (typeof memberProfiles)[number];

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

  const openShifts = activeYear ? await listOpenShifts(orgId, activeYear.year) : [];
  const dashboard = await getGroupDashboard(group.id, orgId);

  const displayName = (id: string): string => {
    const p = profileById.get(id);
    if (!p) return "Unknown member";
    // `""` is not nullish, so `??` would never fall through to the email — check emptiness.
    const full = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
    // A roster member may have no address on file (ADR-060), so the email is no longer
    // a guaranteed last resort.
    return p.name?.trim() || full || p.email || "Unnamed member";
  };

  /**
   * A freshly ingested member's MEMBERSHIP is `active` immediately, but their PROFILE
   * says nothing about whether they can actually sign in. Since an invite is now
   * optional (PLA-975), `registered` covers two very different people: someone who
   * was emailed and hasn't clicked yet, and someone who will never have an account
   * at all. Distinguish them from the real signals rather than from profile status:
   *
   *   supabaseUserId set  → they have claimed an account
   *   invitedAt set       → an invite went out, not yet accepted
   *   neither             → roster-only; nothing was ever sent
   */
  const rosterStatus = (membershipStatus: string, profile: MemberProfile | undefined): string => {
    if (membershipStatus !== "active") return statusLabel(membershipStatus);
    if (!profile) return "Unknown";
    if (profile.supabaseUserId) return "Active";
    if (profile.invitedAt) return "Invite sent";
    return "No account";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">{group.name}</h1>
        <p className="text-base-content/60">
          You lead this group — add the rest of your crew here instead of each person onboarding separately.
        </p>
      </div>

      <Card title="At a glance">
        {dashboard.members.length === 0 ? (
          <p className="text-base-content/60 text-sm">Add your first member to see their status here.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="font-bold text-2xl">{dashboard.members.length}</p>
              <p className="text-base-content/60 text-sm">in your group</p>
            </div>
            <div>
              <p className="font-bold text-2xl">{dashboard.incompleteCount}</p>
              <p className="text-base-content/60 text-sm">missing details you can fill in</p>
            </div>
            <div>
              <p className="font-bold text-2xl">{dashboard.noShiftCount}</p>
              <p className="text-base-content/60 text-sm">with no shifts yet</p>
            </div>
          </div>
        )}
        {dashboard.members.some((m) => m.missingFields.length > 0) ? (
          <ul className="mt-4 space-y-1 text-sm">
            {dashboard.members
              .filter((m) => m.missingFields.length > 0)
              .map((m) => (
                <li key={m.profileId} className="text-base-content/70">
                  <span className="font-medium">{m.name}</span> — missing {m.missingFields.join(", ")}
                </li>
              ))}
          </ul>
        ) : null}
      </Card>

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
                      <td className="text-sm">
                        <div className="flex flex-col gap-1">
                          <span>{rosterStatus(m.status, p)}</span>
                          {/* Only offer an invite to someone who has not claimed an account
                              yet — re-inviting an active member would just be noise. */}
                          {p && !p.supabaseUserId && m.status === "active" ? (
                            <InviteGroupMemberButton
                              targetProfileId={p.id}
                              alreadyInvited={Boolean(p.invitedAt)}
                              canInvite={Boolean(p.email)}
                              action={inviteGroupMemberAction}
                            />
                          ) : null}
                        </div>
                      </td>
                      <td>
                        {p && (
                          <details>
                            <summary className="cursor-pointer text-primary text-sm">Edit info</summary>
                            <div className="mt-3 space-y-4">
                              {m.status === "active" ? (
                                <SignUpMemberForShiftForm
                                  targetProfileId={p.id}
                                  memberLabel={displayName(m.profileId)}
                                  openShifts={openShifts}
                                  action={signUpGroupMemberForShiftAction}
                                />
                              ) : null}
                              {m.status === "active" && m.role !== "leader" ? (
                                <RemoveGroupMemberButton
                                  targetProfileId={p.id}
                                  memberLabel={displayName(m.profileId)}
                                  action={removeGroupMemberAction}
                                />
                              ) : null}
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
