# Waffles admin member-photo ZIP export — port-or-drop (PLA-1217)

**Decision**: **port (keep)** — WaffleCamp uses it. Reverses the earlier drop call; not a
cutover blocker, tracked for implementation.
**Date**: 2026-09-29.
**Source**: waffles-admin `photo_export_jobs` table (`00258_member_photo_exports.sql`), the
`photo-export-drain` Edge function + pgmq queue (`00259`–`00263`), `src/lib/admin/member-photo-export.ts`,
the five routes under `src/app/api/admin/members/photos/**`, and the `/admin/members/photos` gallery UI.

## What it is

An admin requests a ZIP of the camp's member photos (filtered by role / status / attending / search),
drained asynchronously: a job row, a pgmq message, a worker that builds a stored ZIP (photos + a CSV
with names/emails), and a signed download. Five routes plus a gallery UI in Waffles.

## Why keep it

WaffleCamp admins use it for the roster/name-board workflow, so it must survive the cutover. The
existing PlayaOS surfaces (per-member photo over `/api/v1`, PLA-1263) do not replace a single bulk
artifact an admin can hand to a printer.

## Port shape (PlayaOS)

Smaller than the Waffles stack, reusing infrastructure that already exists here:

- **Job status**: one org-scoped `member_photo_export_jobs` row (requester, filters, status, counts,
  storage path, file name) with admin RLS, in a forward migration plus an RLS snapshot (ADR-003/082).
- **Work**: a `photo-export` job on the ADR-089 Node path (`services/api`) instead of a Waffles Edge
  function. It reads `profiles.profile_photo_path` for the org and writes the ZIP to a camp-scoped
  object key like `exports/{orgId}/{jobId}.zip` in the `photos` bucket (no hardcoded Waffles filename),
  with a claim so one run per job and the same partial/failed accounting.
- **Build**: stream the photos plus a CSV (name/email, spreadsheet-safe) into a ZIP; cap the archive
  size.
- **Request/download**: a `/api/v1` admin endpoint to create the job and one to return a presigned
  download, plus `@playaos/api-client` wrappers. The gallery UI is an optional follow-up.
- **Model difference to settle first**: Waffles splits the photo into a cropped avatar and an original
  upload; PlayaOS (PLA-1263) stores one public URL per profile. Export the single URL unless a camp
  needs the original restored.

## Related

- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) (G7 admin photo jobs)
- [Waffles Phase 1 closure](waffles-phase-1-closure.md) (listed admin photo ZIP as a deferral)
- [Feature: Membership Lifecycle](../../context/intent/feature-membership-lifecycle.md)
