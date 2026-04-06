import { gateway, stepCountIs, streamText, tool } from "ai";
import { z } from "zod";

import { requireAdminContext } from "@/lib/auth/clerk";
import { ForbiddenError } from "@/lib/errors/errors";
import { WAIVER_BUILDER_SYSTEM_PROMPT } from "@/lib/waivers/system-prompt";

export async function POST(request: Request) {
  try {
    await requireAdminContext();
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return new Response("Forbidden", { status: 403 });
    }
    return new Response("Unauthorized", { status: 401 });
  }

  let messages: unknown;
  try {
    const body = await request.json();
    messages = body.messages;
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }

  if (!Array.isArray(messages)) {
    return new Response("Missing or invalid 'messages' array", { status: 400 });
  }

  const result = streamText({
    model: gateway("anthropic/claude-sonnet-4.6"),
    system: WAIVER_BUILDER_SYSTEM_PROMPT,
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
