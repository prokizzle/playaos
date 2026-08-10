/**
 * Cursor pagination for admin member lists (PLA-347).
 * Stable order: created_at DESC, id DESC. Cursor is opaque base64 JSON.
 */
import { Buffer } from "node:buffer";

export interface MemberListCursor {
  createdAt: string;
  id: string;
}

export function encodeMemberCursor(c: MemberListCursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeMemberCursor(raw: string | null | undefined): MemberListCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as MemberListCursor;
    if (typeof parsed.createdAt !== "string" || typeof parsed.id !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}
