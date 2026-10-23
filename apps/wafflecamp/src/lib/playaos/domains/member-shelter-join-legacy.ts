import { sendEmail } from "@/lib/email/client";
import { ShelterJoinRequestEmail } from "@/lib/email/templates/ShelterJoinRequestEmail";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { signShelterInviteToken } from "@/lib/tokens/shelter-invite";

export async function requestJoinLegacy(userId: string, shelterId: string) {
  const supabase = await createClient(); // for the pending assignment insert (respects RLS)
  const serviceClient = createServiceClient(); // for privileged data lookups (requester name, owner email)

  // Insert pending shelter assignment
  const { error: assignmentError } = await supabase.from("shelter_assignments").insert({
    shelter_id: shelterId,
    user_id: userId,
    is_owner: false,
    status: "pending",
  });
  if (assignmentError) throw assignmentError;

  try {
    // Fetch requester name
    const { data: requesterProfile, error: requesterError } = await serviceClient
      .from("profiles")
      .select("name")
      .eq("id", userId)
      .single();
    if (requesterError) throw requesterError;

    // Fetch shelter with owner info
    const { data: shelter, error: shelterError } = await serviceClient
      .from("shelters")
      .select(`name, owner_user_id, owner:profiles!owner_user_id(name, email)`)
      .eq("id", shelterId)
      .single();
    if (shelterError) throw shelterError;

    const ownerProfile = Array.isArray(shelter.owner)
      ? shelter.owner[0]
      : (shelter.owner as { name: string | null; email: string } | null);

    if (!ownerProfile?.email) {
      throw new Error("Shelter owner email not found");
    }

    // Generate signed confirm token and URL
    const token = signShelterInviteToken(shelterId, userId);
    const confirmUrl = `${process.env.NEXT_PUBLIC_APP_URL}/confirm/shelter/${token}`;

    // Send email to shelter owner
    await sendEmail({
      to: ownerProfile.email,
      subject: `${requesterProfile?.name ?? "Someone"} wants to join your shelter`,
      react: ShelterJoinRequestEmail({
        ownerName: ownerProfile.name ?? "Camp Mate",
        requesterName: requesterProfile?.name ?? "A member",
        shelterName: shelter.name ?? "your shelter",
        confirmUrl,
      }),
      emailType: "shelter_join_request",
      memberId: shelter.owner_user_id ?? undefined,
    });
  } catch (err) {
    // Compensate: remove the pending row so the member can retry cleanly
    await supabase
      .from("shelter_assignments")
      .delete()
      .eq("shelter_id", shelterId)
      .eq("user_id", userId)
      .eq("status", "pending");
    throw err;
  }
}
