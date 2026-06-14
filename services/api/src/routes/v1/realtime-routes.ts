import { createRoute, z } from "@hono/zod-openapi";

import { PUBLIC_CHANNELS } from "./realtime-channels";

export const realtimeRoute = createRoute({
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
