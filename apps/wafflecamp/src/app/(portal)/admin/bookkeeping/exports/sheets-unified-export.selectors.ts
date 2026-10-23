export function strCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  return String(v);
}

export function joinList(v: string[] | string | null | undefined): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (v.length === 0) return "";
  return v.join("; ");
}
