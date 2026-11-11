import { createHash } from "node:crypto";

/** The canonical-event backfill's UUIDv5 namespace. Changing it re-keys every camp year's main event. */
const CANONICAL_EVENT_NAMESPACE = "44a3b56e-3a1b-5f09-8876-2f44b4e9cadd";

/** UUIDv5 of `value` in the canonical-event namespace, so a rerun mints the same id. */
export function deterministicUuid(value: string): string {
  const namespaceBytes = Buffer.from(CANONICAL_EVENT_NAMESPACE.replaceAll("-", ""), "hex");
  const digest = createHash("sha1").update(namespaceBytes).update(value).digest();
  digest[6] = ((digest[6] ?? 0) & 0x0f) | 0x50;
  digest[8] = ((digest[8] ?? 0) & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The main event id of an org's camp year: the backfill and the lifecycle mint the same one. */
export function campYearEventId(orgId: string, year: number): string {
  return deterministicUuid(`camp_years:${orgId}:${year}`);
}

/** The slug a minted camp-year event takes. */
export function campYearEventSlug(year: number): string {
  return `camp-year-${year}`;
}

/** Fingerprint of a legacy row's `to_jsonb(row)::text`, as event_migration_mappings stores it. */
export function sourceFingerprint(sourceJson: string): string {
  return createHash("sha256").update(sourceJson).digest("hex");
}
