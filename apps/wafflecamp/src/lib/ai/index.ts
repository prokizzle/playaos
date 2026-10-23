import { gateway, generateText } from "ai";

// Use Vercel AI Gateway for centralized API management
// Falls back to direct Anthropic if gateway not configured
const model = gateway("anthropic/claude-sonnet-4-20250514");

/**
 * Generate a kitchen prep briefing based on menu and dietary data
 */
export async function generateKitchenBriefing(data: {
  date: string;
  menuItems: { meal_type: string; name: string; description: string | null }[];
  headcount: {
    // The number to cook for, not the number confirmed. Named for what it is so the
    // prompt cannot quietly present a projection as a confirmed count.
    projected_present: number;
    vegans: number;
    vegetarians: number;
    gluten_free: number;
    dairy_free: number;
    nut_allergies: number;
    // Optional so older callers keep compiling; the prompt omits any line that is absent
    // rather than asserting a reassuring zero the caller never actually measured.
    shellfish_allergies?: number;
    egg_allergies?: number;
    wheat_allergies?: number;
    other_restrictions?: number;
  };
}): Promise<string> {
  const allergyLine = (label: string, count: number | undefined): string | null =>
    count === undefined ? null : `- ${label}: ${count}`;

  const dietaryLines = [
    `- People to cook for (projected — includes attendees who have not given travel dates): ${data.headcount.projected_present}`,
    `- Vegans: ${data.headcount.vegans}`,
    `- Vegetarians: ${data.headcount.vegetarians}`,
    `- Gluten-free: ${data.headcount.gluten_free}`,
    `- Dairy-free: ${data.headcount.dairy_free}`,
    `- Nut allergies: ${data.headcount.nut_allergies}`,
    allergyLine("Shellfish allergies", data.headcount.shellfish_allergies),
    allergyLine("Egg allergies", data.headcount.egg_allergies),
    allergyLine("Wheat allergies", data.headcount.wheat_allergies),
    allergyLine("Other restrictions (free-text, check the roster)", data.headcount.other_restrictions),
  ]
    .filter(Boolean)
    .join("\n");
  const { text } = await generateText({
    model,
    system: `You are a helpful kitchen operations assistant for a Burning Man theme camp called "Waffles & House".
Generate concise, actionable kitchen prep briefings that help the kitchen lead plan meals.
Be friendly but direct. Use bullet points. Include specific numbers.`,
    prompt: `Generate a kitchen prep briefing for ${data.date}.

Menu for today:
${data.menuItems.map((m) => `- ${m.meal_type}: ${m.name}${m.description ? ` (${m.description})` : ""}`).join("\n")}

Headcount & Dietary:
${dietaryLines}

Please provide:
1. A brief summary of what to prep
2. Dietary accommodation notes (who needs alternatives)
3. Estimated portions to prepare
4. Any heads-up or warnings about the day`,
  });

  return text;
}

/**
 * Generate a smart shopping list from inventory needs
 */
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
    system: `You are a helpful procurement assistant for a Burning Man theme camp.
Generate organized shopping lists that group items strategically for efficient purchasing.
Be practical and budget-conscious. Prioritize essentials.`,
    prompt: `Generate a smart shopping list from these inventory needs.

Items needed:
${data.itemsToBuy.map((i) => `- ${i.name} (${i.category}): need ${i.quantity_needed - i.quantity_on_hand} more${i.unit_cost ? ` @ $${i.unit_cost} each` : ""}`).join("\n")}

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

/**
 * Generate shift recommendations for a member
 */
export async function generateShiftRecommendations(data: {
  memberName: string;
  arrivalDate: string;
  departureDate: string;
  preferences: { cookOrClean: string | null };
  availableShifts: { date: string; type: string; time: string; spotsLeft: number }[];
}): Promise<string> {
  const { text } = await generateText({
    model,
    system: `You are a helpful shift coordinator for a Burning Man theme camp.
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
