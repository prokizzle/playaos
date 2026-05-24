"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function changePassword(currentPassword: string, newPassword: string) {
  return withErrorHandling(
    async () => {
      await requireOrgContext();
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw new Error(userError.message);
      if (!user?.email) throw new Error("Current user email is required");

      if (!currentPassword) throw new Error("Current password is required");

      const { error: verificationError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verificationError) throw new Error("Current password is incorrect");

      const { error } = await supabase.auth.updateUser({ password: newPassword, data: { has_password: true } });
      if (error) throw new Error(error.message);

      return { success: true as const };
    },
    { action: "changePassword" },
  );
}

export async function setPassword(newPassword: string) {
  return withErrorHandling(
    async () => {
      await requireOrgContext();
      const supabase = await createServerSupabaseClient();

      const { error } = await supabase.auth.updateUser({ password: newPassword, data: { has_password: true } });
      if (error) throw new Error(error.message);

      return { success: true as const };
    },
    { action: "setPassword" },
  );
}

export async function changeEmail(newEmail: string) {
  return withErrorHandling(
    async () => {
      await requireOrgContext();
      const supabase = await createServerSupabaseClient();

      const { error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) throw new Error(error.message);

      invalidate.memberProfile();

      return { success: true as const };
    },
    { action: "changeEmail" },
  );
}
