import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

import type { TemplateSummary, WaiverToolArgs } from "./waiver-chat-types";

/** Draft seeded by the "Start from scratch" action. */
export const BLANK_DRAFT: WaiverContent = {
  title: "New Waiver",
  sections: [{ id: "s1", heading: "Section 1", body: "Enter content here...", required: true }],
};

/** Name of the currently selected template, or null when none is selected. */
export function selectedTemplateName(templates: TemplateSummary[], selectedSlug: string | null): string | null {
  if (!selectedSlug) return null;
  return templates.find((t) => t.slug === selectedSlug)?.name ?? null;
}

/** Human label for the loaded draft, used in the assistant's intro message. */
export function draftLabel(templateName: string | null): string {
  return templateName ?? "a blank waiver";
}

/** True when the draft has a non-empty title and at least one section. */
export function canPublishDraft(draft: WaiverContent | null): boolean {
  return Boolean(draft?.title.trim() && draft.sections.length > 0);
}

/** Extracts the tool-call argument record, tolerating calls without an `args` field. */
export function toolCallArgs(toolCall: unknown): WaiverToolArgs {
  return toolCall && typeof toolCall === "object" && "args" in toolCall
    ? ((toolCall as { args: unknown }).args as WaiverToolArgs)
    : {};
}
