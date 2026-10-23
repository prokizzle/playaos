"use server";

import { invalidate } from "@/lib/cache";
import { AuthError } from "@/lib/errors/errors";
import type { ApplicationActivityItem } from "@/lib/playaos/domains/applications";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export type ActivityItem = ApplicationActivityItem;

export async function sendApplicationMessage(applicationId: string, subject: string, body: string) {
  try {
    const domains = await requirePlayaosAdmin();
    const member = await domains.session.getCurrentMember();
    if (!member) return { error: "Not authenticated" };
    const result = await domains.applications.sendMessage(applicationId, subject, body, member.id);
    if ("success" in result) invalidate.adminApplications();
    return result;
  } catch (error) {
    if (error instanceof AuthError) return { error: "Not authenticated" };
    throw error;
  }
}

export async function getApplicationActivity(applicationId: string): Promise<ActivityItem[]> {
  const domains = await requirePlayaosAdmin();
  return domains.applications.activity(applicationId);
}
