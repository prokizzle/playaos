# PLA-488 — Waiver Sign Flow (end-to-end)

**Date:** 2026-05-19
**Status:** Draft (needs approval)
**Linear:** [PLA-488](https://linear.app/feelingmindful/issue/PLA-488)
**Absorbs:** [PLA-499](https://linear.app/feelingmindful/issue/PLA-499) PDF-generation scope (see Re-scope)

> **Implementation note (PR #273):** `buildSignedPdf` ships as a thin wrapper over the existing pdf-lib stack (`generateWaiverPdf` + `generateSignedPdf` in `src/lib/signatures/generate-pdf.ts`), **not** `@react-pdf/renderer`. The original `@react-pdf/renderer` direction below was reversed during foundation to reuse the codebase's existing pdf-lib primitives. Treat the `@react-pdf/renderer` mentions in §"Section 4 (PDF gen)" and the Open Questions section as historical context — see `src/lib/documents/signed-pdf.ts` for the actual implementation.

## Re-scope from original

PLA-488's original framing was "design a `waivers` table + parallel sign endpoints + new admin UI." That assumed waivers were a missing primitive. They aren't — PlayaOS already has the documents+signatures system inherited from waffles:

| Existing primitive | Where | Note |
|---|---|---|
| `documents` table | `packages/db/src/schema/schema.ts:1365` | `document_type` includes `'waiver'`, has `content jsonb`, `version`, `is_active`, `source` ('uploaded'\|'generated'), org-scoped |
| `document_signatures` table | `:1323` | Has `signer_name`, `signature_image_path`, `signature_type` enum ('checkbox'\|'drawn'\|'typed'), `ip_address`, `signed_pdf_path` |
| `document_reminders` table | `:1286` | Out of scope here |
| Admin docs UI | `src/app/(app)/(portal)/admin/documents/` | Includes the AI **waiver-builder** at `waiver-builder/` |
| Member sign UI | `src/app/(app)/(portal)/member/documents/` | Page + actions |
| Member sign API | `src/app/api/member/documents/sign/route.ts` | Bearer-auth, checkbox-default, no PDF generation today |
| Signed-PDF download | `/api/{member,admin}/documents/signed-pdf/route.ts` | Already serves PDFs when `signed_pdf_path` populated |

What's actually missing:
1. The waiver-builder doesn't **persist** its AI-generated `WaiverContent` to a `documents` row.
2. There's no **embed-facing** read/sign API (everything assumes a logged-in member).
3. No **PDF-generation** helper. `document_signatures.signed_pdf_path` is always NULL on insert; downloads serve nothing for self-hosted signings.
4. No SDK/hook surface in `@playaos/api-client` / `@playaos/react`.
5. No standalone applicant-facing **`<WaiverSignature>`** component.

PLA-499's parity port called for `contract_sections` + `buildSignedPdf`. The `buildSignedPdf` half of that is genuinely useful and gets absorbed here. The `contract_sections` half is **not** ported: PlayaOS has no legacy section-based contracts, and the waiver-builder + `documents.content jsonb` already gives us section-based content natively. PLA-499 should be re-scoped (or closed as N/A) after this lands.

## Goals

1. Camp admins can publish a draft from the waiver-builder as a versioned, active `documents` row in one click.
2. External camps can read the active waiver and submit a signature via a `pk_live_*`-keyed embed API, anonymously (with `applicationId`) or Bearer-authenticated.
3. Every signature inserted by this flow (and the existing member flow, post-retrofit) gets a signed PDF stored in Supabase Storage.
4. Drop-in `<WaiverSignature>` component in `@playaos/react` so external camps embed the flow with minimal config.
5. PLA-483's `<ApplicationForm>` can compose `<WaiverSignature>` as a final step without rework.

## Non-goals

- Porting `contract_sections` from waffles. Out of scope; covered under PLA-499's re-scope.
- Backfilling existing `document_signatures` rows that have `signed_pdf_path = NULL`. A one-shot script is a separate Linear issue if/when needed (matches the waffles PR #324 pattern).
- Dropping the legacy `waiverTemplates` table. Already deny-all-RLS'd in PLA-528; a separate cleanup issue can remove it once we confirm no callers (none today).
- Documenso integration changes. The existing `documents.documenso_template_id` / `document_signatures.documenso_document_id` columns are unaffected.
- Member-portal sign UI changes. Member flow keeps its current checkbox-only UX (we only retrofit it to also call `buildSignedPdf`).
- Reminder scheduling. `document_reminders` is unused by this scope.

## Existing infrastructure summary

| Component | Where | Used by PLA-488 |
|---|---|---|
| `documents` table | `schema.ts:1365` | All sub-issues |
| `document_signatures` table | `schema.ts:1323` | Schema migration adds 1 column + relaxes 1 NOT NULL |
| Waiver-builder UI (admin) | `admin/documents/waiver-builder/{page,waiver-chat}.tsx` | (2) adds Publish action |
| `WaiverContent` type | inside `waiver-chat.tsx` | Stored as `documents.content` jsonb verbatim |
| `requireAdminContext` | `@/lib/auth/clerk` | (2) `publishWaiver` action |
| Embed auth helper | `@/lib/embed/auth` (`authenticateEmbedSubmissionRequest`) | (3) embed endpoints |
| Embed CORS helper | `@/lib/embed/security` (`embedApiHeaders`) | (3) embed endpoints |
| `apiSuccess` / `apiError` | `@/lib/api/auth` | (3) embed endpoints |
| `submitApplicationForOrg` | `@/lib/applications/submit` | Reference for embed-handler shape |
| `@playaos/api-client` (`postEmbed` helper) | `packages/api-client/src/client.ts` | (3) SDK |
| `useApplicationSubmit` hook pattern | `packages/react/src/hooks/use-application-submit.ts` | (3) `useActiveWaiver` / `useSignWaiver` |
| Supabase Storage client | `src/lib/storage/client.ts` | (1) `buildSignedPdf` + (3) signature-image upload |
| `documents`/`document_signatures` waffles patterns | waffles-admin PR #324 (for buildSignedPdf shape only) | (1) reference, not literal port |

## Architecture

### Schema migration (Section 1)

```sql
ALTER TABLE document_signatures
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN application_id uuid REFERENCES applications(id) ON DELETE CASCADE,
  ADD CONSTRAINT document_signatures_anchor_chk
    CHECK (user_id IS NOT NULL OR application_id IS NOT NULL);

-- Replace the existing unique(document_id, user_id) with two partial uniques
ALTER TABLE document_signatures
  DROP CONSTRAINT document_signatures_document_id_user_id_key;

CREATE UNIQUE INDEX document_signatures_doc_user_uq
  ON document_signatures (document_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX document_signatures_doc_application_uq
  ON document_signatures (document_id, application_id) WHERE application_id IS NOT NULL;
```

Invariant: every row has at least one anchor — `user_id` and/or `application_id`. Members signing via the existing portal flow anchor to `user_id`; embed-anonymous applicants anchor to `application_id`; Bearer-authenticated embed applicants set both for traceability. The migration's CHECK enforces at least one anchor (`user_id IS NOT NULL OR application_id IS NOT NULL`).

RLS: `document_signatures` already gets the PR #250 SELECT sweep (`SELECT` for authenticated when `org_id = current_org_id()`). Embed inserts continue to flow through `dbAdmin` (service_role); no policy work needed here.

### Admin publish (Section 2)

`admin/documents/waiver-builder/actions.ts` (new file, `"use server"` directive):

```ts
export const publishWaiver = withErrorHandling(
  async ({ content }: { content: WaiverContent }) => {
    const { orgId } = await requireAdminContext();
    const year = Number(new Date().getFullYear());

    return await db.transaction(async (tx) => {
      // Deactivate prior active waiver(s) for this org+year (single-active invariant)
      await tx.update(documents)
        .set({ isActive: false })
        .where(and(
          eq(documents.orgId, orgId),
          eq(documents.documentType, "waiver"),
          eq(documents.year, year),
          eq(documents.isActive, true),
        ));

      const [{ next }] = await tx.select({
        next: sql<number>`coalesce(max(${documents.version}) + 1, 1)`,
      })
        .from(documents)
        .where(and(
          eq(documents.orgId, orgId),
          eq(documents.documentType, "waiver"),
          eq(documents.year, year),
        ));

      const [row] = await tx.insert(documents).values({
        orgId,
        name: content.title,
        documentType: "waiver",
        year,
        isActive: true,
        content,                       // jsonb
        source: "generated",
        version: next,
        requiresEsignature: true,
      }).returning({ id: documents.id, version: documents.version });

      invalidate.documents(orgId);
      return row;
    });
  },
);
```

UI: a "Publish" button in `waiver-chat.tsx`, disabled until `content.title` + `content.sections.length > 0`. On success → toast + `router.push('/admin/documents/' + id)`. Component-action pattern (per CLAUDE.md): pass `actions={{ publishWaiver }}` so unit tests can supply a `vi.fn()`.

Signatures viewer (`admin/documents/signatures/page.tsx`) already exists — verify it surfaces waiver-type docs correctly; minor enhancement if needed.

### Embed read endpoint (Section 3.B)

`GET /api/embed/v1/waivers/[orgId]/active/route.ts`

- Auth: `authenticateEmbedSubmissionRequest(request)` — same helper as `/api/embed/v1/applications`. Verifies `X-Camp-Key` belongs to the org in the path; rejects mismatch with 401.
- Query: `SELECT id, version, name, content, year FROM documents WHERE org_id = $1 AND document_type = 'waiver' AND is_active = true AND year = currentYear LIMIT 1`.
- Returns `{ id, version, name, content, year }` via `apiSuccess` with `embedApiHeaders()`.
- 404 when no active waiver exists for the current year.
- `OPTIONS` preflight returning 204 + CORS headers.

### Embed sign endpoint (Section 3.C)

`POST /api/embed/v1/waivers/sign/route.ts`

- Auth: same `authenticateEmbedSubmissionRequest` — returns `{ orgId, profileId | null }`.
- Body (Zod): `{ waiverId: uuid, applicationId: uuid, signerName: string.min(1), signatureImageData: base64-png-data-url }`. All four fields required — the chosen signature format is "typed name + date + drawn canvas," so `signatureImageData` is mandatory for embed signs.
- Validates: `applicationId` belongs to `auth.orgId`; `waiverId` belongs to `auth.orgId` + `is_active = true`. (Dedupe relies on the partial unique indexes; the route handles `23505` → 409.)
- Insert flow (single transaction):
  1. INSERT `document_signatures` with anchors per auth path:
     - Anonymous (profileId=null): `application_id` set, `user_id` null
     - Bearer: `user_id = profileId`, `application_id` ALSO set (cross-reference for traceability)
     - `signer_name` from body; `ip_address` from `x-forwarded-for` / `x-real-ip`
     - `signature_type = 'drawn'` (always — embed flow is canvas-based)
  2. Upload `signatureImageData` to `signature-images/{orgId}/{signatureId}.png` via storage client → UPDATE row with `signature_image_path`
  3. Call `buildSignedPdf({ document, signature, applicantContext })` → UPDATE row with `signed_pdf_path`
- Returns `{ signatureId }` (no PII echo).

### `buildSignedPdf` helper (Section 3.A — absorbed PLA-499 work)

`src/lib/documents/signed-pdf.ts` (new file).

```ts
export async function buildSignedPdf(input: {
  document: DocumentRow;
  signature: {
    id: string; signerName: string; signedAt: string;
    ipAddress: string | null; signatureImagePath?: string;
    signatureType: "checkbox" | "drawn" | "typed";
  };
  applicantContext?: { name?: string; email?: string };
}): Promise<{ pdfPath: string }>;
```

- Library: `@react-pdf/renderer` — declarative React → PDF, pure Node, no headless browser. Lightweight on Vercel Functions.
- Two paths by `document.source`:
  - `'generated'`: render `document.content` (`WaiverContent` JSON) → page 1+ = title + sections; final page = signature panel (typed `signerName`, `signedAt`, optional `signatureImage` from storage, `ipAddress`).
  - `'uploaded'`: download `document.file_path` from storage, stamp the signature panel as a final page using `pdf-lib`.
- Writes to `signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf`. Returns the storage path.
- Caller updates `document_signatures.signed_pdf_path`.

Storage buckets:
- `signature-images` — private; `REVOKE ALL FROM anon, authenticated`; admin/member downloads go through existing `/api/{member,admin}/documents/signed-pdf` (which serves signed PDFs, not signature images — but the same auth pattern applies for any future signature-image download endpoint).
- `signed-pdfs` — private; same posture; existing download endpoints already auth-gated.

### SDK (`@playaos/api-client`) — Section 3.D

Add to `client.ts`:

```ts
async function getEmbed<T>(url: string, campKey: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    headers: { "X-Camp-Key": campKey },
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

// inside the client builder:
waivers: {
  active: (orgId: string, opts?: { signal?: AbortSignal }) =>
    getEmbed<Waiver>(buildEmbedUrl(baseUrl, `/waivers/${orgId}/active`), campKey, opts?.signal),
  sign: (payload: WaiverSignPayload, opts?: { accessToken?: string; signal?: AbortSignal }) =>
    postEmbed<WaiverSignResponse>(
      buildEmbedUrl(baseUrl, `/waivers/sign`),
      campKey,
      payload,
      opts,
    ),
}
```

Types in `types.ts`:

```ts
export interface Waiver {
  id: string;
  version: number;
  name: string;
  year: number;
  content: WaiverContent;  // shape matches admin builder
}
export interface WaiverSignPayload {
  waiverId: string;
  applicationId: string;
  signerName: string;
  signatureImageData: string;  // base64 PNG data URL; required
}
export interface WaiverSignResponse {
  signatureId: string;
}
```

`WaiverContent` itself should be defined in a shared location (`packages/shared` or a new `packages/waivers-schema`) so the admin builder, the SDK, and the renderer all reference one type. **Approval-sensitive: aligns with the PLA-483 shared-schema decision.**

### React hooks (`@playaos/react`) — Section 3.E

```ts
// hooks/use-active-waiver.ts
export function useActiveWaiver(orgId: string): UseQueryResult<Waiver, ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.waivers.active(orgId),
    queryFn: ({ signal }) => client.waivers.active(orgId, { signal }),
    enabled: Boolean(orgId),
  });
}

// hooks/use-sign-waiver.ts
interface UseSignWaiverOptions { accessToken?: string }
export function useSignWaiver(
  options?: UseSignWaiverOptions,
): UseMutationResult<WaiverSignResponse, ApiClientError, WaiverSignPayload> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p) => client.waivers.sign(p, { accessToken: options?.accessToken }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.waivers.all() }),
  });
}
```

Plus a `keys.waivers` entry in `query-keys.ts`.

### Member sign endpoint retrofit — Section 3 (small)

`POST /api/member/documents/sign` (existing, Bearer-auth). Currently inserts a row with `signed_pdf_path = NULL`. Update to call `buildSignedPdf` and UPDATE the row with the path. ~5 lines of new code in `route.ts`.

Existing rows with `signed_pdf_path = NULL` are intentionally not backfilled.

### Standalone `<WaiverSignature>` component (Section 4)

`packages/react/src/components/waiver-signature.tsx` (new file).

```tsx
<WaiverSignature
  orgId={string}
  applicationId={string}
  accessToken?={string}
  signerName={string}                       // derived by parent from auth/profile
  onSigned={(signatureId: string) => void}
  onCancel?={() => void}
/>
```

Composition:
1. `useActiveWaiver(orgId)` → loading / error / waiver-content states.
2. `<WaiverContent>` renders title + sections. **Extract** `src/components/documents/waiver-renderer.tsx` to a shared package (probably `packages/shared`) and reuse from both portal and SDK. *(Approval-sensitive — matches the PLA-483 schema-extraction discussion.)*
3. Read-only display of `signerName` + today's date.
4. `<SignaturePad>` — wraps `react-signature-canvas` (~30KB gz). Touch+mouse. Clear button. Exports base64 PNG.
5. "Sign" button — disabled until pad has strokes.
6. On submit: `useSignWaiver().mutateAsync({ waiverId: waiver.id, applicationId, signerName, signatureImageData })` → `onSigned(signatureId)`.

Tests mock `@playaos/api-client` per the existing `hooks.test.tsx` pattern.

Bundle budget: <60KB gz standalone (without the shared renderer); ~90KB gz with it. Documented in package README.

Storybook story + `apps/docs` integration demo (matches PLA-483 pattern).

## Sub-issue split

| Sub-issue (proposed Linear title) | Scope | Depends on | Approx size |
|---|---|---|---|
| **PLA-488/(1) Foundation — schema + `buildSignedPdf` + member-sign retrofit** | Section 1 migration + Section 3.A helper + 5-line update to `/api/member/documents/sign` | — | M |
| **PLA-488/(2) Admin: publish waiver from builder** | Section 2 — `publishWaiver` action, Publish button in `waiver-chat`, signatures-viewer verification | (parallel with 1) | S |
| **PLA-488/(3) Embed surface — endpoints + SDK + hooks** | Sections 3.B / 3.C / 3.D / 3.E + `keys.waivers` | (1) for schema + PDF helper | L |
| **PLA-488/(4) `<WaiverSignature>` component + docs demo** | Section 4 — component, canvas wrapper, storybook, apps/docs demo | (3) for hooks/SDK; `<WaiverContent>` extraction (if not done in 3) | M |

Plus follow-ups:
- **Close-as-N/A or re-scope PLA-499** — `contract_sections` not needed; mark resolved by PLA-488's `buildSignedPdf` absorption.
- **(Optional) Drop `waiver_templates` cleanup issue** — legacy WAFW table, no callers.
- **(Optional) Backfill script** for existing `document_signatures` rows with `signed_pdf_path = NULL` — only if/when needed.

## Acceptance criteria

Each sub-issue carries its own AC; the parent PLA-488 closes when:

- [ ] All four sub-issues merged
- [ ] An admin can publish a waiver from the builder; signature appears in admin signatures viewer
- [ ] An external camp using `@playaos/react` + `@playaos/api-client` can render `<WaiverSignature>` and submit a signature anonymously (X-Camp-Key + applicationId path) end-to-end
- [ ] A Bearer-authenticated applicant signs successfully (same flow)
- [ ] Both paths produce a `signed_pdf_path` populated row with a downloadable PDF via the existing admin signed-PDF endpoint
- [ ] Member-portal sign endpoint also generates PDFs going forward
- [ ] PLA-499 re-scoped (or closed) with a comment linking back here

## Open questions (resolved during brainstorming)

1. ~~Signature format?~~ Typed name (derived from auth/profile) + today's date + drawn canvas. Mapped to `signature_type='drawn'` + `signer_name` + `signature_image_path`.
2. ~~New `waivers` table?~~ No — use existing `documents` with `document_type='waiver'`.
3. ~~Sign endpoint auth?~~ Mirror applications endpoint (X-Camp-Key + optional Bearer).
4. ~~UI integration boundary?~~ Standalone `<WaiverSignature>` — PLA-483 composes it later.
5. ~~Anonymous-sign linkage?~~ Add `application_id` to `document_signatures` + nullable `user_id`.
6. ~~PDF generation scope?~~ Bundled into PLA-488 (absorbs the `buildSignedPdf` half of PLA-499).
7. ~~PDF library?~~ Reuses the existing pdf-lib stack (`generateWaiverPdf` + `generateSignedPdf`); no `@react-pdf/renderer` dep. See PR #273 implementation note at the top of this file.

## Open questions (not yet resolved)

- **Shared package boundary** for `WaiverContent` type + `<WaiverContent>` renderer extraction. Currently lives in portal code. Options: `packages/shared`, new `packages/waivers-schema`, or duplicate-and-keep-in-sync. Tied to the same PLA-483 conversation. **Recommend deciding before sub-issue (3) lands** so the SDK gets the right import path.
- **Legal review** of waiver capture (IP, signature format, retention). Parent issue flagged this. Should be a stakeholder review before sub-issue (1) merges — not blocking the design, but blocking production deploy of the embed sign endpoint.
- **`signature-images` Supabase Storage bucket creation + RLS policy** — needs a migration or dashboard action before (3) can land. Treat as a Foundation (sub-issue 1) task.
