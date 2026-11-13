import { headers } from "next/headers";

import { decodeEventSelection, EVENT_SELECTION_HEADER, type EventSelection } from "./event-selection";
import { globalBackend } from "./flag";

/**
 * The selection the proxy resolved for this request (see `event-selection.ts`). Only the PlayaOS
 * proxy writes this header, after stripping any client value; the legacy proxy forwards headers as
 * sent, and the legacy backend has no events, so there is no selection there (#2509 review round 3).
 */
export async function getEventSelection(): Promise<EventSelection> {
  if (globalBackend() !== "playaos") return { kind: "none" };
  return decodeEventSelection((await headers()).get(EVENT_SELECTION_HEADER));
}
