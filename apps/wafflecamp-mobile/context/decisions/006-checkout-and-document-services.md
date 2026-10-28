# Decision: Checkout and document service boundaries

## Context
Payment and signature completion depend on server/provider behavior beyond a local screen. The native app must distinguish loading, provider interaction, and confirmed results.

## Decision
Render Givebutter checkout in react-native-webview using the admin-host checkout URL and an origin whitelist; offer browser fallback and retry. Dues progression uses guarded transitions and server-derived payment data, with realtime invalidation after payment inserts.

Document reads/signing/download URL requests use authenticated /api/member/documents endpoints. Map returned document shapes into app types; support the existing preview/signature UI and download signed records through server-issued URLs. Do not equate a checkout navigation event with verified payment or a local signature image with a persisted signed record.

## Rationale
Server-backed confirmation and bounded navigation are evident in checkout, dues machine, and document hooks. Historical provider-selection rationale is not documented in this repository.

## Alternatives Considered
A browser checkout fallback is implemented. Original alternatives to Givebutter or the signing service are not documented; do not invent provider comparisons.

## Outcomes
Payment and document UI/contracts exist for the legacy runtime. Complete canonical payment parity and real device/provider validation remain separate migration gates.

## Evidence
- [components/givebutter-webview.tsx](../../components/givebutter-webview.tsx)
- [hooks/use-payments.ts](../../hooks/use-payments.ts)
- [hooks/use-pay-dues-data.ts](../../hooks/use-pay-dues-data.ts)
- [hooks/use-documents.ts](../../hooks/use-documents.ts)
- [components/member/sign-document-modal.tsx](../../components/member/sign-document-modal.tsx)
- [lib/state-machines/dues-wizard.ts](../../lib/state-machines/dues-wizard.ts)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md)
- [Feature: Documents and signatures](../intent/feature-documents.md)

- [Pattern: Guarded domain transitions](../knowledge/patterns/guarded-state-machines.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Preview review outcome — 2026-10-28

[Client security boundaries](017-client-security-boundaries.md) adds sanitized static contract HTML, a restrictive CSP and navigation/file-access restrictions. Download/signature service contracts remain unchanged.
