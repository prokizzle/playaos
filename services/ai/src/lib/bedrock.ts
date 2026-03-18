import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";

import type { GenerateTextOptions } from "../types";

const client = new BedrockRuntimeClient({ region: process.env.AWS_REGION || "us-east-1" });

const DEFAULT_MODEL = "anthropic.claude-sonnet-4-20250514";
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TEMPERATURE = 0.7;

/**
 * Generate text using Amazon Bedrock (Anthropic Claude models).
 * Primary provider for the AI service.
 */
export async function generateText(prompt: string, options?: GenerateTextOptions): Promise<string> {
  const model = options?.model || DEFAULT_MODEL;
  const maxTokens = options?.maxTokens || DEFAULT_MAX_TOKENS;
  const temperature = options?.temperature || DEFAULT_TEMPERATURE;

  const messages: { role: string; content: string }[] = [{ role: "user", content: prompt }];

  const body: Record<string, unknown> = {
    anthropic_version: "bedrock-2023-05-31",
    max_tokens: maxTokens,
    temperature,
    messages,
  };

  if (options?.system) {
    body.system = options.system;
  }

  const response = await client.send(
    new InvokeModelCommand({
      modelId: model,
      contentType: "application/json",
      accept: "application/json",
      body: JSON.stringify(body),
    }),
  );

  const result = JSON.parse(new TextDecoder().decode(response.body));

  if (!result.content || result.content.length === 0) {
    throw new Error("Bedrock returned empty content");
  }

  return result.content[0].text;
}
