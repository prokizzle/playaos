"use server";

import { z } from "zod";

import { isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosMember } from "@/lib/playaos/request";
import type { LetterheadConfig } from "@/types/documents";

const updateSettingsSchema = z.object({
  campName: z.string().trim().min(1, "Camp name is required"),
  legalEntity: z.string().trim().min(1, "Legal entity is required"),
  addressLines: z.array(z.string().trim()),
  footerText: z.string().nullable(),
  logoPath: z.string().nullable().optional(),
});

async function requireContractAdmin() {
  const { domains, member } = await requirePlayaosMember();
  if (member.role !== "super_admin" && !isSuperAdmin(member.adminRoles, member.isDeveloper))
    throw new ForbiddenError("Super admin access required");
  return domains;
}
export async function getContractSettings(): Promise<Result<LetterheadConfig>> {
  return withErrorHandling(async () => (await (await requireContractAdmin()).campSettings.admin()).contract, {
    action: "getContractSettings",
  });
}
export async function updateContractSettings(data: z.input<typeof updateSettingsSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = updateSettingsSchema.parse(data);
      await (await requireContractAdmin()).campSettings.update({
        action: "contract",
        campName: parsed.campName,
        legalEntity: parsed.legalEntity,
        addressLines: parsed.addressLines.filter(Boolean),
        footerText: parsed.footerText,
        logoUrl: parsed.logoPath ?? null,
      });
      invalidate.adminDocuments();
    },
    { action: "updateContractSettings" },
  );
}
