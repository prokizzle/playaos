import { redirect } from "next/navigation";

import { getPlatformUser } from "@/lib/auth/platform";

/**
 * Lightweight auth for the management console.
 * Only requires a logged-in user — no org context needed.
 */
export async function requireConsoleAuth() {
  const user = await getPlatformUser();
  if (!user) redirect("/login");
  return { supabaseUserId: user.id };
}
