/** Extract className from column meta for responsive column hiding */
export function getMetaClassName(meta: unknown): string | undefined {
  if (!meta || typeof meta !== "object") return undefined;
  const className = (meta as { className?: unknown }).className;
  return typeof className === "string" ? className : undefined;
}
