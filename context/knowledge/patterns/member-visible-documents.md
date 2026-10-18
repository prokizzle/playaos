# Pattern: Member-visible documents

## Description
Member gates, document lists, readiness counts, reminders, signing and downloads share one visibility boundary: the acting camp, active status and a publication timestamp. Administrative draft editing remains separate.

## When to Use
Any document read or write exposed to members, including dependent reminders and waiver readiness.

## Example
From `apps/portal/src/app/member/documents/actions.ts`:

```ts
const document = await dbAdmin.query.documents.findFirst({
  where: and(eq(documents.id, documentId), eq(documents.orgId, orgId),
    eq(documents.isActive, true), isNotNull(documents.publishedAt)),
});
if (!document) throw new NotFoundError("Document");
```

Resolve authenticated camp identity first. Check this predicate before creating uploads or signature rows. Preserve the caller's year/signable-type constraints; use the member-scoped source-download operation for stored files. Do not interpret `isActive` alone as publication or bypass the rule because a document appeared in an earlier response.

## Related
- [Decision: Waffles cutover boundaries](../../decisions/044-waffles-cutover-open-decisions.md)
- [Feature: Public API and embeds](../../intent/feature-public-api-and-embeds.md)
- [Pattern: Org-scoped query](org-scoped-query.md)

## Status
- **Created**: 2026-10-18
- **Status**: Active
