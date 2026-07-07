"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq } from "drizzle-orm";

interface OnboardingInput {
  firstName: string;
  lastName: string;
  password?: string;
}

export async function completeOnboarding(input: OnboardingInput): Promise<{ success: boolean; error?: string }> {
  if (!input.firstName.trim() || !input.lastName.trim()) {
    return { success: false, error: "First and last name are required." };
  }
  if (input.password !== undefined && input.password.length > 0 && input.password.length < 8) {
    return { success: false, error: "Password must be at least 8 characters." };
  }

  const { profileId, orgId, supabaseUserId } = await requireAdminContext();
  const trimmedFirst = input.firstName.trim();
  const trimmedLast = input.lastName.trim();

  try {
    // name is a generated column (firstName + lastName) — only set the source columns
    await dbAdmin
      .update(profiles)
      .set({
        firstName: trimmedFirst,
        lastName: trimmedLast,
      })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "completeOnboarding.updateProfile" });
    return { success: false, error: "Failed to update profile." };
  }

  // If a password was provided, update the Supabase Auth user
  if (input.password) {
    try {
      const supabase = createServiceClient();
      const { error: passwordError } = await supabase.auth.admin.updateUserById(supabaseUserId, {
        password: input.password,
      });
      if (passwordError) {
        logError(passwordError, { action: "completeOnboarding.setPassword" });
        // Don't fail — profile was saved, password can be set later
      }
    } catch (passwordErr) {
      logError(passwordErr, { action: "completeOnboarding.setPassword" });
    }
  }

  invalidate.adminProfiles();
  return { success: true };
}
