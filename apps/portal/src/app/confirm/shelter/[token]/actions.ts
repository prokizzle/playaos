"use server";

import { headers } from "next/headers";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import { decideShelterJoin, ShelterSocialError } from "@playa-os/portal-data/shelters/social";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError, withErrorHandling } from "@playa-os/portal-infra/errors";
import { z } from "zod";

const decisionSchema = z.object({ token: z.string().min(1).max(2048), approved: z.boolean() });

export async function decideRequest(token: string, approved: boolean) {
  return withErrorHandling(
    async () => {
      const input = decisionSchema.safeParse({ token, approved });
      if (!input.success) throw new ValidationError("Invalid shelter confirmation");
      const requestHeaders = await headers();
      const org = await resolveOrgFromHost(requestHeaders.get("x-org-host") ?? requestHeaders.get("host") ?? "");
      if (!org) throw new ValidationError("Camp not found");
      try {
        const result = await decideShelterJoin({ ...input.data, orgId: org.id });
        invalidate.memberShelter();
        return result;
      } catch (error) {
        if (error instanceof ShelterSocialError) throw new ValidationError(error.message);
        throw error;
      }
    },
    { action: "shelter-confirmation" },
  );
}
