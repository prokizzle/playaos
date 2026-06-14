import type { z } from "@hono/zod-openapi";

export function rateLimit429(schema: z.ZodType) {
  return {
    content: { "application/json": { schema } },
    description:
      "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
  } as const;
}
