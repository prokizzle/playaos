"use server";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { chatGroupAccessLogs } from "@/lib/drizzle/schema/schema";

export async function logChatAccess(userId: string, chatGroupId: string) {
  const { orgId } = await requireOrgContext();

  await db.insert(chatGroupAccessLogs).values({
    userId,
    chatGroupId,
    orgId,
  });
}
