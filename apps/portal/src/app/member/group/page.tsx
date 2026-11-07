import { dbAdmin } from "@playa-os/db/client";
import { memberGroupMembers, memberGroups, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getLeadGroup, listGroupMembers } from "@playa-os/portal-data/queries/member-groups";
import { getGroupDashboard, listOpenShifts } from "@playa-os/portal-data/queries/member-groups-dashboard";
import { getMemberGroupMembership } from "@playa-os/portal-data/queries/member-groups-lifecycle";
import { Badge, Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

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
import { groupParticipationScope, groupShiftTimeZone } from "./group-scope";
import { InviteGroupMemberButton } from "./invite-group-member-button";
import { LeaveGroupButton } from "./leave-group-button";
import { RemoveGroupMemberButton } from "./remove-group-member-button";
import { SignUpMemberForShiftForm } from "./sign-up-member-for-shift-form";

export const dynamic = "force-dynamic";

function statusLabel(status: string): string {
  if (status === "active") return "Active";
  if (status === "pending") return "Invite pending";
  return status;
}

function LeaderHeader({ name }: { name: string | null }) {
  return (
    <div>
      <h1 className="font-bold text-2xl">{name}</h1>
      <p className="text-base-content/60">
        You lead this group — add the rest of your crew here instead of each person onboarding separately.
      </p>
    </div>
  );
}

export default async function MemberGroupPage() {
  const { orgId, profileId, role } = await requireOrgContext();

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

  // Only a leader's view is event-scoped (ADR-132): the managed-member and no-group branches
  // above show nothing that belongs to an event, so they never resolve a scope.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <LeaderHeader name={group.name} />
        <MemberScopeUnavailable scope={scope} action="/member/group" />
      </div>
    );
  }
  const token = eventScopeToken(scope);
  const participationScope = groupParticipationScope(scope);
  const eventName = scope.kind === "event" ? scope.event.name : null;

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

  // Travel dates and participation come from the scope: the event's participations, or the
  // legacy year's camp-year rows (every active member participates on the annual path).
  const [dashboard, openShifts] = await Promise.all([
    getGroupDashboard(group.id, orgId, participationScope),
    listOpenShifts(orgId, participationScope, groupShiftTimeZone(scope)),
  ]);
  const dashboardById = new Map(dashboard.members.map((row) => [row.profileId, row]));

  /**
   * An active member with no member-visible participation in the selected event. They stay in
   * the group (invite, edit, remove) but have no travel dates or shifts for this event.
   */
  const isUnregistered = (m: (typeof memberships)[number]): boolean =>
    scope.kind === "event" && m.status === "active" && dashboardById.get(m.profileId)?.participating !== true;
  /** Whether a row may carry travel dates and a shift picker: every member on the annual path. */
  const takesPart = (m: (typeof memberships)[number]): boolean =>
    scope.kind === "annual" || dashboardById.get(m.profileId)?.participating === true;
  /**
   * The event roster: pending memberships plus active participants. A removed member keeps a
   * `declined` membership row for history; on the event path it is neither a participant nor
   * an unregistered member, so it leaves the event view instead of inflating the count. The
   * annual path keeps every membership, as before.
   */
  const inEventRoster = (m: (typeof memberships)[number]): boolean =>
    m.status === "pending" || (m.status === "active" && !isUnregistered(m));
  const registered = scope.kind === "event" ? memberships.filter(inEventRoster) : memberships;
  const unregistered = memberships.filter(isUnregistered);
  const pendingCount = registered.filter((m) => m.status === "pending").length;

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

  /** One roster row. A member not registered for the event gets no shift picker and no dates. */
  const memberRow = (m: (typeof memberships)[number]) => {
    const participating = takesPart(m);
    const p = profileById.get(m.profileId);
    const dates = dashboardById.get(m.profileId);
    return (
      <tr key={m.id}>
        <td className="font-medium">
          <span className="flex items-center gap-2">
            {displayName(m.profileId)}
            {/* A pending membership has no participation to show, so say so rather than
                leaving its blank dates to read as a participant's. */}
            {m.status === "pending" ? (
              <Badge tone="ghost" size="sm">
                Pending
              </Badge>
            ) : null}
          </span>
        </td>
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
                {participating && m.status === "active" ? (
                  <SignUpMemberForShiftForm
                    key={`${token}:${p.id}:shift`}
                    targetProfileId={p.id}
                    memberLabel={displayName(m.profileId)}
                    openShifts={openShifts}
                    scopeToken={token}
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
                  key={`${token}:${p.id}:edit`}
                  action={updateGroupMemberAction}
                  scopeToken={token}
                  showDates={participating}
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
                    arrivalDate: participating ? (dates?.arrivalDate ?? null) : null,
                    departureDate: participating ? (dates?.departureDate ?? null) : null,
                  }}
                />
              </div>
            </details>
          )}
        </td>
      </tr>
    );
  };

  const rosterTable = (rows: typeof memberships) => (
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
        <tbody>{rows.map((m) => memberRow(m))}</tbody>
      </table>
    </div>
  );

  // Keyed by scope: switching events remounts every form, so no draft from one event survives into another.
  return (
    <div key={token} className="space-y-6">
      <LeaderHeader name={group.name} />

      <Card title="At a glance">
        {dashboard.members.length === 0 ? (
          <p className="text-base-content/60 text-sm">Add your first member to see their status here.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="font-bold text-2xl">{dashboard.participantCount}</p>
              <p className="text-base-content/60 text-sm">
                {eventName ? `registered for ${eventName}` : "in your group"}
              </p>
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

      <div className="space-y-6">
        <Card
          title={
            pendingCount > 0
              ? `Group members (${registered.length}, ${pendingCount} pending)`
              : `Group members (${registered.length})`
          }
        >
          {registered.length === 0 ? (
            <p className="text-base-content/60 text-sm">
              {memberships.length > 0 && eventName
                ? `No one in the group is registered for ${eventName} yet.`
                : "No one in the group yet — add your first member above."}
            </p>
          ) : (
            rosterTable(registered)
          )}
        </Card>

        {eventName && unregistered.length > 0 ? (
          <Card title={`Not registered for ${eventName} (${unregistered.length})`}>
            <p className="mb-3 text-base-content/60 text-sm">
              Still in your group, but not taking part in this event — so no travel dates or shifts here.
            </p>
            {rosterTable(unregistered)}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
