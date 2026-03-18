import { organizations } from "@playa-os/db/schema";
import type { PreSignUpTriggerEvent } from "aws-lambda";
import { eq } from "drizzle-orm";

import { getDb } from "../lib/db";

/**
 * Cognito Pre-Signup Trigger
 *
 * Called BEFORE creating the user in the pool. Used to:
 * 1. Validate email format and block disposable email domains
 * 2. Check if the org requires invite-only signup
 * 3. Handle waitlist logic (auto-confirm vs hold)
 *
 * IMPORTANT: Never throw from this handler — Cognito interprets thrown errors
 * as "deny signup" with a generic error message. Instead, set response flags
 * and let the flow continue or deny gracefully via the event response.
 */

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "tempmail.com",
  "throwaway.email",
  "yopmail.com",
  "10minutemail.com",
  "trashmail.com",
  "fakeinbox.com",
  "sharklasers.com",
  "guerrillamailblock.com",
  "grr.la",
  "dispostable.com",
  "mailnesia.com",
  "maildrop.cc",
  "discard.email",
]);

function isValidEmail(email: string): boolean {
  // Basic structural validation — Cognito already validates format,
  // but we add domain-level checks
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const domain = parts[1].toLowerCase();
  if (!domain || domain.length < 3 || !domain.includes(".")) return false;
  return true;
}

function isDisposableEmail(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return true;
  return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

interface OrgSettings {
  inviteOnly?: boolean;
  waitlistEnabled?: boolean;
  allowedEmailDomains?: string[];
}

export const handler = async (event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> => {
  try {
    const email = event.request.userAttributes.email;
    const orgId = event.request.clientMetadata?.orgId;

    // --- Email validation ---
    if (!email || !isValidEmail(email)) {
      // Deny signup by throwing — Cognito will return "PreSignUp failed with error"
      throw new Error("Invalid email address");
    }

    if (isDisposableEmail(email)) {
      throw new Error("Disposable email addresses are not allowed");
    }

    // --- Platform-level signup (no orgId) ---
    // When signing up on the platform (app.playaos.app), no org context is needed.
    // Auto-confirm and auto-verify for platform signups.
    if (!orgId) {
      event.response.autoConfirmUser = true;
      event.response.autoVerifyEmail = true;
      return event;
    }

    // --- Portal-level signup (with orgId) ---
    const db = getDb();

    const org = await db
      .select({
        id: organizations.id,
        settings: organizations.settings,
        name: organizations.name,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1)
      .then((rows) => rows[0]);

    if (!org) {
      throw new Error("Organization not found");
    }

    const settings = (org.settings ?? {}) as OrgSettings;

    // Check allowed email domains (if org restricts signups to specific domains)
    if (settings.allowedEmailDomains && settings.allowedEmailDomains.length > 0) {
      const emailDomain = email.split("@")[1]?.toLowerCase();
      const allowed = settings.allowedEmailDomains.some((d) => d.toLowerCase() === emailDomain);
      if (!allowed) {
        throw new Error("Email domain not allowed for this organization");
      }
    }

    // Check invite-only setting
    if (settings.inviteOnly) {
      // For invite-only orgs, we check if the user has been pre-invited.
      // Pre-invited users would have a profile record with status "invite_sent".
      // If no invite exists, deny signup.
      const { profiles } = await import("@playa-os/db/schema");
      const existingProfile = await db
        .select({ id: profiles.id, status: profiles.status })
        .from(profiles)
        .where(eq(profiles.email, email.toLowerCase()))
        .limit(1)
        .then((rows) => rows[0]);

      if (!existingProfile || existingProfile.status !== "invite_sent") {
        throw new Error("This organization requires an invitation to sign up");
      }
    }

    // Check waitlist
    if (settings.waitlistEnabled) {
      // Waitlist mode: don't auto-confirm, the admin will approve later
      event.response.autoConfirmUser = false;
      event.response.autoVerifyEmail = true;
      return event;
    }

    // Default: auto-confirm and auto-verify for portal signups
    event.response.autoConfirmUser = true;
    event.response.autoVerifyEmail = true;

    return event;
  } catch (error) {
    // Re-throw validation errors — Cognito will block the signup
    if (error instanceof Error) {
      throw error;
    }
    event.response.autoConfirmUser = true;
    event.response.autoVerifyEmail = true;
    return event;
  }
};
