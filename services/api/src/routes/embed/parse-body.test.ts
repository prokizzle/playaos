import type { Context } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { parseEmbedJsonBody } from "./parse-body";

function makeCtx(json: () => Promise<unknown>) {
  const calls: Array<{ body: unknown; status?: number }> = [];
  const ctx = {
    req: { json },
    json: (body: unknown, status?: number) => {
      calls.push({ body, status });
      return { body, status } as unknown as Response;
    },
  } as unknown as Context;
  return { ctx, calls };
}

const schema = z.object({ name: z.string() });

describe("parseEmbedJsonBody", () => {
  it("returns ok+data for a valid body", async () => {
    const { ctx } = makeCtx(async () => ({ name: "Ada" }));
    const result = await parseEmbedJsonBody(ctx, schema, "Invalid request body");
    expect(result).toEqual({ ok: true, data: { name: "Ada" } });
  });

  it("returns invalid_json (400) when the body is not JSON", async () => {
    const { ctx, calls } = makeCtx(async () => {
      throw new SyntaxError("bad json");
    });
    const result = await parseEmbedJsonBody(ctx, schema, "Invalid request body");
    expect(result.ok).toBe(false);
    expect(calls[0]).toEqual({ body: { error: "Invalid JSON", code: "invalid_json" }, status: 400 });
  });

  it("returns validation (400) with the first zod issue message", async () => {
    const { ctx, calls } = makeCtx(async () => ({}));
    const result = await parseEmbedJsonBody(ctx, schema, "Invalid request body");
    expect(result.ok).toBe(false);
    const [{ body, status }] = calls;
    expect(status).toBe(400);
    const validationBody = body as { code: string; error: unknown };
    expect(validationBody.code).toBe("validation");
    // zod populates a message; the fallback is not used when a message exists.
    expect(typeof validationBody.error).toBe("string");
  });

  it("falls back to invalidBodyMessage when there is no issue message", async () => {
    const fakeSchema = {
      safeParse: () => ({ success: false as const, error: { issues: [] } }),
    } as unknown as z.ZodType<{ name: string }>;
    const { ctx, calls } = makeCtx(async () => ({}));
    const result = await parseEmbedJsonBody(ctx, fakeSchema, "Invalid request body");
    expect(result.ok).toBe(false);
    expect(calls[0]?.body).toEqual({ error: "Invalid request body", code: "validation" });
  });

  it("leaves error undefined when no fallback is provided and no issue message exists", async () => {
    const fakeSchema = {
      safeParse: () => ({ success: false as const, error: { issues: [] } }),
    } as unknown as z.ZodType<{ name: string }>;
    const { ctx, calls } = makeCtx(async () => ({}));
    await parseEmbedJsonBody(ctx, fakeSchema);
    expect(calls[0]?.body).toEqual({ error: undefined, code: "validation" });
  });
});
