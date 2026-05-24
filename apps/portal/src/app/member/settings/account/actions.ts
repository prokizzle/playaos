"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function changePassword(currentPassword: string, newPassword: string) {
  return withErrorHandling(
    async () => {
      const { clerkUserId } = await requireOrgContext();
      const clerk = await clerkClient();

      // Verify the current password server-side before allowing the change
      const verification = await clerk.users.verifyPassword({
        userId: clerkUserId,
        password: currentPassword,
      });

      if (!verification.verified) {
        throw new AuthError("Current password is incorrect");
      }

      await clerk.users.updateUser(clerkUserId, { password: newPassword });

      return { success: true as const };
    },
    { action: "changePassword" },
  );
}

export async function setPassword(newPassword: string) {
  return withErrorHandling(
    async () => {
      const { clerkUserId } = await requireOrgContext();
      const clerk = await clerkClient();

      await clerk.users.updateUser(clerkUserId, { password: newPassword });

      return { success: true as const };
    },
    { action: "setPassword" },
  );
}

export async function changeEmail(newEmail: string) {
  return withErrorHandling(
    async () => {
      const { clerkUserId } = await requireOrgContext();
      const clerk = await clerkClient();

      // Create the email address in Clerk (triggers verification email).
      // The DB profile email is NOT updated here — it will be synced
      // by the Clerk webhook when the user confirms the new address.
      await clerk.emailAddresses.createEmailAddress({
        userId: clerkUserId,
        emailAddress: newEmail,
        verified: false,
      });

      invalidate.memberProfile();

      return { success: true as const };
    },
    { action: "changeEmail" },
  );
}
