import type { DirectoryFilters } from '@/lib/queries/profiles';

export const queryKeys = {
  // profile
  profile: (userId: string) => ['profile', userId] as const,
  profileApi: (userId: string, host: string) => ['profile', 'api-v1', userId, host] as const,
  profileAll: () => ['profile'] as const,

  // dashboard
  dashboard: (userId: string) => ['dashboard', userId] as const,
  dashboardApi: (userId: string, host: string, dateFrom: string) =>
    ['dashboard', 'api-v1', userId, host, dateFrom] as const,
  dashboardAll: () => ['dashboard'] as const,

  // application
  application: (userId: string) => ['application', userId] as const,
  applicationAll: () => ['application'] as const,

  // bikes
  bikes: (userId: string) => ['bikes', userId] as const,
  bikesAll: () => ['bikes'] as const,

  // API directory keys do not hydrate legacy direct-query rows or another account/host.
  directoryApi: (
    userId: string,
    host: string,
    search: string,
    offset: number,
    filters: DirectoryFilters,
  ) => ['directory-api-v1', userId, host, search, offset, filters] as const,
  directoryInfiniteApi: (userId: string, host: string, search: string, filters: DirectoryFilters) =>
    ['directory-api-v1', userId, host, 'infinite', search, filters] as const,
  directoryMemberApi: (userId: string, host: string, id: string) =>
    ['directory-api-v1', userId, host, 'member', id] as const,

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
  shelter: (userId: string) => ['shelter', userId] as const,
  shelterAll: () => ['shelter'] as const,

  // API inbox rows/count share one cache; never hydrate legacy notification rows.
  inboxApi: (userId: string, host: string) => ['inbox-api-v1', userId, host] as const,
  inboxApiAll: () => ['inbox-api-v1'] as const,

  // notifications
  notifications: (userId: string) => ['notifications', userId] as const,
  notificationsAll: () => ['notifications'] as const,
  unreadCount: (userId: string) => ['unread-count', userId] as const,
  unreadCountAll: () => ['unread-count'] as const,

  packingApi: (userId: string | undefined, host: string) =>
    ['packing', 'api-v1', userId ?? null, host] as const,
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
  shiftsApi: (userId: string, host: string, type: 'available' | 'my-shifts', dateFrom: string) =>
    ['shifts', 'api-v1', userId, host, type, dateFrom] as const,
  shiftsAll: () => ['shifts'] as const,
} as const;
