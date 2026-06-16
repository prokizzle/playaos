"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  DUES_PERK_ICON_NAMES,
  DUES_PERKS_CONTENT_KEY,
  DUES_SECTIONS_CONTENT_KEY,
  type DuesPerk,
  type DuesSectionFlags,
} from "@playa-os/portal-data/contracts/dues-perks";
import { z } from "zod";

import { saveOrgContent } from "@/lib/content/save-org-content";

const perksSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1, "Label is required").max(60),
      icon: z.enum(DUES_PERK_ICON_NAMES),
    }),
  )
  .max(20, "At most 20 perks");

export async function saveDuesPerks(perks: DuesPerk[]): Promise<{ success: boolean; error?: string }> {
  await requireAdminContext();
  const parsed = perksSchema.safeParse(perks);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid perks" };
  }
  // saveOrgContent enforces auth (requireOrgContext) and scopes to the caller's org.
  await saveOrgContent(DUES_PERKS_CONTENT_KEY, { valueRich: parsed.data });
  return { success: true };
}

const sectionsSchema = z.object({
  rvNote: z.boolean(),
  partnerNote: z.boolean(),
  checkoutHelp: z.boolean(),
  financialAssistance: z.boolean(),
});

export async function saveDuesSections(flags: DuesSectionFlags): Promise<{ success: boolean; error?: string }> {
  await requireAdminContext();
  const parsed = sectionsSchema.safeParse(flags);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid section settings" };
  }
  await saveOrgContent(DUES_SECTIONS_CONTENT_KEY, { valueRich: parsed.data });
  return { success: true };
}
