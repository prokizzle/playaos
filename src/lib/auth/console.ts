import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";

/**
 * Lightweight auth for the management console.
 * Only requires a logged-in user — no org context needed.
 */
export async function requireConsoleAuth() {
  const { userId } = await auth();
  if (!userId) redirect("/login");
  return { clerkUserId: userId };
}
