"use server";

import { requireAdminContext } from "@playa-os/portal-auth/clerk";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { generateKitchenBriefing } from "@/lib/ai";

interface BriefingInput {
  date: string;
  menuItems: { meal_type: string; name: string; description: string | null }[];
  headcount: {
    total_present: number;
    vegans: number;
    vegetarians: number;
    gluten_free: number;
    dairy_free: number;
    nut_allergies: number;
  };
}

export async function generateBriefingAction(input: BriefingInput) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();
      return generateKitchenBriefing(input);
    },
    { action: "generateBriefingAction" },
  );
}
