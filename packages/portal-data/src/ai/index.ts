import { gateway, generateText } from "ai";

import { GATEWAY_PROVIDER_OPTIONS, servingProviderFromMetadata } from "./gateway";

export { GATEWAY_PROVIDER_OPTIONS, REASONING_HONORING_PROVIDERS, servingProviderFromMetadata } from "./gateway";

const model = gateway("anthropic/claude-sonnet-4.6");

export async function generateGatewayText(input: { system: string; prompt: string }): Promise<{
  text: string;
  servingProvider: string | null;
}> {
  const { text, providerMetadata } = await generateText({
    model,
    providerOptions: GATEWAY_PROVIDER_OPTIONS,
    system: input.system,
    prompt: input.prompt,
  });
  return { text, servingProvider: servingProviderFromMetadata(providerMetadata) };
}

// Every PlayaOS org is a Burning Man theme camp — this is the product domain, not
// per-org configuration (no `campType` column or setting exists to vary it).
const CAMP_TYPE = "Burning Man Theme Camp";

export async function generateKitchenBriefing(data: {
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
}): Promise<string> {
  const { text } = await generateGatewayText({
    system: `You are a helpful kitchen operations assistant for a ${CAMP_TYPE}.
Generate concise, actionable kitchen prep briefings that help the kitchen lead plan meals.
Be friendly but direct. Use bullet points. Include specific numbers.`,
    prompt: `Generate a kitchen prep briefing for ${data.date}.

Menu for today:
${data.menuItems.map((m) => `- ${m.meal_type}: ${m.name}${m.description ? ` (${m.description})` : ""}`).join("\n")}

Headcount & Dietary:
- Total people present: ${data.headcount.total_present}
- Vegans: ${data.headcount.vegans}
- Vegetarians: ${data.headcount.vegetarians}
- Gluten-free: ${data.headcount.gluten_free}
- Dairy-free: ${data.headcount.dairy_free}
- Nut allergies: ${data.headcount.nut_allergies}

Please provide:
1. A brief summary of what to prep
2. Dietary accommodation notes (who needs alternatives)
3. Estimated portions to prepare
4. Any heads-up or warnings about the day`,
  });

  return text;
}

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
  const { text } = await generateGatewayText({
    system: `You are a helpful procurement assistant for a ${CAMP_TYPE}.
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

export async function generateShiftRecommendations(data: {
  memberName: string;
  arrivalDate: string;
  departureDate: string;
  preferences: { cookOrClean: string | null };
  availableShifts: { date: string; type: string; time: string; spotsLeft: number }[];
}): Promise<string> {
  const { text } = await generateGatewayText({
    system: `You are a helpful shift coordinator for a ${CAMP_TYPE}.
Suggest shifts that match member availability and preferences.
Be encouraging and make it easy to participate.`,
    prompt: `Suggest shifts for ${data.memberName}.

They're at camp from ${data.arrivalDate} to ${data.departureDate}.
${data.preferences.cookOrClean ? `Preference: ${data.preferences.cookOrClean}` : "No stated preference."}

Available shifts during their stay:
${data.availableShifts.map((s) => `- ${s.date} ${s.time}: ${s.type} (${s.spotsLeft} spots left)`).join("\n")}

Please suggest 2-3 shifts that would be a good fit and explain why.`,
  });

  return text;
}
