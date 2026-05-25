import { redirect } from "next/navigation";

import type { User } from "@supabase/supabase-js";

import { createServerSupabaseClient } from "@/lib/supabase-server";

export interface PlatformUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export async function getPlatformUser(): Promise<PlatformUser | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    if (isMissingSessionError(error)) return null;
    // biome-ignore lint/suspicious/noConsole: root platform auth helper does not have a shared logger yet.
    console.error("[platform][auth]", error);
    throw error;
  }

  if (!user) return null;
  return toPlatformUser(user);
}

export async function requirePlatformUser(): Promise<PlatformUser> {
  const user = await getPlatformUser();
  if (!user) redirect("/login");
  return user;
}

function toPlatformUser(user: User): PlatformUser {
  const metadata = user.user_metadata;
  return {
    id: user.id,
    email: user.email ?? "",
    firstName: typeof metadata.first_name === "string" ? metadata.first_name : "",
    lastName: typeof metadata.last_name === "string" ? metadata.last_name : "",
  };
}

function isMissingSessionError(error: Error): boolean {
  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}
