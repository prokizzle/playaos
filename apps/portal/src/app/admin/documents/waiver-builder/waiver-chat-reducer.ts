import type { WaiverContent, WaiverSection } from "@playa-os/portal-data/waivers/types";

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
      const newSection: WaiverSection = {
        id: crypto.randomUUID(),
        heading: args.heading as string,
        body: args.body as string,
        required: (args.required as boolean) ?? true,
      };
      const sections = [...draft.sections];
      const afterId = args.afterSectionId as string | undefined;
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
      const sectionId = args.sectionId as string;
      return {
        ...draft,
        sections: draft.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                heading: (args.heading as string) ?? s.heading,
                body: (args.body as string) ?? s.body,
                required: (args.required as boolean) ?? s.required,
              }
            : s,
        ),
      };
    }
    case "removeSection": {
      return { ...draft, sections: draft.sections.filter((s) => s.id !== args.sectionId) };
    }
    case "setTitle": {
      return { ...draft, title: args.title as string };
    }
    default:
      return draft;
  }
}
