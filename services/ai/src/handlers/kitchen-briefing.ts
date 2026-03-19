import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

import { generateText as anthropicGenerate } from "../lib/anthropic";
import { generateText as bedrockGenerate } from "../lib/bedrock";
import type { KitchenBriefingContext, KitchenBriefingInput, KitchenBriefingOutput } from "../types";
import { errorResponse, successResponse } from "../types";

const SYSTEM_PROMPT = `You are a helpful kitchen operations assistant for a camp community.
Generate concise, actionable kitchen prep briefings that help the kitchen lead plan meals.
Be friendly but direct. Use bullet points. Include specific numbers.`;

function buildPrompt(date: string, context: KitchenBriefingContext): string {
  const menuSection = context.menuItems
    .map((m) => `- ${m.mealType}: ${m.name}${m.description ? ` (${m.description})` : ""}`)
    .join("\n");

  return `Generate a kitchen prep briefing for ${date}.

Menu for today:
${menuSection}

Headcount & Dietary:
- Total people present: ${context.headcount.totalPresent}
- Vegans: ${context.headcount.vegans}
- Vegetarians: ${context.headcount.vegetarians}
- Gluten-free: ${context.headcount.glutenFree}
- Dairy-free: ${context.headcount.dairyFree}
- Nut allergies: ${context.headcount.nutAllergies}

Please provide:
1. A brief summary of what to prep
2. Dietary accommodation notes (who needs alternatives)
3. Estimated portions to prepare
4. Any heads-up or warnings about the day`;
}

async function generate(prompt: string, system: string): Promise<string> {
  try {
    return await bedrockGenerate(prompt, { system });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.warn("Bedrock call failed, falling back to direct Anthropic API:", err);
    return await anthropicGenerate(prompt, { system });
  }
}

/**
 * Lambda handler: Generate a kitchen briefing for a given date.
 *
 * Input: { orgId: string, date: string }
 *
 * In production this will query the database for menu items and headcount.
 * For now, the caller can pass context directly for testing.
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const input: KitchenBriefingInput & { context?: KitchenBriefingContext } = JSON.parse(event.body || "{}");

    if (!input.orgId || !input.date) {
      return errorResponse(400, "orgId and date are required");
    }

    // TODO: Query DB for menu items and headcount when packages/db is wired up
    // For now, require context to be passed in the request body
    if (!input.context) {
      return errorResponse(400, "context (menuItems, headcount) is required until DB integration is complete");
    }

    const prompt = buildPrompt(input.date, input.context);
    const briefing = await generate(prompt, SYSTEM_PROMPT);

    const result: KitchenBriefingOutput = {
      date: input.date,
      briefing,
    };

    return successResponse(result);
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.error("kitchen-briefing handler error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return errorResponse(500, message);
  }
};
