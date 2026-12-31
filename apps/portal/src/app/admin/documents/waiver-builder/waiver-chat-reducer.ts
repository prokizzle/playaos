import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { applyDraftEdit, SignableError, toDraftEdit } from "@prokizzle/signable";

import type { WaiverToolArgs } from "./waiver-chat-types";

/**
 * Applies a single AI tool call to the current waiver draft, through @prokizzle/signable's pure
 * reducer (ADR-140). Returns the draft unchanged when there is no draft or the tool name is
 * unknown; throws when the call names a missing section or its input is malformed.
 */
export function applyToolCallToDraft(
  draft: WaiverContent | null,
  toolName: string,
  args: WaiverToolArgs,
): WaiverContent | null {
  if (!draft) return draft;
  const edit = toDraftEdit(toolName, args);
  if (!edit) return draft;
  try {
    return applyDraftEdit(draft, edit);
  } catch (err) {
    // The admin sees this in the chat's alert; keep it short rather than showing a section uuid.
    if (err instanceof SignableError) throw new Error("Section not found");
    throw err;
  }
}
