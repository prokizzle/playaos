import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";
import { buildCrowdedPaymentUrl, buildGivebutterPaymentUrl } from "@/lib/payments/providers";

const bodySchema = z.object({
  memberId: z.string().uuid(),
  duesCollectionId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  let body: z.infer<typeof bodySchema>;
  try {
    const raw = await request.json();
    const result = bodySchema.safeParse(raw);
    if (!result.success) return apiError("Invalid request body", 400);
    body = result.data;
  } catch {
    return apiError("Invalid JSON", 400);
  }

  try {
    const orgId = user.orgId;

    const org = await db.query.organizations.findFirst({
      columns: { financialProvider: true },
      where: eq(organizations.id, orgId),
    });

    if (!org?.financialProvider) {
      return apiError("No payment provider configured for this organization", 422);
    }

    const member = await db.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, body.memberId), eq(profiles.orgId, orgId)),
    });

    if (!member) return apiError("Member not found", 404);

    const provider = org.financialProvider;

    if (provider === "crowded") {
      const baseUrl = process.env.CROWDED_PAYMENT_URL;
      if (!baseUrl) return apiError("CROWDED_PAYMENT_URL not configured", 500);
      return apiSuccess({
        provider: "crowded",
        url: buildCrowdedPaymentUrl(baseUrl, member.id),
        modalSupported: false,
      });
    }

    if (provider === "givebutter") {
      const baseUrl = process.env.GIVEBUTTER_PAGE_URL;
      if (!baseUrl) return apiError("GIVEBUTTER_PAGE_URL not configured", 500);
      return apiSuccess({
        provider: "givebutter",
        url: buildGivebutterPaymentUrl(baseUrl, member.id),
        modalSupported: true,
      });
    }

    return apiError("Unsupported payment provider", 422);
  } catch (err) {
    logError(err, { action: "v1/payments/page" });
    return apiError("Internal server error", 500);
  }
}
