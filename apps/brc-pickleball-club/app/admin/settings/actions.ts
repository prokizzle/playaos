// app/admin/settings/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";

type SettingsResult = { ok: true; reason?: string } | { ok: false; reason: string };

export async function updateOrg(
  _prev: SettingsResult,
  formData: FormData,
): Promise<SettingsResult> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const name = String(formData.get("name") ?? "").trim() || undefined;
  const tagline = String(formData.get("tagline") ?? "").trim() || undefined;
  const description = String(formData.get("description") ?? "").trim() || undefined;
  const logoUrl = String(formData.get("logoUrl") ?? "").trim() || undefined;

  try {
    await playaos.admin.org.update(
      { name, tagline, description, logoUrl },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/admin/settings");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not save settings." };
  }
}
