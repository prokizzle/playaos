# Pattern: Query options and targeted invalidation

## Description
Export queryOptions factories that hooks can reuse, with centralized keys and session-aware enabling. Mutations invalidate the affected keys after confirmed success. Inbox rows and unread count use selections over one query, preserving verified receipt context in the shared cache.

## When to Use
Adding a server-state query or mutation used by one or more screens.

## Pattern
Keep request/mapping work in the factory; the hook selects identity and passes options to useQuery. Use queryKeys instead of duplicating arrays. Queued results are pending and should not be treated as confirmed server writes. Directory API keys use a new prefix plus authenticated account and API host, so legacy or other-account cached rows cannot satisfy the read.

## Example
Excerpt from [hooks/use-application.ts](../../../hooks/use-application.ts):

```typescript
export const applicationQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.application(userId),
    queryFn: () => api.get<ApplicationResponse>('/api/member/application'),
    enabled: !!userId,
  });

export function useApplication() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(applicationQueryOptions(userId));
}
```

Excerpt from [hooks/use-documents.ts](../../../hooks/use-documents.ts):

```typescript
export function useSignDocument() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: (data: SignDocumentRequest) =>
      api.post<SignDocumentResponse>('/api/member/documents/sign', data),
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.documents(userId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      }
    },
  });
}
```

Excerpt from [hooks/use-directory.ts](../../../hooks/use-directory.ts):

```typescript
export function directoryQueryOptions(
  search: string,
  offset: number,
  filters: DirectoryFilters = {},
  userId: string = '',
) {
  return queryOptions({
    queryKey: queryKeys.directoryApi(userId, apiBaseUrl, search, offset, filters),
    queryFn: () => fetchDirectory(search, offset, filters),
    enabled: !!userId,
  });
}
```

## Inbox application

Inbox rows/count share `inbox-api-v1` with account and host binding. Read receipts invalidate that
query after confirmation and require its verified profile/backend/write-version context. Push and
foreground invalidation use the same prefix; legacy notification caches never satisfy this query.

## Camp-date application

Camp dates use an account/API-host prefix and the server's selected year. Preserve legacy keys only
for retained queries; they cannot hydrate the API result.

## Profile and shift application

API profile and shift queries also use versioned account/host keys. Capture the local date once in
shift query options and pass it to the request, preventing a midnight rollover from changing the
request represented by an existing key. Keep invalidation under the shared profile/shift prefixes.

## Scene availability

Render query errors independently in Crew and Plan. An unavailable read must not become a successful
empty-state message. Keep cached pages and independently loaded sections visible, label refresh
failures, and offer retry for each source. Plan refresh waits for all source settlements.

## Coordinated Home refresh

When a surface displays independent query sources, refresh each and wait for all settlements so a
failed read cannot stop the others or strand the loading indicator. Source-specific failure status
still needs rendering; settlement is not proof of a successful refresh.

Excerpt from [hooks/use-feed-cards.ts](../../../hooks/use-feed-cards.ts):

```typescript
  const refetch = () => Promise.allSettled([refetchDashboard(), refetchProfile()]);
```

## Files Using This Pattern
- [hooks/use-feed-cards.ts](../../../hooks/use-feed-cards.ts)
- [hooks/use-important-dates.ts](../../../hooks/use-important-dates.ts)
- [hooks/use-notifications.ts](../../../hooks/use-notifications.ts)
- [hooks/use-application.ts](../../../hooks/use-application.ts)
- [hooks/use-documents.ts](../../../hooks/use-documents.ts)
- [hooks/use-bikes.ts](../../../hooks/use-bikes.ts)
- [lib/query-keys.ts](../../../lib/query-keys.ts)
- [hooks/use-directory.ts](../../../hooks/use-directory.ts)

## Dashboard application

The account/host/local-day key remains under the dashboard invalidation prefix. Validate the response
and rebuild failure Sets before rendering; persisted JSON cannot preserve a Set.

Excerpt from [hooks/use-dashboard.ts](../../../hooks/use-dashboard.ts):

```typescript
export function dashboardQueryOptions(userId: string) {
  const dateFrom = localDateKey();
  return queryOptions({
    queryKey: queryKeys.dashboardApi(userId, apiBaseUrl, dateFrom),
    queryFn: () => fetchDashboard(dateFrom),
    enabled: !!userId,
  });
}
```

## Related
- [Decision: Dashboard API boundary](../../decisions/013-dashboard-api-boundary.md)
- [Decision: Home status and refresh](../../decisions/010-home-status-and-refresh.md)
- [Feature: Inbox and communication preferences](../../intent/feature-communications.md)
- [Decision: Server cache, local state, and offline replay](../../decisions/003-state-cache-and-offline.md)
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Feature: Camp applications](../../intent/feature-applications.md)
- [Feature: Member profiles and crew directory](../../intent/feature-profiles-and-directory.md)
- [Feature: Readiness and member home](../../intent/feature-readiness-and-home.md)
- [Feature: Camp information and travel planning](../../intent/feature-camp-information.md)
- [Feature: Shelter coordination](../../intent/feature-shelter.md)
- [Feature: Bike rental requests](../../intent/feature-bike-rentals.md)
- [Feature: Documents and signatures](../../intent/feature-documents.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
