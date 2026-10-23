# Applicant Detail — Admin Annotations

**Date:** 2026-06-03
**Status:** Design — blocked on upstream PlayaOS API (see Rollout)
**Surface:** `/admin/applications/[id]`

## Problem

The applicant detail page is read-only. It shows everything (name, email, status,
submitted date, why-join, camp custom fields from the SheetDB join, how-heard,
shelter) but lets Parker and Ellis *do* nothing. All they can act on lives on
the list table (approve/reject/waitlist). During triage they have no place to
**capture judgment** about an applicant.

This design adds an admin-only annotation surface: per-admin fit score,
fixed-vocabulary tags, and an append-only notes thread.

## Storage decision

The PlayaOS `Application` model is minimal — `id, userId, orgId, status, year,
createdAt, updatedAt` — with no annotation fields, and the only mutation is
`transition({ to, rejectionReason })`. `custom_fields` is settable on **create**
only; there is no update/patch method. CLAUDE.md bans new SheetDB columns, and
the repo is otherwise DB-less.

Three options were weighed:

1. **Vercel-native KV (Upstash)** — mutable, server-only, camp-scale; cost is one
   new integration and the data lives outside the application's domain home.
2. **Separate SheetDB tab** — zero new infra, but SheetDB is slated for
   retirement and mutation (tag toggle, score edit) is clunky.
3. **Upstream PlayaOS admin-annotations API — CHOSEN.** Annotations live with the
   application in PlayaOS, reusable by any future surface; cost is a blocking PLA
   issue + roundtrip.

Option 3 was chosen: the annotation is application domain data, so it belongs in
PlayaOS, not bolted onto a retiring mirror or a side store.

## Data model

Per application, org-scoped, admin-only, stored in PlayaOS:

```
ApplicationAnnotations {
  notes:  Note[]    // append-only
  tags:   string[]  // values from BRC's fixed vocabulary
  scores: Score[]   // one per admin (upsert)
}
Note  { id; authorId; authorName; body; createdAt }
Score { adminId; adminName; value: 1..5; updatedAt }
```

- **Notes** are an append-only authored thread (immutable entries, newest first)
  so a 2-admin team sees who said what when.
- **Score** is per-admin (each admin records their own; the UI shows both plus
  the average) so divergence is a visible signal.
- **Tags** come from a fixed BRC vocabulary (consistency + clean list filtering).

## Upstream PlayaOS API contract (new PLA issue)

Admin-scoped, `accessToken = idToken` (the PKCE-exchanged IdP JWT, same as
`transition`):

```
admin.applications.getAnnotations(id, { accessToken })       → ApplicationAnnotations
admin.applications.addNote(id, { body }, { accessToken })    → Note
admin.applications.setTags(id, { tags }, { accessToken })    → string[]   // replace-set
admin.applications.setScore(id, { value }, { accessToken })  → Score      // upsert for caller
```

**Identity derives server-side from the verified token** — `authorId`/`authorName`
and the score owner come from token claims, never from the client; authorship
cannot be spoofed.

**Tag vocabulary is owned by BRC**, not PlayaOS. PlayaOS stores plain strings;
BRC validates submitted tags against `lib/playaos/annotation-tags.ts` before the
call. PlayaOS stays generic; BRC owns its triage taxonomy.

Phase 2 (see below) adds:

```
admin.applications.listAnnotations({ accessToken })  → Map<appId, ApplicationAnnotations>
```

## BRC server-action layer

New `app/admin/applications/annotation-actions.ts` (`"use server"`), mirroring the
existing `transition` pattern. The detail page **reads** annotations in its server
component; **writes** go through three actions:

```
addNote(formData)   → body (required, trimmed, non-empty, ~2k char cap)
setTags(formData)   → tags[] from a checkbox group
setScore(formData)  → value ∈ 1..5 from a select/radio
```

Each action:

