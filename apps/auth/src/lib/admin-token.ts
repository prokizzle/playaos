import { createHash, timingSafeEqual } from "node:crypto";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * True when the request carries `Authorization: Bearer ${AUTH_ADMIN_API_TOKEN}`.
 *
 * Both sides are hashed to SHA-256 first, so `timingSafeEqual` always compares
 * 32 bytes: no early return on length leaks the token's length, and a header
 * with the same string length but a different UTF-8 byte length (a multibyte
 * character) cannot make it throw RangeError, which would answer 500 instead of
 * 401. Shared by every `/api/admin/*` route.
 */
export function hasValidAdminToken(request: Request): boolean {
  const expected = process.env.AUTH_ADMIN_API_TOKEN;
  if (!expected) return false;
  const actual = request.headers.get("authorization");
  if (!actual) return false;
  return timingSafeEqual(sha256(actual), sha256(`Bearer ${expected}`));
}
