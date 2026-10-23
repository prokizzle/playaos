/**
 * Returns true when `value` looks like a DOM ErrorEvent rather than a JS Error.
 * Dynamic import() failures reject with a DOM ErrorEvent (isTrusted:true, type:"error")
 * instead of a real Error, so JSON.stringify gives {"isTrusted":true} — not an app bug.
 */
export function isDomEventLike(value: unknown): boolean {
  if (!value || typeof value !== "object" || value instanceof Error) return false;
  const obj = value as Record<string, unknown>;
  return obj.isTrusted === true && obj.type === "error";
}
