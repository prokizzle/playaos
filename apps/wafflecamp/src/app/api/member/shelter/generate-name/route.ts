import { NextResponse } from "next/server";

import { gateway, generateText } from "ai";
import { z } from "zod";

import { apiError } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/server";

const model = gateway("anthropic/claude-haiku-4.5");

const schema = z.object({
  shelterType: z.string(),
  firstName: z.string(),
});

export async function POST(request: Request) {
  const auth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, true) : null;
  if (auth instanceof Response) return auth;
  const user = auth?.member ?? (await (await createClient()).auth.getUser()).data.user;

  if (!user) {
    return apiError("Unauthorized", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("Invalid JSON", 400);
  }

  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    return apiError("Invalid request body", 400);
  }

  const { shelterType, firstName } = parsed.data;

  try {
    const { text } = await generateText({
      model,
      prompt: `Generate exactly one fun, short Burning Man-themed nickname for a ${shelterType} shelter belonging to ${firstName}. Just the name, nothing else. Keep it playful, 2-4 words. Examples: "Dust Haven", "The Rolling Palace", "Shimmer Dome", "Playa Chariot".`,
      maxOutputTokens: 100,
    });

    const name = text.trim().replace(/^["']|["']$/g, "");
    if (!name) {
      throw new Error("Model returned empty name");
    }

    return NextResponse.json({ name });
  } catch (err) {
    logError(err, {
      action: "shelter.generateName",
      userId: user.id,
      extra: { shelterType, firstName },
    });
    return apiError("Failed to generate name", 500);
  }
}
