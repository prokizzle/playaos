# Pattern: Normalize server rows at the data boundary

## Description
Convert server field naming and optional values into the app-facing model before rendering.

## When to Use
Adding or changing a direct-query result or API response shape.

## Pattern
Reuse existing mappers for their intended source. Inbox API rows normalize nullable send time and allowlist link metadata; document mapping handles its documented response variants. mapMemberProfileRow is a legacy DB mapper and normalizes legacy storage paths. API profile and directory reads preserve their returned photo origin instead of running that legacy URL rewrite.

## Example
Excerpt from [lib/services/inbox-requests.ts](../../../lib/services/inbox-requests.ts):

```typescript
export async function fetchInbox(): Promise<InboxPage> {
  const page = await api.get<
    Omit<InboxPage, 'notifications'> & { notifications: ApiInboxMessage[] }
  >('/api/member/inbox?limit=100&offset=0');
  return {
    ...page,
    notifications: page.notifications.map((row) => ({
      id: row.id,
      category: row.category,
      title: row.title,
      body: row.body,
      data: typeof row.data?.link === 'string' ? { link: row.data.link } : null,
      sentAt: row.sentAt ?? row.createdAt,
      createdAt: row.createdAt,
      readAt: row.readAt,
    })),
  };
}
```

Dashboard API mapping validates required JSON metadata before restoring `failedSections` as a Set.
Nullable balances stay absent in the UI model; missing values never become zero.

## Files Using This Pattern
- [lib/services/dashboard-requests.ts](../../../lib/services/dashboard-requests.ts)
- [hooks/use-notifications.ts](../../../hooks/use-notifications.ts)
- [lib/services/inbox-requests.ts](../../../lib/services/inbox-requests.ts)
- [hooks/use-documents.ts](../../../hooks/use-documents.ts)
- [lib/row-mappers.ts](../../../lib/row-mappers.ts)
- [hooks/use-profile.ts](../../../hooks/use-profile.ts)
- [lib/services/directory-requests.ts](../../../lib/services/directory-requests.ts)

## Related
- [Decision: Dashboard API boundary](../../decisions/013-dashboard-api-boundary.md)
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Feature: Member profiles and crew directory](../../intent/feature-profiles-and-directory.md)
- [Feature: Readiness and member home](../../intent/feature-readiness-and-home.md)
- [Feature: Documents and signatures](../../intent/feature-documents.md)
- [Feature: Inbox and communication preferences](../../intent/feature-communications.md)

- [Anti-pattern: Legacy origin for API photos](../anti-patterns/legacy-origin-for-api-photos.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
