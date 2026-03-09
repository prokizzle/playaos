"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";

export async function dismissOnboarding(): Promise<Result<void>> {
  const { orgId } = await requireAdminContext();
  return withErrorHandling(
    async () => {
      await db.update(organizations).set({ onboardingDismissed: true }).where(eq(organizations.id, orgId));
      invalidate.adminDashboard();
    },
    { action: "dismissOnboarding" },
  );
}

export async function dismissOnboardingAction(_formData: FormData): Promise<void> {
  await dismissOnboarding();
}
