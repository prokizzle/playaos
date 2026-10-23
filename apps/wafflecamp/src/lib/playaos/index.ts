/**
 * PlayaOS backend facade (PLA-1188). Request code imports `getPlayaos()`; cron
 * and webhook routes import `getSystemClient()` from `./system` directly.
 *
 * `system` is intentionally NOT re-exported here so a barrel import cannot
 * pull the org-key-only client into request code.
 */
export { getPlayaos, type PlayaosDomains } from "./client";
export { getCurrentMember } from "./current-member";
export type { AccountsDomain } from "./domains/accounts";
export type {
  AdminApplicationDetail,
  AdminApplicationRow,
  ApplicationCapacity,
  ApplicationListFilters,
  ApplicationsDomain,
} from "./domains/applications";
export { getCampCapacity } from "./domains/applications";
export type { AdminEmailLogRow, AdminWebhookLogRow, AuditDomain } from "./domains/audit";
export type { AdminBikesPageData, BikeInventoryRow, BikeRentalRow, BikesDomain, BikeTypeRow } from "./domains/bikes";
export type {
  BookkeepingDomain,
  BookkeepingExportPreviewRow,
  BookkeepingYearRow,
} from "./domains/bookkeeping";
export type { CampSettingsDomain } from "./domains/camp-settings";
export type { CommunicationsDomain } from "./domains/communications";
export type { DevicesDomain } from "./domains/devices";
export type { DocumentSignatureRow, DocumentSummaryRow, DocumentsDomain } from "./domains/documents";
export type {
  AdminDuesMemberRow,
  AdminDuesSummaryRow,
  DuesDomain,
  DuesTypePayor,
} from "./domains/dues";
export type { FinanceDomain } from "./domains/finance";
export type { ImportantDate, ImportantDatesDomain } from "./domains/important-dates";
export type { InvitationsDomain } from "./domains/invitations";
export type {
  LogisticsBuildWeekRow,
  LogisticsDashboard,
  LogisticsDomain,
  LogisticsHeadcountRow,
  LogisticsRvAmperageRow,
  LogisticsShelterTypeRow,
  LogisticsStrikeCrewRow,
  LogisticsTshirtSizeRow,
} from "./domains/logistics";
export type {
  MeetingDateOptionRow,
  MeetingRow,
  MeetingRsvpRow,
  MeetingsDomain,
} from "./domains/meetings";
export type { MemberBikesDomain } from "./domains/member-bikes";
export type { MemberPortalDomain } from "./domains/member-portal";
export type { DirectoryEntry, MemberProfile, MembersDomain } from "./domains/members";
export type {
  ChecklistCategoryRow,
  ChecklistItemRow,
  OnboardingChecklist,
  OnboardingDomain,
} from "./domains/onboarding";
export type { PackingAdminPageData, PackingCategoryRow, PackingDomain, PackingItemRow } from "./domains/packing";
export type { PackingOrganizerDomain } from "./domains/packing-organizer";
export type { PhotosDomain } from "./domains/photos";
export type { PreferencesDomain } from "./domains/preferences";
export type {
  BuildStrikeRow,
  EngagementMemberRow,
  MealHeadcountRow,
  ReportsDomain,
} from "./domains/reports";
export type { SapDomain } from "./domains/sap";
export type { SchedulingDomain } from "./domains/scheduling";
export type { ScholarshipsDomain } from "./domains/scholarships";
export type { CurrentMember, SessionDomain } from "./domains/session";
export type { AdminShelterRow, SheltersDomain } from "./domains/shelters";
export type { AdminShiftRow, AdminShiftsPageData, AdminShiftTypeRow, ShiftsDomain } from "./domains/shifts";
export type { SummerCampDomain } from "./domains/summer-camp";
export type { AdminMemberTagsPageData, MemberTagSummary, TagsDomain } from "./domains/tags";
export type { AdminTicketMemberRow, TicketsDomain } from "./domains/tickets";
export type { WebhooksDomain } from "./domains/webhooks";
export { globalBackend, type PlayaosBackend, resolveBackend } from "./flag";
