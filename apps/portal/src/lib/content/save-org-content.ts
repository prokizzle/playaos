"use server";

import { dbAdmin } from "@playa-os/db/client";
import { orgContent } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";

export async function saveOrgContent(key: string, value: { valueText?: string; valueRich?: unknown }): Promise<void> {
  const { orgId, profileId } = await requireOrgContext();

  await dbAdmin
    .insert(orgContent)
    .values({ orgId, key, ...value, updatedBy: profileId })
    .onConflictDoUpdate({
      target: [orgContent.orgId, orgContent.key],
      set: { ...value, updatedBy: profileId, updatedAt: new Date().toISOString() },
    });
}
