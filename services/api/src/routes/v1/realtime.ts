import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { ApiKeyScope } from "@playa-os/db";
import { streamSSE } from "hono/streaming";

import { getApiKey, requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

/**
 * Public SDK channel names. Each maps internally to a different event
 * source — for now only `heartbeat` is implemented (it streams a server
 * timestamp every HEARTBEAT_INTERVAL_MS). The named domain channels
 * (`dues.updates`, `members.joined`, `applications.submitted`) are
 * declared so the SDK + clients can reference them now; their
 * Supabase Realtime → SSE bridges ship in follow-up PRs.
 */
export const PUBLIC_CHANNELS = ["heartbeat", "dues.updates", "members.joined", "applications.submitted"] as const;
export type PublicChannel = (typeof PUBLIC_CHANNELS)[number];

/**
 * Per-channel scope requirement. `null` means open to any authenticated
 * key (heartbeat is a connectivity sanity check). Non-null requires the
 * named scope on the API key — see `apiKeyAuth` / `requireApiScope`.
 *
 * Without this gate, any valid `pk_live_*` key could subscribe to any
 * channel — once the Supabase bridges land, that becomes a cross-scope
 * data leak (a key with only `members:read` could observe `dues.updates`
 * payloads). The map keeps authorization aligned with the read endpoints.
 */
const CHANNEL_SCOPES: Record<PublicChannel, ApiKeyScope | null> = {
  heartbeat: null,
  "dues.updates": "dues:read",
  "members.joined": "members:read",
  "applications.submitted": "applications:read",
};

const HEARTBEAT_INTERVAL_MS = 5_000;

export const realtimeRouter = new OpenAPIHono();

realtimeRouter.use("*", ...withApiKey());

const realtimeRoute = createRoute({
  method: "get",
  path: "/realtime/{channel}",
  tags: ["Realtime"],
  summary: "Subscribe to a server-sent event channel",
  description:
    "Streams JSON-encoded events as SSE `data:` records. Connection stays open until the client aborts or the server detects a write failure. " +
    "The browser `EventSource` API can't send custom headers — SDK consumers should use `fetch` + `ReadableStream` and handle the SSE wire format manually. See ADR-008.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({
      channel: z
        .enum(PUBLIC_CHANNELS)
        .openapi({ description: "The channel to subscribe to. `heartbeat` is a connectivity test channel." }),
    }),
  },
  responses: {
    200: {
      content: {
        "text/event-stream": {
          schema: z
            .string()
            .openapi({ description: "SSE wire format. Each event is `event: <name>\\ndata: <json>\\n\\n`." }),
        },
      },
      description: "Long-lived event stream.",
    },
    400: { description: "Unknown channel (param validation failed)" },
    401: { description: "Missing or invalid API key" },
    403: { description: "API key lacks the required scope for this channel" },
    429: { description: "Rate limit exceeded" },
  },
});

realtimeRouter.openapi(realtimeRoute, async (c) => {
  // Touch the API key context so withApiKey()'s rate-limiting + auth runs
  // before any 200 path. Connection-open counts as one request against the
  // per-org rate limit. Note: not used for heartbeat scope check below.
  getApiKey(c);

  const { channel } = c.req.valid("param");

  // Per-channel authorization: the heartbeat channel is open to any valid
  // key, but domain channels require the matching read scope.
  const requiredScope = CHANNEL_SCOPES[channel];
  if (requiredScope) {
    requireApiScope(c, requiredScope);
  }

  return streamSSE(c, async (stream) => {
    if (channel === "heartbeat") {
      // Demo channel — emits a server timestamp every interval. Used by
      // the SDK integration tests and as a sanity-check endpoint for
      // debugging connectivity.
      let id = 0;
      while (!stream.aborted) {
        await stream.writeSSE({
          event: "heartbeat",
          data: JSON.stringify({ ts: new Date().toISOString() }),
          id: String(++id),
        });
        await stream.sleep(HEARTBEAT_INTERVAL_MS);
      }
      return;
    }

    // Domain channels — placeholders until Supabase Realtime bridges ship.
    // The initial `info` event tells clients the channel is registered but
    // not yet wired (so they don't think their subscription is silently
    // broken). Subsequent keepalives are SSE *comment* lines (`: keepalive`),
    // not events — comments are part of the SSE wire format that intermediaries
    // honor for connection liveness but clients filter out, so they don't
    // overwrite the consumer's `data` state.
    await stream.writeSSE({
      event: "info",
      data: JSON.stringify({
        message: `Channel "${channel}" is registered but its event source is not yet wired. See ADR-008.`,
      }),
    });
    while (!stream.aborted) {
      await stream.sleep(HEARTBEAT_INTERVAL_MS);
      await stream.writeSSE({ event: "ping", data: "" }); // wake intermediaries; empty data so client filters it
    }
  });
});
