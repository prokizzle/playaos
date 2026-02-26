"use server";

import { redirect } from "next/navigation";

import { resolvePostAuthRedirect } from "@/lib/auth/post-auth";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function updatePassword(formData: FormData) {
  const password = formData.get("password")?.toString() ?? "";
  const confirmPassword = formData.get("confirmPassword")?.toString() ?? "";

  if (!password || !confirmPassword) {
    return { error: "Both fields are required" };
  }

  if (password !== confirmPassword) {
    return { error: "Passwords do not match" };
  }

  if (password.length < 8) {
    return { error: "Password must be at least 8 characters" };
  }

  let redirectPath: string;

  try {
    const supabase = await createClient();

    // Verify user has an active session (via recovery link)
    const {
      data: { user: sessionUser },
    } = await supabase.auth.getUser();
    if (!sessionUser) {
      return { error: "Your password reset link has expired. Please request a new one." };
    }

    const { data, error } = await supabase.auth.updateUser({ password });

    if (error) {
      logError(error, { action: "updatePassword" });
      return { error: error.message };
    }

    if (!data.user) {
      return { error: "Password update failed. Please try again." };
    }

    redirectPath = await resolvePostAuthRedirect(supabase, data.user.id);
  } catch (err) {
    logError(err, { action: "updatePassword" });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }

  redirect(redirectPath);
}
