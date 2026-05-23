import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { gateway, generateText } from "ai";

const model = gateway("anthropic/claude-sonnet-4.6");

export async function generateShoppingList(data: {
  itemsToBuy: {
    name: string;
    category: string;
    quantity_needed: number;
    quantity_on_hand: number;
    unit_cost: number | null;
    purchase_url: string | null;
  }[];
  budgetRemaining: number;
}): Promise<string> {
  const { text } = await generateText({
    model,
    system: `You are a helpful procurement assistant for a ${getCampBranding().campType}.
Generate organized shopping lists that group items strategically for efficient purchasing.
Be practical and budget-conscious. Prioritize essentials.`,
    prompt: `Generate a smart shopping list from these inventory needs.

Items needed:
${data.itemsToBuy.map((i) => `- ${i.name} (${i.category}): need ${i.quantity_needed - i.quantity_on_hand} more${i.unit_cost != null ? ` @ $${i.unit_cost.toFixed(2)} each` : ""}`).join("\n")}

Budget remaining: $${data.budgetRemaining.toFixed(2)}

Please provide:
1. Items grouped by store/vendor type (hardware store, grocery, online)
2. Priority ranking (essential vs nice-to-have)
3. Estimated total cost
4. Budget warnings if over budget
5. Any bulk buying recommendations`,
  });

  return text;
}
