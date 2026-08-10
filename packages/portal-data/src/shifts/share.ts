/**
 * Public shift share links (PLA-346) — `/s/{hashid}` → admin shift deep link.
 */
import { decodePublicId, encodePublicId, shiftSharePath } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { shifts } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/** Resolve a hashid to a shift uuid + org, or null if unknown/invalid. */
export async function resolveShiftShareHash(hash: string): Promise<{ shiftId: string; orgId: string } | null> {
  const publicCode = await decodePublicId(hash);
  if (publicCode == null) return null;

  const row = await dbAdmin.query.shifts.findFirst({
    columns: { id: true, orgId: true },
    where: eq(shifts.publicCode, publicCode),
  });
  if (!row) return null;
  return { shiftId: row.id, orgId: row.orgId };
}

/** Build `/s/{hash}` for a shift by uuid (org-scoped). */
export async function getShiftSharePath(orgId: string, shiftId: string): Promise<string | null> {
  const row = await dbAdmin.query.shifts.findFirst({
    columns: { publicCode: true },
    where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
  });
  if (row?.publicCode == null) return null;
  const hash = await encodePublicId(row.publicCode);
  return shiftSharePath(hash);
}

/** Admin deep-link target after resolving a share hash. */
export function adminShiftFocusPath(shiftId: string): string {
  return `/admin/shifts?focus=${encodeURIComponent(shiftId)}`;
}
