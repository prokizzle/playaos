"use server";
import { invalidate } from "@/lib/cache";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { requireOperationsAdmin } from "@/lib/playaos/admin-operations";
import { readMemberCamp } from "@/lib/playaos/member-context";

type SettingsResult = { ok: true; reason?: string } | { ok: false; reason: string };
export async function updateOrg(_prev: SettingsResult, formData: FormData): Promise<SettingsResult> {
  try {
    const ctx = await requireOperationsAdmin();
    await readMemberCamp(ctx);
    const emptyToNull = z
      .string()
      .trim()
      .max(5000)
      .transform((value) => value || null);
    const data = z
      .object({
        name: z.string().trim().min(1).max(200),
        tagline: emptyToNull,
        description: emptyToNull,
        logoUrl: z.union([z.literal(""), z.string().url().startsWith("https://")]).transform((value) => value || null),
      })
      .strict()
      .parse({
        name: formData.get("name"),
        tagline: formData.get("tagline"),
        description: formData.get("description"),
        logoUrl: formData.get("logoUrl"),
      });
    const response = await ctx.client.admin.org.update(data);
    if (response.orgId !== ctx.claims.orgId) throw new Error("Camp update response does not match the signed-in camp.");
    invalidate.adminSettings();
    return { ok: true };
  } catch (error) {
    if (error instanceof z.ZodError)
      return { ok: false, reason: "Enter a camp name and a valid HTTPS logo URL, or leave the logo blank." };
    Sentry.captureException(error, { tags: { kind: "playaos", op: "admin-settings" } });
    return { ok: false, reason: "Could not save settings. Check your admin access and try again." };
  }
}
