// Types mirror the OpenAPI schemas defined in services/api/src/routes/v1/

/** Cursor-paginated list envelope returned by v1 list endpoints (PLA-779). */
export interface Paginated<T> {
  data: T[];
  /** Opaque cursor for the next page, or null when this is the last page. */
  nextCursor: string | null;
}

/**
 * Shared cursor-pagination request params for list methods. Declared as a `type`
 * (not an `interface`) so intersections like `{ year?: number } & PaginationParams`
 * stay assignable to `Record<string, …>` when serialized into a query string.
 */
export type PaginationParams = {
  /** Max rows to return (1-100, default 50). */
  limit?: number;
  /** Opaque cursor from a previous response's nextCursor. */
  cursor?: string;
};

/**
 * Event scope for event-scoped reads and writes (ADR-132). Send `eventId` for a canonical event.
 * Year handling is endpoint-specific during the ADR-132 rollout (`playa-0i3qp.11.3.x`): endpoints
 * that have adopted the contract resolve a `year` alone to at most one event and answer
 * 409 `EVENT_REQUIRED` with the candidate events when it matches several; endpoints that have
 * not adopted it yet still treat `year` as the legacy annual filter.
 *
 * Shifts have adopted it: `shifts.list`, `adminList`, `planner`, `mobile`, `memberView`, the date-keyed
 * `adminOperation` actions and the `adminWorkflow` publish action. `shifts.list` and `shifts.adminList`
 * with neither field keep the org-wide read (documented exception).
 */
export type EventScopeParams = {
  /** Legacy camp year. */
  year?: number;
  /** Canonical event ID. */
  eventId?: string;
};

export interface Member {
  id: string;
  firstName: string;
  lastName: string;
  name: string | null;
  email: string;
  phone?: string | null;
  role: string | null;
  status: string | null;
  orgId: string;
  createdAt: string | null;
  bio?: string | null;
  playaName?: string | null;
  socialMedia?: Record<string, unknown> | null;
  showSocialsInDirectory?: boolean;
  profilePhotoPath?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  yearJoined?: number | null;
  adminRoles?: string[] | null;
  isDeveloper?: boolean | null;
  burningManBefore?: boolean | null;
  // Admin-only projection of `GET /members/{id}` (PLA-1312): present only when
  // the caller is an admin. The camp's admin member editor edits the full
  // profile row; these are the editable fields the curated shape omits.
  referredByUserId?: string | null;
  birthday?: string | null;
  dietaryRestrictions?: string[] | null;
  otherAllergies?: string | null;
  hasEpipen?: boolean | null;
  tshirtSize?: string | null;
  teamInterests?: string[] | null;
  homeCity?: string | null;
  directoryNameDisplay?: string | null;
  isTestAccount?: boolean;
  /** Display-safe 747-alumni flag, shown on the camp directory (PLA-1189). */
  is747Alumni?: boolean;
  // List enrichment (PLA-1312): camp-year history + this year's attendance on
  // every member summary; `invitedAt` and the shelter fields are the admin
  // list projection (present only to an admin caller).
  yearsAttended?: number[];
  attendanceResponse?: string | null;
  invitedAt?: string | null;
  shelterWizardDone?: boolean | null;
  shelterAssignmentStatus?: "confirmed" | "pending" | null;
}

/**
 * `GET /members` list envelope. A cursor page plus `total` — the members table
 * uses offset mode (`limit` + `offset`) and needs the count for its pager
 * (PLA-1312); cursor callers can ignore it.
 */
export interface MembersListResponse extends Paginated<Member> {
  total: number;
}

export interface Application {
  id: string;
  userId: string;
  orgId: string;
  status: string | null;
  year: number;
  createdAt: string | null;
  updatedAt: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  submittedAt?: string | null;
  whyJoin?: string | null;
  howHeard?: string | null;
  shelterType?: string | null;
  burningManBefore?: boolean | null;
  customFields?: Record<string, unknown> | null;
  draftStep?: number | null;
  burningManExperience?: string | null;
  shelterMates?: string | null;
  ticketStatus?: string | null;
  buildAvailable?: boolean | null;
  buildArrival?: string | null;
  buildSkills?: string | null;
  strikeAvailable?: boolean | null;
  strikeDeparture?: string | null;
  strikeHelp?: string | null;
  agreesToPrinciples?: boolean | null;
  interviewScheduledAt?: string | null;
  interviewedAt?: string | null;
  decision?: string | null;
  rejectionReason?: string | null;
}

/** Approved-application count against the camp cap for a camp year (PLA-1328). */
export interface ApplicationCapacity {
  current: number;
  limit: number;
  atCapacity: boolean;
}

export interface ApplicationWorkflowCapabilities {
  transitions: { to: "approved" | "rejected" | "waitlisted" | "interviewed"; enabled: boolean; reason?: string }[];
  invite: { enabled: boolean; reason?: string };
  interviewNote: { enabled: boolean; reason?: string };
  annotations: { notes: boolean; tags: boolean; scores: boolean };
}

export interface ApplicationAdmin extends Application {
  /** Advisory server policy; writes remain authoritative. Absent on older servers. */
  workflowCapabilities?: ApplicationWorkflowCapabilities;
  /** Applicant phone from the joined profile (PLA-1322). */
  phone: string | null;
  /** Applicant birthday (YYYY-MM-DD) from the joined profile (PLA-1332). */
  birthday: string | null;
  /** Referrer profile when one was supplied, else null (PLA-1322). */
  referrer: { id: string; name: string | null } | null;
  /** Applicant-supplied social links (PLA-1332). */
  socials: string | null;
  /** Interviewer notes on the applicant (PLA-1332). */
  interviewerNotes: unknown[];
  /** Interview red flags on the applicant (PLA-1332). */
  interviewRedFlags: unknown[];
  tags: string[];
  referredByUserId: string | null;
  assignedInterviewerId: string | null;
  reviewedAt: string | null;
}

export interface AdminNotificationPrefs {
  shiftCoverageAlerts: boolean;
  applications: boolean;
  payments: boolean;
  shifts: boolean;
  logistics: boolean;
}

export interface MemberPreferences {
  emailMarketingOptIn: boolean;
  adminNotifications?: AdminNotificationPrefs;
}

