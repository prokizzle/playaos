import { type ApiClientError, parseError } from "./error.js";
import type {
  Account,
  AdminAccountsOperation,
  AdminAccountsPage,
  AdminBikeInterestRow,
  AdminBikeInventory,
  AdminBikeOperation,
  AdminBikeOperationResult,
  AdminBikeRental,
  AdminBikeType,
  AdminCampDocument,
  AdminCampSettings,
  AdminGivebutterCatalog,
  AdminGivebutterCatalogOperation,
  AdminGivebutterWidgetOperation,
  AdminGivebutterWidgets,
  AdminImportantDate,
  AdminImportantDateOperation,
  AdminImportOperation,
  AdminImportResult,
  AdminInterviewBooking,
  AdminMemberExportRow,
  AdminMemberOperation,
  AdminNotificationPrefs,
  AdminPaymentOperation,
  AdminPaymentOperationResult,
  AdminPaymentSummary,
  AdminPaymentsPage,
  AdminScholarshipsPage,
  AdminShelter,
  AdminShelterOperation,
  AdminShift,
  AdminShiftType,
  AdminTicketRow,
  AdminWebhooksPage,
  AnnouncementSendPayload,
  AnnouncementSendResponse,
  Application,
  ApplicationActivityItem,
  ApplicationAdmin,
  ApplicationAnnotations,
  ApplicationCapacity,
  ApplicationCreatePayload,
  ApplicationCreateResponse,
  ApplicationEvent,
  ApplicationHistoryResponse,
  ApplicationNote,
  ApplicationScore,
  ApplicationStatus,
  ApplicationTransitionPayload,
  ApplicationTransitionResponse,
  ApplicationWorkflowInput,
  ApplicationWorkflowOptions,
  Bike,
  BikeRentalCatalogResponse,
  BikeRentalDeliveryMode,
  BikeRentalInterestedNotReservedResponse,
  BikeRentalRequestInput,
  BikeRentalRequestResult,
  BikeRentalReservationListResponse,
  BikeRentalWaiver,
  BookingToken,
  BookkeepingAdminOperation,
  BookkeepingExportPreview,
  BookkeepingOperationResult,
  BookkeepingSummary,
  BookSlotInput,
  BookSlotResponse,
  BuildStrikeReportRow,
  CalendarStatus,
  CampDocument,
  CampDocumentDownloadUrl,
  CampDocumentSignature,
  CampDocumentSignaturesResponse,
  CampSettingsOperation,
  CampYearWithCounts,
  CommitmentsListResponse,
  Contact,
  ContactSyncResponse,
  ContractSection,
  CreateBookingTokenInput,
  CreateMeetingInput,
  CreatePhotoExportInput,
  CreateSapAssignmentInput,
  CreateScholarshipInput,
  DailyHeadcount,
  DashboardMetrics,
  DirectoryMembersListResponse,
  DocumentWriteInput,
  DuesCreatePayload,
  DuesCreateResponse,
  DuesStatus,
  DuesSummaryRow,
  DuesTypePayor,
  DuesUpdatePayload,
  DuesUpdateResponse,
  EmailCmsPreview,
  EmailComposerOptions,
  EmailDeliveryPage,
  EmailLog,
  EmailRecipient,
  EmailRecipientFilter,
  EmailRetryListResponse,
  EmailSegmentKey,
  EmailTemplate,
  EventScopeParams,
  EventStatus,
  EventSummary,
  GetAvailabilityResponse,
  GoogleCalendar,
  ImportantDate,
  InterviewFeedBooking,
  LogisticsBreakdowns,
  LogisticsSummary,
  Meeting,
  MeetingListResponse,
  Member,
  MemberBikeStatus,
  MemberBootstrap,
  MemberCreatePayload,
  MemberCreateResponse,
  MemberCustomChecklistItem,
  MemberDashboard,
  MemberDeactivateResponse,
  MemberDevice,
  MemberDocumentPage,
  MemberDuesStatus,
  MemberGatePlan,
  MemberGroup,
  MemberGroupRosterRow,
  MemberInboxPage,
  MemberOnboardingUpdate,
  MemberPaymentsOverview,
  MemberPreferences,
  MemberProfileDetails,
  MemberPushPreferences,
  MemberRole,
  MemberSelfProfilePatch,
  MemberShelterPage,
  MemberShiftView,
  MembersListResponse,
  MemberTag,
  MemberTagAssignment,
  MemberTagWithMemberCount,
  MemberUpdatePayload,
  MemberUpdateResponse,
  MobileShifts,
  NotificationLog,
  OnboardingChecklistItem,
  OnboardingProgress,
  OrgConfig,
  OrgUpdatePayload,
  OrgUpdateResponse,
  OwnerShelterCreate,
  OwnerShelterPatch,
  PackingCampAdminList,
  PackingCampCategoryInput,
  PackingCampItem,
  PackingContainer,
  PackingContainerInput,
  PackingContainerListResponse,
  PackingItemStatus,
  PackingListResponse,
  PackingPersonalItem,
  PackingPlacementListResponse,
  Paginated,
  PaginationParams,
  PaymentLedgerRow,
  PaymentPageResponse,
  PhotoExportJob,
  RescheduleInput,
  SapAllocation,
  SapAssignment,
  SapDayAllocation,
  SchedulingAdminOperation,
  SchedulingAdminResult,
  SchedulingAdminSettings,
  Scholarship,
  ScholarshipStats,
  ScholarshipStatus,
  SelectCalendarInput,
  SetAvailabilityInput,
  SetAvailabilityResponse,
  SetPhotoPayload,
  SheetsSyncResult,
  Shelter,
  Shift,
  ShiftAdminOperation,
  ShiftAdminOperationResult,
  ShiftAdminWorkflow,
  ShiftAdminWorkflowResult,
  ShiftPlannerData,
  SummerCampAttendee,
  SummerCampEvent,
  SummerCampRsvp,
  SummerCampRsvpInput,
  Ticket,
  TicketUpdateInput,
  UnmatchedRefund,
  UnsureDateMember,
  UpdateSapAllocationInput,
  UpdateSapAssignmentInput,
  UpsertPackingCampItemInput,
  UpsertSapDayAllocationInput,
  VehiclePass,
  VehiclePassUpdateInput,
  Waiver,
  WaiverSignPayload,
  WaiverSignResponse,
  WaiverStatus,
  WebhookCandidate,
  WebhookLog,
  WebhookMatchSelection,
} from "./types.js";

export type { ApiClientError };

interface ClientOptions {
  /** Base URL for authenticated /api/v1 routes, e.g. https://api.playaos.app */
  baseUrl: string;
  /** Optional base URL for /api/embed/v1 routes when they live on a different host. */
  embedBaseUrl?: string;
  /** API key in the format pk_live_* */
  apiKey: string;
  /**
   * Supabase session JWT of the acting member, sent as `X-PlayaOS-Member-Token`
   * on every /api/v1 call (PLA-1195). Member-scoped endpoints (a member's own
   * dues, payments, application, shelter, shifts signup, …) require it and
   * return 401 without it. Org-level endpoints do not require it, but a token
   * that is sent must still verify — an expired or invalid one is a 401 on any
   * /api/v1 route that installs the member middleware. Prefer
   * `client.withMember(token)` to derive a per-request client from a shared
   * server-side one rather than constructing a client per user.
   */
  memberToken?: string;
}

/** Credentials for /api/v1: the org key names the org, the member token names the person. */
interface V1Auth {
  apiKey: string;
  memberToken?: string;
}

