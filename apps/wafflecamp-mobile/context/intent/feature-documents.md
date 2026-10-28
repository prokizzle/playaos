# Feature: Documents and signatures

## What
Members view required documents, preview available content, sign supported agreements, and retrieve signed or downloadable documents.

## Why
Let members complete camp agreements and retain access to their records without switching tools unnecessarily.

## Acceptance Criteria
- [x] Document status distinguishes pending and signed records.
- [x] Required unsigned agreements appear in onboarding.
- [x] Supported signing actions update the document list.
- [x] Download actions obtain the document through the authenticated member flow.

## Related
- [Project Intent](project-intent.md)
- [Decision: Checkout and document service boundaries](../decisions/006-checkout-and-document-services.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Preview security — 2026-10-28

Previews retain contract text/formatting while rejecting active content, embedded resources and local-file/custom-scheme navigation. [Client security boundaries](../decisions/017-client-security-boundaries.md) records the sanitized static WebView policy and regression evidence; native device acceptance remains separate.
