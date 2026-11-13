import { type EventSelection, formatEventRef } from "@/lib/playaos/event-selection";
import { rememberEventSelection } from "@/lib/playaos/remember-event-selection";
import { RememberEventSelection } from "./RememberEventSelection";

/** Render on a ready member page: remembers a link's event, and nothing for a remembered one. */
export function RememberLinkSelection({ selection }: { selection: EventSelection }) {
  if (selection.kind !== "event" || selection.source !== "link") return null;
  return <RememberEventSelection value={formatEventRef(selection)} actions={{ rememberEventSelection }} />;
}
