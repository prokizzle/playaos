import type { Context } from "hono";
import type { z } from "zod";

/**
 * Discriminated result of {@link parseEmbedJsonBody}. On failure it carries the
 * ready-to-return Hono JSON response so callers stay a one-liner:
 *
 *   const parsed = await parseEmbedJsonBody(c, schema, "Invalid request body");
 *   if (!parsed.ok) return parsed.response;
 *   // parsed.data is the validated body
 */
export type ParseBodyResult<T> = { ok: true; data: T } | { ok: false; response: Response };

/**
 * Parse + Zod-validate a JSON request body for embed routes.
 *
 * This is the single chokepoint for the try/catch(`c.req.json()`) + `safeParse`
 * dance that was hand-rolled in every embed POST/PUT/PATCH handler. It reproduces
 * the exact error responses the embed clients (`@playaos/embed-sdk`) depend on,
 * so it is a byte-for-byte-safe extraction — do NOT change the codes/messages:
 *
 *   - unparseable JSON → 400 `{ error: "Invalid JSON", code: "invalid_json" }`
 *   - schema failure   → 400 `{ error: <first issue message> ?? invalidBodyMessage, code: "validation" }`
 *
 * `invalidBodyMessage` is intentionally optional with no default: pass the call
 * site's original fallback (`"Invalid request body"` or `"Invalid body"`), or omit
 * it for the sites that had no `??` fallback so `error` stays `undefined` there.
 */
export async function parseEmbedJsonBody<T>(
  c: Context,
  schema: z.ZodType<T>,
  invalidBodyMessage?: string,
): Promise<ParseBodyResult<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return { ok: false, response: c.json({ error: "Invalid JSON", code: "invalid_json" }, 400) };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json({ error: parsed.error.issues[0]?.message ?? invalidBodyMessage, code: "validation" }, 400),
    };
  }

  return { ok: true, data: parsed.data };
}
