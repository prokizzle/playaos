import { createClient } from "@playaos/api-client";

import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";
import { resolveBackend } from "./flag";
/** The calendar subscription token is the credential; this capability never exposes the org client. */
export async function getPlayaosCalendarFeed(interviewerId: string, token: string) {
  if (resolveBackend("scheduling") !== "playaos") throw new Error("Calendar feed backend is unavailable");
  return createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).scheduling.feed(
    interviewerId,
    token,
  );
}
