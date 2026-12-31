import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GATEWAY_PROVIDER_OPTIONS } from "@playa-os/portal-data/ai";
import { AuthError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { describeDraft, documentToolDefinitions } from "@prokizzle/signable/ai";
import { convertToModelMessages, gateway, stepCountIs, streamText, type UIMessage } from "ai";
import { z } from "zod";

import { WAIVER_BUILDER_SYSTEM_PROMPT } from "@/lib/waivers/system-prompt";

const messageSchema = z
  .object({
    id: z.string().optional(),
    role: z.enum(["system", "user", "assistant"]),
    parts: z.array(z.object({ type: z.string() }).passthrough()).optional(),
  })
  .passthrough();

const draftContextSchema = z
  .object({
    title: z.string(),
    sections: z.array(
      z.object({
        id: z.string(),
        heading: z.string(),
        body: z.string(),
        required: z.boolean(),
      }),
    ),
  })
  .nullable()
  .optional();

const requestSchema = z.object({
  messages: z.array(messageSchema),
  draft: draftContextSchema,
});

export async function POST(request: Request) {
  try {
    await requireAdminContext();
  } catch (err) {
    if (err instanceof AuthError) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return new Response("Forbidden", { status: 403 });
    }
    logError(err, { action: "ai/waiver/auth" });
    return new Response("Internal server error", { status: 500 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }

  const parsedBody = requestSchema.safeParse(body);
  if (!parsedBody.success) {
    return new Response("Missing or invalid waiver chat request", { status: 400 });
  }

  const draftContext = `\n\n${describeDraft(parsedBody.data.draft)}`;
  const messages = await convertToModelMessages(parsedBody.data.messages as UIMessage[], {
    ignoreIncompleteToolCalls: true,
  });

  const result = streamText({
    model: gateway("anthropic/claude-sonnet-4.6"),
    providerOptions: GATEWAY_PROVIDER_OPTIONS,
    system: `${WAIVER_BUILDER_SYSTEM_PROMPT}${draftContext}`,
    messages,
    // Draft-editing tools from @prokizzle/signable (ADR-140); the client applies each call.
    tools: documentToolDefinitions(["campName", "eventYear"]),
    stopWhen: stepCountIs(5),
  });

  return result.toUIMessageStreamResponse();
}
