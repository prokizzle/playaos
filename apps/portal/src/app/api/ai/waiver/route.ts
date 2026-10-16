import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GATEWAY_PROVIDER_OPTIONS } from "@playa-os/portal-data/ai";
import { AuthError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { convertToModelMessages, gateway, stepCountIs, streamText, tool, type UIMessage } from "ai";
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

  const draftContext = parsedBody.data.draft
    ? `\n\n## Current Draft Context\nTitle: ${parsedBody.data.draft.title}\nSections:\n${parsedBody.data.draft.sections
        .map(
          (section) =>
            `- sectionId: ${section.id}; heading: ${section.heading}; body: ${JSON.stringify(section.body)}; required: ${section.required ? "yes" : "no"}`,
        )
        .join("\n")}\nUse these exact sectionId values when updating or removing sections.`
    : "\n\n## Current Draft Context\nThe current draft is blank. Add new sections instead of updating or removing existing sections.";
  const messages = await convertToModelMessages(parsedBody.data.messages as UIMessage[], {
    ignoreIncompleteToolCalls: true,
  });

  const result = streamText({
    model: gateway("anthropic/claude-sonnet-4.6"),
    providerOptions: GATEWAY_PROVIDER_OPTIONS,
    system: `${WAIVER_BUILDER_SYSTEM_PROMPT}${draftContext}`,
    messages,
    tools: {
      addSection: tool({
        description: "Add a new section to the waiver draft",
        inputSchema: z.object({
          afterSectionId: z.string().optional().describe("Insert after this section ID. Omit to append at end."),
          heading: z.string().describe("Section heading"),
          body: z.string().describe("Section body text. Use {{campName}} and {{eventYear}} as placeholders."),
          required: z.boolean().default(true).describe("Whether this section requires acknowledgment"),
        }),
      }),
      updateSection: tool({
        description: "Update an existing section's content",
        inputSchema: z.object({
          sectionId: z.string().describe("The section ID to update"),
          heading: z.string().optional().describe("New heading (omit to keep current)"),
          body: z.string().optional().describe("New body text (omit to keep current)"),
          required: z.boolean().optional().describe("New required flag (omit to keep current)"),
        }),
      }),
      removeSection: tool({
        description: "Remove a section from the waiver draft",
        inputSchema: z.object({
          sectionId: z.string().describe("The section ID to remove"),
        }),
      }),
      setTitle: tool({
        description: "Set the waiver title",
        inputSchema: z.object({
          title: z.string().describe("The new waiver title"),
        }),
      }),
    },
    stopWhen: stepCountIs(5),
  });

  return result.toUIMessageStreamResponse();
}
