/**
 * Minimal TipTap JSON document shape — local so server actions avoid importing TipTap.
 * Structurally compatible with TipTap's JSONContent at the editor boundary.
 */
export type TiptapJSON = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: TiptapJSON[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  text?: string;
};

/** Canonical empty TipTap doc — shared by the editor and email template saves. */
export const EMPTY_TIPTAP_DOC: TiptapJSON = { type: "doc", content: [] };

/** Coerce unknown JSON (DB / form) into a TipTap document; cast stays at this boundary. */
export function toTiptapJSON(value: unknown): TiptapJSON {
  if (value == null) return EMPTY_TIPTAP_DOC;
  if (typeof value === "object" && !Array.isArray(value)) return value as TiptapJSON;
  return EMPTY_TIPTAP_DOC;
}
