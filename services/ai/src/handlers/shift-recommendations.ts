import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

import { generateText as anthropicGenerate } from "../lib/anthropic";
import { generateText as bedrockGenerate } from "../lib/bedrock";
import type { ShiftCandidate, ShiftRecommendationsInput, ShiftRecommendationsOutput } from "../types";
import { errorResponse, successResponse } from "../types";

const SYSTEM_PROMPT = `You are a shift coordination assistant for a camp community.
Your job is to recommend the best members for a shift based on availability, preferences, fairness, and past participation.
Be fair — spread work evenly. Prefer members who have done fewer recent shifts.
Return your recommendations as a JSON array with this exact format:
[{"profileId": "...", "name": "...", "score": 0.0-1.0, "reason": "..."}]
Return ONLY the JSON array, no other text.`;

function buildPrompt(shiftId: string, date: string, shiftType: string, candidates: ShiftCandidate[]): string {
  const candidateLines = candidates
    .map((c) => {
      const lastShift = c.lastShiftDate ? `last shift: ${c.lastShiftDate}` : "no recent shifts";
      const pref = c.preference ? `prefers: ${c.preference}` : "no preference";
      return `- ${c.name} (${c.profileId}): at camp ${c.arrivalDate} to ${c.departureDate}, ${c.pastShiftCount} past shifts, ${lastShift}, ${pref}`;
    })
    .join("\n");

  return `Recommend the best members for this shift:

Shift: ${shiftType} on ${date} (ID: ${shiftId})

Available candidates:
${candidateLines}

Rank up to 5 candidates by suitability. Consider:
1. Fairness — members with fewer past shifts should be preferred
2. Preferences — match cook/clean preference if stated
3. Availability — they must be at camp on the shift date
4. Recency — avoid assigning people who just did a shift

Return a JSON array of recommendations.`;
}

interface RecommendationItem {
  profileId: string;
  name: string;
  score: number;
  reason: string;
}

function parseRecommendations(text: string): RecommendationItem[] {
  try {
    // Extract JSON array from the response (handle potential markdown wrapping)
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return [];
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(
        (item: unknown): item is RecommendationItem =>
          typeof item === "object" &&
          item !== null &&
          "profileId" in item &&
          "name" in item &&
          "score" in item &&
          "reason" in item,
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

async function generate(prompt: string, system: string): Promise<string> {
  try {
    return await bedrockGenerate(prompt, { system, temperature: 0.3 });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.warn("Bedrock call failed, falling back to direct Anthropic API:", err);
    return await anthropicGenerate(prompt, { system, temperature: 0.3 });
  }
}

/**
 * Lambda handler: Recommend optimal shift assignments.
 *
 * Input: { orgId: string, date: string, shiftId: string }
 *
 * In production this will query the database for member availability, past shift history, and preferences.
 * For now, the caller can pass candidates directly for testing.
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const input: ShiftRecommendationsInput & {
      context?: { shiftType: string; candidates: ShiftCandidate[] };
    } = JSON.parse(event.body || "{}");

    if (!input.orgId || !input.date || !input.shiftId) {
      return errorResponse(400, "orgId, date, and shiftId are required");
    }

    // TODO: Query DB for candidates, availability, and shift history when packages/db is wired up
    if (!input.context) {
      return errorResponse(400, "context (shiftType, candidates) is required until DB integration is complete");
    }

    const prompt = buildPrompt(input.shiftId, input.date, input.context.shiftType, input.context.candidates);
    const text = await generate(prompt, SYSTEM_PROMPT);
    const recommendations = parseRecommendations(text);

    if (recommendations.length === 0) {
      return errorResponse(500, "Failed to parse shift recommendations from AI response");
    }

    const result: ShiftRecommendationsOutput = {
      shiftId: input.shiftId,
      recommendations,
    };

    return successResponse(result);
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: Lambda logs go to CloudWatch
    console.error("shift-recommendations handler error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return errorResponse(500, message);
  }
};
