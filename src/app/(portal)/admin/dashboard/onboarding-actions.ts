"use server";

import { eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

export async function dismissOnboarding(): Promise<void> {
  const { orgId } = await requireOrgContext();
  await db.update(organizations).set({ onboardingDismissed: true }).where(eq(organizations.id, orgId));
}
