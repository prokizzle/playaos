// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { z } from "zod";

import { isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { requireAdminProfileWithRoles } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { LetterheadConfig } from "@/types/documents";

const updateSettingsSchema = z.object({
  campName: z.string().trim().min(1, "Camp name is required"),
  legalEntity: z.string().trim().min(1, "Legal entity is required"),
  addressLines: z.array(z.string().trim()),
  footerText: z.string().nullable(),
  logoPath: z.string().nullable().optional(),
});

async function requireSuperAdminSupabase() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  const { adminRoles, isDeveloper } = await requireAdminProfileWithRoles(supabase, user.id);
  if (!isSuperAdmin(adminRoles, isDeveloper)) {
    throw new ActionError("Super admin access required", "FORBIDDEN");
  }
  return supabase;
}

export async function getContractSettings(): Promise<Result<LetterheadConfig>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireSuperAdminSupabase();
      const { data, error } = await supabase
        .from("app_config")
        .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
        .eq("id", "default")
        .single();
      if (error || !data) throw new ActionError("Failed to load contract settings", "DATABASE");
      return {
        campName: data.camp_name,
        legalEntity: data.legal_entity,
        logoUrl: data.logo_path || null,
        addressLines: data.address_lines || [],
        footerText: data.contract_footer_text || null,
      };
    },
    { action: "getContractSettings" },
  );
}

export async function updateContractSettings(data: z.input<typeof updateSettingsSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireSuperAdminSupabase();
      const parsed = updateSettingsSchema.parse(data);
      const { error } = await supabase
        .from("app_config")
        .update({
          camp_name: parsed.campName,
          legal_entity: parsed.legalEntity,
          address_lines: parsed.addressLines.filter((l) => l.trim()),
          contract_footer_text: parsed.footerText,
          logo_path: parsed.logoPath ?? null,
        })
        .eq("id", "default");
      if (error) throw new ActionError(error.message, "DATABASE");
      invalidate.adminDocuments();
    },
    { action: "updateContractSettings" },
  );
}
