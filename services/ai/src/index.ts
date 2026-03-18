// @playa-os/ai — AI service (Bedrock/Anthropic)
// Lambda functions for LLM calls via Amazon Bedrock (primary) and direct Anthropic API (fallback).

export { handler as kitchenBriefingHandler } from "./handlers/kitchen-briefing";
export { handler as shelterNamingHandler } from "./handlers/shelter-naming";
export { handler as shiftRecommendationsHandler } from "./handlers/shift-recommendations";
export { handler as shoppingListHandler } from "./handlers/shopping-list";
export { generateText as anthropicGenerateText } from "./lib/anthropic";
export { generateText as bedrockGenerateText } from "./lib/bedrock";
export type {
  GenerateTextOptions,
  KitchenBriefingContext,
  KitchenBriefingInput,
  KitchenBriefingOutput,
  ShelterNamingInput,
  ShelterNamingOutput,
  ShiftCandidate,
  ShiftRecommendationsInput,
  ShiftRecommendationsOutput,
  ShoppingListInput,
  ShoppingListItem,
  ShoppingListOutput,
} from "./types";
