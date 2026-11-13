import "server-only";
import { headers } from "next/headers";
import { decodeEventSelection, EVENT_SELECTION_HEADER, type EventSelection } from "./event-selection";

/** The selection the middleware resolved for this request (see `event-selection.ts`). */
export async function getEventSelection(): Promise<EventSelection> {
  return decodeEventSelection((await headers()).get(EVENT_SELECTION_HEADER));
}
