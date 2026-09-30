# Waffles admin member-photo ZIP export — port-or-drop (PLA-1217)

**Decision**: **drop** for the cutover, revisit if admins miss it.
**Date**: 2026-09-29.
**Source**: waffles-admin `photo_export_jobs` table (`00258_member_photo_exports.sql`), the
`photo-export-drain` Edge function + pgmq queue (`00259`–`00263`), `src/lib/admin/member-photo-export.ts`,
the five routes under `src/app/api/admin/members/photos/**`, and the `/admin/members/photos` gallery UI.

## What it is

An admin requests a ZIP of the camp's member photos (filtered by role / status / attending / search),
drained asynchronously: a job row, a pgmq message, an Edge `photo-export-drain` worker that builds a
stored ZIP (photos + a CSV with names/emails), and a signed download. Three extra Waffles tables and
five routes plus a UI.

## Why drop

- **Not an operational blocker.** Nothing in the camp season depends on a bulk ZIP. PlayaOS exposes each
  member's photo through `/api/v1` (PLA-1263, presigned) and the admin member surfaces, so an admin can
  still get any individual photo; a camp that needs a physical name board can be served later.
- **Disproportionate port cost.** Porting means a new org-scoped table + RLS + Drizzle schema, a pgmq
  consumer on the ADR-083 path, a ZIP/CSV builder, a new UI, and (per the issue) a new `/api/v1`
  surface — for a convenience feature on a non-critical path, right before a cutover.
- **Waffles-specific shape.** The source splits `profile_photo_path` into a cropped avatar and an
  original upload and threads a bespoke ZIP builder. PlayaOS's photo model (PLA-1263) stores one public
  URL per profile; a faithful port would first reconcile that difference.

This matches the deliberate-drop calls of PLA-1198 (rideshare, unused campaign features) and the Phase 1
"defer with a reason" convention.

## Revisit

If admins ask for it after the switch, implement a smaller version: a camp-scoped Node job (ADR-089) that
streams a ZIP from the existing `profiles.profile_photo_path` values to a camp-scoped bucket path, with
no new table beyond a job-status row. Drop decisions here are reversible; this one is **Nick's to
confirm**.

## Related

- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) (G7 admin photo jobs)
- [Waffles Phase 1 closure](waffles-phase-1-closure.md) (listed admin photo ZIP as a deferral)
- [Feature: Members and Profiles](../../context/intent/feature-membership-lifecycle.md)
