import type { WaiverContent, WaiverSection } from "@playa-os/portal-data/waivers/types";
import { z } from "zod";

import type { WaiverToolArgs } from "./waiver-chat-types";

/**
 * Pure reducer that applies a single AI tool call to the current waiver draft.
 * Returns the draft unchanged when there is no draft or the tool name is unknown.
 */
export function applyToolCallToDraft(
  draft: WaiverContent | null,
  toolName: string,
  args: WaiverToolArgs,
): WaiverContent | null {
  if (!draft) return draft;

  switch (toolName) {
    case "addSection": {
      const input = z
        .object({
          heading: z.string().trim().min(1),
          body: z.string().trim().min(1),
          required: z.boolean().default(true),
          afterSectionId: z.string().optional(),
        })
        .parse(args);
      const newSection: WaiverSection = {
        id: crypto.randomUUID(),
        heading: input.heading,
        body: input.body,
        required: input.required,
      };
      const sections = [...draft.sections];
      const afterId = input.afterSectionId;
      if (afterId) {
        const idx = sections.findIndex((s) => s.id === afterId);
        if (idx >= 0) {
          sections.splice(idx + 1, 0, newSection);
        } else {
          sections.push(newSection);
        }
      } else {
        sections.push(newSection);
      }
      return { ...draft, sections };
    }
    case "updateSection": {
      const input = z
        .object({
          sectionId: z.string().min(1),
          heading: z.string().trim().min(1).optional(),
          body: z.string().trim().min(1).optional(),
          required: z.boolean().optional(),
        })
        .parse(args);
      const sectionId = input.sectionId;
      if (!draft.sections.some((section) => section.id === sectionId)) throw new Error("Section not found");
      return {
        ...draft,
        sections: draft.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                heading: input.heading ?? s.heading,
                body: input.body ?? s.body,
                required: input.required ?? s.required,
              }
            : s,
        ),
      };
    }
    case "removeSection": {
      const { sectionId } = z.object({ sectionId: z.string().min(1) }).parse(args);
      if (!draft.sections.some((section) => section.id === sectionId)) throw new Error("Section not found");
      return { ...draft, sections: draft.sections.filter((s) => s.id !== sectionId) };
    }
    case "setTitle": {
      return { ...draft, title: z.string().trim().min(1).parse(args.title) };
    }
    default:
      return draft;
  }
}
