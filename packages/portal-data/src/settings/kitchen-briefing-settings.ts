/**
 * Per-camp kitchen briefing opt-in + recipient (PLA-1215).
 * Replaces Waffles' KITCHEN_LEAD_EMAIL env identity.
 */

import { dbAdmin } from "@playa-os/db/client";
import { kitchenBriefingSettings } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

export interface KitchenBriefingSetting {
  enabled: boolean;
  /** When null/empty, the job emails every admin/super_admin in the org. */
  recipientEmail: string | null;
}

const DEFAULTS: KitchenBriefingSetting = { enabled: false, recipientEmail: null };

/** Loose but server-side: requires local@domain with a dot in the domain. */
function normalizeRecipientEmail(value: string | null | undefined): { email: string | null; error?: string } {
  if (value == null) return { email: null };
  const trimmed = value.trim();
  if (!trimmed) return { email: null };
  // Intentionally simple — blocks obvious junk; Resend still validates on send.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { email: null, error: "Recipient must be a valid email address" };
  }
  return { email: trimmed };
}

export async function getKitchenBriefingSetting(orgId: string): Promise<KitchenBriefingSetting> {
  const row = await dbAdmin.query.kitchenBriefingSettings.findFirst({
    where: eq(kitchenBriefingSettings.orgId, orgId),
    columns: { enabled: true, recipientEmail: true },
  });
  if (!row) return { ...DEFAULTS };
  return {
    enabled: row.enabled,
    recipientEmail: row.recipientEmail?.trim() ? row.recipientEmail.trim() : null,
  };
}

/**
 * Upsert settings. Call from super_admin-only server action with orgId from context.
 * Validation failures return `{ error }`; database exceptions propagate so the action
 * layer can sanitize them instead of treating them as ValidationError.
 */
export async function setKitchenBriefingSetting(
  orgId: string,
  input: { enabled: boolean; recipientEmail: string | null },
): Promise<{ error?: string }> {
  const now = new Date().toISOString();
  const normalized = normalizeRecipientEmail(input.recipientEmail);
  if (normalized.error) return { error: normalized.error };
  const recipientEmail = normalized.email;
  await dbAdmin
    .insert(kitchenBriefingSettings)
    .values({
      orgId,
      enabled: input.enabled,
      recipientEmail,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: kitchenBriefingSettings.orgId,
      set: { enabled: input.enabled, recipientEmail, updatedAt: now },
    });
  return {};
}
