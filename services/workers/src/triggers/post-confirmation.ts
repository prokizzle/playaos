import { organizations, profiles } from "@playa-os/db/schema";
import type { PostConfirmationTriggerEvent } from "aws-lambda";
import { and, eq } from "drizzle-orm";

import { getDb } from "../lib/db";
import { sendEmail } from "../lib/ses";

/**
 * Cognito Post-Confirmation Trigger
 *
 * Called AFTER the user is confirmed in the pool. Used to:
 * 1. Create a profile record in the profiles table (cognitoSub + orgId)
 * 2. Set the default role based on org settings
 * 3. Send a welcome email via SES
 *
 * IMPORTANT: Never throw from this handler. The user is already confirmed
 * in Cognito — throwing would not undo that, but would cause the client
 * to see an error. Log errors and return the event gracefully.
 */

function generateReferralCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

interface OrgSettings {
  defaultRole?: string;
  welcomeEmailEnabled?: boolean;
}

export const handler = async (event: PostConfirmationTriggerEvent): Promise<PostConfirmationTriggerEvent> => {
  try {
    // Only run for confirmed signups, not admin-created users or forgot-password
    if (event.triggerSource !== "PostConfirmation_ConfirmSignUp") {
      return event;
    }

    const cognitoSub = event.request.userAttributes.sub;
    const email = event.request.userAttributes.email;
    const firstName = event.request.userAttributes.given_name ?? "";
    const lastName = event.request.userAttributes.family_name ?? "";
    const orgId = event.request.clientMetadata?.orgId;

    if (!cognitoSub || !email) {
      return event;
    }

    const db = getDb();

    // --- Platform-level signup (no orgId) ---
    // On the platform, a profile is created later when the user joins/creates an org.
    // Nothing to do here for platform signups.
    if (!orgId) {
      return event;
    }

    // --- Portal-level signup (with orgId) ---

    // Verify the org exists
    const org = await db
      .select({
        id: organizations.id,
        name: organizations.name,
        settings: organizations.settings,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1)
      .then((rows) => rows[0]);

    if (!org) {
      return event;
    }

    const settings = (org.settings ?? {}) as OrgSettings;

    // Check if profile already exists (e.g., pre-invited user)
    const existingProfile = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.email, email.toLowerCase()), eq(profiles.orgId, orgId)))
      .limit(1)
      .then((rows) => rows[0]);

    if (existingProfile) {
      // Profile exists (pre-invited) — link the Cognito sub to it
      await db
        .update(profiles)
        .set({
          clerkUserId: cognitoSub, // Column is still named clerkUserId until schema migration
          status: "registered",
          updatedAt: new Date().toISOString(),
        })
        .where(eq(profiles.id, existingProfile.id));
    } else {
      // Create new profile
      const defaultRole = settings.defaultRole ?? "applicant";
      const referralCode = generateReferralCode();

      await db.insert(profiles).values({
        id: crypto.randomUUID(),
        email: email.toLowerCase(),
        firstName,
        lastName,
        role: defaultRole,
        status: "registered",
        referralCode,
        orgId,
        clerkUserId: cognitoSub, // Column still named clerkUserId until schema migration
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    // --- Send welcome email ---
    if (settings.welcomeEmailEnabled !== false) {
      await sendEmail({
        to: email,
        subject: `Welcome to ${org.name}!`,
        html: buildWelcomeEmailHtml(org.name, firstName),
      });
    }

    return event;
  } catch (_error) {
    return event;
  }
};

function buildWelcomeEmailHtml(orgName: string, firstName: string): string {
  const greeting = firstName ? `Hi ${firstName}` : "Welcome";
  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
      <h1 style="color: #1a1a1a;">${greeting}!</h1>
      <p>Your account with <strong>${orgName}</strong> has been created successfully.</p>
      <p>You can now log in to access your portal and complete your profile.</p>
      <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 24px 0;" />
      <p style="color: #666; font-size: 14px;">
        This email was sent by PlayaOS on behalf of ${orgName}.
      </p>
    </div>
  `;
}