function v1Headers(auth: V1Auth): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${auth.apiKey}` };
  if (auth.memberToken) headers["X-PlayaOS-Member-Token"] = auth.memberToken;
  return headers;
}

/**
 * Methods that took only `opts` before gaining scope params still read a `signal` from their first
 * argument, so `method({ signal })` keeps working.
 */
interface LegacySignalOption {
  /** @deprecated Pass `signal` in the second argument. */
  signal?: AbortSignal;
}

function buildUrl(base: string, path: string, params?: Record<string, string | number | boolean | undefined>): string {
  const url = new URL(`${base}/api/v1${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      // Skip undefined and false booleans — z.coerce.boolean() on the server uses Boolean(),
      // which treats any non-empty string (including "false") as true. Omitting a false boolean
      // param has the same effect as the server default (unfiltered).
      if (v !== undefined && v !== false) url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

function buildEmbedUrl(base: string, path: string): string {
  return `${base}/api/embed/v1${path}`;
}

/**
 * Set the embed's event selection (`event_id`) and any other query params on an embed URL, keeping
 * any query it already has. A camp with several events in the configured year must name one;
 * without it the read answers 409 EVENT_REQUIRED (ADR-132).
 */
function withEmbedQuery(url: string, params: Record<string, string | undefined>): string {
  const embedUrl = new URL(url);
  for (const [key, value] of Object.entries(params)) if (value) embedUrl.searchParams.set(key, value);
  return embedUrl.toString();
}

function withCampKey(url: string, campKey: string): string {
  const embedUrl = new URL(url);
  embedUrl.searchParams.set("camp_key", campKey);
  return embedUrl.toString();
}

async function getEmbed<T>(url: string, campKey: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(withCampKey(url, campKey), {
    headers: { "X-Camp-Key": campKey },
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function getEmbedAuthed<T>(
  url: string,
  campKey: string,
  opts?: { accessToken?: string; signingToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = { "X-Camp-Key": campKey };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  // A header, not a query param, so the token stays out of URLs and request logs.
  if (opts?.signingToken) headers["X-Signing-Token"] = opts.signingToken;
  const res = await fetch(withCampKey(url, campKey), { headers, signal: opts?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function request<T>(url: string, auth: V1Auth, signal?: AbortSignal, cache?: RequestInit["cache"]): Promise<T> {
  const res = await fetch(url, {
    headers: v1Headers(auth),
    ...(cache ? { cache } : {}),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function post<T>(url: string, auth: V1Auth, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...v1Headers(auth), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

/** v1 write helpers. `request`/`post` predate these; same auth, other verbs. */
async function sendV1<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  auth: V1Auth,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = v1Headers(auth);
  const init: RequestInit = { method, headers, signal };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function postEmbed<T>(
  url: string,
  campKey: string,
  body: unknown,
  opts?: { accessToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Camp-Key": campKey,
    "Content-Type": "application/json",
  };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(withCampKey(url, campKey), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: opts?.signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function putEmbed<T>(
  url: string,
  campKey: string,
  body: unknown,
  opts?: { accessToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Camp-Key": campKey,
    "Content-Type": "application/json",
  };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(withCampKey(url, campKey), {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
    signal: opts?.signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function deleteEmbed<T>(
  url: string,
  campKey: string,
  opts?: { accessToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = { "X-Camp-Key": campKey };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(withCampKey(url, campKey), { method: "DELETE", headers, signal: opts?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

/**
 * Bearer-only helper for /api/embed/v1/admin/* (PLA-489). The admin token is
 * the sole credential (no X-Camp-Key — orgId comes from the JWT claims
 * server-side). `method` can be GET, POST, PATCH, or PUT; `body` is optional
 * (omitted for GET reads like getAnnotations).
 */
async function adminEmbed<T>(
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  accessToken: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  const init: RequestInit = { method, headers, signal };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

export class PlayaOSClient {
  private readonly baseUrl: string;
  private readonly embedBaseUrl: string;
  private readonly apiKey: string;
  private readonly memberToken: string | undefined;

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.embedBaseUrl = (opts.embedBaseUrl ?? opts.baseUrl).replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.memberToken = opts.memberToken;
  }

  /** Credentials for /api/v1 calls; the embed surface uses `apiKey` alone as the camp key. */
  private get auth(): V1Auth {
    return { apiKey: this.apiKey, memberToken: this.memberToken };
  }

  /**
   * Derive a client that acts as one member (PLA-1195): same host and org key,
   * plus the member's Supabase session JWT on every /api/v1 call. Use this in a
   * server that holds one org key and serves many signed-in members.
   */
  withMember(memberToken: string): PlayaOSClient {
    return new PlayaOSClient({
      baseUrl: this.baseUrl,
      embedBaseUrl: this.embedBaseUrl,
      apiKey: this.apiKey,
      memberToken,
    });
  }

  /**
   * Admin dual-path (PLA-1203): when the client has a memberToken, call `/api/v1`
   * (org key + X-PlayaOS-Member-Token). Otherwise keep the legacy embed-admin
   * Bearer-JWT path so published consumers without withMember() still work.
   */
  private adminV1OrEmbed<T>(
    method: "GET" | "POST" | "PATCH" | "PUT",
    v1Path: string,
    embedPath: string,
    accessToken: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    if (this.memberToken) {
      const url = buildUrl(this.baseUrl, v1Path);
      if (method === "GET") return request(url, this.auth, signal);
      if (method === "POST") return post(url, this.auth, body ?? {}, signal);
      return sendV1(method, url, this.auth, body, signal);
    }
    return adminEmbed(method, buildEmbedUrl(this.embedBaseUrl, embedPath), accessToken, body, signal);
  }

  /** Resolve admin credential: memberToken clients skip accessToken; embed path requires it. */
  private adminAccess(opts?: { accessToken?: string; signal?: AbortSignal }): {
    accessToken: string;
    signal?: AbortSignal;
  } {
    if (this.memberToken) {
      return { accessToken: opts?.accessToken ?? "", signal: opts?.signal };
    }
    if (!opts?.accessToken) {
      throw new Error("accessToken is required; call withMember(token) or pass { accessToken }");
    }
    return { accessToken: opts.accessToken, signal: opts.signal };
  }

  readonly publicBooking = {
    details: (
      token: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{
      title: string;
      description: string | null;
      durationMinutes: number;
      candidateName: string;
      candidateEmail: string;
      booking: { id: string; startsAt: string; endsAt: string; timezone: string } | null;
    }> => request(buildUrl(this.baseUrl, `/public/booking/${encodeURIComponent(token)}`), this.auth, opts?.signal),
    slots: (
      token: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ slots: Array<{ start: string; end: string; interviewerId: string }> }> =>
      request(buildUrl(this.baseUrl, `/public/booking/${encodeURIComponent(token)}/slots`), this.auth, opts?.signal),
    book: (
      token: string,
      payload: { slotStart: string; interviewerId: string; candidateTimezone: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ booking: { id: string; startsAt: string; endsAt: string; meetLink: string | null } }> =>
      post(
        buildUrl(this.baseUrl, `/public/booking/${encodeURIComponent(token)}/book`),
        this.auth,
        payload,
        opts?.signal,
      ),
    cancel: (
      token: string,
      payload: { bookingId: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ cancelled: true }> =>
      post(
        buildUrl(this.baseUrl, `/public/booking/${encodeURIComponent(token)}/cancel`),
        this.auth,
        payload,
        opts?.signal,
      ),
  };

  /**
   * Finance configuration (ADR-129) is scoped by `eventId` or `year` (ADR-132): reads default to the
   * configured active camp year; `fee_tier`, widget `upsert` and `set_active_tier` write into the scope
   * sent. Other operations are organization-wide.
   */
  readonly campSettings = {
    catalog: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminGivebutterCatalog> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/admin/givebutter-catalog", scope), this.auth, opts?.signal ?? signal);
    },
    catalogOperation: (
      payload: AdminGivebutterCatalogOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success?: boolean; campaigns?: number; items?: number }> =>
      post(buildUrl(this.baseUrl, "/admin/givebutter-catalog"), this.auth, payload, opts?.signal),
    widgets: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminGivebutterWidgets> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/admin/givebutter-widgets", scope), this.auth, opts?.signal ?? signal);
    },
    widgetOperation: (
      payload: AdminGivebutterWidgetOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, "/admin/givebutter-widgets"), this.auth, payload, opts?.signal),
    admin: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminCampSettings> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/admin/camp-settings", scope), this.auth, opts?.signal ?? signal);
    },
    update: (payload: CampSettingsOperation, opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, "/admin/camp-settings"), this.auth, payload, opts?.signal),
  };

  readonly scheduling = {
    booking: (id: string, opts?: { signal?: AbortSignal }): Promise<AdminInterviewBooking> =>
      request(buildUrl(this.baseUrl, `/admin/scheduling/bookings/${encodeURIComponent(id)}`), this.auth, opts?.signal),
    adminSettings: (opts?: { signal?: AbortSignal }): Promise<SchedulingAdminSettings> =>
      request(buildUrl(this.baseUrl, "/admin/scheduling/settings"), this.auth, opts?.signal),
    adminOperation: (
      payload: SchedulingAdminOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<SchedulingAdminResult> =>
      post(buildUrl(this.baseUrl, "/admin/scheduling/settings"), this.auth, payload, opts?.signal),
    /**
     * Calendar subscription read. Scope with `eventId` or `year` (ADR-132); with neither, the
     * active camp year. A year matching several events fails with 409 EVENT_REQUIRED.
     */
    feed: (
      interviewerId: string,
      token: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<InterviewFeedBooking[]> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, `/scheduling/feed/${encodeURIComponent(interviewerId)}`, { token, ...scope }),
        this.auth,
        opts?.signal ?? signal,
      );
    },
  };
  readonly members = {
    /** Exports one event, or a year with one event (ADR-132); with neither, the active camp year. */
    adminExport: (
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ data: AdminMemberExportRow[] }> =>
      request(buildUrl(this.baseUrl, "/members/admin/export", params), this.auth, opts?.signal),
    adminOperation: (
      payload: AdminMemberOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true; profileId?: string; year?: number }> =>
      post(buildUrl(this.baseUrl, "/members/admin/operation"), this.auth, payload, opts?.signal),
    adminImportOperation: (
      payload: AdminImportOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminImportResult> =>
      post(buildUrl(this.baseUrl, "/members/admin/import-operation"), this.auth, payload, opts?.signal),
    /** On an event, `campYear` holds that event's participation (ADR-132). */
    adminDetail: (
      id: string,
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberProfileDetails> =>
      request(
        buildUrl(this.baseUrl, `/members/admin/${encodeURIComponent(id)}/detail`, params),
        this.auth,
        opts?.signal,
      ),
    adminHistory: (
      id: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{
      data: {
        id: string;
        editorName: string | null;
        changes: Record<string, { from: unknown; to: unknown }>;
        createdAt: string | null;
      }[];
    }> => request(buildUrl(this.baseUrl, `/members/admin/${encodeURIComponent(id)}/history`), this.auth, opts?.signal),
    /**
     * `{ scope: "profile" }` reads the profile alone: `campYear` is null and no event is resolved,
     * so it also answers in a year with several events (playa-0i3qp.11.4.19).
     */
    selfProfile: (
      params?: EventScopeParams | { scope: "profile" },
      opts?: { signal?: AbortSignal },
    ): Promise<MemberProfileDetails> =>
      request(buildUrl(this.baseUrl, "/members/me/profile", params), this.auth, opts?.signal),
    /**
     * `opts.scope: "profile"` saves `profile` and `yearsAttended` only; `campYear`, `year` and
     * `eventId` are then 400. Without it, camp-year fields with no `year` or `eventId` in a year with
     * several events are 409 `EVENT_REQUIRED` (playa-0i3qp.11.4.19).
     */
    updateSelfProfile: (
      payload: MemberSelfProfilePatch,
      opts?: { signal?: AbortSignal; scope?: "profile" },
    ): Promise<{ profileId: string; year: number | null; eventId: string | null }> =>
      sendV1(
        "PATCH",
        buildUrl(this.baseUrl, "/members/me/profile", opts?.scope ? { scope: opts.scope } : undefined),
        this.auth,
        payload,
        opts?.signal,
      ),
    referrers: (
      params: { q: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ data: Array<{ id: string; name: string | null }> }> =>
      request(buildUrl(this.baseUrl, "/members/me/referrers", params), this.auth, opts?.signal),
    referrer: (id: string, opts?: { signal?: AbortSignal }): Promise<{ id: string; name: string | null }> =>
      request(buildUrl(this.baseUrl, `/members/me/referrers/${encodeURIComponent(id)}`), this.auth, opts?.signal),
    getPushPreferences: (opts?: { signal?: AbortSignal }): Promise<MemberPushPreferences> =>
      request(buildUrl(this.baseUrl, "/members/me/push-preferences"), this.auth, opts?.signal),
    updatePushPreferences: (
      payload: Partial<MemberPushPreferences>,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberPushPreferences> =>
      sendV1("PATCH", buildUrl(this.baseUrl, "/members/me/push-preferences"), this.auth, payload, opts?.signal),
    adminPhotoDownloadUrl: (
      id: string,
      params?: { original?: boolean },
      opts?: { signal?: AbortSignal },
    ): Promise<{ url: string; fileName: string }> =>
      request(
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}/photo/download-url`, {
          original: params?.original === undefined ? undefined : String(params.original),
        }),
        this.auth,
        opts?.signal,
      ),
    adminPhotoUploadUrl: (
      id: string,
      payload: { contentType: "image/jpeg" | "image/png" | "image/webp"; kind?: "avatar" | "original" },
      opts?: { signal?: AbortSignal },
    ): Promise<{ uploadUrl: string; path: string; token: string; key: string }> =>
      post(
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}/photo/upload-url`),
        this.auth,
        payload,
        opts?.signal,
      ),
    adminSetPhoto: (
      id: string,
      payload: SetPhotoPayload,
      opts?: { signal?: AbortSignal },
    ): Promise<{ avatarUrl: string; originalUrl: string | null }> =>
      post(buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}/photo`), this.auth, payload, opts?.signal),
    adminDeletePhoto: (id: string, opts?: { signal?: AbortSignal }): Promise<{ success: boolean }> =>
      sendV1("DELETE", buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}/photo`), this.auth, {}, opts?.signal),
    updateOnboarding: (
      payload: MemberOnboardingUpdate,
      opts?: { signal?: AbortSignal },
    ): Promise<{ profileId: string; year: number | null }> =>
      sendV1("PATCH", buildUrl(this.baseUrl, "/members/me/onboarding"), this.auth, payload, opts?.signal),
    /**
     * The acting member's gates and preparation snapshot. Without a scope, the configured active camp
     * year (ADR-132); an ambiguous year is 409 EVENT_REQUIRED. Drafts are admin-only (ADR-128): for
     * anyone else a year leaves its draft events out, and a draft `eventId` is 404.
     */
    bootstrap: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberBootstrap> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, "/members/me/bootstrap", scope),
        this.auth,
        opts?.signal ?? signal,
        "no-store",
      );
    },
    /** The acting member's onboarding plan, scoped as `bootstrap`. */
    gates: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberGatePlan> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/members/me/gates", scope), this.auth, opts?.signal ?? signal, "no-store");
    },
    /** The acting member's dashboard, scoped as `bootstrap`. */
    dashboard: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberDashboard> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/members/me/dashboard", scope), this.auth, opts?.signal ?? signal);
    },
    /**
     * Always the acting member, including admins; requires a member token and members:read scope.
     * Without a scope, the configured active camp year (ADR-132).
     */
    paymentOverview: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberPaymentsOverview> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, "/members/me/payment-overview", scope),
        this.auth,
        opts?.signal ?? signal,
        "no-store",
      );
    },

    /** Acting member's original photo only; missing originals return 404, never an avatar fallback. */
    selfPhotoDownloadUrl: (opts?: { signal?: AbortSignal }): Promise<{ url: string; fileName: string }> =>
      request(buildUrl(this.baseUrl, "/members/me/photo/download-url"), this.auth, opts?.signal, "no-store"),

    /** Presigned profile-photo upload (PLA-1263). PUT the bytes, then setPhoto. */
    createPhotoUploadUrl: (
      payload: { contentType: "image/jpeg" | "image/png" | "image/webp"; kind?: "avatar" | "original" },
      opts?: { signal?: AbortSignal },
    ): Promise<{ uploadUrl: string; path: string; token: string; key: string }> =>
      post(buildUrl(this.baseUrl, "/members/me/photo/upload-url"), this.auth, payload, opts?.signal),

    setPhoto: (
      payload: SetPhotoPayload,
      opts?: { signal?: AbortSignal },
    ): Promise<{ avatarUrl: string; originalUrl: string | null }> =>
      post(buildUrl(this.baseUrl, "/members/me/photo"), this.auth, payload, opts?.signal),

    deletePhoto: (opts?: { signal?: AbortSignal }): Promise<{ success: boolean }> =>
      sendV1("DELETE", buildUrl(this.baseUrl, "/members/me/photo"), this.auth, {}, opts?.signal),

    /** Active push device tokens for the acting member (PLA-1261). */
    listDevices: (opts?: { signal?: AbortSignal }): Promise<MemberDevice[]> =>
      request<{ devices: MemberDevice[] }>(buildUrl(this.baseUrl, "/members/devices"), this.auth, opts?.signal).then(
        (r) => r.devices,
      ),

    registerDevice: (
      payload: { token: string; platform: "ios" | "android"; environment?: "sandbox" | "production" },
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string; registered: boolean }> =>
      post(buildUrl(this.baseUrl, "/members/devices"), this.auth, payload, opts?.signal),

    deleteDevice: (payload: { token: string }, opts?: { signal?: AbortSignal }): Promise<{ unregistered: boolean }> =>
      sendV1("DELETE", buildUrl(this.baseUrl, "/members/devices"), this.auth, payload, opts?.signal),

    /** The acting member's communication + (admin) notification preferences (PLA-1262). */
    getPreferences: (opts?: { signal?: AbortSignal }): Promise<MemberPreferences> =>
      request(buildUrl(this.baseUrl, "/members/me/preferences"), this.auth, opts?.signal),

    updatePreferences: (
      payload: { emailMarketingOptIn?: boolean; adminNotifications?: Partial<AdminNotificationPrefs> },
      opts?: { signal?: AbortSignal },
    ): Promise<MemberPreferences> =>
      sendV1("PATCH", buildUrl(this.baseUrl, "/members/me/preferences"), this.auth, payload, opts?.signal),

    list: (
      params?: {
        role?: MemberRole;
        status?: string;
        /** Comma-separated roles; wins over `role` (e.g. `admin,member`). */
        roles?: string;
        /** Comma-separated statuses; wins over `status` (e.g. `active,inactive`). */
        statuses?: string;
        q?: string;
        sortBy?: "name" | "email" | "role" | "status" | "createdAt";
        sortOrder?: "asc" | "desc";
        attending?: "true" | "false";
        /** Canonical event to scope `attending` to; alone, lists that event's participants. */
        eventId?: string;
        /** Camp year to scope to; it must match exactly one event or none (else 409 EVENT_REQUIRED). */
        year?: number;
      } & PaginationParams & {
          /** Raw row offset — the members table's pager. Mutually exclusive with `cursor`. */
          offset?: number;
        },
      opts?: { signal?: AbortSignal },
    ): Promise<MembersListResponse> => request(buildUrl(this.baseUrl, "/members", params), this.auth, opts?.signal),

    /** Verified-member, fixed-safe directory list/detail; filters precede pagination. */
    directory: (
      params?: PaginationParams & {
        offset?: number;
        q?: string;
        id?: string;
        homeCity?: string;
        shelterId?: string;
        shiftTypeId?: string;
        attending?: "true" | "false";
      } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<DirectoryMembersListResponse> =>
      request(buildUrl(this.baseUrl, "/members", { ...params, directory: "true" }), this.auth, opts?.signal),

    /**
     * Full profile (phone, emergency contact). Requires a member token; pass
     * `"me"` for the acting member — non-admins may fetch only themselves.
     */
    get: (id: string, opts?: { signal?: AbortSignal }): Promise<Member> =>
      request(buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}`), this.auth, opts?.signal),

    /** Member-self profile update (PLA-700 / PLA-1203). Prefers v1 when memberToken is set. */
    selfUpdate: (
      payload: {
        bio?: string | null;
        playaName?: string | null;
        socialMedia?: Record<string, unknown> | null;
        showSocialsInDirectory?: boolean;
        phone?: string | null;
        emergencyContactName?: string | null;
        emergencyContactRelationship?: string | null;
        emergencyContactPhone?: string | null;
        profilePhotoPath?: string | null;
        yearJoined?: number | null;
      },
      opts: { accessToken: string; signal?: AbortSignal },
    ): Promise<{ profileId: string }> =>
      this.memberToken
        ? sendV1("PUT", buildUrl(this.baseUrl, "/members/me"), this.auth, payload, opts.signal)
        : putEmbed(buildEmbedUrl(this.embedBaseUrl, "/members/self"), this.apiKey, payload, opts),

    /** Member-self shift signup + cancel (PLA-705 / PLA-1203). Prefers v1 when memberToken is set. */
    shifts: {
      signup: async (
        payload: { shiftId: string; role?: string },
        opts: { accessToken: string; signal?: AbortSignal },
      ): Promise<{ signupId: string; waitlisted: boolean }> => {
        if (this.memberToken) {
          const assigned = await post<{ id: string; shiftId: string; memberId: string; waitlisted?: boolean }>(
            buildUrl(this.baseUrl, `/shifts/${encodeURIComponent(payload.shiftId)}/assign`),
            this.auth,
            { role: payload.role },
            opts.signal,
          );
          return { signupId: assigned.id, waitlisted: assigned.waitlisted ?? false };
        }
        return postEmbed(buildEmbedUrl(this.embedBaseUrl, "/shifts/signup"), this.apiKey, payload, opts);
      },
      cancel: (
        signupId: string,
        opts: { accessToken: string; signal?: AbortSignal },
      ): Promise<{ canceled: boolean; promotedSignupId: string | null }> =>
        this.memberToken
          ? sendV1(
              "DELETE",
              buildUrl(this.baseUrl, `/shifts/signups/${encodeURIComponent(signupId)}`),
              this.auth,
              undefined,
              opts.signal,
            )
          : deleteEmbed(
              buildEmbedUrl(this.embedBaseUrl, `/shifts/signups/${encodeURIComponent(signupId)}`),
              this.apiKey,
              opts,
            ),
    },
  };

  /** Admin member-photo ZIP exports (PLA-1217). Poll `get`, then `downloadUrl`. */
  readonly photoExports = {
    create: (payload: CreatePhotoExportInput, opts?: { signal?: AbortSignal }): Promise<PhotoExportJob> =>
      post(buildUrl(this.baseUrl, "/photo-exports"), this.auth, payload, opts?.signal),

    list: (opts?: { signal?: AbortSignal }): Promise<PhotoExportJob[]> =>
      request(buildUrl(this.baseUrl, "/photo-exports"), this.auth, opts?.signal),

    get: (jobId: string, opts?: { signal?: AbortSignal }): Promise<PhotoExportJob> =>
      request(buildUrl(this.baseUrl, `/photo-exports/${encodeURIComponent(jobId)}`), this.auth, opts?.signal),

    downloadUrl: (jobId: string, opts?: { signal?: AbortSignal }): Promise<{ url: string; fileName: string }> =>
      request(buildUrl(this.baseUrl, `/photo-exports/${encodeURIComponent(jobId)}/download`), this.auth, opts?.signal),
  };

  /** Summer-camp events + the acting member's RSVP (PLA-1270). */
  readonly summerCamp = {
    listAttendees: (eventId: string, opts?: { signal?: AbortSignal }): Promise<SummerCampAttendee[]> =>
      request(
        buildUrl(this.baseUrl, `/summer-camp/events/${encodeURIComponent(eventId)}/attendees`),
        this.auth,
        opts?.signal,
      ),
    listEvents: (opts?: { signal?: AbortSignal }): Promise<SummerCampEvent[]> =>
      request(buildUrl(this.baseUrl, "/summer-camp/events"), this.auth, opts?.signal),

    getMyRsvp: (eventId: string, opts?: { signal?: AbortSignal }): Promise<SummerCampRsvp | null> =>
      request<{ rsvp: SummerCampRsvp | null }>(
        buildUrl(this.baseUrl, `/summer-camp/events/${encodeURIComponent(eventId)}/rsvp`),
        this.auth,
        opts?.signal,
      ).then((r) => r.rsvp),

    rsvp: (eventId: string, payload: SummerCampRsvpInput, opts?: { signal?: AbortSignal }): Promise<SummerCampRsvp> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/summer-camp/events/${encodeURIComponent(eventId)}/rsvp`),
        this.auth,
        payload,
        opts?.signal,
      ),

    cancelRsvp: (eventId: string, opts?: { signal?: AbortSignal }): Promise<SummerCampRsvp> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/summer-camp/events/${encodeURIComponent(eventId)}/rsvp`),
        this.auth,
        undefined,
        opts?.signal,
      ),
  };

  readonly applications = {
    list: (
      /** `eventId` or `year` narrows to one event, or a year with no event (ADR-132); neither lists every year. */
      params?: { status?: ApplicationStatus } & EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<Application>> =>
      request(buildUrl(this.baseUrl, "/applications", params), this.auth, opts?.signal),

    // External-camp submission against POST /api/embed/v1/applications (PLA-481),
    // authenticated by the X-Camp-Key header. Anonymous submits always create a new
    // applicant profile; the email is never matched to an existing one (playa-0i3qp.11.76).
    // Pass `accessToken` (a PlayaOS IdP JWT) to resubmit as that verified profile: the
    // server then ignores the payload email and updates that profile's own draft.
    create: (
      payload: ApplicationCreatePayload,
      opts?: { accessToken?: string; signal?: AbortSignal },
    ): Promise<ApplicationCreateResponse> =>
      postEmbed(buildEmbedUrl(this.embedBaseUrl, "/applications"), this.apiKey, payload, opts),
  };

  readonly waivers = {
    /**
     * Get the active waiver for the scope the application form submits to: the configured camp
     * year, or the event named by `eventId` (required when the year has several events).
     */
    active: (orgId: string, opts?: { eventId?: string; signal?: AbortSignal }): Promise<Waiver> =>
      getEmbed(
        withEmbedQuery(buildEmbedUrl(this.embedBaseUrl, `/waivers/${orgId}/active`), { event_id: opts?.eventId }),
        this.apiKey,
        opts?.signal,
      ),

    /**
     * Sign a waiver. Requires X-Camp-Key plus proof of the application: an `accessToken` (Bearer) for
     * the member who owns it, or, without one, the `signingToken` returned by `applications.create`.
     */
    sign: (
      payload: WaiverSignPayload,
      opts?: { accessToken?: string; signingToken?: string; signal?: AbortSignal },
    ): Promise<WaiverSignResponse> =>
      postEmbed(
        buildEmbedUrl(this.embedBaseUrl, "/waivers/sign"),
        this.apiKey,
        opts?.signingToken ? { ...payload, signingToken: opts.signingToken } : payload,
        opts,
      ),

    /**
     * Has this applicant/member signed the active waiver? A Bearer `accessToken` reads the member's
     * own signature, or `applicationId` when they own it. Without one, pass `applicationId` and the
     * `signingToken` returned by `applications.create`. `eventId` names the event, as in `active`.
     */
    status: (
      orgId: string,
      opts?: {
        applicationId?: string;
        eventId?: string;
        accessToken?: string;
        signingToken?: string;
        signal?: AbortSignal;
      },
    ): Promise<WaiverStatus> =>
      // The URL is built inside the helper call: the embed wiring guard reads the verb from the
      // helper that precedes buildEmbedUrl (services/api/src/routes/embed/__tests__/wiring.test.ts).
      getEmbedAuthed(
        withEmbedQuery(buildEmbedUrl(this.embedBaseUrl, `/waivers/${orgId}/status`), {
          applicationId: opts?.applicationId,
          event_id: opts?.eventId,
        }),
        this.apiKey,
        opts,
      ),

    /**
     * Get a short-lived download URL for a completed signature's PDF. Same proof as `status`: a
     * Bearer `accessToken` for the member who owns it, or `applicationId` plus its `signingToken`.
     */
    signedPdf: (
      orgId: string,
      signatureId: string,
      opts?: { applicationId?: string; accessToken?: string; signingToken?: string; signal?: AbortSignal },
    ): Promise<{ url: string }> => {
      const query = opts?.applicationId ? `?applicationId=${encodeURIComponent(opts.applicationId)}` : "";
      return getEmbedAuthed(
        buildEmbedUrl(this.embedBaseUrl, `/waivers/${orgId}/signatures/${encodeURIComponent(signatureId)}/pdf${query}`),
        this.apiKey,
        opts,
      );
    },
  };

  readonly dues = {
    list: (
      params?: { userId?: string; paymentStatus?: "unpaid" | "partial" | "paid" } & EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<DuesStatus>> => request(buildUrl(this.baseUrl, "/dues", params), this.auth, opts?.signal),
  };

  readonly shifts = {
    memberAction: (
      payload: { action: "signup"; shiftId: string } | { action: "cancel"; signupId: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, "/members/shifts/actions"), this.auth, payload, opts?.signal),
    /** Without a scope, the configured active camp year (ADR-132). */
    mobile: (
      params: { type: "available" | "my-shifts"; date: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<MobileShifts> =>
      request(buildUrl(this.baseUrl, "/members/shifts/mobile", params), this.auth, opts?.signal),
    /** Without a scope, the configured active camp year (ADR-132). */
    memberView: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<MemberShiftView> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/members/shifts/view", scope), this.auth, opts?.signal ?? signal);
    },
    adminWorkflow: (payload: ShiftAdminWorkflow, opts?: { signal?: AbortSignal }): Promise<ShiftAdminWorkflowResult> =>
      post(buildUrl(this.baseUrl, "/admin/shifts/workflow"), this.auth, payload, opts?.signal),
    /** Without a scope, the configured active camp year (ADR-132). */
    planner: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<ShiftPlannerData> =>
      request(buildUrl(this.baseUrl, "/admin/shifts/planner", params), this.auth, opts?.signal),
    adminOperation: (
      payload: ShiftAdminOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<ShiftAdminOperationResult> =>
      post(buildUrl(this.baseUrl, "/admin/shifts/operations"), this.auth, payload, opts?.signal),
    adminTypes: (opts?: { signal?: AbortSignal }): Promise<AdminShiftType[]> =>
      request(buildUrl(this.baseUrl, "/shifts/types"), this.auth, opts?.signal),
    /** With neither `year` nor `eventId`, every shift in the org (documented ADR-132 exception). */
    adminList: (
      params?: EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<AdminShift>> =>
      request(buildUrl(this.baseUrl, "/shifts/admin", params), this.auth, opts?.signal),
    /** With neither `year` nor `eventId`, every shift in the org (documented ADR-132 exception). */
    list: (
      params?: {
        fromDate?: string;
        toDate?: string;
        publishedOnly?: boolean;
        openOnly?: boolean;
      } & EventScopeParams &
        PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<Shift>> => request(buildUrl(this.baseUrl, "/shifts", params), this.auth, opts?.signal),
  };

  readonly org = {
    get: (opts?: { signal?: AbortSignal }): Promise<OrgConfig> =>
      request(buildUrl(this.baseUrl, "/org"), this.auth, opts?.signal),
  };

  // Public embed surface: active commitment definitions for the org's current
  // year, so the <ApplicationForm> can render + validate them (PLA-682). Uses
  // the X-Camp-Key (the apiKey doubles as the camp key), same as applications.create.
  readonly commitments = {
    /** `eventId` names the event the form submits to (required when the year has several events). */
    list: (opts?: { eventId?: string; signal?: AbortSignal }): Promise<CommitmentsListResponse> =>
      getEmbed(
        withEmbedQuery(buildEmbedUrl(this.embedBaseUrl, "/commitments"), { event_id: opts?.eventId }),
        this.apiKey,
        opts?.signal,
      ),
  };

  readonly payments = {
    adminPage: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<AdminPaymentsPage> =>
      request(buildUrl(this.baseUrl, "/admin/payments/page", params), this.auth, opts?.signal),
    adminOperation: (
      payload: AdminPaymentOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminPaymentOperationResult> =>
      post(buildUrl(this.baseUrl, "/admin/payments/operations"), this.auth, payload, opts?.signal),
    unmatchedRefunds: (opts?: { signal?: AbortSignal }): Promise<UnmatchedRefund[]> =>
      request(buildUrl(this.baseUrl, "/admin/payments/unmatched-refunds"), this.auth, opts?.signal),
    memberPayments: (
      id: string,
      opts?: { signal?: AbortSignal },
    ): Promise<
      Array<{
        id: string;
        amount: string;
        paymentStatus: string | null;
        paymentDate: string | null;
        paymentMethod: string | null;
      }>
    > => request(buildUrl(this.baseUrl, `/admin/payments/member/${encodeURIComponent(id)}`), this.auth, opts?.signal),
    adminSummary: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminPaymentSummary> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/admin/payments/summary", scope), this.auth, opts?.signal ?? signal);
    },
    exportMonarch: (
      params?: { from?: string; to?: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ csv: string }> =>
      request(buildUrl(this.baseUrl, "/admin/payments/export", params), this.auth, opts?.signal),
    list: (
      params?: {
        type?: "dues" | "payment";
        memberId?: string;
        from?: string;
        to?: string;
        limit?: number;
        offset?: number;
      },
      opts?: { signal?: AbortSignal },
    ): Promise<PaymentLedgerRow[]> => request(buildUrl(this.baseUrl, "/payments", params), this.auth, opts?.signal),

    /** Requires a member token. `memberId` may be omitted by a non-admin (defaults to themselves); admins must pass it. */
    page: (
      memberId?: string,
      duesCollectionId?: string,
      opts?: { signal?: AbortSignal },
    ): Promise<PaymentPageResponse> =>
      post(buildUrl(this.baseUrl, "/payments/page"), this.auth, { memberId, duesCollectionId }, opts?.signal),
  };

  readonly accounts = {
    list: (params?: { limit?: number; offset?: number }, opts?: { signal?: AbortSignal }): Promise<Account[]> =>
      request(buildUrl(this.baseUrl, "/accounts", params), this.auth, opts?.signal),
  };

  readonly contacts = {
    list: (
      params?: {
        role?: MemberRole;
        status?: string;
        search?: string;
        sort?: "name" | "email";
        limit?: number;
        offset?: number;
      },
      opts?: { signal?: AbortSignal },
    ): Promise<Contact[]> => request(buildUrl(this.baseUrl, "/contacts", params), this.auth, opts?.signal),
  };

  /** Logistics dashboard reads (PLA-1342): rollup, daily headcount, unsure dates, area breakdowns. */
  readonly logistics = {
    /** Requires `eventId` or `year` (ADR-132); an ambiguous year rejects with EVENT_REQUIRED. */
    summary: (params: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<LogisticsSummary> =>
      request(buildUrl(this.baseUrl, "/logistics/summary", params), this.auth, opts?.signal),
    /** Without a scope, the org's active camp year. */
    headcount: (
      params?: EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<DailyHeadcount>> =>
      request(buildUrl(this.baseUrl, "/logistics/headcount", params), this.auth, opts?.signal),
    /** Without a scope, the configured camp year: its event, or its annual rows. */
    unsureDates: (
      params?: EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<UnsureDateMember>> =>
      request(buildUrl(this.baseUrl, "/logistics/unsure-dates", params), this.auth, opts?.signal),
    /** Without a scope, the org's active camp year. */
    breakdowns: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<LogisticsBreakdowns> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/logistics/breakdowns", scope), this.auth, opts?.signal ?? signal);
    },
  };

  /** Admin reports (PLA-1343): dashboard rollup + build/strike availability. */
  readonly reports = {
    /** Requires `eventId` or `year` (ADR-132); an ambiguous year rejects with EVENT_REQUIRED. */
    dashboard: (
      params: { asOf: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<DashboardMetrics> =>
      request(buildUrl(this.baseUrl, "/reports/dashboard", params), this.auth, opts?.signal),
    /** Requires `eventId` or `year` (ADR-132); an ambiguous year rejects with EVENT_REQUIRED. */
    buildStrike: (params: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<BuildStrikeReportRow[]> =>
      request<{ data: BuildStrikeReportRow[] }>(
        buildUrl(this.baseUrl, "/reports/build-strike", params),
        this.auth,
        opts?.signal,
      ).then((r) => r.data),
  };

  /** Bookkeeping reads (PLA-1345): camp-year list + ops-binder export preview. */
  readonly bookkeeping = {
    /** Without a scope, the camp's active year (ADR-132). */
    syncGoogleSheets: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<SheetsSyncResult> => {
      const { signal, ...scope } = params ?? {};
      return post(
        buildUrl(this.baseUrl, "/admin/bookkeeping/sheets/sync", scope),
        this.auth,
        undefined,
        opts?.signal ?? signal,
      );
    },
    adminOperation: (
      payload: BookkeepingAdminOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<BookkeepingOperationResult> =>
      post(buildUrl(this.baseUrl, "/admin/bookkeeping/operations"), this.auth, payload, opts?.signal),
    years: (opts?: { signal?: AbortSignal }): Promise<CampYearWithCounts[]> =>
      request<{ data: CampYearWithCounts[] }>(
        buildUrl(this.baseUrl, "/bookkeeping/years"),
        this.auth,
        opts?.signal,
      ).then((r) => r.data),
    /** Requires `eventId` or `year` (ADR-132); an ambiguous year rejects with EVENT_REQUIRED. */
    summary: (params: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<BookkeepingSummary> =>
      request(buildUrl(this.baseUrl, "/bookkeeping/summary", params), this.auth, opts?.signal),
    /** Without a scope, the org's operational year. */
    exportPreview: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<BookkeepingExportPreview> =>
      request(buildUrl(this.baseUrl, "/bookkeeping/export-preview", params), this.auth, opts?.signal),
  };

  /** Operational audit logs (PLA-1338): outbound email sends and inbound webhooks. */
  readonly audit = {
    emailLogs: (
      params?: { emailType?: string } & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<EmailLog>> =>
      request(buildUrl(this.baseUrl, "/audit/email-logs", params), this.auth, opts?.signal),
    webhookLogs: (
      params?: { provider?: string } & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<WebhookLog>> =>
      request(buildUrl(this.baseUrl, "/audit/webhook-logs", params), this.auth, opts?.signal),
  };

  readonly notifications = {
    inbox: (params?: { limit?: number; offset?: number }, opts?: { signal?: AbortSignal }): Promise<MemberInboxPage> =>
      request(buildUrl(this.baseUrl, "/notifications/inbox", params), this.auth, opts?.signal),
    markRead: (notificationIds: string[], opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
      sendV1("PUT", buildUrl(this.baseUrl, "/notifications/inbox/read"), this.auth, { notificationIds }, opts?.signal),

    /** `eventId` pushes to that event's participants only; omitted, the whole camp. A year is not accepted. */
    dispatch: (
      payload: { audience: "all" | "member" | "admin"; title: string; body: string; eventId?: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ queued: true; recipientCount: number }> =>
      post(buildUrl(this.baseUrl, "/notifications/dispatch"), this.auth, payload, opts?.signal),
    /** Set the acting member's notification high-water mark to now (PLA-1261). */
    markSeen: (opts?: { signal?: AbortSignal }): Promise<{ seenAt: string }> =>
      sendV1("PUT", buildUrl(this.baseUrl, "/notifications/seen"), this.auth, {}, opts?.signal),

    list: (
      params?: { category?: string; status?: string; recipientId?: string; limit?: number },
      opts?: { signal?: AbortSignal },
    ): Promise<NotificationLog[]> => request(buildUrl(this.baseUrl, "/notifications", params), this.auth, opts?.signal),
  };

  readonly documents = {
    /** Scope with `eventId` or `year` (ADR-132); with neither, the active camp year. */
    memberPage: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<MemberDocumentPage> =>
      request(buildUrl(this.baseUrl, "/members/documents/page", params), this.auth, opts?.signal),
    /** `eventId` attaches the document to that event (ADR-132); with neither scope, the active camp year. */
    create: (payload: DocumentWriteInput & EventScopeParams, opts?: { signal?: AbortSignal }): Promise<CampDocument> =>
      post(buildUrl(this.baseUrl, "/documents"), this.auth, payload, opts?.signal),
    update: (
      id: string,
      payload: Partial<DocumentWriteInput>,
      opts?: { signal?: AbortSignal },
    ): Promise<CampDocument> =>
      sendV1("PATCH", buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}`), this.auth, payload, opts?.signal),
    delete: (id: string, opts?: { signal?: AbortSignal }): Promise<{ id: string; deleted: true }> =>
      sendV1("DELETE", buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}`), this.auth, {}, opts?.signal),
    createUploadUrl: (
      payload: { fileName: string; contentType: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ uploadUrl: string; path: string; token: string; key: string }> =>
      post(buildUrl(this.baseUrl, "/documents/upload-url"), this.auth, payload, opts?.signal),
    sourceDownloadUrl: (
      payload: { filePath: string; download?: boolean },
      opts?: { signal?: AbortSignal },
    ): Promise<{ url: string }> =>
      post(buildUrl(this.baseUrl, "/documents/source-download-url"), this.auth, payload, opts?.signal),
    getSections: (id: string, opts?: { signal?: AbortSignal }): Promise<ContractSection[]> =>
      request(buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}/sections`), this.auth, opts?.signal),
    saveSections: (
      id: string,
      payload: { sections: Array<Omit<ContractSection, "id"> & { id?: string }> },
      opts?: { signal?: AbortSignal },
    ): Promise<ContractSection[]> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}/sections`),
        this.auth,
        payload,
        opts?.signal,
      ),
    renderContract: (id: string, opts?: { signal?: AbortSignal }): Promise<{ html: string }> =>
      request(buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}/render`), this.auth, opts?.signal),
    signatureDownloadUrl: (id: string, opts?: { signal?: AbortSignal }): Promise<{ url: string; fileName: string }> =>
      request(
        buildUrl(this.baseUrl, `/documents/signatures/${encodeURIComponent(id)}/download-url`),
        this.auth,
        opts?.signal,
      ),
    deleteSignature: (id: string, opts?: { signal?: AbortSignal }): Promise<{ id: string; deleted: true }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/documents/signatures/${encodeURIComponent(id)}`),
        this.auth,
        {},
        opts?.signal,
      ),
    /** With `eventId`, only that event's documents (ADR-132); with no scope, every document. */
    list: (
      params?: { type?: string; activeYear?: boolean } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminCampDocument[]> => request(buildUrl(this.baseUrl, "/documents", params), this.auth, opts?.signal),

    get: (id: string, opts?: { signal?: AbortSignal }): Promise<AdminCampDocument> =>
      request(buildUrl(this.baseUrl, `/documents/${encodeURIComponent(id)}`), this.auth, opts?.signal),

    /** Admin member signature rows, optionally filtered to one document. */
    listSignatures: (
      params?: { documentId?: string } & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<CampDocumentSignaturesResponse> =>
      request(buildUrl(this.baseUrl, "/documents/signatures", params), this.auth, opts?.signal),

    /**
     * Sign a camp document for the acting member (PLA-1258). Requires a member token. Pass `eventId`
     * (or `year`) to sign for that event (ADR-132); with neither, the signature is annual.
     */
    sign: (
      id: string,
      payload?: EventScopeParams & {
        signature?: { dataUrl: string; type: "checkbox" | "drawn" | "typed"; signerName?: string };
        strict?: boolean;
        audit?: { ipAddress?: string; userAgent?: string };
      },
      opts?: { signal?: AbortSignal },
    ): Promise<CampDocumentSignature> =>
      post(
        buildUrl(this.baseUrl, `/members/documents/${encodeURIComponent(id)}/sign`),
        this.auth,
        payload ?? {},
        opts?.signal,
      ),

    /**
     * Signed download URL for the member's copy — signed PDF if present, else the source (PLA-1258).
     * Pass `eventId` or `year` for the copy signed for that event; with neither, the annual copy (ADR-132).
     */
    downloadUrl: (
      id: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<CampDocumentDownloadUrl> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, `/members/documents/${encodeURIComponent(id)}/download-url`, scope),
        this.auth,
        opts?.signal ?? signal,
      );
    },
  };

  readonly meetings = {
    /** Save the acting member's response; the date option must belong to this meeting. */
    rsvp: (id: string, payload: { dateOptionId: string }, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/meetings/${encodeURIComponent(id)}/rsvp`),
        this.auth,
        payload,
        opts?.signal,
      ),

    cancelRsvp: (id: string, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/meetings/${encodeURIComponent(id)}/rsvp`),
        this.auth,
        undefined,
        opts?.signal,
      ),

    /** With `eventId`, only that event's meetings (ADR-132); with no scope, every meeting. */
    list: (
      params?: { limit?: number; cursor?: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<MeetingListResponse> =>
      request<MeetingListResponse>(buildUrl(this.baseUrl, "/meetings", params), this.auth, opts?.signal),

    get: (id: string, opts?: { signal?: AbortSignal }): Promise<Meeting> =>
      request(buildUrl(this.baseUrl, `/meetings/${encodeURIComponent(id)}`), this.auth, opts?.signal),

    /** Create a meeting (PLA-1266). Admin-only; requires a member token. */
    create: (payload: CreateMeetingInput, opts?: { signal?: AbortSignal }): Promise<Meeting> =>
      post(buildUrl(this.baseUrl, "/meetings"), this.auth, payload, opts?.signal),

    /** Archive a meeting (soft delete). Admin-only; requires a member token. */
    archive: (id: string, opts?: { signal?: AbortSignal }): Promise<{ id: string; deleted: boolean }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/meetings/${encodeURIComponent(id)}`),
        this.auth,
        undefined,
        opts?.signal,
      ),
  };

  readonly scholarships = {
    /**
     * Scholarship dashboard for an event or year (ADR-132). A year with one event reads that event;
     * a year with none reads the annual rows; a year with several fails with 409 `EVENT_REQUIRED`.
     * With no params, the camp's configured active year (400 when none).
     */
    adminPage: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<AdminScholarshipsPage> =>
      request(buildUrl(this.baseUrl, "/scholarships/admin-page", params), this.auth, opts?.signal),
    refresh: (
      id: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ givebutterActive: boolean; givebutterUsed: number }> =>
      post(buildUrl(this.baseUrl, `/scholarships/${encodeURIComponent(id)}/refresh`), this.auth, {}, opts?.signal),
    /** Scholarship totals for an event or year; same scope rules and 409 `EVENT_REQUIRED` as `adminPage`. */
    stats: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<ScholarshipStats> =>
      request(buildUrl(this.baseUrl, "/scholarships/stats", params), this.auth, opts?.signal),
    /**
     * Create a scholarship (code + Givebutter sync). Admin-only (PLA-1266). A year-only create on a
     * single-event year writes an event scholarship; an ambiguous year is 409 `EVENT_REQUIRED`
     * (ADR-132).
     */
    create: (payload: CreateScholarshipInput, opts?: { signal?: AbortSignal }): Promise<Scholarship> =>
      post(buildUrl(this.baseUrl, "/scholarships"), this.auth, payload, opts?.signal),

    /** Move a scholarship between assigned/used/expired. Admin-only (PLA-1266). */
    updateStatus: (
      id: string,
      status: ScholarshipStatus,
      opts?: { signal?: AbortSignal; verifyProvider?: boolean; providerManaged?: boolean },
    ): Promise<Scholarship> =>
      sendV1(
        "PATCH",
        buildUrl(this.baseUrl, `/scholarships/${encodeURIComponent(id)}`),
        this.auth,
        {
          status,
          ...(opts?.providerManaged !== undefined ? { providerManaged: opts.providerManaged } : {}),
          ...(opts?.verifyProvider !== undefined ? { verifyProvider: opts.verifyProvider } : {}),
        },
        opts?.signal,
      ),

    /** Delete a scholarship (deactivates its code). Admin-only (PLA-1266). */
    remove: (
      id: string,
      opts?: { signal?: AbortSignal; providerManaged?: boolean },
    ): Promise<{ id: string; deleted: boolean }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/scholarships/${encodeURIComponent(id)}`, { providerManaged: opts?.providerManaged }),
        this.auth,
        undefined,
        opts?.signal,
      ),
  };

  readonly tickets = {
    /** Admin upsert by member and camp year, including members with no existing tracking row. */
    upsert: (
      memberId: string,
      year: number,
      payload: TicketUpdateInput,
      opts?: { signal?: AbortSignal },
    ): Promise<Ticket> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(memberId)}/tickets/${year}`),
        this.auth,
        payload,
        opts?.signal,
      ),

    /**
     * Admin upsert for one event (ADR-132). Never creates a participation: a member with none in
     * the event fails with 404 `PARTICIPATION_NOT_FOUND`. Pass `year` to label an event with no
     * start date (400 without one); a `year` that disagrees with a dated event is 400.
     */
    upsertForEvent: (
      memberId: string,
      eventId: string,
      payload: TicketUpdateInput,
      opts?: { year?: number; signal?: AbortSignal },
    ): Promise<Ticket> =>
      sendV1(
        "PUT",
        buildUrl(
          this.baseUrl,
          `/members/${encodeURIComponent(memberId)}/events/${encodeURIComponent(eventId)}/tickets`,
          { year: opts?.year },
        ),
        this.auth,
        payload,
        opts?.signal,
      ),

    /**
     * Admin ticket-page projection; requires ticket, vehicle-pass, and member read scopes. Pass
     * `eventId` for one event's participations; a year with several events fails with
     * `EVENT_REQUIRED` (ADR-132).
     */
    adminList: (
      params?: EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<AdminTicketRow>> =>
      request(buildUrl(this.baseUrl, "/tickets/admin", params), this.auth, opts?.signal),

    /** Update a member's ticket status/confirmation. Admin-only (PLA-1266). */
    update: (id: string, payload: TicketUpdateInput, opts?: { signal?: AbortSignal }): Promise<Ticket> =>
      sendV1("PATCH", buildUrl(this.baseUrl, `/tickets/${encodeURIComponent(id)}`), this.auth, payload, opts?.signal),
  };

  readonly vehiclePasses = {
    /** Admin upsert by member and camp year, including members with no existing tracking row. */
    upsert: (
      memberId: string,
      year: number,
      payload: VehiclePassUpdateInput,
      opts?: { signal?: AbortSignal },
    ): Promise<VehiclePass> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(memberId)}/vehicle-passes/${year}`),
        this.auth,
        payload,
        opts?.signal,
      ),

    /**
     * Admin upsert for one event (ADR-132). Never creates a participation: a member with none in
     * the event fails with 404 `PARTICIPATION_NOT_FOUND`. Pass `year` to label an event with no
     * start date (400 without one); a `year` that disagrees with a dated event is 400.
     */
    upsertForEvent: (
      memberId: string,
      eventId: string,
      payload: VehiclePassUpdateInput,
      opts?: { year?: number; signal?: AbortSignal },
    ): Promise<VehiclePass> =>
      sendV1(
        "PUT",
        buildUrl(
          this.baseUrl,
          `/members/${encodeURIComponent(memberId)}/events/${encodeURIComponent(eventId)}/vehicle-passes`,
          { year: opts?.year },
        ),
        this.auth,
        payload,
        opts?.signal,
      ),

    /** Update a member's vehicle-pass status. Admin-only (PLA-1266). */
    update: (id: string, payload: VehiclePassUpdateInput, opts?: { signal?: AbortSignal }): Promise<VehiclePass> =>
      sendV1(
        "PATCH",
        buildUrl(this.baseUrl, `/vehicle-passes/${encodeURIComponent(id)}`),
        this.auth,
        payload,
        opts?.signal,
      ),
  };

  readonly shelters = {
    adminOperation: (
      payload: AdminShelterOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true; shelterId?: string; feesRecalculated?: boolean }> =>
      post(buildUrl(this.baseUrl, "/admin/shelters/operations"), this.auth, payload, opts?.signal),
    /** With an event scope, the acting member and any mates must be confirmed, attending participants. */
    createForMember: (
      payload: OwnerShelterCreate & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ shelterId: string; shareUrl: string | null }> =>
      post(buildUrl(this.baseUrl, "/members/me/shelters"), this.auth, payload, opts?.signal),
    /** A scope, when sent, must match the shelter's own event; without one, annual shelters only. */
    updateForMember: (
      id: string,
      payload: OwnerShelterPatch,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ updated: true }> => {
      const { signal, ...scope } = params ?? {};
      return sendV1(
        "PATCH",
        buildUrl(this.baseUrl, `/members/me/shelters/${encodeURIComponent(id)}`, scope),
        this.auth,
        payload,
        opts?.signal ?? signal,
      );
    },
    deleteForMember: (
      id: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ shelterType: string }> => {
      const { signal, ...scope } = params ?? {};
      return sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/members/me/shelters/${encodeURIComponent(id)}`, scope),
        this.auth,
        {},
        opts?.signal ?? signal,
      );
    },
    memberPage: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<MemberShelterPage> =>
      request(buildUrl(this.baseUrl, "/members/me/shelters", params), this.auth, opts?.signal),
    searchMembers: (
      params: { q: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ data: Array<{ id: string; name: string | null }> }> =>
      request(buildUrl(this.baseUrl, "/shelters/member-search", params), this.auth, opts?.signal),
    requestJoin: (
      id: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string }> => {
      const { signal, ...scope } = params ?? {};
      return post(
        buildUrl(this.baseUrl, `/shelters/${encodeURIComponent(id)}/request-join`, scope),
        this.auth,
        {},
        opts?.signal ?? signal,
      );
    },
    inviteCandidates: (
      id: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{
      data: Array<{
        id: string;
        firstName: string | null;
        lastName: string | null;
        name: string | null;
        email: string | null;
        profilePhotoPath: string | null;
      }>;
    }> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, `/shelters/${encodeURIComponent(id)}/invite-candidates`, scope),
        this.auth,
        opts?.signal ?? signal,
      );
    },
    previewJoinRequest: (
      token: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ shelterName: string | null; requesterName: string | null; status: string | null }> =>
      request(buildUrl(this.baseUrl, "/shelters/join-requests/preview", { token }), this.auth, opts?.signal),
    decideJoinRequest: (
      payload: { token: string; approved: boolean },
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true; status: "confirmed" | "declined" }> =>
      post(buildUrl(this.baseUrl, "/shelters/join-requests/decision"), this.auth, payload, opts?.signal),
    requestPayer: (
      payload: { payerUserId: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ existingShelterId: string | null }> =>
      post(buildUrl(this.baseUrl, "/shelters/payer-requests"), this.auth, payload, opts?.signal),
    pendingPayerRequests: (
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ data: Array<{ assignmentId: string; userId: string; name: string }> }> =>
      request(buildUrl(this.baseUrl, "/shelters/payer-requests", params), this.auth, opts?.signal),
    resolvePayerRequests: (
      payload: { shelterId: string; decisions: Array<{ assignmentId: string; approved: boolean }> } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, "/shelters/payer-requests/resolve"), this.auth, payload, opts?.signal),
    /**
     * Admin-only shelter table/map projection; requires members:read and a member token. Send
     * `eventId` or `year` (ADR-132); a year matching several events is 409 EVENT_REQUIRED.
     */
    adminList: (
      params: EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<AdminShelter>> =>
      request(buildUrl(this.baseUrl, "/shelters/admin", params), this.auth, opts?.signal),

    list: (
      params?: { ownerId?: string; shelterType?: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Shelter[]> => request(buildUrl(this.baseUrl, "/shelters", params), this.auth, opts?.signal),

    /** Without a scope only annual shelters match; send `eventId` to read an event's shelter. */
    get: (
      id: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<Shelter> => {
      const { signal, ...scope } = params ?? {};
      return request(
        buildUrl(this.baseUrl, `/shelters/${encodeURIComponent(id)}`, scope),
        this.auth,
        opts?.signal ?? signal,
      );
    },

    /** Request to join a shelter (member). PLA-1260. A scope must match the shelter's event. */
    join: (
      shelterId: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string }> => {
      const { signal, ...scope } = params ?? {};
      return post(
        buildUrl(this.baseUrl, `/shelters/${encodeURIComponent(shelterId)}/join`, scope),
        this.auth,
        {},
        opts?.signal ?? signal,
      );
    },

    /** Invite a member to a shelter the acting member owns. PLA-1260. A scope must match the shelter's event. */
    invite: (
      shelterId: string,
      inviteeUserId: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string }> => {
      const { signal, ...scope } = params ?? {};
      return post(
        buildUrl(this.baseUrl, `/shelters/${encodeURIComponent(shelterId)}/invites`),
        this.auth,
        { inviteeUserId, ...scope },
        opts?.signal ?? signal,
      );
    },

    /** Leave a shelter (deletes the acting member's own assignment). PLA-1260. */
    leave: (
      assignmentId: string,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string; deleted: boolean }> => {
      const { signal, ...scope } = params ?? {};
      return sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/shelter-assignments/${encodeURIComponent(assignmentId)}`, scope),
        this.auth,
        undefined,
        opts?.signal ?? signal,
      );
    },

    /** Accept or decline a shelter invitation. PLA-1260. */
    respond: (
      assignmentId: string,
      accept: boolean,
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string; status: string }> => {
      const { signal, ...scope } = params ?? {};
      return sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/shelter-assignments/${encodeURIComponent(assignmentId)}/response`),
        this.auth,
        { accept, ...scope },
        opts?.signal ?? signal,
      );
    },
  };

  readonly bikes = {
    /** `eventId` reads that event's rows; a year matching several events is 409 EVENT_REQUIRED. */
    adminInterest: (
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ year: number; eventId: string | null; data: AdminBikeInterestRow[] }> =>
      request(buildUrl(this.baseUrl, "/admin/bikes/interest", params), this.auth, opts?.signal),
    adminOperation: (payload: AdminBikeOperation, opts?: { signal?: AbortSignal }): Promise<AdminBikeOperationResult> =>
      post(buildUrl(this.baseUrl, "/admin/bikes/operations"), this.auth, payload, opts?.signal),
    /** The acting member's fleet bike state for one event or camp year; neither is the active camp year. */
    memberStatus: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<MemberBikeStatus> =>
      request(buildUrl(this.baseUrl, "/members/me/bikes", params), this.auth, opts?.signal),
    /** Reserve a fleet bike for the acting member in one event or camp year; neither is the active camp year. */
    reserveForMember: (
      payload: { bikeTypeId: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string; status: string; depositAmount: number | null; waiverSigned: boolean }> =>
      post(buildUrl(this.baseUrl, "/members/me/bikes"), this.auth, payload, opts?.signal),
    list: (params?: { status?: string }, opts?: { signal?: AbortSignal }): Promise<Bike[]> =>
      request(buildUrl(this.baseUrl, "/bikes", params), this.auth, opts?.signal),

    get: (id: string, opts?: { signal?: AbortSignal }): Promise<Bike> =>
      request(buildUrl(this.baseUrl, `/bikes/${encodeURIComponent(id)}`), this.auth, opts?.signal),

    /** Admin-only, camp-owned inventory read; requires members:read and a member token. */
    adminInventory: (opts?: { signal?: AbortSignal }): Promise<AdminBikeInventory[]> =>
      request(buildUrl(this.baseUrl, "/admin/bikes/inventory"), this.auth, opts?.signal),

    /** Admin-only active bike types read; requires members:read and a member token. */
    adminTypes: (opts?: { signal?: AbortSignal }): Promise<AdminBikeType[]> =>
      request(buildUrl(this.baseUrl, "/admin/bikes/types"), this.auth, opts?.signal),

    /**
     * Admin-only open rentals for one event or camp year (one is required); requires members:read and
     * a member token. A year that matches several events is 409 `EVENT_REQUIRED`.
     */
    adminRentals: (
      params: { year: number; eventId?: string } | { year?: number; eventId: string },
      opts?: { signal?: AbortSignal },
    ): Promise<AdminBikeRental[]> =>
      request(buildUrl(this.baseUrl, "/admin/bikes/rentals", params), this.auth, opts?.signal),

    /**
     * Cancel an in-house fleet rental owned by the acting member (PLA-1232).
     * Requires a member token. 404 when missing, not owned, or not cancellable.
     */
    cancelRental: (rentalId: string, opts?: { signal?: AbortSignal }): Promise<{ cancelled: true }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/members/bikes/${encodeURIComponent(rentalId)}`),
        this.auth,
        undefined,
        opts?.signal,
      ),
  };

  /**
   * DustJunkie bike rentals (PLA-1180), passed through to the vendor. A camp
   * without the integration gets 403; a DustJunkie failure is a 502.
   */
  readonly bikeRentals = {
    /** Bookable options with estimated totals for `delivery` (server default `camp_delivery`). Org key only. */
    catalog: (
      params?: { delivery?: BikeRentalDeliveryMode },
      opts?: { signal?: AbortSignal },
    ): Promise<BikeRentalCatalogResponse> =>
      request(buildUrl(this.baseUrl, "/bike-rentals/catalog", params), this.auth, opts?.signal),

    /** The rental agreement the member must accept before `requestReservation`. Org key only. */
    waiver: (opts?: { signal?: AbortSignal }): Promise<BikeRentalWaiver> =>
      request(buildUrl(this.baseUrl, "/bike-rentals/waiver"), this.auth, opts?.signal),

    /**
     * Requires a member token. Admins get the whole camp when `memberId` is
     * omitted; any other role gets their own reservations and 403 naming someone else.
     */
    reservations: (
      params?: { memberId?: string },
      opts?: { signal?: AbortSignal },
    ): Promise<BikeRentalReservationListResponse> =>
      request(buildUrl(this.baseUrl, "/bike-rentals/reservations", params), this.auth, opts?.signal),

    /**
     * Requires a member token; always requests for the acting member. 409 when
     * the model is sold out, 400 when it is unknown or no longer bookable.
     */
    requestReservation: (
      payload: BikeRentalRequestInput,
      opts?: { signal?: AbortSignal },
    ): Promise<BikeRentalRequestResult> =>
      post(buildUrl(this.baseUrl, "/bike-rentals/requests"), this.auth, payload, opts?.signal),

    /**
     * Members who said they want a bike but have no reservation, for one event or camp year. With
     * no params, the camp's configured active camp year. Org key only.
     */
    interestedNotReserved: (
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<BikeRentalInterestedNotReservedResponse> =>
      request(buildUrl(this.baseUrl, "/bike-rentals/interested-not-reserved", params), this.auth, opts?.signal),
  };

  readonly tags = {
    create: (
      payload: { name: string; description?: string | null; color?: string | null },
      opts?: { signal?: AbortSignal },
    ): Promise<MemberTag> => post(buildUrl(this.baseUrl, "/tags"), this.auth, payload, opts?.signal),
    update: (
      id: string,
      payload: { name: string; description?: string | null; color?: string | null },
      opts?: { signal?: AbortSignal },
    ): Promise<MemberTag> =>
      sendV1("PATCH", buildUrl(this.baseUrl, `/tags/${encodeURIComponent(id)}`), this.auth, payload, opts?.signal),
    delete: (id: string, opts?: { signal?: AbortSignal }): Promise<{ id: string }> =>
      sendV1("DELETE", buildUrl(this.baseUrl, `/tags/${encodeURIComponent(id)}`), this.auth, undefined, opts?.signal),
    assign: (
      memberId: string,
      tagId: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ memberId: string; tagId: string }> =>
      post(
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(memberId)}/tags/${encodeURIComponent(tagId)}`),
        this.auth,
        {},
        opts?.signal,
      ),
    remove: (
      memberId: string,
      tagId: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ memberId: string; tagId: string }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/members/${encodeURIComponent(memberId)}/tags/${encodeURIComponent(tagId)}`),
        this.auth,
        undefined,
        opts?.signal,
      ),

    list: (opts?: { signal?: AbortSignal }): Promise<MemberTagWithMemberCount[]> =>
      request(buildUrl(this.baseUrl, "/tags"), this.auth, opts?.signal),

    /** Admin-only bulk read; requires a member-bound client. */
    assignments: (opts?: { signal?: AbortSignal }): Promise<MemberTagAssignment[]> =>
      request(buildUrl(this.baseUrl, "/tags/assignments"), this.auth, opts?.signal),
  };

  readonly groups = {
    list: (opts?: { signal?: AbortSignal }): Promise<MemberGroup[]> =>
      request(buildUrl(this.baseUrl, "/groups"), this.auth, opts?.signal),

    get: (id: string, opts?: { signal?: AbortSignal }): Promise<MemberGroupRosterRow[]> =>
      request(buildUrl(this.baseUrl, `/groups/${encodeURIComponent(id)}`), this.auth, opts?.signal),

    create: (
      payload: { name: string; leaderProfileId: string },
      opts?: { signal?: AbortSignal },
    ): Promise<{ id: string }> => post(buildUrl(this.baseUrl, "/groups"), this.auth, payload, opts?.signal),
  };

  /**
   * Camp-scoped packing (PLA-1197). Every method is the acting member's own
   * list — packing has no `memberId` to widen, so these require `memberToken`
   * and 401 on an org key alone.
   */
  readonly packing = {
    containers: {
      list: (params?: { year?: number }, opts?: { signal?: AbortSignal }): Promise<PackingContainerListResponse> =>
        request(buildUrl(this.baseUrl, "/packing/containers", params), this.auth, opts?.signal),
      create: (payload: PackingContainerInput, opts?: { signal?: AbortSignal }): Promise<{ id: string }> =>
        post(buildUrl(this.baseUrl, "/packing/containers"), this.auth, payload, opts?.signal),
      update: (
        id: string,
        payload: Partial<Omit<PackingContainerInput, "year">> & { year: number },
        opts?: { signal?: AbortSignal },
      ): Promise<PackingContainer> =>
        sendV1(
          "PATCH",
          buildUrl(this.baseUrl, `/packing/containers/${encodeURIComponent(id)}`),
          this.auth,
          payload,
          opts?.signal,
        ),
      remove: (id: string, params: { year: number }, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1(
          "DELETE",
          buildUrl(this.baseUrl, `/packing/containers/${encodeURIComponent(id)}`, params),
          this.auth,
          undefined,
          opts?.signal,
        ),
    },
    placements: {
      list: (
        params?: { year?: number; shelter?: string; filter?: "packed" | "unpacked"; containerId?: string },
        opts?: { signal?: AbortSignal },
      ): Promise<PackingPlacementListResponse> =>
        request(buildUrl(this.baseUrl, "/packing/placements", params), this.auth, opts?.signal),
      place: (
        payload: { slug: string; containerId: string; year: number; shelter?: string },
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> =>
        sendV1("PUT", buildUrl(this.baseUrl, "/packing/placements"), this.auth, payload, opts?.signal),
      unpack: (
        payload: { slug: string; year: number; shelter?: string },
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> =>
        sendV1("DELETE", buildUrl(this.baseUrl, "/packing/placements"), this.auth, payload, opts?.signal),
    },
    /** The resolved list: curated base + camp layer + personal layer (ADR-071). */
    list: (
      params?: EventScopeParams & { shelter?: string },
      opts?: { signal?: AbortSignal },
    ): Promise<PackingListResponse> => request(buildUrl(this.baseUrl, "/packing", params), this.auth, opts?.signal),

    /**
     * Set the member's status for one item. The slug goes in the body, not the
     * path: slugs are `${category}/${name}` and contain a `/`.
     *
     * Pass the same `shelter` the list was read under — validation filters by
     * shelter, so an override omitted here rejects shelter-specific items.
     */
    setStatus: (
      payload: { slug: string; status: PackingItemStatus; shelter?: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{ ok: true }> =>
      sendV1("PUT", buildUrl(this.baseUrl, "/packing/items/status"), this.auth, payload, opts?.signal),

    personalItems: {
      list: (
        params?: { containerId?: string },
        opts?: { signal?: AbortSignal },
      ): Promise<{ items: PackingPersonalItem[] }> =>
        request(buildUrl(this.baseUrl, "/packing/personal-items", params), this.auth, opts?.signal),

      create: (
        payload: { name: string; category: string; qty?: number; unit?: string | null; notes?: string | null },
        opts?: { signal?: AbortSignal },
      ): Promise<{ id: string }> =>
        post(buildUrl(this.baseUrl, "/packing/personal-items"), this.auth, payload, opts?.signal),

      /**
       * Flip the item between `need` and `have`. It does **not** set `packed` —
       * use `setStatus` for the full vocabulary. 404 if the item is not the
       * acting member's.
       */
      toggle: (id: string, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1(
          "PATCH",
          buildUrl(this.baseUrl, `/packing/personal-items/${encodeURIComponent(id)}`),
          this.auth,
          undefined,
          opts?.signal,
        ),

      /** 404 if the item is not the acting member's. */
      remove: (id: string, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1(
          "DELETE",
          buildUrl(this.baseUrl, `/packing/personal-items/${encodeURIComponent(id)}`),
          this.auth,
          undefined,
          opts?.signal,
        ),
    },

    /**
     * Camp packing layer (PLA-1204). Admin/super_admin only — non-admins get 403.
     * Identity is the published slug (`overrides_slug` or `camp:<uuid>`).
     */
    campItems: {
      list: (
        params?: EventScopeParams & { signal?: AbortSignal },
        opts?: { signal?: AbortSignal },
      ): Promise<PackingCampAdminList> =>
        request(
          buildUrl(this.baseUrl, "/packing/camp-items", { year: params?.year, eventId: params?.eventId }),
          this.auth,
          opts?.signal ?? params?.signal,
        ),

      upsert: (payload: UpsertPackingCampItemInput, opts?: { signal?: AbortSignal }): Promise<PackingCampItem> =>
        sendV1("PUT", buildUrl(this.baseUrl, "/packing/camp-items"), this.auth, payload, opts?.signal),

      remove: (slug: string, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1("DELETE", buildUrl(this.baseUrl, "/packing/camp-items"), this.auth, { slug }, opts?.signal),

      createCategory: (payload: PackingCampCategoryInput, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1("POST", buildUrl(this.baseUrl, "/packing/camp-categories"), this.auth, payload, opts?.signal),

      updateCategory: (
        id: string,
        payload: PackingCampCategoryInput,
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> =>
        sendV1(
          "PATCH",
          buildUrl(this.baseUrl, `/packing/camp-categories/${encodeURIComponent(id)}`),
          this.auth,
          payload,
          opts?.signal,
        ),

      removeCategory: (id: string, opts?: { signal?: AbortSignal }): Promise<{ ok: true }> =>
        sendV1(
          "DELETE",
          buildUrl(this.baseUrl, `/packing/camp-categories/${encodeURIComponent(id)}`),
          this.auth,
          undefined,
          opts?.signal,
        ),
    },
  };

  /**
   * SAP — Special Access Pass, for early/overnight vehicle arrival (PLA-1202).
   * Admin/super_admin only; there is no member-facing SAP surface. Year is
   * the selected year when supplied, otherwise the org's active camp year.
   */
  /** SAP reads and writes take an ADR-132 scope; without one, the configured active camp year. */
  readonly sap = {
    /** With an event scope, the event's participants instead of the year's roster. */
    roster: (
      params?: EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<
      Array<{
        id: string;
        name: string | null;
        email: string | null;
        role: string | null;
        status: string | null;
        buildArrivalDate: string | null;
      }>
    > => request(buildUrl(this.baseUrl, "/sap/roster", params), this.auth, opts?.signal),
    allocation: {
      get: (
        params?: EventScopeParams & LegacySignalOption,
        opts?: { signal?: AbortSignal },
      ): Promise<SapAllocation> => {
        const { signal, ...scope } = params ?? {};
        return request(buildUrl(this.baseUrl, "/sap/allocation", scope), this.auth, opts?.signal ?? signal);
      },

      update: (payload: UpdateSapAllocationInput, opts?: { signal?: AbortSignal }): Promise<SapAllocation> =>
        sendV1("PUT", buildUrl(this.baseUrl, "/sap/allocation"), this.auth, payload, opts?.signal),
    },

    dayAllocations: {
      update: (
        id: string,
        payload: { slotsAvailable: number; notes?: string | null } & EventScopeParams,
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> =>
        sendV1(
          "PATCH",
          buildUrl(this.baseUrl, `/sap/day-allocations/${encodeURIComponent(id)}`),
          this.auth,
          payload,
          opts?.signal,
        ),
      /** A scope, when sent, must match the row's own event or year. */
      remove: (
        id: string,
        params?: EventScopeParams & LegacySignalOption,
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> => {
        const { signal, ...scope } = params ?? {};
        return sendV1(
          "DELETE",
          buildUrl(this.baseUrl, `/sap/day-allocations/${encodeURIComponent(id)}`, scope),
          this.auth,
          {},
          opts?.signal ?? signal,
        );
      },
      list: (
        params?: EventScopeParams & LegacySignalOption,
        opts?: { signal?: AbortSignal },
      ): Promise<{ items: SapDayAllocation[] }> => {
        const { signal, ...scope } = params ?? {};
        return request(buildUrl(this.baseUrl, "/sap/day-allocations", scope), this.auth, opts?.signal ?? signal);
      },

      /** Upserts by (scope, accessDate); 409 on a date collision or an ambiguous year. */
      upsert: (payload: UpsertSapDayAllocationInput, opts?: { signal?: AbortSignal }): Promise<SapDayAllocation> =>
        sendV1("PUT", buildUrl(this.baseUrl, "/sap/day-allocations"), this.auth, payload, opts?.signal),
    },

    assignments: {
      list: (
        params?: EventScopeParams & LegacySignalOption,
        opts?: { signal?: AbortSignal },
      ): Promise<{ items: SapAssignment[] }> => {
        const { signal, ...scope } = params ?? {};
        return request(buildUrl(this.baseUrl, "/sap/assignments", scope), this.auth, opts?.signal ?? signal);
      },

      create: (payload: CreateSapAssignmentInput, opts?: { signal?: AbortSignal }): Promise<SapAssignment> =>
        post(buildUrl(this.baseUrl, "/sap/assignments"), this.auth, payload, opts?.signal),

      update: (payload: UpdateSapAssignmentInput, opts?: { signal?: AbortSignal }): Promise<SapAssignment> =>
        sendV1("PATCH", buildUrl(this.baseUrl, "/sap/assignments"), this.auth, payload, opts?.signal),

      remove: (
        assignmentId: string,
        params?: EventScopeParams & LegacySignalOption,
        opts?: { signal?: AbortSignal },
      ): Promise<{ ok: true }> => {
        const { signal, ...scope } = params ?? {};
        return sendV1(
          "DELETE",
          buildUrl(this.baseUrl, "/sap/assignments"),
          this.auth,
          { assignmentId, ...scope },
          opts?.signal ?? signal,
        );
      },
    },
  };

  // Org-level reads (PLA-1268): API key + org scopes, no member token.
  readonly importantDates = {
    /** Scope with `eventId` or `year` (ADR-132); with neither, the active camp year (409 when none). */
    adminList: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<AdminImportantDate[]> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/admin/important-dates", scope), this.auth, opts?.signal ?? signal);
    },
    adminOperation: (
      payload: AdminImportantDateOperation,
      opts?: { signal?: AbortSignal },
    ): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, "/admin/important-dates"), this.auth, payload, opts?.signal),
    /** Visible camp dates (PLA-1268), optionally pinned to an event or year (ADR-132). */
    list: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<ImportantDate[]> =>
      request(buildUrl(this.baseUrl, "/important-dates", params), this.auth, opts?.signal),
  };

  readonly events = {
    /** The camp's events with the given status (default `published`), earliest first. */
    list: (params?: { status?: EventStatus }, opts?: { signal?: AbortSignal }): Promise<EventSummary[]> =>
      request(buildUrl(this.baseUrl, "/events", params), this.auth, opts?.signal),
  };

  readonly emails = {
    /** Payment, attendance and build-week filters follow `eventId` or `year` (ADR-132). */
    recipients: (
      payload: EmailRecipientFilter & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<EmailRecipient[]> => post(buildUrl(this.baseUrl, "/email/recipients"), this.auth, payload, opts?.signal),
    /** Year-dependent segment counts follow `eventId` or `year`; null when unscoped with no camp year. */
    composerOptions: (
      params?: { q?: string } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<EmailComposerOptions> =>
      request(buildUrl(this.baseUrl, "/email/composer-options", params), this.auth, opts?.signal),
    broadcast: (
      /** A provider segment is camp-wide and takes no `eventId` (ADR-132). */
      payload: {
        subject: string;
        body: string;
        filter?: EmailRecipientFilter;
        segmentKey?: EmailSegmentKey;
      } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<{
      success: true;
      status?: "queued" | "sent";
      broadcastId?: string;
      sent: number;
      failed: number;
      total: number;
    }> => post(buildUrl(this.baseUrl, "/email/broadcasts"), this.auth, payload, opts?.signal),
    /**
     * Broadcast history scoped with `eventId` or `year` (ADR-132); with neither, the configured
     * active camp year. An event lists its own broadcasts plus the year's camp-wide ones.
     */
    history: (
      params?: EventScopeParams & LegacySignalOption,
      opts?: { signal?: AbortSignal },
    ): Promise<{
      broadcasts: {
        id: string;
        subject: string;
        recipientCount: number | null;
        preparationStatus?: string | null;
        preparationError?: string | null;
        sentAt: string | null;
        senderName: string | null;
      }[];
    }> => {
      const { signal, ...scope } = params ?? {};
      return request(buildUrl(this.baseUrl, "/email/history", scope), this.auth, opts?.signal ?? signal);
    },
    deliveryPage: (
      params?: { tab?: "failed" | "queued" | "succeeded" | "retried"; page?: number },
      opts?: { signal?: AbortSignal },
    ): Promise<EmailDeliveryPage> =>
      request(buildUrl(this.baseUrl, "/email/delivery", params), this.auth, opts?.signal),
    /**
     * Make one failed retry row due now; the retry executor sends it (nothing is sent by this call).
     * Permanent failures are refused with 400.
     */
    retryLog: (id: string, opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, `/email/delivery/${encodeURIComponent(id)}/retry`), this.auth, {}, opts?.signal),
    /** Run this camp's due retry rows through the retry executor now (about 30s budget). */
    retryFailed: (opts?: { signal?: AbortSignal }): Promise<{ retried: number; skipped: number }> =>
      post(buildUrl(this.baseUrl, "/email/delivery/retry"), this.auth, {}, opts?.signal),
    dismissLog: (id: string, opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
      post(buildUrl(this.baseUrl, `/email/delivery/${encodeURIComponent(id)}/dismiss`), this.auth, {}, opts?.signal),
    cmsPreview: (id: string, opts?: { signal?: AbortSignal }): Promise<EmailCmsPreview> =>
      post(
        buildUrl(this.baseUrl, `/email/templates/${encodeURIComponent(id)}/cms-preview`),
        this.auth,
        {},
        opts?.signal,
      ),
    /**
     * Create this camp's Resend properties and segments for one scope (ADR-132): an `eventId`, or a
     * `year` with no event, which must be the configured active camp year (another year is 400). With
     * neither, the configured active camp year; a year matching several events is 409 EVENT_REQUIRED.
     * `scope` is the stored scope, `event:<id>` or `year:<n>`.
     */
    setupContacts: (
      opts?: EventScopeParams & { signal?: AbortSignal },
    ): Promise<{ segmentIds: Record<string, string>; failedSegments: string[]; scope: string }> => {
      const { signal, ...scope } = opts ?? {};
      return post(buildUrl(this.baseUrl, "/email/contacts/setup", scope), this.auth, {}, signal);
    },
    /**
     * Sync this camp's members into its own Resend account. Each call works for a bounded time; when
     * it stops at that limit it returns `skipped: true` and a `cursor`. Pass that cursor back as
     * `opts.cursor` to resume after the last processed member, and repeat until `cursor` is null
     * (sync complete). `synced`/`failed` count the one call. Fails with 400 until
     * {@link setupContacts} has run, or on an invalid cursor. Scope it as {@link setupContacts} was:
     * the event-dependent properties and segments follow `eventId` or `year` (ADR-132). Keep the same
     * scope when resuming: a cursor must come from a sync of the same scope.
     */
    syncContacts: (
      opts?: EventScopeParams & { cursor?: string | null; signal?: AbortSignal },
    ): Promise<ContactSyncResponse> => {
      const { signal, cursor, ...scope } = opts ?? {};
      return post(
        buildUrl(this.baseUrl, "/email/contacts/sync", { ...scope, cursor: cursor ?? undefined }),
        this.auth,
        {},
        signal,
      );
    },
    /**
     * Release an interview invitation stuck behind an uncertain or abandoned delivery claim, so the
     * next invite attempt sends again. Check the email provider first. Accepted deliveries are never
     * released.
     */
    releaseInvitationDelivery: (
      applicationId: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ released: number }> =>
      post(
        buildUrl(this.baseUrl, `/email/delivery/applications/${encodeURIComponent(applicationId)}/release`),
        this.auth,
        {},
        opts?.signal,
      ),
    syncTemplates: (opts?: {
      signal?: AbortSignal;
    }): Promise<{ id: string; name: string; previewId: string; action: "created" | "updated" }[]> =>
      post(buildUrl(this.baseUrl, "/email/templates/sync"), this.auth, {}, opts?.signal),
    /** Admin template registry (PLA-1265). */
    listTemplates: (opts?: { signal?: AbortSignal }): Promise<EmailTemplate[]> =>
      request<{ data: EmailTemplate[] }>(buildUrl(this.baseUrl, "/email/templates"), this.auth, opts?.signal).then(
        (r) => r.data,
      ),

    /** Render-only template preview, as HTML (PLA-1265). */
    previewTemplate: (id: string, opts?: { signal?: AbortSignal }): Promise<string> =>
      post<{ html: string }>(
        buildUrl(this.baseUrl, `/email/templates/${encodeURIComponent(id)}/preview`),
        this.auth,
        {},
        opts?.signal,
      ).then((r) => r.html),

    /** Admin email retry state + per-status counts (PLA-1265). */
    listRetries: (
      params?: { status?: string; recipient?: string; from?: string; to?: string; limit?: number; offset?: number },
      opts?: { signal?: AbortSignal },
    ): Promise<EmailRetryListResponse> =>
      request<EmailRetryListResponse>(buildUrl(this.baseUrl, "/email/retries", params), this.auth, opts?.signal),
  };

  readonly onboarding = {
    /**
     * Create a personal checklist item for one camp year or one event. A `year` that matches more
     * than one event is 409 `EVENT_REQUIRED`; resend with one of the listed `eventId`s.
     */
    createCustomItem: (
      payload: { categoryId: string; name: string } & (
        | { year: number; eventId?: never }
        | { eventId: string; year?: never }
      ),
      opts?: { signal?: AbortSignal },
    ): Promise<MemberCustomChecklistItem> =>
      post(buildUrl(this.baseUrl, "/onboarding/custom-items"), this.auth, payload, opts?.signal),
    updateCustomItem: (
      id: string,
      payload: { completed: boolean },
      opts?: { signal?: AbortSignal },
    ): Promise<MemberCustomChecklistItem> =>
      sendV1(
        "PATCH",
        buildUrl(this.baseUrl, `/onboarding/custom-items/${encodeURIComponent(id)}`),
        this.auth,
        payload,
        opts?.signal,
      ),
    deleteCustomItem: (id: string, opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
      sendV1(
        "DELETE",
        buildUrl(this.baseUrl, `/onboarding/custom-items/${encodeURIComponent(id)}`),
        this.auth,
        undefined,
        opts?.signal,
      ),

    /** The camp's onboarding checklist template (PLA-1340 adds `priority`). */
    checklist: (
      params?: PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<OnboardingChecklistItem>> =>
      request(buildUrl(this.baseUrl, "/onboarding/checklist", params), this.auth, opts?.signal),
    /** Per-member checklist completion; non-admins are pinned to themselves. */
    progress: (
      params?: { userId?: string } & EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<OnboardingProgress>> =>
      request(buildUrl(this.baseUrl, "/onboarding/progress", params), this.auth, opts?.signal),
    /** The acting member's own custom checklist items for a year (PLA-1340). */
    customItems: (
      params?: { userId?: string } & EventScopeParams & PaginationParams,
      opts?: { signal?: AbortSignal },
    ): Promise<Paginated<MemberCustomChecklistItem>> =>
      request(buildUrl(this.baseUrl, "/onboarding/custom-items", params), this.auth, opts?.signal),
    /** Tick a checklist item for the acting member (PLA-1259). */
    setProgress: (
      itemId: string,
      payload: { completed: boolean } & EventScopeParams,
      opts?: { signal?: AbortSignal },
    ): Promise<OnboardingProgress> =>
      sendV1(
        "PUT",
        buildUrl(this.baseUrl, `/onboarding/progress/${encodeURIComponent(itemId)}`),
        this.auth,
        payload,
        opts?.signal,
      ),
  };

  // Admin write APIs (PLA-489). Each method requires `accessToken` — a Supabase
  // JWT for a camp admin/super_admin. The org boundary is enforced server-side
  // from the JWT claims; these endpoints do not use the X-Camp-Key.
  readonly admin = {
    accounts: {
      page: (opts?: { signal?: AbortSignal }): Promise<AdminAccountsPage> =>
        request(buildUrl(this.baseUrl, "/admin/accounts"), this.auth, opts?.signal),
      operate: (payload: AdminAccountsOperation, opts?: { signal?: AbortSignal }): Promise<{ success: true }> =>
        post(buildUrl(this.baseUrl, "/admin/accounts"), this.auth, payload, opts?.signal),
    },
    webhooks: {
      page: (opts?: { signal?: AbortSignal }): Promise<AdminWebhooksPage> =>
        request(buildUrl(this.baseUrl, "/admin/webhooks"), this.auth, opts?.signal),
      candidates: (
        payer: { firstName: string | null; lastName: string | null; phone: string | null },
        opts?: { signal?: AbortSignal },
      ): Promise<WebhookCandidate[]> =>
        post(buildUrl(this.baseUrl, "/admin/webhooks/candidates"), this.auth, payer, opts?.signal),
      retry: (id: string, opts?: { signal?: AbortSignal }): Promise<{ queued: true }> =>
        post(
          buildUrl(this.baseUrl, `/admin/webhooks/${encodeURIComponent(id)}/retry`),
          this.auth,
          undefined,
          opts?.signal,
        ),
      match: (
        id: string,
        selection: WebhookMatchSelection,
        opts?: { signal?: AbortSignal },
      ): Promise<{ queued: true }> =>
        post(
          buildUrl(this.baseUrl, `/admin/webhooks/${encodeURIComponent(id)}/match`),
          this.auth,
          selection,
          opts?.signal,
        ),
      retryFailed: (opts?: { signal?: AbortSignal }): Promise<{ queued: number; failed: number }> =>
        post(buildUrl(this.baseUrl, "/admin/webhooks/retry-failed"), this.auth, undefined, opts?.signal),
    },
    applications: {
      workflow: (
        id: string,
        payload: ApplicationWorkflowInput,
        opts?: { signal?: AbortSignal },
      ): Promise<{ applicationId: string }> =>
        post(
          buildUrl(this.baseUrl, `/admin/applications/${encodeURIComponent(id)}/workflow`),
          this.auth,
          payload,
          opts?.signal,
        ),
      workflowOptions: (
        params?: { q?: string; excludeUserId?: string } & EventScopeParams,
        opts?: { signal?: AbortSignal },
      ): Promise<ApplicationWorkflowOptions> =>
        request(buildUrl(this.baseUrl, "/admin/applications/workflow-options", params), this.auth, opts?.signal),
      activity: (id: string, opts?: { signal?: AbortSignal }): Promise<{ data: ApplicationActivityItem[] }> =>
        request(
          buildUrl(this.baseUrl, `/admin/applications/${encodeURIComponent(id)}/activity`),
          this.auth,
          opts?.signal,
        ),
      sendMessage: (
        id: string,
        payload: { subject: string; body: string },
        opts?: { signal?: AbortSignal },
      ): Promise<{ success: true }> =>
        post(
          buildUrl(this.baseUrl, `/admin/applications/${encodeURIComponent(id)}/messages`),
          this.auth,
          payload,
          opts?.signal,
        ),
      /**
       * Admin-scoped application list (PLA-1322): the member-safe shape plus the
       * applicant phone, referrer name and admin-managed metadata, with the same
       * status/year/virgin-burner/referral/search filters as the legacy admin
       * view. v1-only — requires a member token (`withMember`).
       */
      list: (
        params?: {
          status?: ApplicationStatus;
          virginBurner?: "true" | "false";
          hasReferral?: "true" | "false";
          q?: string;
        } & EventScopeParams &
          PaginationParams,
        opts?: { signal?: AbortSignal },
      ): Promise<Paginated<ApplicationAdmin>> => {
        if (!this.memberToken) {
          throw new Error("applications.list requires withMember(token)");
        }
        return request(buildUrl(this.baseUrl, "/admin/applications", params), this.auth, opts?.signal);
      },
      /**
       * Application capacity (PLA-1328): the approved count against the camp
       * cap for one event, or a year with no event (ADR-132), defaulting to the
       * org's configured active camp year. v1-only — requires a member token
       * (`withMember`).
       */
      capacity: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<ApplicationCapacity> => {
        if (!this.memberToken) {
          throw new Error("applications.capacity requires withMember(token)");
        }
        return request(buildUrl(this.baseUrl, "/admin/applications/capacity", params), this.auth, opts?.signal);
      },
      /**
       * Admin-scoped application detail (PLA-1269): the member-safe shape plus
       * admin-managed metadata (tags, referral, assigned interviewer, review
       * timestamp). v1-only — requires a member token (`withMember`).
       */
      getDetail: (id: string, opts?: { signal?: AbortSignal }): Promise<ApplicationAdmin> => {
        if (!this.memberToken) {
          throw new Error("applications.getDetail requires withMember(token)");
        }
        return request(
          buildUrl(this.baseUrl, `/admin/applications/${encodeURIComponent(id)}`),
          this.auth,
          opts?.signal,
        );
      },
      /**
       * Get application audit timeline (PLA-712). Requires admin Bearer token.
       *
       * @deprecated The embed handler for this method never existed — calls
       * always 404'd (see PLA-1199). Retained as a compile-time compatibility
       * surface for published-consumer code; delegates to the canonical
       * `GET /api/v1/audit/application-logs?applicationId=` (ADR-054), which
       * reads the same `application_audit_logs` table. The `accessToken`
       * argument is accepted but unused — the v1 surface authenticates with
       * the org API key (`audit:read` scope) instead of an admin JWT. Remove
       * in the next major version.
       */
      history: async (
        id: string,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<ApplicationHistoryResponse> => {
        type AuditRow = {
          id: string;
          applicationId: string;
          actorUserId: string | null;
          action: string;
          details: Record<string, unknown> | null;
          createdAt: string | null;
        };

        // The old embed shape returned the whole timeline in one object, so the
        // cursor has to be followed here — returning only the first 100 rows
        // would silently truncate long-running applications.
        const rows: AuditRow[] = [];
        let cursor: string | null = null;
        do {
          const page: Paginated<AuditRow> = await request<Paginated<AuditRow>>(
            buildUrl(this.baseUrl, "/audit/application-logs", {
              applicationId: id,
              limit: 100,
              ...(cursor ? { cursor } : {}),
            }),
            this.auth,
            opts?.signal,
          );
          rows.push(...page.data);
          cursor = page.nextCursor;
        } while (cursor);

        return {
          events: rows.map((row) => ({
            id: row.id,
            applicationId: row.applicationId,
            actorId: row.actorUserId,
            actorName: null,
            type: (row.action === "status_changed" ? "status_change" : row.action) as ApplicationEvent["type"],
            timestamp: row.createdAt ?? "",
            metadata: row.details ?? undefined,
          })),
        };
      },
      transition: (
        id: string,
        payload: ApplicationTransitionPayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<ApplicationTransitionResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PATCH",
            `/applications/${encodeURIComponent(id)}`,
            `/admin/applications/${encodeURIComponent(id)}`,
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),
      getAnnotations: (
        id: string,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<ApplicationAnnotations> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "GET",
            `/applications/${encodeURIComponent(id)}/annotations`,
            `/admin/applications/${encodeURIComponent(id)}/annotations`,
            accessToken,
            undefined,
            signal,
          ))(this.adminAccess(opts)),
      addNote: (
        id: string,
        payload: { body: string },
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<ApplicationNote> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "POST",
            `/applications/${encodeURIComponent(id)}/notes`,
            `/admin/applications/${encodeURIComponent(id)}/notes`,
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),
      setTags: (
        id: string,
        payload: { tags: string[] },
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<string[]> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PUT",
            `/applications/${encodeURIComponent(id)}/tags`,
            `/admin/applications/${encodeURIComponent(id)}/tags`,
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),
      setScore: (
        id: string,
        payload: { value: number },
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<ApplicationScore> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PUT",
            `/applications/${encodeURIComponent(id)}/scores`,
            `/admin/applications/${encodeURIComponent(id)}/scores`,
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),
    },
    givebutter: {
      campaigns: {
        list: (opts?: { accessToken?: string; signal?: AbortSignal }): Promise<unknown[]> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "GET",
              "/givebutter/campaigns",
              "/admin/givebutter/campaigns",
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
        discountCodes: {
          list: (campaignId: number, opts?: { accessToken?: string; signal?: AbortSignal }): Promise<unknown[]> =>
            (({ accessToken, signal }) =>
              this.adminV1OrEmbed(
                "GET",
                `/givebutter/campaigns/${campaignId}/discount-codes`,
                `/admin/givebutter/campaigns/${campaignId}/discount-codes`,
                accessToken,
                undefined,
                signal,
              ))(this.adminAccess(opts)),
          create: (
            campaignId: number,
            payload: { code: string; value: number; type: "percent" | "fixed"; expirationDate?: string },
            opts?: { accessToken?: string; signal?: AbortSignal },
          ): Promise<unknown> =>
            (({ accessToken, signal }) =>
              this.adminV1OrEmbed(
                "POST",
                `/givebutter/campaigns/${campaignId}/discount-codes`,
                `/admin/givebutter/campaigns/${campaignId}/discount-codes`,
                accessToken,
                payload,
                signal,
              ))(this.adminAccess(opts)),
        },
        tickets: {
          create: (
            campaignId: number,
            payload: { name: string; price: number; totalQuantity?: number },
            opts?: { accessToken?: string; signal?: AbortSignal },
          ): Promise<unknown> =>
            (({ accessToken, signal }) =>
              this.adminV1OrEmbed(
                "POST",
                `/givebutter/campaigns/${campaignId}/tickets`,
                `/admin/givebutter/campaigns/${campaignId}/tickets`,
                accessToken,
                payload,
                signal,
              ))(this.adminAccess(opts)),
        },
      },
    },
    members: {
      create: (
        payload: MemberCreatePayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<MemberCreateResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed("POST", "/members", "/admin/members", accessToken, payload, signal))(
          this.adminAccess(opts),
        ),

      update: (
        id: string,
        patch: MemberUpdatePayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<MemberUpdateResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PATCH",
            `/members/${encodeURIComponent(id)}`,
            `/admin/members/${encodeURIComponent(id)}`,
            accessToken,
            patch,
            signal,
          ))(this.adminAccess(opts)),

      deactivate: (
        id: string,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<MemberDeactivateResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PATCH",
            `/members/${encodeURIComponent(id)}`,
            `/admin/members/${encodeURIComponent(id)}`,
            accessToken,
            { status: "inactive" },
            signal,
          ))(this.adminAccess(opts)),
    },
    announcements: {
      /** Send an email blast to camp members (PLA-706). Requires admin Bearer token. */
      send: (
        payload: AnnouncementSendPayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<AnnouncementSendResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "POST",
            "/announcements/send",
            "/admin/announcements/send",
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),
    },
    dues: {
      /** Create a manual dues/payment record (PLA-708). Requires admin Bearer token. */
      create: (
        payload: DuesCreatePayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<DuesCreateResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed("POST", "/dues", "/admin/dues", accessToken, payload, signal))(this.adminAccess(opts)),

      /** Update a dues/payment record (PLA-708). Requires admin Bearer token. */
      update: (
        id: string,
        payload: DuesUpdatePayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<DuesUpdateResponse> =>
        (({ accessToken, signal }) =>
          this.adminV1OrEmbed(
            "PATCH",
            `/dues/${encodeURIComponent(id)}`,
            `/admin/dues/${encodeURIComponent(id)}`,
            accessToken,
            payload,
            signal,
          ))(this.adminAccess(opts)),

      /**
       * Per-member dues state for one event or camp year (PLA-1336, ADR-132). With no params, the
       * configured active camp year. V1-only — requires a member token.
       */
      status: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<MemberDuesStatus[]> => {
        if (!this.memberToken) throw new Error("dues.status requires withMember(token)");
        return request<{ data: MemberDuesStatus[] }>(
          buildUrl(this.baseUrl, "/admin/dues/status", params),
          this.auth,
          opts?.signal,
        ).then((r) => r.data);
      },
      /** Per-tier dues totals for one event or camp year (PLA-1336, ADR-132). V1-only — requires a member token. */
      summary: (params?: EventScopeParams, opts?: { signal?: AbortSignal }): Promise<DuesSummaryRow[]> => {
        if (!this.memberToken) throw new Error("dues.summary requires withMember(token)");
        return request<{ data: DuesSummaryRow[] }>(
          buildUrl(this.baseUrl, "/admin/dues/summary", params),
          this.auth,
          opts?.signal,
        ).then((r) => r.data);
      },
      /** Members who paid a given dues type, for one event or camp year (PLA-1336, ADR-132). V1-only — requires a member token. */
      payors: (
        params: { duesType: string } & EventScopeParams,
        opts?: { signal?: AbortSignal },
      ): Promise<DuesTypePayor[]> => {
        if (!this.memberToken) throw new Error("dues.payors requires withMember(token)");
        return request<{ data: DuesTypePayor[] }>(
          buildUrl(this.baseUrl, "/admin/dues/payors", params),
          this.auth,
          opts?.signal,
        ).then((r) => r.data);
      },
    },
    org: {
      /** Update camp configuration settings (PLA-709). Requires admin Bearer token. */
      update: (
        payload: OrgUpdatePayload,
        opts?: { accessToken?: string; signal?: AbortSignal },
      ): Promise<OrgUpdateResponse> =>
        (({ accessToken, signal }) => this.adminV1OrEmbed("PATCH", "/org", "/admin/org", accessToken, payload, signal))(
          this.adminAccess(opts),
        ),
    },
    scheduling: {
      availability: {
        /** Get interview availability for an interviewer (PLA-713). Requires admin Bearer token. */
        get: (
          interviewerId: string,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<GetAvailabilityResponse> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "GET",
              `/scheduling/availability/${encodeURIComponent(interviewerId)}`,
              `/admin/scheduling/availability/${encodeURIComponent(interviewerId)}`,
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
        /** Set interview availability for an interviewer (PLA-713). Requires admin Bearer token. */
        set: (
          interviewerId: string,
          payload: SetAvailabilityInput,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<SetAvailabilityResponse> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "PUT",
              `/scheduling/availability/${encodeURIComponent(interviewerId)}`,
              `/admin/scheduling/availability/${encodeURIComponent(interviewerId)}`,
              accessToken,
              payload,
              signal,
            ))(this.adminAccess(opts)),
      },
      calendar: {
        /** Get Google Calendar connection status for an interviewer (PLA-726). Requires admin Bearer. */
        status: (
          interviewerId: string,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<CalendarStatus> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "GET",
              `/scheduling/calendar/${encodeURIComponent(interviewerId)}/status`,
              `/admin/scheduling/calendar/${encodeURIComponent(interviewerId)}/status`,
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
        /** List available Google Calendars (PLA-726). Requires admin Bearer. */
        listCalendars: (
          interviewerId: string,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<{ calendars: GoogleCalendar[] }> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "GET",
              `/scheduling/calendar/${encodeURIComponent(interviewerId)}/calendars`,
              `/admin/scheduling/calendar/${encodeURIComponent(interviewerId)}/calendars`,
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
        /** Select which Google Calendar to use (PLA-726). Requires admin Bearer. */
        select: (
          interviewerId: string,
          payload: SelectCalendarInput,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<{ calendarId: string }> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "PUT",
              `/scheduling/calendar/${encodeURIComponent(interviewerId)}/select`,
              `/admin/scheduling/calendar/${encodeURIComponent(interviewerId)}/select`,
              accessToken,
              payload,
              signal,
            ))(this.adminAccess(opts)),
        /** Disconnect Google Calendar from interviewer (PLA-726). Requires admin Bearer. */
        disconnect: (
          interviewerId: string,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<{ disconnected: boolean }> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "POST",
              `/scheduling/calendar/${encodeURIComponent(interviewerId)}/disconnect`,
              `/admin/scheduling/calendar/${encodeURIComponent(interviewerId)}/disconnect`,
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
      },
      bookingTokens: {
        /** Create a booking token for an application's interview link (PLA-714). Requires admin Bearer token. */
        create: (
          payload: CreateBookingTokenInput,
          opts?: { accessToken?: string; signal?: AbortSignal },
        ): Promise<BookingToken> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed("POST", "/booking-tokens", "/admin/booking-tokens", accessToken, payload, signal))(
            this.adminAccess(opts),
          ),
        /** Get an existing booking token for an application (PLA-714). Requires admin Bearer token. */
        get: (applicationId: string, opts?: { accessToken?: string; signal?: AbortSignal }): Promise<BookingToken> =>
          (({ accessToken, signal }) =>
            this.adminV1OrEmbed(
              "GET",
              `/booking-tokens/${encodeURIComponent(applicationId)}`,
              `/admin/booking-tokens/${encodeURIComponent(applicationId)}`,
              accessToken,
              undefined,
              signal,
            ))(this.adminAccess(opts)),
      },
    },
  };

  // Public embed-booking endpoints (PLA-714). No auth — these are the
  // applicant-facing schedule surface using the hashed booking token.
  readonly schedule = {
    /** List available interview slots for a booking token (PLA-714). Public. */
    getSlots: (
      token: string,
      opts?: { signal?: AbortSignal },
    ): Promise<{ slots: { startsAt: string; endsAt: string }[] }> => {
      const url = `${this.embedBaseUrl}/api/embed/v1/schedule/${encodeURIComponent(token)}`;
      return fetch(url, { signal: opts?.signal }).then(async (res) => {
        if (!res.ok) throw await parseError(res);
        return res.json() as Promise<{ slots: { startsAt: string; endsAt: string }[] }>;
      });
    },
    /** Book an interview slot (PLA-714). Public. */
    book: (token: string, payload: BookSlotInput, opts?: { signal?: AbortSignal }): Promise<BookSlotResponse> => {
      const url = `${this.embedBaseUrl}/api/embed/v1/schedule/${encodeURIComponent(token)}/book`;
      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: opts?.signal,
      }).then(async (res) => {
        if (!res.ok) throw await parseError(res);
        return res.json() as Promise<BookSlotResponse>;
      });
    },
    /** Cancel an interview booking (PLA-714). Public. */
    cancel: (token: string, opts?: { signal?: AbortSignal }): Promise<BookSlotResponse> => {
      const url = `${this.embedBaseUrl}/api/embed/v1/schedule/${encodeURIComponent(token)}/cancel`;
      return fetch(url, { method: "POST", signal: opts?.signal }).then(async (res) => {
        if (!res.ok) throw await parseError(res);
        return res.json() as Promise<BookSlotResponse>;
      });
    },
    /** Reschedule an interview booking (PLA-714). Public. */
    reschedule: (
      token: string,
      payload: RescheduleInput,
      opts?: { signal?: AbortSignal },
    ): Promise<BookSlotResponse> => {
      const url = `${this.embedBaseUrl}/api/embed/v1/schedule/${encodeURIComponent(token)}/reschedule`;
      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: opts?.signal,
      }).then(async (res) => {
        if (!res.ok) throw await parseError(res);
        return res.json() as Promise<BookSlotResponse>;
      });
    },
  };
}

/** Convenience factory — equivalent to `new PlayaOSClient(opts)`. */
export function createClient(opts: ClientOptions): PlayaOSClient {
  return new PlayaOSClient(opts);
}
