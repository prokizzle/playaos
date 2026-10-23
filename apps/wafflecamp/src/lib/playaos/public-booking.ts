import { createClient } from "@playaos/api-client";

import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";
import { resolveBackend } from "./flag";

/** The opaque booking token is the credential; never expose the org client to callers. */
export function publicBooking() {
  if (resolveBackend("applications") !== "playaos") throw new Error("This booking link is unavailable");
  return createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).publicBooking;
}
