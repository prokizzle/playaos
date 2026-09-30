# ADR-098: Admin member-photo exports run as a pgmq job into a private bucket

**Status**: Accepted
**Date**: 2026-09-30
**Context**: PLA-1217 (Waffles parity). WaffleCamp admins export a ZIP of their members' photos for the roster/name-board workflow, so the feature has to survive the Waffles→PlayaOS cutover. Waffles built it with a `photo_export_jobs` table, a pgmq queue, a `photo-export-drain` Edge function, a bespoke stored-ZIP builder, five routes, and a gallery UI. PlayaOS stores one public `profiles.profile_photo_path` per member (PLA-1263); there is no bulk export.

The first draft of the decision (`docs/plans/waffles-photo-export-decision.md`) proposed dropping it, then proposed storing the ZIP in the existing `photos` bucket. That bucket is `public`, capped at 5 MiB, and image-MIME-only (`20260810060000_pla333_photos_bucket.sql:9-14`), so a member-photo archive cannot live there — it would be rejected on size/type and, if it fit, world-readable.

## Decision

1. **Private bucket.** Generated archives go in a new private `photo-exports` bucket and are served only through short-lived signed URLs, mirroring `signed-pdfs` / `signature-images` (`20260520005727_pla_488_document_signatures_anchor.sql:40-47`). No public URL ever points at an export.
2. **State machine row.** `member_photo_export_jobs` (org-scoped) records the request, filters, counts, object key, and status. Admins get a `SELECT` policy; the request API and the consumer write via `dbAdmin` (ADR-013), so there is no authenticated `INSERT`/`UPDATE` policy.
3. **Queue, not the Node path.** The export is admin-triggered, not scheduled, so it cannot use the ADR-089 Node path (pg_cron-only, ADR-089:19). It uses the producer→pgmq→Edge `process-queue` path (ADR-069/083), like `bm_sync` and `givebutter_refund`, because Edge Functions cannot import `@playa-os/portal-data` and the builder is therefore bespoke.
4. **fflate for the ZIP.** The consumer builds a streaming stored ZIP with `fflate` (`npm:fflate` in the Deno function) rather than a Waffles-style hand-rolled writer. Streaming keeps a large archive out of one in-memory buffer.

## Rationale

The async path is the only one that fits: an archive of hundreds of 5 MiB photos can exceed a single Vercel request, the Node scheduled path is cron-only, and the public photos bucket is unusable. Reusing the queue/consumer infrastructure keeps the failure/retry/DLQ semantics that already exist rather than inventing a third execution path. A private bucket plus signed URLs is the same posture the document-signing flow already uses for member PII.

## Consequences

- New private bucket `photo-exports`; a leaked key is not a public URL.
- `member_photo_export_jobs` is the source of truth for job state; the archive is disposable and can be re-generated.
- The Edge consumer needs the service role to read `profile_photo_path` and write the bucket object; the private bucket has no per-object RLS policy, matching `signed-pdfs`.
- The single-member photo route (`/api/admin/members/photos/[memberId]`) is **not** part of this: it maps to the existing `/api/v1` presigned photo (PLA-1263).
- The gallery UI is a follow-up; the API alone satisfies the parity need.

## Files

- `supabase/migrations/20260930000000_pla1217_member_photo_export_jobs.sql`
- `packages/db/src/schema/member-photo-export-jobs.ts`
- `packages/queue/src/{types,config}.ts`, `supabase/functions/process-queue/index.ts` (queue registration)
- `supabase/functions/process-queue/consumers/photo-export.ts` (consumer, follow-up)
- `packages/portal-data/src/members/photo-export.ts` (producer, follow-up)
- `services/api/src/routes/v1/members/photos.ts` (API, follow-up)
- `docs/plans/waffles-photo-export-decision.md`
