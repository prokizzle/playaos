# Waivers Embed API — Design

**Date:** 2026-06-04
**Status:** Approved (pending implementation)
**Related:** PLA-488 (waiver sign flow, Done), PLA-588 (embed surface, Done then deleted), PLA-699 (publish api-client — unblocked by this), BRC-20 (`/member/waivers` — unblocked by this)

## Problem

A waiver **embed API** was built in PLA-588 (PR #570) at root `src/app/api/embed/v1/waivers/`:

- `GET /api/embed/v1/waivers/[orgId]/active`
- `POST /api/embed/v1/waivers/sign`

PR #574 ("root becomes marketing-only", PLA-590) deleted **all** root API routes, including these two waiver handlers. The sibling `embed/applications` route was migrated to `services/api/src/routes/embed/applications.ts`; **the waiver routes were not migrated**.

Consequence: `@playaos/api-client` still ships `client.waivers.{active, sign}` (calling `/api/embed/v1/waivers/...`) and `@playaos/react` ships `useActiveWaiver`/`useSignWaiver`, but **the server endpoints no longer exist** — those methods hit 404. PLA-699 (publish api-client with waivers) and BRC-20 (`/member/waivers`) are blocked on this gap.

## Goal

Re-home the deleted waiver embed endpoints into `services/api`, mirroring `embed/applications.ts`, and add two new read endpoints (signature status + signed-PDF retrieval). Restore the API surface the published SDK already expects, and extend it for member-facing "outstanding + signed" views.

## Non-goals

- Publishing `@playaos/api-client` to npm — that is PLA-699, a separate release task this work unblocks.
- Admin-side waiver preview / signature downloads — that is PLA-280.
- The AI waiver builder (`apps/portal/.../ai/waiver`) — unchanged.
- The member-session signing route (`apps/portal/.../member/documents/sign`) — unchanged; the embed surface is for camp-key (external / anonymous) consumers.

## Architecture

New Hono router `services/api/src/routes/embed/waivers.ts`, mounted in `services/api/src/index.ts`:

```ts
app.route("/api/embed/v1/waivers", embedWaivers);
```

Follows the existing `embedApplications` conventions:
- CORS / OPTIONS handled by the **global** `cors` middleware in `index.ts` — no per-route OPTIONS handler or `embedApiHeaders()` (the Next.js originals had these; the Hono port drops them).
- Errors as `c.json({ error, code }, status)`.
- DB via `@playa-os/db` (`db`, `documents`, `documentSignatures`, `applications`).

### Auth model

- **Camp key** (`X-Camp-Key` header) → `resolveCampKey(key) → orgId | null`. Proves *org scope*, anonymous.
- **Optional member Bearer** (`Authorization: Bearer …`) → `profileId`. Used by `sign` (anchor) and accepted by `status`/`pdf` as an ownership proof.

Camp key alone does **not** prove member identity. Therefore the two new read endpoints (`status`, `pdf`) additionally require the caller to prove ownership of the signature via the **anchor** they hold:
- the `applicationId` they received when signing (anonymous path), **or**
- a Bearer member token whose `userId` matches the signature row.

An anchor mismatch returns **404** (not 403) so the endpoint never confirms the existence of a signature the caller can't prove they own (no enumeration).

## Endpoints

### `GET /api/embed/v1/waivers/:orgId/active` — verbatim port

- Auth: camp key; `:orgId` must equal the resolved org (else 401 `org_mismatch`).
- Returns the active waiver for the current year:
  `documents` where `orgId = org AND documentType = 'waiver' AND isActive = true AND year = currentYear`.
- Response `200 { id, version, name, year, content }`; `404 { code: "no_active_waiver" }` if none.

### `POST /api/embed/v1/waivers/sign` — verbatim port

- Auth: camp key (+ optional Bearer → `userId` anchor).
- Body (Zod): `{ waiverId: uuid, applicationId: uuid, signerName: string(min 1), signatureImageData: PNG data-URL }`.
- Steps:
  1. Verify waiver belongs to org + `documentType='waiver'` + `isActive` (else 404).
  2. Verify application belongs to org (else 404).
  3. Insert `document_signatures` (`documentId`, `applicationId`, `userId = profileId ?? null`, `orgId`, `signerName`, `signatureType='drawn'`, `ipAddress` from `x-forwarded-for`/`x-real-ip`). Unique-violation (23505) → `409 { code: "already_signed" }`.
  4. Upload PNG → `signature-images/{orgId}/{signatureId}.png`; persist `signatureImagePath`. Failure logged, non-fatal.
  5. `buildSignedPdf(...)` → persist `signedPdfPath`. Failure logged, non-fatal (regenerable).
- Response `201 { signatureId }`. Never echoes `signerName`/`applicationId`.

### `GET /api/embed/v1/waivers/:orgId/status` — new

- Auth: camp key + anchor (`?applicationId=` query **or** Bearer member token). At least one anchor required (else 400 `missing_anchor`).
- Resolves the active waiver for the current year (as in `/active`).
- Looks up `document_signatures` for `(orgId, documentId = activeWaiver.id)` matching the anchor (`applicationId` = query, or `userId` = Bearer profileId).
- Response `200 { waiverId, version, signed: boolean, signedAt: string | null, signatureId: string | null }`. If no active waiver: `404 { code: "no_active_waiver" }`.

### `GET /api/embed/v1/waivers/:orgId/signatures/:signatureId/pdf` — new

- Auth: camp key + anchor (`?applicationId=` query or Bearer).
- Loads the signature row by `(id = signatureId, orgId)`. The anchor must match the row (`applicationId` equals, or `userId` equals Bearer profileId); otherwise **404** (`not_found`).
- If `signedPdfPath` is null → `404 { code: "pdf_not_ready" }`.
- Else `200 { url }` where `url = getSignedDownloadUrl("signed-pdfs", signedPdfPath, 3600)`.

## SDK additions (`@playaos/api-client`)

Alongside existing `client.waivers.{active, sign}`:

- `client.waivers.status(orgId, { applicationId?, signal? })` → `WaiverStatus`
- `client.waivers.signedPdf(orgId, signatureId, { applicationId?, signal? })` → `{ url: string }`
- New types `WaiverStatus`, plus reuse of the existing `Waiver` / `WaiverSignPayload` / `WaiverSignResponse`.
- Bearer-token methods thread the member token through the existing embed auth header path.

(The lingering `types.ts` `TODO(PLA-XXX)` to move waiver types into a shared schema package is **not** resolved here — new types are added inline next to the existing ones to stay consistent; the shared-package move is tracked separately.)

## Data model (existing — no migration)

`document_signatures` columns used: `id`, `documentId`, `userId` (nullable), `applicationId` (nullable), `orgId`, `signedAt`, `signerName`, `signatureType`, `signatureImagePath`, `signedPdfPath`, `ipAddress`. No schema changes.

Storage buckets (existing): `signature-images`, `signed-pdfs`.

## Error codes

`missing_camp_key` (400), `invalid_camp_key` (401), `org_mismatch` (401), `invalid_json` (400), `validation` (400), `missing_anchor` (400), `no_active_waiver` (404), `not_found` (404), `pdf_not_ready` (404), `already_signed` (409).

## Testing

`services/api/src/routes/v1/__tests__/` style — Hono app integration tests with mocked `@playa-os/db`, `resolveCampKey`, storage, and `buildSignedPdf`:
- `active`: returns active waiver; 404 when none; 401 on org mismatch / bad key.
- `sign`: happy path returns 201 + signatureId; 404 invalid waiver/application; 409 on duplicate; non-fatal PNG/PDF failures still return 201.
- `status`: signed vs unsigned; requires an anchor (400); 404 no active waiver.
- `pdf`: returns url on anchor match; 404 on anchor mismatch (no enumeration); 404 when `signedPdfPath` null.
- api-client: unit tests for the two new methods (URL construction + header threading), mirroring the existing `client.test.ts` waiver cases.

## Rollout

1. Land the `services/api` embed waiver router + tests (this spec).
2. Add the two SDK methods + types + tests.
3. Follow-up (PLA-699): version-bump + publish `@playaos/api-client`, then BRC-20 can build `/member/waivers`.
