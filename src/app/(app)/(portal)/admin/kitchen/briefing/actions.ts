"use server";

import { generateKitchenBriefing } from "@/lib/ai";
import { withErrorHandling } from "@/lib/errors/handler";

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
      return generateKitchenBriefing(input);
    },
    { action: "generateBriefingAction" },
  );
}
