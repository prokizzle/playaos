import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

import { generateText as anthropicGenerate } from "../lib/anthropic";
import { generateText as bedrockGenerate } from "../lib/bedrock";
import type { ShoppingListInput, ShoppingListItem, ShoppingListOutput } from "../types";
import { errorResponse, successResponse } from "../types";

const SYSTEM_PROMPT = `You are a helpful procurement assistant for a camp community.
Generate organized shopping lists that group items strategically for efficient purchasing.
Be practical and budget-conscious. Prioritize essentials.`;

function buildPrompt(
  startDate: string,
  endDate: string,
  items: ShoppingListItem[],
  memberCount: number,
  budgetRemaining: number,
): string {
  const itemLines = items
    .map((i) => {
      const deficit = i.quantityNeeded - i.quantityOnHand;
      const cost = i.unitCost ? ` @ $${i.unitCost.toFixed(2)} each` : "";
      return `- ${i.name} (${i.category}): need ${deficit} more${cost}`;
    })
    .join("\n");

  return `Generate a smart shopping list for the period ${startDate} to ${endDate}.

Expected member count: ${memberCount}

Items needed:
${itemLines}

Budget remaining: $${budgetRemaining.toFixed(2)}

Please provide:
1. Items grouped by store/vendor type (hardware store, grocery, online)
2. Priority ranking (essential vs nice-to-have)
3. Estimated total cost
4. Budget warnings if over budget
5. Any bulk buying recommendations
6. Quantities scaled for ${memberCount} people`;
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
 * Lambda handler: Generate a shopping list from menu items in a date range.
 *
 * Input: { orgId: string, startDate: string, endDate: string }
 *
 * In production this will query the database for menu items, ingredients, and member count.
 * For now, the caller can pass context directly for testing.
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const input: ShoppingListInput & {
      context?: { items: ShoppingListItem[]; memberCount: number; budgetRemaining: number };
    } = JSON.parse(event.body || "{}");

    if (!input.orgId || !input.startDate || !input.endDate) {
      return errorResponse(400, "orgId, startDate, and endDate are required");
    }

    // TODO: Query DB for menu items, ingredients, and member count when packages/db is wired up
    if (!input.context) {
      return errorResponse(
        400,
        "context (items, memberCount, budgetRemaining) is required until DB integration is complete",
      );
    }

    const prompt = buildPrompt(
      input.startDate,
      input.endDate,
      input.context.items,
      input.context.memberCount,
      input.context.budgetRemaining,
    );
    const shoppingList = await generate(prompt, SYSTEM_PROMPT);

    const result: ShoppingListOutput = {
      startDate: input.startDate,
      endDate: input.endDate,
      shoppingList,
    };

    return successResponse(result);
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.error("shopping-list handler error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return errorResponse(500, message);
  }
};
