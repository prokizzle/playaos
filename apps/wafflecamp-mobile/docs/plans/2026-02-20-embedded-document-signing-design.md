# Embedded Document Signing via Branded Embed Page

## Overview

Replace raw Documenso signing URLs with a branded embed page hosted in the admin app, matching the existing checkout embed pattern. All signable documents use Documenso templates (eliminating checkbox-only mode).

## Flow

1. Mobile calls `POST /api/member/documents/signing-url` with `{ documentId }`
2. API generates Documenso signing token (unchanged)
3. API returns `{ADMIN_BASE_URL}/embed/sign?token={token}` (changed from raw Documenso URL)
4. Mobile opens URL via `openBrowserAsync` (unchanged)
5. Embed page renders `EmbedSignDocument` from `@documenso/embed-react`
6. On completion, embed redirects to `/embed/sign/complete` (branded success page)
7. Documenso webhook records signature in `document_signatures` (server-side, reliable)
8. User closes browser, app refetches documents

## Admin App Changes

### New: `app/(embed)/sign/page.tsx`

Public, stateless page. Reads `?token=` from URL, renders `EmbedSignDocument`. On `onDocumentCompleted`, redirects to `/embed/sign/complete`. On `onDocumentError`, shows error with retry. Minimal chrome, camp branding via small header. Inherits existing `(embed)/layout.tsx`.

### New: `app/(embed)/sign/complete/page.tsx`

Static success page. Camp image, "Document Signed" heading, "You can close this window" message. No auth, no dynamic content.

### Updated: `app/api/member/documents/signing-url/route.ts`

Change returned URL from `{documenso_host}/sign/{token}` to `{ADMIN_BASE_URL}/embed/sign?token={token}`. Token generation logic unchanged.

### New: `app/api/webhooks/documenso/route.ts`

Webhook handler for Documenso `document.completed` events. Records signature in `document_signatures` table. Replaces the manual `POST /api/member/documents/sign` endpoint. More reliable since it fires server-side regardless of client behavior.

### Deprecated: `app/api/member/documents/sign/route.ts`

Remove after migration. No longer needed once all signing goes through Documenso with webhook-based recording.

## Mobile App Changes

Minimal. The mobile app already calls `getSigningUrl` and opens the returned URL. The URL change is server-side.

### Cleanup (follow-up)

- Remove `useSignDocument` hook from `hooks/use-documents.ts`
- Remove checkbox signing path from `app/(member)/documents.tsx`
- Remove checkbox signing path from `components/onboarding/document-signing-gate.tsx`

## Migration Requirements

- All signable documents (`agreement`, `waiver`, `form` types) need `documenso_template_id` set
- Admin creates Documenso templates for any documents currently using checkbox-only mode
- Verify all active documents for the current year have templates before switching the API

## Rollout Order

1. **Admin app** — Ship embed pages + webhook handler (additive, nothing breaks)
2. **API route** — Update `signing-url` response to embed URL (server-side switchover, no app update needed)
3. **Mobile cleanup** — Remove checkbox path in follow-up release

## Decisions

- **openBrowserAsync over WebView** — Consistent with payment flow, simpler, no cookie/session issues
- **Token-based, no auth** — Documenso tokens are single-use and signer-scoped. Matches checkout embed pattern.
- **All documents use Documenso** — One signing UX, eliminates checkbox mode. Requires admin template setup.
- **Redirect-based completion** — Embed detects `onDocumentCompleted`, redirects to branded success page. User gets clear confirmation before dismissing browser.
- **Webhook for recording** — Documenso webhook writes to `document_signatures`, more reliable than client-triggered recording.
