import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

import { generateText as anthropicGenerate } from "../lib/anthropic";
import { generateText as bedrockGenerate } from "../lib/bedrock";
import type { ShelterNamingInput, ShelterNamingOutput } from "../types";
import { errorResponse, successResponse } from "../types";

const SYSTEM_PROMPT = `You are a creative naming assistant for a camp community.
Generate fun, memorable shelter names that reflect the camp spirit.
Names should be easy to say, spell, and remember. Lean into playfulness and community vibes.
Return ONLY the names, one per line, with no numbering, bullets, or extra commentary.`;

function buildPrompt(shelterType: string, memberNames: string[]): string {
  const membersSection =
    memberNames.length > 0 ? `\nMembers who will be in this shelter: ${memberNames.join(", ")}` : "";

  return `Suggest 5 creative names for a ${shelterType} shelter at camp.${membersSection}

The names should:
- Be fun and memorable
- Work well as a group identifier
- Be easy to shout across a field
- Feel inclusive and community-oriented

Return exactly 5 names, one per line.`;
}

function parseNames(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^[\d\-.*)\s]+/, "").trim())
    .filter((line) => line.length > 0)
    .slice(0, 5);
}

async function generate(prompt: string, system: string): Promise<string> {
  try {
    return await bedrockGenerate(prompt, { system, temperature: 0.9 });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.warn("Bedrock call failed, falling back to direct Anthropic API:", err);
    return await anthropicGenerate(prompt, { system, temperature: 0.9 });
  }
}

/**
 * Lambda handler: Generate creative shelter name suggestions.
 *
 * Input: { orgId: string, shelterType: string, memberNames: string[] }
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const input: ShelterNamingInput = JSON.parse(event.body || "{}");

    if (!input.orgId || !input.shelterType) {
      return errorResponse(400, "orgId and shelterType are required");
    }

    const memberNames = input.memberNames || [];
    const prompt = buildPrompt(input.shelterType, memberNames);
    const text = await generate(prompt, SYSTEM_PROMPT);
    const suggestions = parseNames(text);

    if (suggestions.length === 0) {
      return errorResponse(500, "Failed to generate shelter name suggestions");
    }

    const result: ShelterNamingOutput = { suggestions };
    return successResponse(result);
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.error("shelter-naming handler error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return errorResponse(500, message);
  }
};
