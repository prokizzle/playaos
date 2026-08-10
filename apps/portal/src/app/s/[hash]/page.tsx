import { notFound, redirect } from "next/navigation";

import { adminShiftFocusPath, resolveShiftShareHash } from "@playa-os/portal-data/shifts/share";

/**
 * PLA-346: public short shift links — `/s/{hashid}` → admin shift board deep-link.
 * Hashids are reversible with PG_HASHIDS_SALT; invalid/unknown hashes 404.
 */
export default async function ShiftSharePage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!hash || hash.length < 4) notFound();

  const resolved = await resolveShiftShareHash(hash);
  if (!resolved) notFound();

  redirect(adminShiftFocusPath(resolved.shiftId));
}
