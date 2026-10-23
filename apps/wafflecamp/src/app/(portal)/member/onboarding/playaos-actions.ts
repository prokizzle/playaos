"use server";

import { requirePlayaosMember } from "@/lib/playaos/request";

/** Reads verified self progress; credentials remain on the server. */
export async function loadOnboardingSnapshot() {
  const { domains } = await requirePlayaosMember();
  return domains.memberPortal.getOnboarding();
}
