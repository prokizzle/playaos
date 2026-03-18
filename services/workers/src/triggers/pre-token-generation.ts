import { profiles } from "@playa-os/db/schema";
import type { PreTokenGenerationTriggerEvent } from "aws-lambda";
import { and, eq } from "drizzle-orm";

import { getDb } from "../lib/db";

/**
 * Cognito Pre-Token-Generation Trigger
 *
 * Called BEFORE issuing tokens (ID + access). Used to:
 * 1. Look up the user's profile for the requested org
 * 2. Inject custom claims into the JWT: orgId, role, profileId
 * 3. Handle multi-org: user might have profiles in multiple orgs
 *
 * The orgId comes from clientMetadata (set by the client during auth)
 * or from Cognito group configuration.
 *
 * IMPORTANT: Never throw from this handler. Throwing would prevent the user
 * from getting tokens entirely. If profile lookup fails, issue tokens without
 * custom claims — the app layer will handle missing claims as "no org context."
 */

export const handler = async (event: PreTokenGenerationTriggerEvent): Promise<PreTokenGenerationTriggerEvent> => {
  try {
    const cognitoSub = event.request.userAttributes.sub;
    const orgId = event.request.clientMetadata?.orgId ?? event.request.groupConfiguration?.groupsToOverride?.[0];

    if (!cognitoSub) {
      return event;
    }

    // --- Platform-level auth (no orgId) ---
    // When authenticating on the platform (app.playaos.app), no org-specific
    // claims are needed. The platform uses the Cognito sub directly.
    if (!orgId) {
      return event;
    }

    // --- Portal-level auth (with orgId) ---
    const db = getDb();

    const profile = await db
      .select({
        id: profiles.id,
        role: profiles.role,
        status: profiles.status,
        orgId: profiles.orgId,
        email: profiles.email,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.clerkUserId, cognitoSub), // Column still named clerkUserId until migration
          eq(profiles.orgId, orgId),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);

    if (!profile) {
      // Return tokens without custom claims — app layer handles this
      return event;
    }

    // Inject custom claims into the ID token
    event.response.claimsOverrideDetails = {
      claimsToAddOrOverride: {
        "custom:orgId": profile.orgId,
        "custom:role": profile.role ?? "applicant",
        "custom:profileId": profile.id,
        "custom:status": profile.status ?? "registered",
      },
    };

    return event;
  } catch (_error) {
    return event;
  }
};
