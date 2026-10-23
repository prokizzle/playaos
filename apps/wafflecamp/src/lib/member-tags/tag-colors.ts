export const TAG_COLORS = ["neutral", "primary", "secondary", "accent", "info", "success", "warning", "error"] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export function normalizeTagColor(value: unknown): TagColor {
  const color = typeof value === "string" ? value : "";
  return (TAG_COLORS as readonly string[]).includes(color) ? (color as TagColor) : "neutral";
}
