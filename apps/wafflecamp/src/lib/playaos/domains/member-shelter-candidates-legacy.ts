import { ConflictError, NotFoundError } from "@/lib/errors";
import { getGravatarUrl } from "@/lib/gravatar";
import { formatFirstNameLastInitial, type ShelterInviteCandidate } from "@/lib/shelters/invite-candidates";
import { createClient } from "@/lib/supabase/server";

const INVITE_AVATAR_SIZE = 64;
export async function listShelterInviteCandidatesLegacy(userId: string, shelterId: string) {
  const supabase = await createClient();

  const { data: shelter, error: shelterError } = await supabase
    .from("shelters")
    .select("id, owner_user_id, year")
    .eq("id", shelterId)
    .maybeSingle();

  if (shelterError) throw new Error(shelterError.message);
  if (!shelter) throw new NotFoundError("Shelter not found");
  if (shelter.owner_user_id !== userId) {
    throw new ConflictError("Only the shelter owner can send invitations");
  }

  // The shelter row owns its camp year. Reading the wall clock instead would
  // quietly offer the current year's attendees for a shelter from any other
  // year, which is only invisible today because the portal shows one year.
  const year = shelter.year;

  const [attendingResult, assignedResult] = await Promise.all([
    supabase.from("member_camp_years").select("user_id").eq("year", year).eq("attendance_response", "attending"),
    supabase.from("shelter_assignments").select("user_id").eq("shelter_id", shelterId),
  ]);

  if (attendingResult.error) throw new Error(attendingResult.error.message);
  if (assignedResult.error) throw new Error(assignedResult.error.message);

  // Anyone already assigned or invited to this shelter is not a candidate,
  // and neither is the owner. Invitations are rows in shelter_assignments
  // with status "invited" (see inviteToShelter), so the unfiltered query
  // above covers pending invites as well as confirmed occupants.
  const excluded = new Set<string>([userId, ...(assignedResult.data ?? []).map((row) => row.user_id)]);
  const invitableIds = (attendingResult.data ?? []).map((row) => row.user_id).filter((id) => !excluded.has(id));

  if (invitableIds.length === 0) return [] as ShelterInviteCandidate[];

  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, name, email, profile_photo_path")
    .in("id", invitableIds)
    .in("status", ["active", "pending"])
    .neq("is_test_account", true)
    .order("first_name", { ascending: true })
    .order("last_name", { ascending: true });

  if (profilesError) throw new Error(profilesError.message);

  return (profiles ?? []).map(
    (profile): ShelterInviteCandidate => ({
      id: profile.id,
      firstName: profile.first_name ?? "",
      lastName: profile.last_name ?? "",
      displayName: formatFirstNameLastInitial(profile.first_name, profile.last_name, profile.name),
      email: profile.email ?? "",
      photoUrl: profile.profile_photo_path,
      gravatarUrl: getGravatarUrl(profile.email, INVITE_AVATAR_SIZE),
    }),
  );
}
