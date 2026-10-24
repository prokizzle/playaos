import Link from "next/link";
import { notFound } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import {
  adminSetBikeInterest,
  adminUploadMemberPhoto,
  getProfileById,
  getProfileEditHistory,
  updateAdminRoles,
  updateAttendanceResponse,
  updateProfileFull,
  updateProfileRole,
  updateProfileStatus,
} from "@/app/(portal)/admin/members/actions";
import {
  adminAssignToShelter,
  adminMoveAssignment,
  removeShelterAssignment,
} from "@/app/(portal)/admin/shelters/actions";
import { getReferrerById } from "@/app/(portal)/member/profile/actions";
import type { Profile } from "@/app/(portal)/member/profile/profile.types";
import { AdminMemberShelterPanel } from "@/components/admin/admin-member-shelter-panel";
import { PageHeader } from "@/components/page-header";
import { isSuperAdmin } from "@/lib/auth/abilities";
import type { AttendanceResponse } from "@/lib/contracts/attendance";
import { isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { logError } from "@/lib/errors/logger";
import { getGravatarUrl } from "@/lib/gravatar";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getCampYear } from "@/lib/queries/camp-years";
import { getEventPhaseDates, toEventDateRange } from "@/lib/queries/event-phases";
import { createServiceClient } from "@/lib/supabase/server";

import { getStatusLabel, roleColors, statusColors } from "../member-badges";
import { AdminMemberLogisticsPanel } from "./admin-member-logistics-panel";
import { AdminProfileEditor } from "./admin-profile-editor";
import { ProfileEditHistory } from "./profile-edit-history";

