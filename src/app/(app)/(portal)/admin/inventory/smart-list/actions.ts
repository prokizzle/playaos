"use server";

import { generateShoppingList } from "@/lib/ai";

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

export async function generateShoppingListAction(input: ShoppingListInput): Promise<string> {
  return generateShoppingList(input);
}
