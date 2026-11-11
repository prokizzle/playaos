import type { DirectoryFilters } from '@/lib/queries/profiles';

/*
 * Keys for reads on an event-scoped member route (shifts, directory, shelter; ADR-132) carry the
 * event sent as `?eventId=`, or null when the server picks. A pick change therefore selects
 * different cache entries, and rows cached or persisted for one event never show under another.
 */

export const queryKeys = {
  // profile
  profile: (userId: string) => ['profile', userId] as const,
  /** As `packingApi`: with `eventId`, one event's profile; without, the prefix of all of them. */
  profileApi: (userId: string, host: string, eventId?: string | null) =>
    eventId === undefined
      ? (['profile', 'api-v1', userId, host] as const)
      : (['profile', 'api-v1', userId, host, eventId] as const),
  profileAll: () => ['profile'] as const,

  // dashboard
  dashboard: (userId: string) => ['dashboard', userId] as const,
  dashboardApi: (userId: string, host: string, dateFrom: string) =>
    ['dashboard', 'api-v1', userId, host, dateFrom] as const,
  dashboardAll: () => ['dashboard'] as const,
  directoryApiAll: () => ['directory-api-v1'] as const,

  // application
  application: (userId: string) => ['application', userId] as const,
  applicationAll: () => ['application'] as const,

  // bikes
  bikes: (userId: string) => ['bikes', userId] as const,
  bikesAll: () => ['bikes'] as const,

  // API directory keys do not hydrate legacy direct-query rows or another account/host/event.
  directoryApi: (
    userId: string,
    host: string,
    eventId: string | null,
    search: string,
    offset: number,
    filters: DirectoryFilters,
  ) => ['directory-api-v1', userId, host, eventId, search, offset, filters] as const,
  directoryInfiniteApi: (
    userId: string,
    host: string,
    eventId: string | null,
    search: string,
    filters: DirectoryFilters,
  ) => ['directory-api-v1', userId, host, eventId, 'infinite', search, filters] as const,
  directoryMemberApi: (userId: string, host: string, eventId: string | null, id: string) =>
    ['directory-api-v1', userId, host, eventId, 'member', id] as const,

  // directory (retained legacy cache keys)
  directory: (search: string, offset: number, filters: DirectoryFilters) =>
    ['directory', search, offset, filters] as const,
  directoryInfinite: (search: string, filters: DirectoryFilters) =>
    ['directory', 'infinite', search, filters] as const,
  directoryMember: (id: string) => ['directory', 'member', id] as const,

  // documents
  documents: (userId: string) => ['documents', userId] as const,
  documentsAll: () => ['documents'] as const,

  // gates
  gates: (userId: string) => ['gates', userId] as const,
  gatesAll: () => ['gates'] as const,

  importantDatesApi: (userId: string, host: string) => ['camp-dates-api-v1', userId, host] as const,

  // important dates
  importantDates: (userId: string, year: number) => ['important-dates', userId, year] as const,
  importantDatesAll: () => ['important-dates'] as const,

  // shelter
  myShelter: (userId: string) => ['my-shelter', userId] as const,
  shelter: (userId: string, eventId: string | null) => ['shelter', userId, eventId] as const,
  shelterAll: () => ['shelter'] as const,

  // API inbox rows/count share one cache; never hydrate legacy notification rows.
  inboxApi: (userId: string, host: string) => ['inbox-api-v1', userId, host] as const,
  inboxApiAll: () => ['inbox-api-v1'] as const,

  // notifications
  notifications: (userId: string) => ['notifications', userId] as const,
  notificationsAll: () => ['notifications'] as const,
  unreadCount: (userId: string) => ['unread-count', userId] as const,
  unreadCountAll: () => ['unread-count'] as const,

  /**
   * With `eventId` (null: the server picks), one event's list (ADR-132, playa-0i3qp.11.4.7).
   * Without it, the prefix of every event's list, for invalidation.
   */
  packingApi: (userId: string | undefined, host: string, eventId?: string | null) =>
    eventId === undefined
      ? (['packing', 'api-v1', userId ?? null, host] as const)
      : (['packing', 'api-v1', userId ?? null, host, eventId] as const),
  directoryOptionsApi: (userId: string, host: string) =>
    ['directory-options-api-v1', userId, host] as const,
  payDuesDataApi: (userId: string | undefined, host: string) =>
    ['pay-dues-data', 'api-v1', userId ?? null, host] as const,

  // packing
  packing: (userId: string | undefined) => ['packing', userId ?? null] as const,
  packingAll: () => ['packing'] as const,

  // pay dues
  payDuesData: (userId: string | undefined, year: number) =>
    ['pay-dues-data', userId ?? null, year] as const,
  payDuesDataAll: () => ['pay-dues-data'] as const,

  // payments
  payments: (userId: string) => ['payments', userId] as const,
  paymentsAll: () => ['payments'] as const,

  // shifts
  shiftTypes: () => ['shift-types'] as const,
  shiftsAvailable: (userId: string) => ['shifts', 'available', userId] as const,
  shiftsMine: (userId: string) => ['shifts', 'mine', userId] as const,
  shiftsApi: (
    userId: string,
    host: string,
    eventId: string | null,
    type: 'available' | 'my-shifts',
    dateFrom: string,
  ) => ['shifts', 'api-v1', userId, host, eventId, type, dateFrom] as const,
  shiftsAll: () => ['shifts'] as const,
} as const;

/** Where each scoped read family keeps its user and event segments (see `queryKeys` above). */
const EVENT_SCOPED_KEY_LAYOUTS = [
  { prefix: ['shifts', 'api-v1'], user: 2, event: 4 },
  { prefix: ['directory-api-v1'], user: 1, event: 3 },
  { prefix: ['shelter'], user: 1, event: 2 },
  { prefix: ['packing', 'api-v1'], user: 2, event: 4 },
  { prefix: ['profile', 'api-v1'], user: 2, event: 4 },
] as const;

/**
 * True for `userId`'s scoped read keys whose event is null (the server picks). Those rows answer
 * "whichever event the server chose then", so they are stale once a pick is dropped.
 */
export function isUnscopedEventKey(key: readonly unknown[], userId: string): boolean {
  return EVENT_SCOPED_KEY_LAYOUTS.some(
    (layout) =>
      layout.prefix.every((part, index) => key[index] === part) &&
      key[layout.user] === userId &&
      key.length > layout.event &&
      key[layout.event] === null,
  );
}
