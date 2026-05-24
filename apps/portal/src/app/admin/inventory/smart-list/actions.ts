"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { generateShoppingList } from "@playa-os/portal-data/ai";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

interface ShoppingListInput {
  itemsToBuy: {
    name: string;
    category: string;
    quantity_needed: number;
    quantity_on_hand: number;
    unit_cost: number | null;
    purchase_url: string | null;
  }[];
  budgetRemaining: number;
}

export async function generateShoppingListAction(input: ShoppingListInput): Promise<Result<string>> {
  return withErrorHandling(
    async () => {
      // V2: gate the action itself, not just the calling page. Server actions
      // can be invoked directly via Next's RPC convention, and this one fires
      // the Anthropic gateway — never let a non-admin caller burn credits.
      await requireAdminContext();
      return generateShoppingList(input);
    },
    { action: "generateShoppingList" },
  );
}