export interface MemberDevice {
  id: string;
  token: string;
  platform: string;
  environment: string;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ImportantDate {
  slug?: string | null;
  id: string;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
  year: number;
  /** Canonical event the date belongs to (ADR-132); null for an annual camp date. */
  eventId?: string | null;
}

export type EventStatus = "draft" | "published" | "archived";

export interface EventSummary {
  id: string;
  name: string;
  status: EventStatus;
  startDate: string | null;
  endDate: string | null;
  timezone: string | null;
}

export interface SummerCampAttendee {
  profileId: string;
  nightsAttending: string[];
  isDayTripOnly: boolean;
  profile: { name: string | null; playaName: string | null; profilePhotoPath: string | null };
}

export interface SheetsSyncResult {
  year: number;
  /** The event exported, or null when a camp year was exported (ADR-132). */
  eventId: string | null;
  tabs: { name: string; rows: number }[];
}
export interface AdminWebhooksPage {
  logs: {
    id: string;
    provider: string;
    eventType: string;
    processingStatus: string | null;
    errorMessage: string | null;
    createdAt: string | null;
    processedAt: string | null;
    payload: unknown;
  }[];
  queueStatus: {
    queueName: string;
    queueDepth: number;
    maxReadCount: number;
    oldestEnqueuedAt: string | null;
    archivedCount: number;
    latestArchivedAt: string | null;
  }[];
}
export interface WebhookCandidate {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  signals: { name: "exact" | "partial" | "none"; phone: "exact" | "none" };
  score: number;
}
export type WebhookMatchSelection = { kind: "candidate"; profileId: string } | { kind: "email"; email: string };

export interface SummerCampEvent {
  id: string;
  name: string;
  year: number;
  startDate: string;
  endDate: string;
  location: string | null;
  description: string | null;
  tagline: string | null;
  maxAttendees: number | null;
  registrationDeadline: string | null;
  availableNights: string[];
  costPerNight: string | null;
  heroImageUrl: string | null;
  detailsMarkdown: string | null;
  itinerary: unknown;
  packingList: unknown;
  directionsUrl: string | null;
  directionsNotes: string | null;
  groupChatUrl: string | null;
  airbnbCostPerPerson: string | null;
  foodCostPerPerson: string | null;
}

export type SummerCampRsvpStatus = "pending" | "confirmed" | "cancelled";

export interface SummerCampRsvp {
  owesFood: boolean;
  amountPaid: string;
  id: string;
  eventId: string;
  status: SummerCampRsvpStatus;
  nightsAttending: string[];
  isDayTripOnly: boolean;
  dietaryRestrictions: string | null;
  notes: string | null;
}

export interface SummerCampRsvpInput {
  nightsAttending?: string[];
  isDayTripOnly?: boolean;
  dietaryRestrictions?: string | null;
  notes?: string | null;
}

export type PhotoExportJobStatus = "queued" | "processing" | "completed" | "failed";

/** Admin member-photo ZIP export job (PLA-1217). */
export interface PhotoExportJob {
  startedAt?: string | null;
  id: string;
  status: PhotoExportJobStatus;
  fileName: string;
  totalMembers: number;
  photosIncluded: number;
  photosMissing: number;
  photosFailed: number;
  fileSizeBytes: number | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface CreatePhotoExportInput {
  /** Canonical event (`events.id`) to export. Required since 0.58.0, which removed `year`. */
  eventId: string;
  attending?: "true" | "all";
  role?: string;
  status?: string;
  search?: string;
}

/** Member checklist completion for one item (PLA-1259). */
export interface OnboardingProgress {
  id: string;
  orgId: string;
  userId: string;
  itemId: string;
  eventId: string | null;
  year: number | null;
  completed: boolean | null;
}

/** A camp year with its per-year member/date counts (`GET /bookkeeping/years`, PLA-1345). */
export interface CampYearWithCounts {
  year: number;
  status: "planning" | "active" | "finalized";
  startedAt: string | null;
  finalizedAt: string | null;
  rolledFromYear: number | null;
  lessonsLearned: string | null;
  createdAt: string | null;
  orgId: string;
  memberCount: number;
  dateCount: number;
}

/** Ops-binder export preview counts (`GET /bookkeeping/export-preview`, PLA-1345). */
export interface BookkeepingExportPreview {
  year: number | null;
  /** The event counted, or null on the annual path (ADR-132). */
  eventId: string | null;
  memberCount: number;
  menuCount: number;
  shelterCount: number;
}

/** Financial rollup for an event or camp year (`GET /bookkeeping/summary`). Money fields are decimal strings. */
export interface BookkeepingSummary {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  revenue: string;
  paymentCount: number;
  budgetTotal: string;
  budgetSpent: string;
  vendorPaid: string;
  vendorOutstanding: string;
  vendorCount: number;
  memberCount: number;
}

/** Admin dashboard rollup (`GET /reports/dashboard`). */
export interface DashboardMetrics {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  asOf: string;
  totalHeadcount: number;
  memberCount: number;
  adminCount: number;
  pendingApplications: number;
  totalCollected: number;
  unpaidMembers: number;
  upcomingShifts: number;
  availableShelters: number;
  openInvites: number;
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  nextUpCount: number;
  nextUpTitle: string | null;
}

/** A build/strike availability row (`GET /reports/build-strike`, PLA-1343). */
export interface BuildStrikeReportRow {
  userId: string;
  name: string | null;
  email: string | null;
  isBuildWeek: boolean | null;
  isStrike: boolean | null;
  buildArrivalDate: string | null;
  departureDate: string | null;
  appBuildArrival: string | null;
  appBuildSkills: string | null;
  appStrikeDeparture: string | null;
  appStrikeHelp: string | null;
}

/** Logistics dashboard rollup (`GET /logistics/summary`, PLA-1342). */
export interface LogisticsSummary {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  buildWeekCount: number;
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  sapAllocated: number;
  sapAssigned: number;
  sapRemaining: number;
  peakAttendance: number;
  unsureDateCount: number;
  ticketGapCount: number;
  vehiclePassGapCount: number;
}

/** One day of the daily headcount view (`GET /logistics/headcount`). */
export interface DailyHeadcount {
  orgId: string | null;
  dateValue: string | null;
  totalPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
  dairyFree: number | null;
  nutAllergies: number | null;
  otherRestrictions: number | null;
  unknownDates: number | null;
  projectedPresent: number | null;
}

/** An attending member missing a travel date (`GET /logistics/unsure-dates`). */
export interface UnsureDateMember {
  id: string;
  orgId: string;
  userId: string;
  year: number;
  arrivalDate: string | null;
  departureDate: string | null;
}

/** RV amperage totals (`GET /logistics/breakdowns`). */
export interface RvAmperageTotal {
  orgId: string | null;
  amperage: string | null;
  rvCount: number | null;
  totalLengthFt: number | null;
}

/** Shelter-type distribution (`GET /logistics/breakdowns`). */
export interface ShelterTypeDistribution {
  orgId: string | null;
  shelterType: string | null;
  shelterCount: number | null;
  totalCapacity: number | null;
  currentOccupants: number | null;
}

/** T-shirt size totals (`GET /logistics/breakdowns`). */
export interface TshirtSizeTotal {
  orgId: string | null;
  size: string | null;
  count: number | null;
}

/** The three logistics breakdown views, bundled (`GET /logistics/breakdowns`). */
export interface LogisticsBreakdowns {
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  rvAmperage: RvAmperageTotal[];
  shelterTypes: ShelterTypeDistribution[];
  tshirtSizes: TshirtSizeTotal[];
}

export interface OnboardingChecklistCategory {
  id: string;
  name: string;
  sortOrder: number | null;
}

/** A camp onboarding checklist template item (PLA-1340 adds `priority`). */
export interface OnboardingChecklistItem {
  id: string;
  orgId: string;
  name: string;
  notes: string | null;
  /** must | nice | optional | na */
  priority: string | null;
  firstTimerOnly: boolean | null;
  sortOrder: number | null;
  category: OnboardingChecklistCategory | null;
}

/** A member's own checklist item for a camp year (PLA-1340). */
export interface MemberCustomChecklistItem {
  id: string;
  orgId: string;
  userId: string;
  categoryId: string;
  name: string;
  completed: boolean | null;
  eventId: string | null;
  year: number | null;
}

export interface DuesStatus {
  userId: string | null;
  year: number | null;
  paymentStatus: string | null;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string | null;
  /** Event the row is for; absent on the annual path (ADR-132). */
  eventId?: string | null;
}

/** Per-member dues state from `member_dues_status` (PLA-1336). */
export interface MemberDuesStatus {
  userId: string | null;
  name: string | null;
  email: string | null;
  memberStatus: string | null;
  year: number | null;
  hasPaidBaseDues: boolean | null;
  hasPaidRvDues: boolean | null;
  rvType: string | null;
  totalPaid: string | null;
  totalDonations: string | null;
  ownsRvShelter: boolean | null;
  rvAmperage: number | null;
  attendanceResponse: string | null;
  /** Whether the member has ever signed in (PLA-1343). */
  hasLoggedIn: boolean | null;
  /** Event the row is for; absent or null on the annual path (ADR-132). */
  eventId?: string | null;
  /** Event participation status; absent or null on the annual path. */
  participationStatus?: string | null;
}

/** Per-tier dues totals from `dues_summary` (PLA-1336). */
export interface DuesSummaryRow {
  year: number | null;
  duesType: string | null;
  displayName: string | null;
  tierPrice: string | null;
  memberCount: number | null;
  totalCollected: string | null;
  paymentCount: number | null;
}

/** A member who paid a given dues type (PLA-1336). */
export interface DuesTypePayor {
  id: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  amount: string | null;
  paidAt: string | null;
}

/** Operational email send log row (`GET /audit/email-logs`, PLA-1338). */
export interface EmailLog {
  id: string;
  orgId: string;
  userId: string | null;
  /** Recipient display name, joined from the profile (PLA-1338). */
  userName: string | null;
  emailType: string;
  subject: string;
  status: string;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
}

/** Inbound webhook delivery log row (`GET /audit/webhook-logs`). */
export interface WebhookLog {
  id: string;
  orgId: string;
  provider: string;
  eventType: string;
  processingStatus: string | null;
  errorMessage: string | null;
  createdAt: string | null;
}

export interface ShiftSignup {
  id: string;
  userId: string;
  status: string | null;
  role: string | null;
  canceledAt?: string | null;
  waitlistedAt?: string | null;
}

export interface ShiftType {
  id: string;
  name: string;
  description: string | null;
}

export interface Shift {
  /** Server-owned self-service time window only; publication and capacity are separate. */
  selfServiceOpen?: boolean;
  /** Effective capacity for self-service signup; independent of mobile/admin policies. */
  selfSignupCapacity?: number;
  id: string;
  orgId: string;
  shiftDate: string;
  year: number;
  /** Canonical event the shift belongs to; null on the annual (untagged) calendar (ADR-132). */
  eventId: string | null;
  startTime: string | null;
  endTime: string | null;
  maxSlots: number | null;
  isPublished: boolean | null;
  shiftType: ShiftType | null;
  shiftSignups: ShiftSignup[];
}

export interface AdminShift extends Shift {
  notes: string | null;
  shiftType: (ShiftType & { durationHours: string | null }) | null;
  shiftSignups: Array<
    ShiftSignup & {
      forceAssigned: boolean | null;
      canceledAt: string | null;
      waitlistedAt: string | null;
      member: { id: string; name: string | null; dietaryRestrictions: string[] | null } | null;
    }
  >;
}

export interface AdminShiftType extends ShiftType {
  durationHours: string | null;
}

export interface AdminShelter {
  id: string;
  orgId: string;
  /** Camp-year label; event shelters carry the resolved event's year. */
  year: number;
  /** Event the shelter belongs to; null for an annual shelter. */
  eventId: string | null;
  name: string | null;
  shelterType: string;
  ownerUserId: string | null;
  ownerName: string | null;
  maxOccupants: number | null;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  shelterLengthFt: string | null;
  shelterWidthFt: string | null;
  shelterHeightFt: string | null;
  needsPower: boolean | null;
  needsPumping: boolean | null;
  shelterDescription: string | null;
  mapX: number | null;
  mapY: number | null;
  members: Array<{
    id: string;
    shelterId: string;
    userId: string;
    isOwner: boolean | null;
    status: string | null;
    member: { id: string; name: string | null } | null;
  }>;
}

/** An organization-owned event, as listed on `GET /org` (ADR-132). */
export interface OrgEvent {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published" | "archived";
  startDate: string | null;
  endDate: string | null;
}

export interface OrgConfig {
  /** Canonical branding fields; absent on older API deployments. */
  tagline?: string | null;
  description?: string | null;
  /**
   * @deprecated Display and legacy use only: the configured active camp year, else the current
   * calendar year. Not an event scope (ADR-132); send `eventId` or an explicit `year` instead.
   */
  activeCampYear: number;
  /** Actual configured active camp year; absent on older API deployments. Never a calendar fallback. */
  configuredActiveCampYear?: number | null;
  /** The organization's events, ordered by start date; absent on older API deployments (ADR-132). */
  events?: OrgEvent[];
  id: string;
  name: string;
  slug: string;
  preset: string | null;
  customDomain: string | null;
  settings: Record<string, unknown> | null;
  features: Record<string, unknown> | null;
  logoUrl: string | null;
}

export type CommitmentDataType = "integer" | "boolean";
export type CommitmentValue = number | boolean;

/** An admin-configured commitment definition (per org + year) the apply form renders. */
export interface Commitment {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  dataType: CommitmentDataType;
  minValue: number | null;
  maxValue: number | null;
}

export interface CommitmentsListResponse {
  commitments: Commitment[];
}

export type ApplicationStatus =
  | "draft"
  | "pending"
  | "invite_sent"
  | "interview_scheduled"
  | "interviewed"
  | "approved"
  | "waitlisted"
  | "rejected"
  | "spam";

export type MemberRole = "member" | "admin" | "applicant" | "super_admin";

export interface PaymentPageResponse {
  provider: "givebutter" | "crowded";
  url: string;
  modalSupported: boolean;
}

export interface Contact {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
  status: string | null;
}

export interface NotificationLog {
  id: string;
  orgId: string;
  userIds: string[];
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  status: string | null;
  sentAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface PaymentLedgerRow {
  id: string;
  memberId: string | null;
  amount: string;
  type: "dues" | "payment";
  provider: "givebutter" | "crowded" | null;
  status: string | null;
  timestamp: string | null;
}

export interface Account {
  id: string;
  [key: string]: unknown;
}

export interface CampDocument {
  externalUrl?: string | null;
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  documentType: string;
  /** JSONB content; HTML document bodies are represented as strings. */
  content: unknown;
  filePath: string | null;
  deadline: string | null;
  isActive: boolean | null;
  requiresEsignature: boolean | null;
  year: number;
  /** Canonical event the document belongs to (ADR-132); null for an annual camp document. */
  eventId?: string | null;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminCampDocument extends CampDocument {
  signatureCount: number;
}

/** Result of signing a camp document (PLA-1258). */
export interface CampDocumentSignature {
  id: string;
  signedAt: string | null;
  signedPdfPath: string | null;
}

export interface AdminDocumentSignature {
  id: string;
  documentId: string;
  signedAt: string | null;
  signedPdfPath: string | null;
  signatureImagePath: string | null;
  signerName: string | null;
  profile: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    playaName: string | null;
  } | null;
}

export interface CampDocumentSignaturesResponse extends Paginated<AdminDocumentSignature> {}

export interface Shelter {
  id: string;
  name: string | null;
  shelterType: string;
  ownerUserId: string | null;
  /** Camp-year label; event shelters carry the resolved event's year. */
  year: number;
  /** Event the shelter belongs to; null for an annual shelter. */
  eventId: string | null;
  maxOccupants: number | null;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  shelterLengthFt: string | null;
  shelterWidthFt: string | null;
  shelterHeightFt: string | null;
  needsPower: boolean | null;
  needsPumping: boolean | null;
  shelterDescription: string | null;
  mapX: number | null;
  mapY: number | null;
  orgId: string;
  createdAt: string | null;
}

export interface Bike {
  id: string;
  bikeId: string;
  status: string;
  orgId: string;
}

export interface AdminBikeInventory {
  id: string;
  bikeId: string;
  typeId: string;
  status: string;
  currentRenterId: string | null;
  notes: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  ownershipType: "camp_owned" | "member_stored" | null;
  ownerId: string | null;
  orgId: string;
  bikeType: { name: string } | null;
  currentRenter: { name: string | null } | null;
}

export interface AdminBikeType {
  id: string;
  name: string;
}

export interface AdminBikeRental {
  id: string;
  memberId: string;
  bikeId: string | null;
  typeId: string;
  year: number;
  /** The rental's event, or null for an annual or legacy rental. */
  eventId: string | null;
  status: string;
  waiverSignedAt: string | null;
  waiverDocumentId: string | null;
  paymentTransactionId: string | null;
  depositPaid: boolean | null;
  depositAmount: string | null;
  checkedOutAt: string | null;
  checkedOutBy: string | null;
  returnedAt: string | null;
  returnedTo: string | null;
  depositStatus: string | null;
  damageNotes: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  orgId: string;
  member: { name: string | null; email: string | null } | null;
  bikeType: { name: string } | null;
  bike: { bikeId: string } | null;
}

export interface MemberTag {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  orgId: string;
  createdAt: string | null;
}

export interface MemberTagWithMemberCount extends MemberTag {
  memberCount: number;
}

export interface MemberTagAssignment {
  memberId: string;
  tagId: string;
  tag: {
    id: string;
    name: string;
    color: string | null;
  };
}

export interface MemberGroup {
  id: string;
  name: string | null;
  leaderProfileId: string | null;
  leaderName: string | null;
  leaderEmail: string | null;
  memberCount: number;
  createdAt: string | null;
}

export interface MemberGroupRosterRow {
  membershipId: string;
  profileId: string;
  role: string;
  status: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profileStatus: string | null;
}

// Zod-free wire mirror of `applicationSchema` (./applications-schema.ts). This
// interface keeps the root entrypoint free of zod imports and runtime validation;
// consumers that need runtime validation import the schema from the
// `@playaos/api-client/schemas` subpath (zod is an optional peer dependency).
// The two are locked together by a compile-time guard in applications-schema.test.ts.
export interface ApplicationCreatePayload {
  /** Stable opaque UUID for exact-payload receipt recovery; never reuse for changed answers. */
  submission_id?: string;
  /**
   * The event to apply to. Required only when the active camp year has several events: the server
   * answers 409 EVENT_REQUIRED with the candidates, and the retry sends one of them (ADR-132).
   */
  event_id?: string;
  acknowledged_expectations?: true;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  referral_code?: string;
  socials?: string;
  birthday?: string;
  hometown?: string;
  how_heard?: string;
  burning_man_before?: "yes" | "no";
  burning_man_years?: string;
  shelter_type?: "joining_rv" | "bringing_rv" | "shiftpod_tent" | "car" | "truck" | "van" | "unsure";
  shelter_mates?: string;
  ticket_status?: "looking" | "have_ticket" | "unsure";
  build_available?: boolean;
  build_skills?: string;
  strike_available?: boolean;
  strike_help?: string;
  about_yourself?: string;
  agrees_to_principles?: true;
  /** commitmentId → value (integer or boolean per the commitment dataType), collected at apply (PLA-682). */
  commitments?: Record<string, number | boolean>;
  custom_fields?: Record<string, unknown>;
}

export interface ApplicationCreateResponse {
  applicationId: string;
  status: string;
  /** Original accepted camp year. */
  year?: number;
  /** Present for opted-in submissions; only false authorizes fresh delivery side effects. */
  replayed?: boolean;
  /**
   * Proof of this submission for signing its waiver without a Bearer (`waivers.sign`), valid 24h.
   * Absent when the server has no signing key configured, in which case anonymous signing is refused.
   */
  signingToken?: string;
}

// --- Admin write APIs (PLA-489) -------------------------------------------
// Bearer-authenticated admin endpoints under /api/embed/v1/admin/*. The admin
// token is a Supabase JWT (profile_role admin/super_admin), passed as
// `accessToken` — the same mechanism as `applications.create`.

export interface ApplicationTransitionPayload {
  to: ApplicationStatus;
  rejectionReason?: string;
  /** When true, sends a templated email to the applicant (PLA-710). */
  notify?: boolean;
}

export interface ApplicationTransitionResponse {
  applicationId: string;
  status: ApplicationStatus;
}

export interface MemberCreatePayload {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  role?: "member" | "admin" | "super_admin";
  status?: string;
}

export interface MemberCreateResponse {
  profileId: string;
}

export interface MemberUpdatePayload {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
}

export interface MemberUpdateResponse {
  profileId: string;
}

export interface MemberDeactivateResponse {
  profileId: string;
  status: "inactive";
}

// PLA-488: waiver embed surface.
// NOTE: WaiverSection / WaiverContent intentionally duplicated from
// src/lib/waivers/types.ts until the shared-package decision lands.
// TODO(PLA-XXX): replace with shared waivers-schema import.

export interface WaiverSection {
  format?: "html" | "text";
  id: string;
  heading: string;
  body: string;
  required: boolean;
}

export interface WaiverContent {
  title: string;
  sections: WaiverSection[];
  effectiveDate?: string;
  orgFields?: {
    campName?: string;
    eventYear?: number;
  };
}

export interface Waiver {
  id: string;
  version: number;
  name: string;
  year: number;
  content: WaiverContent;
}

export interface WaiverStatus {
  waiverId: string;
  version: number;
  signed: boolean;
  signedAt: string | null;
  signatureId: string | null;
}

export interface WaiverSignPayload {
  waiverId: string;
  applicationId: string;
  signerName: string;
  /** base64 PNG data URL — required (drawn-canvas signature). */
  signatureImageData: string;
}

export interface WaiverSignResponse {
  signatureId: string;
}

export interface ApplicationNote {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}

export interface ApplicationScore {
  adminId: string;
  adminName: string | null;
  value: number;
  updatedAt: string;
}

export interface ApplicationAnnotations {
  notes: ApplicationNote[];
  tags: string[];
  scores: ApplicationScore[];
}

// --- Announcements (PLA-706) ------------------------------------------------

export interface AnnouncementSendPayload {
  subject: string;
  body: string;
  filters?: {
    role?: string;
    status?: string;
    shiftTypeId?: string;
  };
  dryRun?: boolean;
}

export interface AnnouncementSendResponse {
  sent: number;
  recipients: { name: string | null; email: string }[];
}

// --- Admin Dues CRUD (PLA-708) --------------------------------------------

export interface DuesCreatePayload {
  userId: string;
  amount: number;
  paymentMethod?: string;
  duesCollectionId?: string;
  /**
   * ADR-132: only checks that `duesCollectionId` belongs to this event (or to `year` with no
   * event). Both transports read this spelling.
   */
  eventId?: string;
  year?: number;
}

export interface DuesCreateResponse {
  paymentId: string;
}

export interface DuesUpdatePayload {
  amount?: number;
  paymentStatus?: string;
  paymentMethod?: string;
}

export interface DuesUpdateResponse {
  paymentId: string;
}

// --- Admin Org Settings (PLA-709) ------------------------------------------

export interface OrgUpdatePayload {
  name?: string;
  logoUrl?: string | null;
  tagline?: string | null;
  description?: string | null;
  settings?: Record<string, unknown> | null;
  features?: Record<string, unknown> | null;
}

export interface OrgUpdateResponse {
  orgId: string;
}

// --- Application Audit Log (PLA-712) ---------------------------------------

export interface ApplicationEvent {
  id: string;
  applicationId: string;
  actorId: string | null;
  actorName: string | null;
  /**
   * Mirrors `APPLICATION_AUDIT_ACTIONS` in `@playa-os/portal-data`, except that
   * the server's `status_changed` is surfaced as `status_change` for backwards
   * compatibility with the original embed shape. `tags_updated` and `score_set`
   * predate that vocabulary and are kept so existing consumers still compile.
   *
   * Widening the server list without widening this union lets a value escape
   * the declared type through the cast in `client.ts` — see PLA-1199.
   */
  type:
    | "status_change"
    | "note_added"
    | "tags_updated"
    | "score_set"
    | "message_sent"
    | "message_received"
    | "approved"
    | "rejected"
    | "waitlisted"
    | "interview_invite_sent"
    | "interview_scheduled_manually"
    | "interview_completed"
    | "interviewer_assigned"
    | "red_flag_added"
    | "referrer_updated";
  timestamp: string;
  fromStatus?: string | null;
  toStatus?: string;
  metadata?: Record<string, unknown>;
}

export interface ApplicationHistoryResponse {
  events: ApplicationEvent[];
}

// --- Interview Scheduling (PLA-713) -----------------------------------------

export interface AvailabilityWindow {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface SetAvailabilityInput {
  windows: AvailabilityWindow[];
}

/** Response from GET /scheduling/availability/{id}. */
export interface GetAvailabilityResponse {
  windows: AvailabilityWindow[];
}

/** Response from PUT /scheduling/availability/{id}. */
export interface SetAvailabilityResponse {
  windows: { count: number };
}

// --- Interview Booking Tokens + Schedule (PLA-714) -------------------------

export interface CreateBookingTokenInput {
  applicationId: string;
  bookingLinkId: string;
  expiresAt?: string;
}

export interface BookingToken {
  id: string;
  applicationId: string;
  token: string;
  url: string;
  expiresAt: string | null;
  createdAt: string | null;
}

export interface AvailableSlot {
  startsAt: string;
  endsAt: string;
  interviewerName?: string;
}

export interface BookSlotInput {
  slotUtcStart: string;
  name: string;
  email: string;
  interviewerId?: string;
  timezone?: string;
}

export interface BookSlotResponse {
  bookingId: string;
  applicationStatus: string;
}

export interface RescheduleInput {
  slotUtcStart: string;
  interviewerId?: string;
  timezone?: string;
}

// --- Scheduling Calendar OAuth (PLA-726) ------------------------------------

export interface CalendarStatus {
  connected: boolean;
  provider: string;
  calendarId: string | null;
  calendarName?: string | null;
}

export interface GoogleCalendar {
  id: string;
  summary: string;
  primary?: boolean;
}

export interface SelectCalendarInput {
  calendarId: string;
  calendarName?: string;
}

// --- Camp-scoped packing (PLA-1197) ----------------------------------------

/** Per-member status for one packing item. Mirrors `PACKING_ITEM_STATUSES`. */
export type PackingItemStatus = "have" | "need" | "nope" | "packed" | "camp_has";

/** Which layer a resolved row came from (ADR-071). */
export type PackingLayer = "global" | "camp" | "personal";

/**
 * One row of the resolved list. Identity is `slug`, never a row uuid — the
 * curated base is regenerated wholesale and uuids do not survive it (ADR-071).
 */
export interface PackingItem {
  slug: string;
  category: string;
  name: string;
  notes: string | null;
  shelters: string[];
  qty: number | null;
  unit: string | null;
  source: string | null;
  contested: string | null;
  sortOrder: number;
  /** Base-layer rows only — which packing-template source this came from. */
  sourceList?: string;
  layer: PackingLayer;
  status: string | null;
  /** The member's own annotation. Distinct from the item's `notes`. */
  memberNotes: string | null;
  containerId: string | null;
  containerName: string | null;
}

export interface PackingListResponse {
  items: PackingItem[];
  year: number;
}

/** A row in the member's personal layer. These are user-owned, so keyed by uuid. */
export interface PackingPersonalItem {
  id: string;
  catalogItemId: string | null;
  name: string;
  category: string;
  tags: string[];
  qty: number;
  unit: string | null;
  status: string;
  containerId: string | null;
  notes: string | null;
}

/**
 * Camp packing-layer row (PLA-1204). Published identity is `slug`
 * (`overrides_slug`, or `camp:<uuid>` when standalone) — not the row uuid alone.
 */
export interface PackingCampItem {
  slug: string;
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  notes: string | null;
  sortOrder: number;
  overridesSlug: string | null;
}

export interface PackingCampCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PackingCampCategoryInput {
  name: string;
  sortOrder?: number;
}

export interface PackingCampAdminItem extends PackingCampItem {
  /** Members with saved packing status for this item in the requested camp year. */
  usageCount: number;
}

export interface PackingCampAdminList {
  categories: PackingCampCategory[];
  items: PackingCampAdminItem[];
  year: number;
}

export interface UpsertPackingCampItemInput {
  slug: string;
  name: string;
  category: string;
  notes?: string | null;
  sortOrder?: number;
}

// --- SAP (Special Access Pass — early/overnight vehicle arrival) (PLA-1202) --

/**
 * Allocation summary for one scope (ADR-132). `year` is the camp-year label; `eventId` is the event
 * the rows belong to, or null on the legacy annual path.
 */
export interface SapAllocation {
  year: number;
  eventId: string | null;
  totalAllocated: number;
  notes: string | null;
  totalAssigned: number;
}

export interface UpdateSapAllocationInput extends EventScopeParams {
  totalAllocated: number;
  notes?: string | null;
}

export interface SapDayAllocation {
  id: string;
  year: number;
  eventId: string | null;
  accessDate: string;
  slotsAvailable: number;
  notes: string | null;
}

export interface UpsertSapDayAllocationInput extends EventScopeParams {
  accessDate: string;
  slotsAvailable: number;
  notes?: string | null;
}

export interface SapAssignment {
  id: string;
  userId: string;
  year: number;
  eventId: string | null;
  sapNumber: string | null;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  notes: string | null;
}

/** With an event scope, `userId` must be a participant of that event. */
export interface CreateSapAssignmentInput extends EventScopeParams {
  userId: string;
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

/** A scope, when sent, must match the assignment's own event or year. */
export interface UpdateSapAssignmentInput extends EventScopeParams {
  assignmentId: string;
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

// --- DustJunkie bike rentals (PLA-1180) --------------------------------------

/** How the rental reaches the member. The server defaults to `camp_delivery`. */
export type BikeRentalDeliveryMode = "individual_pickup" | "camp_delivery";

export type BikeRentalFramePreference = "standard" | "step-through";

export interface BikeRentalCatalogItem {
  /** Customer-facing option label. Send it back as `model` when requesting a bike. */
  model: string;
  /** DustJunkie bike_type behind the option. */
  bikeType: string;
  framePreference: BikeRentalFramePreference;
  /** Per-rental price. */
  price: number;
  /** Refundable security deposit for this bike type. */
  deposit: number;
  /** Transport fee for the requested delivery mode; 0 for pickup. */
  transportFee: number;
  /** Display estimate: price + deposit + transportFee. DustJunkie sets the amount it actually charges. */
  estimatedTotal: number;
  /** Bikes of this type tracked in the delivery pool, in any status. */
  totalCount: number;
  /** Bikes of this type ready to ride; 0 means sold out. */
  ready: number;
}

export interface BikeRentalCatalogResponse {
  items: BikeRentalCatalogItem[];
}

export interface BikeRentalWaiver {
  /** Waiver version recorded with every request. */
  version: string;
  /** Full rental agreement and liability waiver. */
  text: string;
  /** Every box must be accepted to submit a request. */
  checkboxes: string[];
}

/** Body of `POST /bike-rentals/requests`. The request is always for the acting member. */
export interface BikeRentalRequestInput {
  /** A `model` from `bikeRentals.catalog()`. */
  model: string;
  firstName: string;
  lastName: string;
  /** Must contain at least 10 digits. */
  phone: string;
  billingStreet: string;
  billingCity: string;
  billingState: string;
  billingPostalCode: string;
  billingCountry: string;
  /** The member accepted the waiver and all of its checkboxes. */
  agreementConfirmed: true;
}

export interface BikeRentalRequestResult {
  /** DustJunkie's id for the pending request. */
  requestId: string | null;
  status: string | null;
  /** True when this matched an earlier request within the short dedupe window (ADR-091). */
  duplicate?: boolean;
}

export interface BikeRentalReservation {
  id: string;
  name: string;
  email: string | null;
  reservationType: string | null;
  /** Bike description parsed from DustJunkie's notes. */
  bikeSummary: string | null;
  paymentAmount: number | null;
  paymentStatus: string | null;
  rentalStatus: string | null;
  waiverStatus: string | null;
  depositStatus: string | null;
  deliveryType: string | null;
  reservedAt: string | null;
}

export interface BikeRentalReservationListResponse {
  items: BikeRentalReservation[];
}

export interface BikeRentalInterestedMember {
  userId: string;
  name: string | null;
  email: string | null;
  bikeTypePreference: string | null;
  arrivalDate: string | null;
  /** No email on file, so no reservation can ever match. */
  unmatchable: boolean;
}

export interface BikeRentalInterestedNotReservedResponse {
  /** Camp year of the list; for an event, its start year. */
  year: number;
  /** Event the list is for; null on the annual path. */
  eventId: string | null;
  items: BikeRentalInterestedMember[];
}

/** Email template registry entry (PLA-1265). */
export interface EmailTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  /** Rendered in code, not editable in Resend. */
  codeOnly: boolean;
}

/** Email delivery retry row (PLA-1265). Content columns are not exposed. */
export interface EmailRetry {
  id: string;
  emailLogId: string | null;
  recipientAddress: string;
  status: string;
  retryCount: number;
  nextRetryAt: string | null;
  lastSmtpCode: number | null;
  lastSmtpMessage: string | null;
  failureClass: string | null;
  emailType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface EmailRetryCount {
  status: string;
  total: number;
}

export interface EmailRetryListResponse {
  data: EmailRetry[];
  counts: EmailRetryCount[];
}

/** A short-lived download URL for the member's copy of a document (PLA-1258). */
export interface CampDocumentDownloadUrl {
  url: string;
  /** True when the URL points at the member's signed PDF rather than the source file. */
  signed: boolean;
}

export interface MeetingRsvp {
  id: string;
  userId: string;
  user: { id: string; name: string | null } | null;
}

export interface MeetingDateOption {
  id: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  rsvps: MeetingRsvp[];
}

export interface Meeting {
  id: string;
  orgId: string;
  year: number;
  /** Canonical event the meeting belongs to (ADR-132); null for an annual camp meeting. */
  eventId?: string | null;
  title: string;
  description: string | null;
  isMandatory: boolean;
  targetGroup: string;
  isActive: boolean;
  createdAt: string;
  dateOptions: MeetingDateOption[];
}

/** With neither `year` nor `eventId`, the meeting joins the active camp year (ADR-132). */
export interface CreateMeetingInput extends EventScopeParams {
  notifyMembers?: boolean;
  title: string;
  description?: string | null;
  isMandatory: boolean;
  targetGroup: "all_members" | "admins" | "virgin_burners";
  dateOptions: Array<{ startsAt: string; endsAt?: string | null; location?: string | null }>;
}

export interface MeetingListResponse {
  data: Meeting[];
  nextCursor: string | null;
}

export type ScholarshipStatus = "assigned" | "used" | "expired";

export interface Scholarship {
  id: string;
  orgId: string;
  userId: string;
  eventId: string | null;
  year: number | null;
  promoCode: string;
  discountAmount: string;
  reason: string | null;
  status: ScholarshipStatus;
  usedAt: string | null;
  discountCodeId: string | null;
}

export interface CreateScholarshipInput {
  /**
   * Givebutter-managed code. Scoped like any create: on an event it maps to the event's Base Dues
   * tier and needs a published event the member takes part in (else 409 CONFLICT).
   */
  providerManaged?: boolean;
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  /**
   * Legacy camp year (ADR-132). A year with one event creates an event scholarship; a year with
   * several is 409 `EVENT_REQUIRED`. With neither field, the camp's configured active year.
   */
  year?: number;
  /** Canonical event ID. When sent with `year`, both must agree (else 400). */
  eventId?: string;
}

export type TicketStatus = "have_ticket" | "need_ticket" | "step_enrolled" | "low_income_approved";

export interface AdminTicketRow extends Ticket {
  /** Event rows: the participation status (e.g. `confirmed`, `pending`). Null for annual rows. */
  participationStatus: string | null;
  /** Event rows: the participation's attendance response. Null for annual rows. */
  attendanceResponse: string | null;
  vehiclePassStatus: VehiclePassStatus | null;
  vehiclePassConfirmation: string | null;
  member: { id: string; name: string | null; email: string | null } | null;
}

export interface Ticket {
  /** Annual rows: the member_camp_years id (usable with `update`). Event rows: the event participation id. */
  id: string;
  orgId: string;
  userId: string;
  year: number;
  /** The event this row belongs to; null for an annual row (ADR-132). */
  eventId: string | null;
  ticketStatus: string | null;
  ticketConfirmationNumber: string | null;
  ticketNotes: string | null;
  hasWillCallTicket: boolean | null;
}

export interface TicketUpdateInput {
  ticketStatus?: TicketStatus | null;
  ticketConfirmationNumber?: string | null;
}

export type VehiclePassStatus = "need_pass" | "have_pass" | "not_needed";

export interface VehiclePass {
  /** Annual rows: the member_camp_years id (usable with `update`). Event rows: the event participation id. */
  id: string;
  orgId: string;
  userId: string;
  year: number;
  /** The event this row belongs to; null for an annual row (ADR-132). */
  eventId: string | null;
  vehiclePassStatus: VehiclePassStatus | null;
  vehiclePassConfirmation: string | null;
}

export interface VehiclePassUpdateInput {
  vehiclePassStatus?: VehiclePassStatus | null;
  vehiclePassConfirmation?: string | null;
}

/** Self-only fields needed to enter the member portal; never includes auth/provider tokens. */
export interface MemberSelfProfile {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  isDeveloper: boolean | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  dietaryRestrictions: string[] | null;
  tshirtSize: string | null;
  profilePhotoPath: string | null;
  onboardingPasswordDone: boolean | null;
  playaName: string | null;
  homeCity: string | null;
  bio: string | null;
  referralCode: string | null;
  otherAllergies: string | null;
  hasEpipen: boolean | null;
}

export type MemberGateId = "attendance" | "account" | "documents" | "profile" | "shelter";
export interface MemberGateStep {
  id: MemberGateId;
  status: "complete" | "pending" | "not_applicable";
  skippable: boolean;
  requirements: { id: string; complete: boolean }[];
}
export interface MemberGatePlan {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  steps: MemberGateStep[];
  nextGate: MemberGateId | null;
  remainingCount: number;
  totalCount: number;
}

export interface MemberBootstrap {
  gates: MemberGatePlan;
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  profile: MemberSelfProfile;
  campYear: {
    transportMode: string | null;
    attendanceResponse: string | null;
    shelterWizardDone: boolean | null;
  } | null;
  confirmedShelterAssignment: { id: string } | null;
  /** Renderable unsigned documents for the current documents gate; other gates use requirements only. */
  unsignedDocuments: Array<{
    id: string;
    name: string;
    description: string | null;
    content: string | WaiverContent | null;
    filePath: string | null;
    externalUrl: string | null;
  }>;
}

/** Acting member's dues flags and payment history for one event or camp year (ADR-132). */
export interface MemberPaymentsOverview {
  year: number;
  /** The event read, or null on the annual path. */
  eventId: string | null;
  duesStatus: {
    hasPaidBaseDues: boolean;
    hasPaidRvDues: boolean;
    ownsRvShelter: boolean;
    rvAmperage: number | null;
    rvType: string | null;
    totalPaid: number;
  };
  payments: Array<{
    id: string;
    amount: number;
    paymentMethod: string | null;
    paymentStatus: string | null;
    paymentDate: string | null;
  }>;
  donationWidgetId: string | null;
}

export interface MemberDashboard {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  profile: MemberSelfProfile;
  gateInput: {
    hasPaidBaseDues: boolean;
    hasPaidRvDues: boolean;
    ownsRvShelter: boolean;
    hasSignedWaiver: boolean;
    arrivalDate: string | null;
    departureDate: string | null;
    rvLengthFt: number | null;
    rvAmperage: number | null;
    name: string | null;
    phone: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    dietaryRestrictions: string[] | null;
    /** False when the event has kitchen management disabled: the dietary requirement does not apply. */
    dietaryApplicable?: boolean;
    tshirtSize: string | null;
    /** False when the event has camp logistics disabled: the shirt-size requirement does not apply. */
    tshirtSizeApplicable?: boolean;
    transportMode: string | null;
    isAdmin: boolean;
    hasInterviewerSetup: boolean;
    hasProfilePhoto: boolean;
  };
  pendingDocuments: Array<{ id: string; name: string }>;
  hasShelterAssignment: boolean;
  upcomingShiftCount: number;
  importantDates: Array<{ id: string; title: string; date: string }>;
  upcomingMeetings: Array<{
    id: string;
    title: string;
    isMandatory: boolean;
    earliestDate: string;
    hasRsvped: boolean;
  }>;
  campSettings: Record<string, string>;
  yearsAttended: number[];
}

export interface MemberOnboardingUpdate {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  dietaryRestrictions?: string[];
  tshirtSize?: string | null;
  bikeRentalInterest?: boolean | null;
  onboardingPasswordDone?: true;
  transportMode?:
    | "personal_vehicle"
    | "rv"
    | "burner_bus"
    | "rideshare"
    | "other"
    | "burner_air"
    | "private_plane"
    | null;
  attendanceResponse?: "attending" | "not_attending" | "undecided";
  shelterWizardDone?: true;
  /** The camp year whose participation fields are written; without it, the configured camp year. */
  year?: number;
  /**
   * The event whose participation fields are written (ADR-132). A year with several events needs it
   * (409 EVENT_REQUIRED otherwise). An archived event answers 403.
   */
  eventId?: string;
}

export type ApplicationWorkflowInput =
  | { action: "invite" }
  | { action: "assign_interviewer"; interviewerId: string | null }
  | { action: "schedule_manual"; scheduledAt: string }
  | { action: "red_flag"; flag: string }
  | { action: "interview_note"; note: string }
  | { action: "referrer"; referrerUserId: string | null }
  | {
      action: "transition";
      to: "approved" | "rejected" | "waitlisted" | "interviewed";
      reason?: string;
      activateMemberOnApproval?: boolean;
    };

export interface ApplicationWorkflowOptions {
  admins: { id: string; name: string | null }[];
  workload: {
    interviewerId: string;
    interviewerName: string | null;
    pendingInterviews: number;
    completedInterviews: number;
    totalAssigned: number;
    lastAssignedAt: string | null;
  }[];
  referrers: { id: string; displayName: string }[];
}

export interface ApplicationActivityItem {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  fromEmail?: string;
  actorName?: string;
}

export type ShiftAdminOperation =
  | { action: "create_type"; name: string; description?: string; durationHours: number }
  | { action: "update_type"; id: string; name?: string; description?: string; durationHours?: number }
  | { action: "delete_type"; id: string }
  | ({
      action: "create_shift";
      shiftTypeId: string;
      shiftDate: string;
      startTime: string;
      endTime: string;
      maxSlots: number;
      notes?: string;
    } & EventScopeParams)
  | { action: "update_shift"; id: string; maxSlots?: number; notes?: string; startTime?: string; endTime?: string }
  | { action: "delete_shift"; id: string }
  | ({
      action: "bulk_create";
      shiftTypeId: string;
      dates: string[];
      startTime: string;
      endTime: string;
      maxSlots: number;
    } & EventScopeParams)
  | ({ action: "clear_day"; date: string } & EventScopeParams)
  | ({ action: "copy_day"; sourceDate: string; targetDate: string } & EventScopeParams)
  | { action: "remove_signup"; id: string }
  | { action: "signup_role"; id: string; role: string };

export interface ShiftAdminOperationResult {
  id?: string;
  createdCount?: number;
  deletedCount?: number;
  copiedCount?: number;
  skippedCount?: number;
}

export interface OwnerShelterPatch {
  name?: string | null;
  maxOccupants?: number;
  rvLengthFt?: number | null;
  rvAmperage?: 30 | 50 | null;
  shelterLengthFt?: number | null;
  shelterWidthFt?: number | null;
  shelterHeightFt?: number | null;
  needsPower?: boolean;
  needsPumping?: boolean;
  shelterDescription?: string | null;
}
export interface OwnerShelterCreate extends OwnerShelterPatch {
  year?: number;
  shelterType: "rv" | "shiftpod" | "tent" | "hexayurt" | "other" | "car" | "truck" | "van" | "trailer";
  maxOccupants: number;
  payerUserId?: string | null;
  mateUserIds?: string[];
  completeWizard?: boolean;
  hasSpaceForOthers?: boolean;
  askingPrice?: number | null;
}
export interface MemberShelter {
  id: string;
  name: string | null;
  shelterType: string;
  maxOccupants: number;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  shelterLengthFt: number | null;
  shelterWidthFt: number | null;
  shelterHeightFt: number | null;
  needsPower: boolean | null;
  needsPumping: boolean | null;
  shelterDescription: string | null;
  members: Array<{ id: string; name: string | null; isOwner: boolean; assignmentId: string; status: string }>;
}
export interface MemberShelterPage {
  currentAssignment: { id: string; isOwner: boolean; shelter: MemberShelter } | null;
  availableShelters: MemberShelter[];
  pendingInvites: Array<{
    id: string;
    shelter: { id: string; name: string | null; shelterType: string; ownerName: string | null };
  }>;
}

export interface DocumentWriteInput {
  title: string;
  type: string;
  body?: unknown;
  description?: string | null;
  requiresSignature?: boolean;
  year?: number;
  deadline?: string | null;
  filePath?: string | null;
  externalUrl?: string | null;
  isActive?: boolean;
}
export interface ContractSection {
  id: string;
  title: string;
  bodyHtml: string;
  sortOrder: number;
}

export type ShiftAdminWorkflow =
  | { action: "assign_member"; shiftId: string; memberId: string; forceAssign?: boolean }
  | { action: "assign_shelter"; shiftId: string; shelterId: string; forceAssign?: boolean }
  | ({ action: "publish" } & EventScopeParams);
export interface ShiftAdminWorkflowResult {
  assignedCount?: number;
  skippedCount?: number;
  notificationsSent?: number;
  notificationsFailed?: number;
  totalMembers?: number;
}
export interface ShiftPlannerData {
  year: number;
  /** Resolved event, or null on the annual path (ADR-132). */
  eventId: string | null;
  members: Array<{
    id: string;
    name: string;
    email: string | null;
    dietaryRestrictions: string[] | null;
    shiftCapabilities: string[] | null;
    arrivalDate: string | null;
    departureDate: string | null;
    shelters: Array<{ id: string; name: string; shelterType: string }>;
  }>;
  shelters: Array<{ id: string; name: string; shelterType: string }>;
}
export interface MemberBikeStatus {
  bikeTypes: Array<{ id: string; name: string; description: string | null; available: number }>;
  rental: { id: string; status: string; bikeType: string; bikeNumber: string | null } | null;
  hasSignedWaiver: boolean;
  year: number;
  /** The event read, or null on the annual path. */
  eventId: string | null;
}

export interface MemberProfileUpdate {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  emergencyContact?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  birthday?: string | null;
  playaName?: string | null;
  bio?: string | null;
  homeCity?: string | null;
  otherAllergies?: string | null;
  dietaryRestrictions?: string[];
  teamInterests?: string[];
  hasEpipen?: boolean;
  tshirtSize?: string | null;
  referredByUserId?: string | null;
  socialMedia?: {
    instagram?: string | null;
    twitter?: string | null;
    tiktok?: string | null;
    facebook?: string | null;
  } | null;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: "name" | "playa_name" | "both";
}
export interface MemberTravelUpdate {
  arrivalDate?: string | null;
  departureDate?: string | null;
  buildArrivalDate?: string | null;
  burnerBusArrivalDate?: string | null;
  burnerBusDepartureDate?: string | null;
  burnerAirArrivalDate?: string | null;
  burnerAirDepartureDate?: string | null;
  privatePlaneArrivalDate?: string | null;
  privatePlaneDepartureDate?: string | null;
  burnerBusArrivalTime?: string | null;
  burnerBusDepartureTime?: string | null;
  burnerAirArrivalTime?: string | null;
  burnerAirDepartureTime?: string | null;
  privatePlaneArrivalTime?: string | null;
  privatePlaneDepartureTime?: string | null;
  arrivalTime?: "morning" | "afternoon" | "evening" | null;
  departureTime?: "morning" | "afternoon" | "evening" | null;
  transportMode?: MemberOnboardingUpdate["transportMode"];
  departureTransportMode?: MemberOnboardingUpdate["transportMode"];
  isBuildWeek?: boolean;
  isStrike?: boolean;
  wantsBikeRental?: boolean;
  attendanceResponse?: "attending" | "not_attending" | "undecided";
  containerService?: string | null;
  containerItemCount?: number | null;
  containerShippingNotes?: string | null;
  bikeTypePreference?: "ebike" | "pedal" | null;
  cookOrCleanPreference?: "cook" | "clean" | "no_preference" | null;
}
export interface MemberSelfProfilePatch {
  /** Replace attendance history through the current calendar year without deleting annual records. */
  yearsAttended?: number[];
  profile?: MemberProfileUpdate;
  campYear?: MemberTravelUpdate;
  /** With `eventId` (or a year matching one event) the travel fields write that event (ADR-132). */
  year?: number;
  eventId?: string;
}
export interface MemberProfileDetails {
  profile: { [K in keyof MemberProfileUpdate]-?: Exclude<MemberProfileUpdate[K], undefined> | null } & {
    id: string;
    email: string | null;
    name: string | null;
    role: string | null;
    status: string | null;
    profilePhotoPath: string | null;
    referralCode: string;
    invitedAt: string | null;
    yearJoined: number | null;
    is747Alumni: boolean | null;
    createdAt: string | null;
    adminRoles: string[] | null;
    shiftCapabilities: string[] | null;
  };
  campYear:
    | ({ [K in keyof MemberTravelUpdate]-?: Exclude<MemberTravelUpdate[K], undefined> | null } & {
        year: number;
        ticketStatus: string | null;
        ticketConfirmationNumber: string | null;
        ticketNotes: string | null;
        hasWillCallTicket: boolean | null;
      })
    | null;
  yearsAttended: number[];
  /** The event read, or null on the annual path (ADR-132). Both `selfProfile` and `adminDetail` return it. */
  eventId: string | null;
}
export interface MemberPushPreferences {
  shift_reminders: boolean;
  event_updates: boolean;
  camp_announcements: boolean;
  payment_reminders: boolean;
  document_requests: boolean;
}
export interface MemberDocumentPage {
  defaultLegalName: string;
  documents: Array<{
    id: string;
    name: string;
    description: string | null;
    documentType: string;
    deadline: string | null;
    filePath: string | null;
    externalUrl: string | null;
    htmlContent: string | null;
    signatureId: string | null;
    isSigned: boolean;
    signedAt: string | null;
  }>;
  pastYearGroups: Array<{
    year: number;
    documents: Array<{
      id: string;
      name: string;
      description: string | null;
      filePath: string | null;
      externalUrl: string | null;
      /** The rendered body of a content-only resource, shown read-only; null for a file or link. */
      htmlContent: string | null;
      /** The past event this resource belongs to, or null for an annual resource. Group by it. */
      eventId: string | null;
      /** That event's name, a label only (two events of a year may share one); null when annual. */
      eventName: string | null;
    }>;
  }>;
  /** The event the page resolved to, or null for the annual read (ADR-132). Sign with it. */
  eventId: string | null;
}
export interface MemberShiftView {
  /** Resolved scope year (ADR-132). */
  year: number;
  /** Resolved event, or null on the annual path (ADR-132). */
  eventId: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  shifts: Array<{
    signupId: string;
    shiftId: string;
    shiftTypeName: string;
    shiftDate: string;
    startTime: string | null;
    endTime: string | null;
    status: string | null;
    coworkers: string[];
  }>;
}
/**
 * Every operation takes an ADR-132 scope. With an event, the shelter or assignment must belong to it
 * and placed members must be confirmed, attending participants; without one, annual rows only.
 */
export type AdminShelterOperation = EventScopeParams &
  (
    | { action: "approve" | "remove"; assignmentId: string }
    | { action: "status"; assignmentId: string; status: string }
    | { action: "assign" | "move"; shelterId: string; userId: string; forceOverCapacity?: boolean }
    | { action: "transfer"; shelterId: string; newOwnerUserId: string }
    | { action: "create"; ownerUserId: string; data: OwnerShelterCreate }
    | { action: "update"; shelterId: string; data: OwnerShelterPatch }
    | { action: "placement"; shelterId: string; mapX: number | null; mapY: number | null }
    | { action: "delete"; shelterId: string }
  );

export interface MobileShifts {
  /** Resolved scope year (ADR-132). */
  year: number;
  /** Resolved event, or null on the annual path (ADR-132). */
  eventId: string | null;
  shifts: Array<{
    id: string;
    date: string;
    startTime: string | null;
    endTime: string | null;
    maxSlots: number;
    type: { id: string; name: string; description: string | null };
    currentSignups: number;
    isFull: boolean;
    isSignedUp: boolean;
    isEligible: boolean;
    signupId?: string;
    signupStatus?: string | null;
  }>;
  profile: { arrivalDate: string | null; departureDate: string | null; status: string | null };
}

export interface AdminCampSettings {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  slotLimits: Record<string, number>;
  feeTiers: Array<{ id: string; name: string; displayName: string; amount: string }>;
  reminders: Array<{ type: string; enabled: boolean }>;
  contract: {
    campName: string;
    legalEntity: string;
    logoUrl: string | null;
    addressLines: string[];
    footerText: string | null;
  };
}
export type CampSettingsOperation =
  | { action: "slot_limits"; limits: Record<string, number> }
  | ({ action: "fee_tier"; id: string; displayName: string; amount: number } & EventScopeParams)
  | {
      action: "reminder";
      type:
        | "payment"
        | "onboarding"
        | "documents"
        | "logistics_undecided"
        | "photo_avatar"
        | "photo_fullsize"
        | "attendance_nudge";
      enabled: boolean;
    }
  | ({ action: "contract" } & AdminCampSettings["contract"]);
export type AdminBikeOperation =
  | { action: "checkout"; rentalId: string; bikeInventoryId: string }
  | { action: "return"; rentalId: string; depositStatus: "refunded" | "forfeited"; damageNotes?: string }
  | { action: "add"; bikeId: string; typeId: string; notes?: string }
  | { action: "mark_paid"; rentalId: string; confirmationNumber: string }
  | {
      action: "bike_status";
      bikeId: string;
      status: "available" | "rented" | "maintenance" | "retired";
      notes?: string;
    }
  | {
      action: "rental_status";
      rentalId: string;
      status: "pending_payment" | "pending_waiver" | "reserved" | "checked_out" | "returned" | "cancelled";
    }
  /** Emails the scope's unanswered members: an event's participants, or a year with no event's annual rows. */
  | ({ action: "nudge_interest" } & EventScopeParams)
  | { action: "booking_link"; memberId: string };
export interface AdminBikeOperationResult {
  success: true;
  sent?: number;
  failed?: number;
}
export type AdminPaymentOperation =
  | ({
      action: "manual_payment";
      payerId: string;
      paidForUserId?: string | null;
      amount: number;
      method: string;
      notes?: string;
    } & EventScopeParams)
  /** The fee tier decides the scope; a sent `eventId`/`year` must agree with it. */
  | ({ action: "assign_fee"; memberId: string; feeTierId: string; feeType: "base" | "addon" } & EventScopeParams)
  | { action: "refund"; paymentId: string }
  | { action: "link_refund"; refundEventId: string; paymentId: string }
  | ({ action: "nudge"; memberIds: string[] } & EventScopeParams);
export interface AdminPaymentOperationResult {
  success: true;
  paymentId?: string;
  sent?: number;
  failed?: number;
}
export interface AdminPaymentSummary {
  totalUsers: number;
  totalOwed: number;
  totalPaid: number;
  totalBalance: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
}
export interface UnmatchedRefund {
  id: string;
  amount: string;
  method: string | null;
  reason: string | null;
  refundedAt: string;
  givebutterRefundId: string;
}

export interface SchedulingAvailability {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  timezone: string;
}
export interface SchedulingOverride {
  id: string;
  overrideDate: string;
  overrideType: string;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
}
export interface SchedulingAdminResult {
  token?: string;
  interviewerId?: string;
  availability?: SchedulingAvailability;
  override?: SchedulingOverride;
  success?: boolean;
}
export interface SchedulingAdminSettings {
  /** Missing on older servers; an empty array means no active camp booking links. */
  bookingLinks?: { id: string; title: string }[];
  googleConnected: boolean;
  interviewer: { id: string; schedulingType: string | null; externalSchedulingUrl: string | null } | null;
  availability: SchedulingAvailability[];
  overrides: SchedulingOverride[];
  bookings: {
    id: string;
    candidateName: string;
    candidateEmail: string;
    startsAt: string;
    endsAt: string;
    applicationId: string;
  }[];
}
export type SchedulingAdminOperation =
  | { action: "feed_settings" | "rotate_feed" }
  | {
      action: "add_availability";
      interviewerId: string;
      input: { dayOfWeek: number; startTime: string; endTime: string; timezone: string };
    }
  | { action: "delete_availability" | "delete_override"; id: string }
  | {
      action: "add_override";
      interviewerId: string;
      input: {
        overrideDate: string;
        overrideType: "block" | "available";
        startTime: string | null;
        endTime: string | null;
      };
    }
  | { action: "set_type"; schedulingType: "google" | "external" | "manual"; externalUrl?: string };
export interface InterviewFeedBooking {
  id: string;
  startsAt: string;
  endsAt: string;
  candidateName: string;
  candidateEmail: string;
  candidateTimezone: string;
  applicationId: string;
  interviewerName: string | null;
}
export interface AdminImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
  notifyDaysBefore: number[] | null;
  isSystem: boolean | null;
  slug: string | null;
  /** Canonical event the date belongs to (ADR-132); null for an annual camp date. */
  eventId?: string | null;
}
export interface AdminImportantDateInput {
  title: string;
  description: string;
  date: string;
  endDate: string | null;
  category: "dues" | "documents" | "tickets" | "event" | "other" | "system";
  notifyDaysBefore: number[];
}
export type AdminImportantDateOperation =
  /** `eventId` attaches the date to an event the camp owns (ADR-132); without it, an annual date. */
  | { action: "create"; input: AdminImportantDateInput; eventId?: string }
  | { action: "update"; id: string; input: AdminImportantDateInput }
  | { action: "delete"; id: string };
export interface AdminPaymentsPage {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  transactions: {
    id: string;
    userId: string | null;
    date: string | null;
    createdAt: string | null;
    memberName: string;
    memberEmail: string;
    description: string | null;
    duesType: string | null;
    amount: number;
    paymentMethod: string;
    status: string;
    paidByName: string | null;
    paymentId: string | null;
  }[];
  typeBreakdown: { duesType: string | null; type: string; count: number; total: number }[];
  unmatchedRefunds: {
    id: string;
    amount: string;
    method: string | null;
    reason: string | null;
    refundedAt: string;
    givebutterRefundId: string;
  }[];
  membersForPayment: { id: string; name: string; email: string; balance: number }[];
  membersForRefund: { id: string; name: string; email: string }[];
}
export interface ScholarshipStats {
  totalAssigned: number;
  totalUsed: number;
  totalExpired: number;
  totalAmount: number;
  usedAmount: number;
}
export interface AdminScholarshipsPage {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  scholarships: {
    id: string;
    userId: string;
    eventId: string | null;
    promoCode: string;
    discountAmount: string;
    reason: string | null;
    status: ScholarshipStatus;
    year: number | null;
    usedAt: string | null;
    createdAt: string | null;
    profile: { id: string; name: string | null; email: string | null } | null;
  }[];
  availableMembers: { id: string; name: string | null; email: string | null }[];
  usersWithSucceededPayment: string[];
  paymentLookupErrorMessage: string | null;
  discountsApplied: {
    id: string;
    discount: string | null;
    description: string | null;
    createdAt: string | null;
    profile: { id: string; name: string | null; email: string | null } | null;
  }[];
  stats: ScholarshipStats;
}

export type AdminMemberRole = "applicant" | "member" | "admin" | "super_admin";
export type AdminMemberStatus =
  | "registered"
  | "pending"
  | "invite_sent"
  | "interview_scheduled"
  | "interviewed"
  | "approved"
  | "waitlisted"
  | "active"
  | "rejected"
  | "inactive";
export interface AdminMemberInvite {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  role: AdminMemberRole;
  status: AdminMemberStatus;
  virginBurner?: boolean;
  sendInvite?: boolean;
}
export type AdminMemberOperation =
  | { action: "role"; profileId: string; role: AdminMemberRole }
  | {
      action: "admin_roles";
      profileId: string;
      adminRoles: ("super_admin" | "finance" | "operations" | "membership" | "scholarship")[];
    }
  | { action: "status"; profileId: string; status: AdminMemberStatus }
  | {
      action: "attendance";
      profileId: string;
      attendanceResponse: "attending" | "not_attending" | "undecided" | null;
      /** Defaults to the active camp year. An explicit year with no event must already have a camp year row. */
      year?: number;
      /**
       * Edits this event's participation (ADR-132). 404 `PARTICIPATION_NOT_FOUND` when the member has
       * none; an admin edit never creates one.
       */
      eventId?: string;
    }
  | {
      action: "profile";
      profileId: string;
      profile?: MemberProfileUpdate;
      campYear?: Omit<MemberTravelUpdate, "attendanceResponse">;
      year?: number;
      /** Edits this event's participation; see `attendance`. */
      eventId?: string;
    }
  | { action: "delete"; profileId: string }
  | ({ action: "invite" } & AdminMemberInvite)
  | {
      action: "bike_interest";
      profileId: string;
      wantsBikeRental: boolean;
      bikeTypePreference: "ebike" | "pedal" | null;
      /** Defaults to the active camp year. An explicit year with no event must already have a camp year row. */
      year?: number;
      /**
       * Edits this event's participation (ADR-132). 404 `PARTICIPATION_NOT_FOUND` when the member has
       * none; an admin edit never creates one.
       */
      eventId?: string;
    }
  | {
      action: "summer_rsvp";
      profileId: string;
      eventId: string;
      nightsAttending: string[];
      isDayTripOnly: boolean;
      dietaryRestrictions: string | null;
      notes: string | null;
    }
  | { action: "summer_cancel"; rsvpId: string }
  | { action: "meeting_rsvp"; profileId: string; meetingId: string; dateOptionId: string }
  | { action: "meeting_cancel"; profileId: string; meetingId: string };
export interface AdminImportRow {
  firstName: string;
  lastName: string;
  name?: string;
  email: string;
  phone?: string | null;
  playaName?: string | null;
  yearJoined?: number | null;
  attendingThisYear?: boolean;
  role: AdminMemberRole;
  status: AdminMemberStatus;
}
export type AdminImportOperation =
  | { action: "validate_emails"; emails: string[] }
  | { action: "import"; rows: AdminImportRow[]; year: number }
  | { action: "welcome"; profileIds: string[] }
  | { action: "invite_broadcast" }
  | { action: "invite_existing"; profileId: string };
export interface AdminImportResult {
  duplicates?: string[];
  created?: number;
  failed?: number;
  errors?: string[];
  createdRows?: { index: number; profileId: string }[];
  sent?: number;
  skipped?: number;
}

export type BookkeepingAdminOperation =
  /** `startNext` also starts the next year and makes it active, in the same transaction. */
  | { action: "close"; year: number; startNext?: boolean }
  /** `rollover` starts the year after `year` and makes it active; `activate` makes a planning year active. */
  | { action: "rollover" | "activate" | "resync"; year: number }
  | { action: "lessons"; year: number; text: string };

/** A camp year's main event after a bookkeeping operation. */
export interface BookkeepingYearEvent {
  eventId: string | null;
  /** How the year found its event: minted, adopted, or unresolved (ambiguous / blocked). */
  link: "minted" | "adopted" | "ambiguous" | "blocked";
  /** Set for an active year only: published, or still a draft that needs dates and a timezone. */
  publication: "published" | "needs_dates" | null;
  /** Why the year's event mapping stays unresolved, else null. */
  blocker: string | null;
}

/**
 * Why a started year is still in planning. Send `activate` to make it active anyway; only
 * `another_year_active` has to be dealt with first.
 */
export type CampYearActivationBlocker =
  | "another_year_active"
  | "later_year_finalized"
  | "import_unverified"
  | "event_archived"
  | "event_unresolved";

/** The year a bookkeeping operation changed and its main event afterwards (playa-0i3qp.11.5.6). */
export interface BookkeepingOperationResult {
  success: true;
  /** The closed, activated, re-checked or lessons year, or the year a rollover started. */
  year: number;
  /** Null when the year has no main event (lessons on a year without one). */
  event: BookkeepingYearEvent | null;
  /** After a `rollover`: null when the started year is active, else why it is still in planning. */
  activationBlocker: CampYearActivationBlocker | null;
  /** The year a `close` with `startNext` started. Null otherwise, or when it was already finalized. */
  next: {
    year: number;
    event: BookkeepingYearEvent | null;
    activationBlocker: CampYearActivationBlocker | null;
  } | null;
}
export interface AdminGivebutterWidgets {
  year: number;
  /** The event read, or null on the annual path (ADR-132). */
  eventId: string | null;
  widgets: {
    id: string;
    category: string;
    tierKey: string;
    widgetId: string;
    label: string | null;
    isActive: boolean;
    /** Null for an event widget. */
    year: number | null;
  }[];
}
export type AdminGivebutterWidgetOperation =
  | ({
      action: "upsert";
      category: "dues" | "rv_addon" | "donation";
      tierKey: string;
      widgetId: string;
      label: string | null;
    } & EventScopeParams)
  | { action: "delete"; id: string }
  | { action: "toggle"; id: string; isActive: boolean };

export type EmailSegmentKey =
  | "allMembers"
  | "admins"
  | "unpaidDues"
  | "rvFeesOwed"
  | "hasntLoggedIn"
  | "outstandingRsvp"
  | "needsTicket"
  | "attendingBuildWeek"
  | "attendingSummerCamp"
  | "hasUnsignedDocuments";
export interface EmailRecipientFilter {
  status?: string[];
  paymentStatus?: string[];
  isAttending?: boolean;
  isBuildWeek?: boolean;
  tagIds?: string[];
  roles?: string[];
  memberIds?: string[];
}
export interface EmailRecipient {
  id: string;
  name: string | null;
  email: string;
}
export interface EmailComposerOptions {
  tags: { id: string; name: string; color: string; memberCount: number }[];
  members: EmailRecipient[];
  segmentCounts: Record<EmailSegmentKey, number | null>;
}
/**
 * The admin delivery/retry tab. Each log is an `email_retries` row (PLA-801, the single retry
 * system). The `retried` tab lists rows re-attempted at least once.
 */
export interface EmailDeliveryPage {
  logs: {
    id: string;
    recipientEmail: string | null;
    subject: string;
    emailType: string;
    /** Always null: retry rows carry the rendered message, not a template reference. */
    templateId: string | null;
    status: string;
    error: string | null;
    /** Provider failure class (e.g. transient vs permanent) when the last attempt failed. */
    failureClass: string | null;
    retryCount: number;
    /** When the retry executor will next attempt the row, if it is still pending. */
    nextRetryAt: string | null;
    /** Set only for delivered rows. */
    sentAt: string | null;
    createdAt: string;
    updatedAt: string;
  }[];
  totalSent: number;
  succeededSent: number;
  failed: number;
  queued: number;
  retryableCount: number;
  successRate: number;
  tabCounts: { failed: number; queued: number; succeeded: number; retried: number };
  tabTotal: number;
  safePage: number;
}
/** Result of one `emails.syncContacts` call (POST /email/contacts/sync). */
export interface ContactSyncResponse {
  /** Contacts synced by this call only. */
  synced: number;
  /** Contacts that failed in this call only. */
  failed: number;
  /** True when the call stopped at its time limit before finishing; resume with `cursor`. */
  skipped: boolean;
  /** Opaque resume token for a partial sync; null once the sync is complete. */
  cursor: string | null;
  message: string;
}
export interface EmailCmsPreview {
  html: string;
  cmsAvailable: boolean;
  storyId: number | null;
  templateContent: {
    subject: string;
    previewText: string;
    heading: string;
    body: string;
    ctaText: string;
    ctaUrl: string;
    signOff: string;
    signOffName: string;
  } | null;
  baseContent: {
    logoImage: string;
    logoText: string;
    footerText: string;
    footerUrl: string;
    footerUrlText: string;
    noreplyText: string;
    contactEmail: string;
  };
}
export interface AdminMemberExportRow {
  email: string;
  firstName: string | null;
  lastName: string | null;
  status: string | null;
  role: string | null;
  hasPaidBaseDues: boolean;
  hasPaidRvDues: boolean;
  ownsRvShelter: boolean;
  shelterType: string | null;
  isAttending: boolean;
}

export interface AdminGivebutterCatalog {
  campaigns: { id: number; title: string; status: string; lastSyncedAt: string }[];
  items: { id: number; campaignId: number; name: string; price: number; active: boolean }[];
  activeTier: { tier: "base_dues"; campaignId: number; itemId: number } | null;
}
export type AdminGivebutterCatalogOperation =
  | { action: "sync" }
  | ({ action: "set_active_tier"; tier: "base_dues"; campaignId: number; itemId: number } & EventScopeParams);

export type PackingContainerType = "hdx_tote" | "suitcase" | "box" | "bag" | "other";
export interface PackingContainer {
  id: string;
  name: string;
  type: PackingContainerType;
  size: string | null;
  description: string | null;
}
export interface PackingContainerInput {
  name: string;
  type?: PackingContainerType;
  size?: string | null;
  description?: string | null;
  year: number;
}
export interface PackingContainerListResponse {
  containers: (PackingContainer & { itemCount: number })[];
  year: number;
}
export interface PackingPlacementListResponse {
  items: PackingItem[];
  year: number;
  total: number;
}

export interface AdminInterviewBooking {
  id: string;
  applicationId: string;
  startsAt: string;
  endsAt: string;
  candidateName: string;
  candidateEmail: string;
  timezone: string;
}

export interface AccountReviewProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  status: string | null;
  role: string | null;
  supabaseUserId: string | null;
  createdAt: string | null;
  provider: string | null;
  lastSignIn: string | null;
}
export interface AdminAccountsPage {
  duplicates: {
    normalizedName: string;
    distance: number;
    profiles: (AccountReviewProfile & { applicationCount: number; campYears: number[]; campYearCount: number })[];
  }[];
  needsAttention: (AccountReviewProfile & {
    category: "registered-admin" | "registered-member" | "new-user-signed-in";
    applicationCount: number;
  })[];
  orphans: { id: string; email: string | null; createdAt: string | null; invitedAt: string | null; provider: null }[];
}
export type AdminAccountsOperation =
  | {
      action: "promote";
      profileIds: string[];
      /** The event to promote into. Takes precedence over year; when both are sent they must agree. */
      eventId?: string;
      /** The camp year; without either, the configured active camp year (409 EVENT_REQUIRED if it has several events). */
      year?: number;
    }
  | { action: "delete"; profileIds: string[] }
  | { action: "dismiss"; profileIdA: string; profileIdB: string }
  | { action: "merge"; primaryId: string; duplicateId: string };
export interface AdminBikeInterestRow {
  userId: string;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  arrivalDate: string | null;
  attendanceResponse: string | null;
  transportMode: string | null;
  shelterWizardDone: boolean | null;
  hasConfirmedShelter: boolean;
  hasUnsignedDocuments: boolean;
  profiles: {
    name: string | null;
    email: string | null;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    dietaryRestrictions: string[] | null;
    tshirtSize: string | null;
    onboardingPasswordDone: boolean | null;
  } | null;
}

/** Fixed display-safe summary from GET /members?directory=true (ADR-106). */
export interface DirectoryMember {
  id: string;
  name: string | null;
  playaName: string | null;
  directoryNameDisplay: string | null;
  profilePhotoPath: string | null;
  homeCity: string | null;
  role: string | null;
  bio: string | null;
  yearJoined: number | null;
  is747Alumni: boolean;
  showSocialsInDirectory: boolean;
  socialMedia: Record<string, unknown> | null;
  yearsAttended: number[];
  attendanceResponse: string | null;
}
export interface DirectoryMembersListResponse extends Paginated<DirectoryMember> {
  total: number;
}

/** Acting member only; operational recipient/error metadata is excluded. */
export interface MemberInboxNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  data: { link: string } | null;
  sentAt: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface MemberInboxPage {
  notifications: MemberInboxNotification[];
  total: number;
  unreadCount: number;
}

/** An original can be replaced without uploading/replacing the existing avatar. */
export type SetPhotoPayload = { key: string; originalKey?: string | null } | { key?: string; originalKey: string };
