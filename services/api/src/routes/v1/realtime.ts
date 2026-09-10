import { OpenAPIHono } from "@hono/zod-openapi";
import { streamSSE } from "hono/streaming";

import { getApiKey, requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { selectRequiredChannelScope } from "./realtime-channels";
import { realtimeRoute } from "./realtime-routes";
import { writeHeartbeatStream, writePlaceholderChannelStream } from "./realtime-streams";

export { PUBLIC_CHANNELS } from "./realtime-channels";

export const realtimeRouter = new OpenAPIHono();

// Org-level (ADR-086): channel/stream metadata, not per-member data — no member token.
realtimeRouter.use("*", ...withApiKey());

realtimeRouter.openapi(realtimeRoute, async (c) => {
  // Touch the API key context so withApiKey()'s rate-limiting + auth runs
  // before any 200 path. Connection-open counts as one request against the
  // per-org rate limit. Note: not used for heartbeat scope check below.
  getApiKey(c);

  const { channel } = c.req.valid("param");

  // Per-channel authorization: the heartbeat channel is open to any valid
  // key, but domain channels require the matching read scope.
  const requiredScope = selectRequiredChannelScope(channel);
  if (requiredScope) {
    requireApiScope(c, requiredScope);
  }

  return streamSSE(c, async (stream) => {
    if (channel === "heartbeat") {
      await writeHeartbeatStream(stream);
      return;
    }

    await writePlaceholderChannelStream(stream, channel);
  });
});
