import type { NextRequest } from "next/server";

import { apiError, apiSuccess, authenticateApiKeyRequest } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { sendBrevoEvent } from "@/lib/analytics/destinations/brevo";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

const bodySchema = z.object({
  memberIds: z.array(z.string().uuid()).min(1).max(500),
  templateKey: z.string().min(1).max(100),
  variables: z.record(z.string(), z.unknown()).optional(),
});

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/email/send
 *
 * Send a Brevo event email to one or more members by profile ID.
 * Auth: Authorization: Bearer <pk_live_...> with emails:write scope.
 *
 * Request body: { memberIds, templateKey, variables? }
 * Response: { sentCount, failedCount, recipients }
 *   - sentCount: member profiles found + event fired
 *   - failedCount: memberIds not found in this org
 *   - recipients: per-member status array
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateApiKeyRequest(request, "emails:write");
  if (auth.error !== null) return apiError(auth.error, auth.status);

  let body: z.infer<typeof bodySchema>;
  try {
    const raw = await request.json();
    const result = bodySchema.safeParse(raw);
    if (!result.success) return apiError(result.error.issues[0]?.message ?? "Invalid request body", 400);
    body = result.data;
  } catch {
    return apiError("Invalid JSON", 400);
  }

  if (!process.env.BREVO_API_KEY) return apiError("Email service is not configured", 500);

  const { orgId } = auth.ctx;
  const { memberIds: rawMemberIds, templateKey, variables } = body;
  const memberIds = [...new Set(rawMemberIds)];

  let members: { id: string; email: string }[];
  try {
    members = await db.query.profiles.findMany({
      columns: { id: true, email: true },
      where: and(inArray(profiles.id, memberIds), eq(profiles.orgId, orgId)),
    });
  } catch (err) {
    logError(err, { action: "POST /api/v1/email/send", extra: { templateKey } });
    return apiError("Failed to look up members", 500);
  }

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const recipients: { memberId: string; email: string | null; status: "sent" | "not_found" }[] = [];

  for (const memberId of memberIds) {
    const member = memberMap.get(memberId);
    if (!member) {
      recipients.push({ memberId, email: null, status: "not_found" });
      continue;
    }
    sendBrevoEvent(member.email, templateKey, variables);
    recipients.push({ memberId, email: member.email, status: "sent" });
  }

  const sentCount = recipients.filter((r) => r.status === "sent").length;
  const failedCount = recipients.filter((r) => r.status === "not_found").length;

  return apiSuccess({ sentCount, failedCount, recipients });
}
