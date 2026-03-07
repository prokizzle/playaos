"use server";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { orgContent } from "@/lib/drizzle/schema/schema";

export async function saveOrgContent(key: string, value: { valueText?: string; valueRich?: unknown }): Promise<void> {
  const { orgId, profileId } = await requireOrgContext();

  await db
    .insert(orgContent)
    .values({ orgId, key, ...value, updatedBy: profileId })
    .onConflictDoUpdate({
      target: [orgContent.orgId, orgContent.key],
      set: { ...value, updatedBy: profileId, updatedAt: new Date().toISOString() },
    });
}
