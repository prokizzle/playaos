# Decision: Admin member-photo exports run as a pgmq job into a private bucket

## Context

WaffleCamp admins export a ZIP of their members' photos; the feature must survive the cutover
(PLA-1217). PlayaOS stores one public `profiles.profile_photo_path` per member and has no bulk export.
The obvious storage spot, the `photos` bucket, is public, 5 MiB-capped, and image-MIME-only, so an
archive cannot go there.

## Decision

Build the export as a producer → pgmq `photo_export` queue → Edge `process-queue` consumer (ADR-069/083,
not the cron-only ADR-089 path). The consumer streams photos + a CSV into a ZIP with `fflate` and writes
it to a new **private `photo-exports` bucket**; downloads use short-lived signed URLs. State lives in an
org-scoped `member_photo_export_jobs` row with an admin `SELECT` policy and `dbAdmin` writes.

See [ADR-098](../../docs/decisions/098-member-photo-export-jobs.md).

## Related

- [Feature: Membership Lifecycle](../intent/feature-membership-lifecycle.md)
- [ADR-069](../../docs/decisions/069-queue-worker-vault-and-loud-failure.md),
  [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)
