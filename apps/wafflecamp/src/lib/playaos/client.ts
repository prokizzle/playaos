import { createClient, type PlayaOSClient } from "@playaos/api-client";

import { type AccountsDomain, buildAccountsDomain } from "./domains/accounts";
import { type ApplicationsDomain, buildApplicationsDomain } from "./domains/applications";
import { type AuditDomain, buildAuditDomain } from "./domains/audit";
import { type BikesDomain, buildBikesDomain } from "./domains/bikes";
import { type BookkeepingDomain, buildBookkeepingDomain } from "./domains/bookkeeping";
import { buildCampSettingsDomain, type CampSettingsDomain } from "./domains/camp-settings";
import { buildCommunicationsDomain, type CommunicationsDomain } from "./domains/communications";
import { buildDevicesDomain, type DevicesDomain } from "./domains/devices";
import { buildDocumentsDomain, type DocumentsDomain } from "./domains/documents";
import { buildDuesDomain, type DuesDomain } from "./domains/dues";
import { buildFinanceDomain, type FinanceDomain } from "./domains/finance";
import { buildImportantDatesDomain, type ImportantDatesDomain } from "./domains/important-dates";
import { buildInvitationsDomain, type InvitationsDomain } from "./domains/invitations";
import { buildLogisticsDomain, type LogisticsDomain } from "./domains/logistics";
import { buildMeetingsDomain, type MeetingsDomain } from "./domains/meetings";
import { buildMemberBikesDomain, type MemberBikesDomain } from "./domains/member-bikes";
import { buildMemberInboxDomain } from "./domains/member-inbox";
import { buildMemberPackingDomain, type MemberPackingDomain } from "./domains/member-packing";
import { buildMemberPaymentsDomain } from "./domains/member-payments";
import { buildMemberPortalDomain, type MemberPortalDomain } from "./domains/member-portal";
import { buildMembersDomain, type MembersDomain } from "./domains/members";
import { buildMobileDashboardDomain } from "./domains/mobile-dashboard";
import { buildOnboardingDomain, type OnboardingDomain } from "./domains/onboarding";
import { buildPackingDomain, type PackingDomain } from "./domains/packing";
import { buildPackingOrganizerDomain, type PackingOrganizerDomain } from "./domains/packing-organizer";
import { buildPhotosDomain, type PhotosDomain } from "./domains/photos";
import { buildPreferencesDomain, type PreferencesDomain } from "./domains/preferences";
import { buildReportsDomain, type ReportsDomain } from "./domains/reports";
import { buildSapDomain, type SapDomain } from "./domains/sap";
import { buildSchedulingDomain, type SchedulingDomain } from "./domains/scheduling";
import { buildScholarshipsDomain, type ScholarshipsDomain } from "./domains/scholarships";
import { buildSessionDomain, type SessionDomain } from "./domains/session";
import { buildSheltersDomain, type SheltersDomain } from "./domains/shelters";
import { buildShiftsDomain, type ShiftsDomain } from "./domains/shifts";
import { buildSummerCampDomain, type SummerCampDomain } from "./domains/summer-camp";
import { buildTagsDomain, type TagsDomain } from "./domains/tags";
import { buildTicketsDomain, type TicketsDomain } from "./domains/tickets";
import { buildWebhooksDomain, type WebhooksDomain } from "./domains/webhooks";
import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";

