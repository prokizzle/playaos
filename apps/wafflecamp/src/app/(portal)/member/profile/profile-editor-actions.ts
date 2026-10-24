"use server";

import type { MemberProfileDetails, MemberSelfProfilePatch } from "@playaos/api-client";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosMember } from "@/lib/playaos/request";

export async function loadMemberProfile(): Promise<Result<MemberProfileDetails>> {
  return withErrorHandling(
    async () => {
      const { domains } = await requirePlayaosMember();
      const year = await domains.members.getSelfProfileYear();
      return domains.members.getSelfProfileDetails(year);
    },
    { action: "loadMemberProfile" },
  );
}

export async function saveMemberProfile(patch: MemberSelfProfilePatch): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const year = await domains.members.getSelfProfileYear();
      if (patch.campYear !== undefined && patch.year !== year) {
        throw new ValidationError("The camp year changed. Reload your profile before saving annual details.");
      }
      await domains.members.patchSelfProfile(member.id, {
        profile: patch.profile,
        campYear: patch.campYear,
        yearsAttended: patch.yearsAttended,
        year,
      });
      invalidate.memberProfile();
      identifyFromDb(member.id);
      track(member.id, EVENTS.PROFILE_UPDATED);
    },
    { action: "saveMemberProfile" },
  );
}