export default async function AdminMemberDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const apiDomains = resolveBackend("members") === "playaos" ? await requirePlayaosAdmin() : null;
  const currentYear = apiDomains ? await apiDomains.members.getSelfProfileYear() : new Date().getFullYear();
  const profile = await getProfileById(id, currentYear);

  if (!profile) {
    notFound();
  }

  const profileWithExtras = profile as typeof profile & {
    referred_by_user_id?: string | null;
  };

  const currentMember = await getCurrentMember();
  const currentUserIsSuperAdmin = isSuperAdmin(currentMember?.adminRoles ?? [], currentMember?.isDeveloper === true);
  const [referrer, editLogs, phases, campYear, assignmentResult, sheltersResult] = await (async () => {
    if (apiDomains) {
      const [referrer, editLogs, phases, shelters] = await Promise.all([
        profileWithExtras.referred_by_user_id ? getReferrerById(profileWithExtras.referred_by_user_id) : null,
        getProfileEditHistory(id).catch(() => null),
        apiDomains.importantDates.getEventPhases(currentYear),
        apiDomains.shelters.listAdmin(currentYear),
      ]);
      const assignments = shelters
        .flatMap((shelter) =>
          shelter.members
            .filter((member) => member.id === id && ["pending", "invited", "confirmed"].includes(member.status))
            .map((member) => ({
              id: member.assignment_id,
              status: member.status,
              is_owner: member.is_owner,
              shelter: { id: shelter.id, name: shelter.name, shelter_type: shelter.shelter_type, year: currentYear },
            })),
        )
        .sort((a, b) => Number(b.is_owner) - Number(a.is_owner));
      return [
        referrer,
        editLogs,
        phases,
        { data: { ...profile, user_id: id, updated_at: profile.updated_at ?? null }, error: null },
        { data: assignments[0] ?? null, error: null },
        { data: shelters, error: null },
      ] as const;
    }
    const supabase = createServiceClient();
    return Promise.all([
      profileWithExtras.referred_by_user_id ? getReferrerById(profileWithExtras.referred_by_user_id) : null,
      getProfileEditHistory(id).catch(() => null),
      getEventPhaseDates(supabase),
      getCampYear(supabase, id, currentYear),
      supabase
        .from("shelter_assignments")
        .select(
          `
        id,
        status,
        is_owner,
        shelter:shelters!inner(
          id,
          name,
          shelter_type,
          year
        )
      `,
        )
        .eq("user_id", id)
        .eq("shelter.year", currentYear)
        .in("status", ["pending", "invited", "confirmed"])
        .order("is_owner", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("shelters").select("id, name").eq("year", currentYear).order("name", { ascending: true }),
    ]);
  })();

  if (campYear.error) {
    logError(campYear.error, { action: "AdminMemberDetailPage.getCampYear", extra: { profileId: id, currentYear } });
  }
  if (assignmentResult.error) {
    logError(assignmentResult.error, {
      action: "AdminMemberDetailPage.getShelterAssignment",
      extra: { profileId: id, currentYear },
    });
  }

  const campYearRow = campYear.data;
  const rawAttendance = (campYearRow as { attendance_response?: string | null } | null)?.attendance_response ?? null;
  const currentAttendanceResponse: AttendanceResponse | null =
    rawAttendance !== null && isValidAttendanceResponse(rawAttendance) ? rawAttendance : null;

  const eventDates = phases ? toEventDateRange(phases) : null;

  // Merge camp-year travel/preference fields without overwriting profile identity columns.
  const campYearFields = campYearRow
    ? (({ id: _id, user_id: _userId, created_at: _createdAt, updated_at: _updatedAt, ...rest }) => rest)(campYearRow)
    : {};
  const memberForForm = {
    ...profile,
    ...campYearFields,
    id: profile.id,
    attendance_response: currentAttendanceResponse,
    is_attending_this_year: currentAttendanceResponse === "attending",
  } as unknown as Profile;

  const role = (profile.role as string) || "applicant";
  const status = (profile.status as string) || "pending";
  const gravatarUrl = getGravatarUrl(profile.email, 192);

  type AssignmentShelter = { id: string; name: string | null; shelter_type: string; year: number };
  const assignmentRow = assignmentResult.data as {
    id: string;
    status: string | null;
    is_owner: boolean | null;
    shelter: AssignmentShelter | AssignmentShelter[] | null;
  } | null;
  const shelterRel = Array.isArray(assignmentRow?.shelter) ? assignmentRow?.shelter[0] : assignmentRow?.shelter;
  const memberAssignment =
    assignmentRow && shelterRel
      ? {
          assignmentId: assignmentRow.id,
          status: assignmentRow.status ?? "pending",
          isOwner: assignmentRow.is_owner ?? false,
          shelter: {
            id: shelterRel.id,
            name: shelterRel.name,
            shelterType: shelterRel.shelter_type,
          },
        }
      : null;

  const shelterOptions =
    sheltersResult.data?.map((s) => ({
      id: s.id,
      name: s.name?.trim() ? s.name : "Unnamed shelter",
    })) ?? [];

  return (
    <div className="container max-w-2xl py-8">
      <Link href="/admin/members" className="btn btn-ghost btn-sm mb-4 gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Members
      </Link>

      <div className="mb-8">
        <PageHeader title={profile.name ?? profile.email ?? "Unknown Member"} subtitle={profile.email} />
        <div className="mt-2 flex gap-2">
          <span className={`badge ${roleColors[role] || "badge-ghost"}`}>{role.replace("_", " ")}</span>
          <span className={`badge ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>
        </div>
      </div>

      <AdminMemberShelterPanel
        memberId={id}
        assignment={memberAssignment}
        shelterOptions={shelterOptions}
        actions={{
          adminAssignToShelter,
          adminMoveAssignment,
          removeShelterAssignment,
        }}
      />

      <AdminMemberLogisticsPanel
        memberId={id}
        wantsBikeRental={(campYearRow as { wants_bike_rental?: boolean | null } | null)?.wants_bike_rental ?? null}
        bikeTypePreference={
          (campYearRow as { bike_type_preference?: string | null } | null)?.bike_type_preference ?? null
        }
        actions={{ adminSetBikeInterest }}
      />

      <AdminProfileEditor
        member={memberForForm}
        gravatarUrl={gravatarUrl}
        currentAttendanceResponse={currentAttendanceResponse}
        currentYear={currentYear}
        referrer={referrer}
        eventDates={eventDates}
        currentUserIsSuperAdmin={currentUserIsSuperAdmin}
        actions={{
          updateProfileRole,
          updateProfileStatus,
          updateAdminRoles,
          updateProfileFull,
          updateAttendanceResponse,
          adminUploadMemberPhoto: adminUploadMemberPhoto.bind(null, id),
        }}
      />

      <ProfileEditHistory logs={editLogs} />
    </div>
  );
}