export interface PlayaosDomains {
  memberPayments: ReturnType<typeof buildMemberPaymentsDomain>;
  mobileDashboard: ReturnType<typeof buildMobileDashboardDomain>;
  mobileImportantDates: ImportantDatesDomain;
  inbox: ReturnType<typeof buildMemberInboxDomain>;
  accounts: AccountsDomain;
  packingOrganizer: PackingOrganizerDomain;
  summerCamp: SummerCampDomain;
  webhooks: WebhooksDomain;
  communications: CommunicationsDomain;
  scheduling: SchedulingDomain;
  scholarships: ScholarshipsDomain;
  finance: FinanceDomain;
  campSettings: CampSettingsDomain;
  sap: SapDomain;
  memberBikes: MemberBikesDomain;
  /** PlayaOS-only: the acting member's packing list (ADR-103 D6). */
  memberPacking: MemberPackingDomain;
  photos: PhotosDomain;
  memberPortal: MemberPortalDomain;
  invitations: InvitationsDomain;
  preferences: PreferencesDomain;
  devices: DevicesDomain;
  session: SessionDomain;
  importantDates: ImportantDatesDomain;
  members: MembersDomain;
  applications: ApplicationsDomain;
  dues: DuesDomain;
  documents: DocumentsDomain;
  audit: AuditDomain;
  onboarding: OnboardingDomain;
  packing: PackingDomain;
  logistics: LogisticsDomain;
  reports: ReportsDomain;
  bookkeeping: BookkeepingDomain;
  meetings: MeetingsDomain;
  tags: TagsDomain;
  bikes: BikesDomain;
  tickets: TicketsDomain;
  shifts: ShiftsDomain;
  shelters: SheltersDomain;
}

/**
 * Lazily build the member-bound client. Deferring construction means the
 * `legacy` backend never reads `PLAYAOS_API_KEY` — only a domain whose backend
 * is `playaos` touches the API.
 */
function memberClientFactory(memberToken: string): () => PlayaOSClient {
  return () => createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).withMember(memberToken);
}

/**
 * Member-bound PlayaOS facade for request code (server actions, pages, route
 * handlers). The member's session JWT is required, so there is no way to reach
 * an org-key-only client by accident (ADR-086). Cron/webhook routes use
 * `getSystemClient()` from `./system` instead.
 */
export function getPlayaos(memberToken: string): PlayaosDomains {
  if (!memberToken) {
    throw new Error("getPlayaos(memberToken) requires the member's session token");
  }

  const getClient = memberClientFactory(memberToken);
  const importantDates = buildImportantDatesDomain(getClient);
  return {
    memberPayments: buildMemberPaymentsDomain(memberToken),
    mobileImportantDates: buildImportantDatesDomain(getClient, "playaos"),
    inbox: buildMemberInboxDomain(memberToken),
    mobileDashboard: buildMobileDashboardDomain(memberToken),
    accounts: buildAccountsDomain(getClient),
    packingOrganizer: buildPackingOrganizerDomain(getClient),
    summerCamp: buildSummerCampDomain(getClient),
    webhooks: buildWebhooksDomain(getClient),
    scheduling: buildSchedulingDomain(getClient),
    communications: buildCommunicationsDomain(getClient),
    photos: buildPhotosDomain(getClient),
    devices: buildDevicesDomain(getClient),
    campSettings: buildCampSettingsDomain(getClient),
    preferences: buildPreferencesDomain(getClient),
    invitations: buildInvitationsDomain(getClient),
    memberPortal: buildMemberPortalDomain(getClient),
    memberBikes: buildMemberBikesDomain(getClient),
    memberPacking: buildMemberPackingDomain(getClient),
    session: buildSessionDomain(getClient),
    scholarships: buildScholarshipsDomain(getClient),
    finance: buildFinanceDomain(getClient),
    sap: buildSapDomain(getClient),
    importantDates,
    members: buildMembersDomain(getClient),
    applications: buildApplicationsDomain(getClient),
    dues: buildDuesDomain(getClient),
    documents: buildDocumentsDomain(getClient),
    audit: buildAuditDomain(getClient),
    onboarding: buildOnboardingDomain(getClient),
    packing: buildPackingDomain(getClient),
    logistics: buildLogisticsDomain(getClient),
    reports: buildReportsDomain(getClient),
    bookkeeping: buildBookkeepingDomain(getClient),
    meetings: buildMeetingsDomain(getClient),
    tags: buildTagsDomain(getClient),
    bikes: buildBikesDomain(getClient),
    tickets: buildTicketsDomain(getClient),
    shifts: buildShiftsDomain(getClient, importantDates),
    shelters: buildSheltersDomain(getClient),
  };
}
