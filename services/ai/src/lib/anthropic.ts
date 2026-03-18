import Anthropic from "@anthropic-ai/sdk";

import type { GenerateTextOptions } from "../types";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY environment variable is required for direct Anthropic fallback");
    }
    client = new Anthropic({ apiKey });
  }
  return client;
}

const DEFAULT_MODEL = "claude-sonnet-4-20250514";
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TEMPERATURE = 0.7;

/**
 * Generate text using the direct Anthropic API.
 * Fallback provider when Bedrock is unavailable.
 */
export async function generateText(prompt: string, options?: GenerateTextOptions): Promise<string> {
  const model = options?.model || DEFAULT_MODEL;
  const maxTokens = options?.maxTokens || DEFAULT_MAX_TOKENS;
  const temperature = options?.temperature || DEFAULT_TEMPERATURE;

  const params: Anthropic.MessageCreateParams = {
    model,
    max_tokens: maxTokens,
    temperature,
    messages: [{ role: "user", content: prompt }],
  };

  if (options?.system) {
    params.system = options.system;
  }

  const response = await getClient().messages.create(params);

  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("Anthropic returned no text content");
  }

  return textBlock.text;
}
