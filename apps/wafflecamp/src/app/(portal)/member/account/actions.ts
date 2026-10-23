"use server";

import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient } from "@/lib/supabase/server";

const MIN_PASSWORD_LENGTH = 8;

export async function changePassword(currentPassword: string, newPassword: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Account settings");
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }

      const user = await requireAuth();
      if (!user.email) throw new ValidationError("Account has no email address");

      const supabase = await createClient();

      // Verify current password
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (signInError) {
        throw new ValidationError("Current password is incorrect");
      }

      // Update to new password
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw new ValidationError(updateError.message);
    },
    { action: "changePassword" },
  );
}

export async function setPassword(newPassword: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Account settings");
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }

      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw new ValidationError(error.message);
    },
    { action: "setPassword" },
  );
}

export async function changeEmail(newEmail: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Account settings");
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) throw new ValidationError(error.message);

      invalidate.memberProfile();
    },
    { action: "changeEmail" },
  );
}
