import { createClient } from "@playaos/api-client";

import { unwrapMutation } from "@/lib/errors/helpers";
import { getProfileById } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";
import type { TablesInsert } from "@/types/database";

import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";
import { resolveBackend } from "./flag";

/** Signed link is the credential. Never expose the underlying org client to request code. */
export async function preview(token: string): Promise<{ requesterName: string; shelterName: string | null }> {
  if (resolveBackend("shelters") === "playaos") {
    const result = await createClient({
      baseUrl: getPlayaosApiUrl(),
      apiKey: getPlayaosApiKey(),
    }).shelters.previewJoinRequest(token);
    return { ...result, requesterName: result.requesterName ?? "A member" };
  }
  const payload = verifyShelterInviteToken(token);
  if (!payload) throw new Error("Invalid or expired confirmation link.");
  const supabase = createServiceClient();
  const [requesterResult, shelterResult] = await Promise.all([
    getProfileById(supabase, payload.requesterId, "name"),
    supabase.from("shelters").select("name").eq("id", payload.shelterId).single(),
  ]);
  if (requesterResult.error || shelterResult.error) throw new Error("Invalid or expired confirmation link.");
  return { requesterName: requesterResult.data.name ?? "A member", shelterName: shelterResult.data.name };
}

export async function decide(token: string, decision: { approved: boolean }): Promise<void> {
  if (resolveBackend("shelters") === "playaos") {
    await createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).shelters.decideJoinRequest({
      token,
      ...decision,
    });
    return;
  }
  if (decision.approved) {
    const payload = verifyShelterInviteToken(token);
    if (!payload) throw new Error("Invalid or expired confirmation link.");

    const supabase = createServiceClient();

    const { data: updated, error: assignmentError } = await supabase
      .from("shelter_assignments")
      .update({ status: "confirmed" })
      .eq("shelter_id", payload.shelterId)
      .eq("user_id", payload.requesterId)
      .eq("status", "pending")
      .select("id");

    if (assignmentError) throw assignmentError;
    if (!updated || updated.length === 0) {
      // Assignment already processed or removed — idempotent success, don't re-mark wizard done
      return;
    }

    const currentYear = new Date().getFullYear();
    const wizardPayload: TablesInsert<"member_camp_years"> = {
      user_id: payload.requesterId,
      year: currentYear,
      shelter_wizard_done: true,
    };

    // Mark shelter wizard done for the requester
    unwrapMutation(
      await supabase.from("member_camp_years").upsert(wizardPayload, {
        onConflict: "user_id,year",
      }),
    );
  } else {
    const payload = verifyShelterInviteToken(token);
    if (!payload) throw new Error("Invalid or expired confirmation link.");

    const supabase = createServiceClient();

    const { error } = await supabase
      .from("shelter_assignments")
      .delete()
      .eq("shelter_id", payload.shelterId)
      .eq("user_id", payload.requesterId);
    if (error) throw error;
  }
}
