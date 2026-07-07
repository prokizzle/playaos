"use server";

import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { eq } from "drizzle-orm";

export async function dismissOnboarding(): Promise<Result<void>> {
  const { orgId } = await requireAdminContext();
  return withErrorHandling(
    async () => {
      await dbAdmin.update(organizations).set({ onboardingDismissed: true }).where(eq(organizations.id, orgId));
      invalidate.adminDashboard();
    },
    { action: "dismissOnboarding" },
  );
}

export async function dismissOnboardingAction(_formData: FormData): Promise<void> {
  await dismissOnboarding();
}
