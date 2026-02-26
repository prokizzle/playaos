"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { setAuthSignInSettings, type AuthSignInSettings } from "@/lib/settings/auth-sign-in";
import { createClient } from "@/lib/supabase/server";

export async function updateAuthSignInSettings(
  settings: AuthSignInSettings,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { id } = await requireAuth();
      const supabase = await createClient();
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", id).single();
      if (!profile || profile.role !== "super_admin") {
        throw new Error("Only super admins can change sign-in options");
      }
      const setResult = await setAuthSignInSettings(settings);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsAuth();
    },
    { action: "updateAuthSignInSettings" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