1. `getSession()` → `ctx.session.idToken`; throw `Unauthorized` if absent.
2. Validate server-side: note body non-empty + under cap; **tags ⊆ vocabulary**;
   score an integer 1–5.
3. Call the matching `playaos.admin.applications.*` with `{ accessToken }`.
4. On error: `Sentry.captureException(err, { tags: { kind: "playaos",
   op: "annotation-add-note" | "annotation-set-tags" | "annotation-set-score" } })`,
   then re-throw (standard RSC error UI).
5. `revalidatePath("/admin/applications/[id]")` (and `/admin/applications` once
   Phase 2 surfaces annotations on the list).

**Read helper** `lib/playaos/annotation.ts` wraps the client + session like
`getApplication`. The detail page fetches `getApplication(id)` and
`getAnnotations(id)` in parallel via `Promise.all`.

Identity is server-derived; validation is defense-in-depth on top of a UI that
already constrains inputs.

## Detail-page UI — "Admin Judgment" panel

A full-width band below the existing two-column grid, eyebrow **"Internal —
admins only"**. Three blocks, each a `<form action={…}>` (server-rendered,
progressive enhancement, no client data hooks):

- **Fit score** — 1–5 control pre-selected to the current admin's score, posting
  `setScore`. Beside it: other admin's score + average
  (e.g. "Parker 4 · Ellis 2 · avg 3.0").
- **Tags** — checkbox chips from `annotation-tags.ts`, checked = applied; one
  "Save tags" submit posts the whole set to `setTags` (replace-semantics). Chips
  reuse the `StatusBadge` visual language.
- **Notes** — newest-first thread, each entry `authorName · relative date` (muted)
  + body (`whitespace-pre-wrap`). Below: required `<textarea>` + "Add note"
  submit posting `addNote`. A thin client wrapper uses React 19
  `useActionState`/`useFormStatus` **only** for pending/disabled state and to
  clear the box — no client-side data fetching.

Empty states: "No notes yet"; no tags = all chips unchecked; no score = nothing
selected. Reuses existing `Section`/`Field`/`Card` primitives. The panel is purely
additive — the current read-only layout is unchanged.

## Error handling

- Write actions Sentry-tag `kind:"playaos"` with the specific `op`, then re-throw
  → RSC error boundary.
- A failed `getAnnotations` on read must **not** blank the page — wrap it so
  applicant data still renders with an inline "annotations unavailable" notice.
  Annotations are auxiliary, not core.
- Tag/score validation failures throw (shouldn't occur via the constrained UI).

## Testing (per CLAUDE.md — no test framework configured)

- `npx tsc --noEmit` clean, `pnpm lint` clean, `pnpm build` (catches server-action
  module-validation).
- Playwright MCP snapshot behind auth: add a note (appears authored), toggle tags
  (persist on reload), set score (shows avg vs other admin).
- Confirm the camp `pk_live_*` key never reaches the bundle (annotations are
  server-only).

## Rollout / dependency sequencing

1. **PLA issue** ships the 4 endpoints + api-client methods. **Hard blocker** —
   until this lands BRC work is blocked upstream (same pattern as BRC-19/20).
2. BRC: `lib/playaos/annotation-tags.ts` vocabulary + `lib/playaos/annotation.ts`
   read helper.
3. BRC: `app/admin/applications/annotation-actions.ts` (3 actions).
4. BRC: detail-page "Admin Judgment" panel.
5. Verify (tsc / lint / build / Playwright).
6. **Phase 2 (optional, YAGNI for v1):** `listAnnotations` batch endpoint + tag/
   avg-score columns + filter on `/admin/applications`. Build only if admins
   confirm they triage from the list.

## Out of scope (YAGNI)

- List-view columns/filter (Phase 2, needs batch endpoint).
- Note editing/deletion (append-only by design).
- Custom/free-form tags (fixed vocabulary by design).
- Org-configurable tag vocabulary (BRC-owned constant for v1).
