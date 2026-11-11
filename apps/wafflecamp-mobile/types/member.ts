export interface SocialMedia {
  instagram?: string;
  twitter?: string;
  tiktok?: string;
  facebook?: string;
}

export interface PushNotificationPrefs {
  shift_reminders: boolean;
  event_updates: boolean;
  camp_announcements: boolean;
  payment_reminders: boolean;
  document_requests: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: PushNotificationPrefs = {
  shift_reminders: true,
  event_updates: true,
  camp_announcements: true,
  payment_reminders: true,
  document_requests: true,
};

export interface ProfileEventCandidate {
  id: string;
  name: string;
  slug?: string;
  startDate: string | null;
  endDate: string | null;
}

export interface MemberProfile {
  /**
   * Server-selected annual target; absent on older API hosts. Never infer from the device clock.
   * Null on an event-scoped read when the member has no participation in that event.
   */
  profileYear?: number | null;
  /** The event this profile was read for (ADR-132); absent on an unscoped read. */
  profileEventId?: string | null;
  profileBackend?: 'legacy' | 'playaos';
  /**
   * `profile`: the host read the profile alone, because the year has several events and none was
   * picked (playa-0i3qp.11.4.19). There is no annual attendance answer: `profileYear` is null and
   * the annual fields are empty. Absent on every other read.
   */
  profileScope?: 'profile';
  /** The events to choose from when `profileScope` is `profile`. */
  profileEventCandidates?: ProfileEventCandidate[];
  /** Version 1 supports guarded profile PATCH writes. */
  profileWriteVersion?: number;
  /** Client-stamped origin of this cached response, used to reject cross-host replay. */
  profileApiBaseUrl?: string;
  id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  playaName?: string;
  email?: string;
  phone?: string;
  bio?: string;
  birthday?: string;
  profilePhotoUrl?: string;
  homeCity?: string;
  socialMedia?: SocialMedia;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  role?: string;
  status?: string;
  adminTitle?: string;
  adminRoles?: string[];
  shiftCapabilities?: string[];
  yearJoined?: number;
  yearsAttended?: number[];
  is747Alumni?: boolean;
  referralCode?: string;
  isAttendingThisYear?: boolean;
  attendanceResponse?: 'attending' | 'not_attending' | 'undecided' | null;
  arrivalDate?: string;
  departureDate?: string;
  isBuildWeek?: boolean;
  buildArrivalDate?: string;
  isStrike?: boolean;
  transportMode?: string;
  departureTransportMode?: string;
  burnerBusArrivalDate?: string;
  burnerBusArrivalTime?: string;
  burnerBusDepartureDate?: string;
  burnerBusDepartureTime?: string;
  burnerAirArrivalDate?: string;
  burnerAirArrivalTime?: string;
  burnerAirDepartureDate?: string;
  burnerAirDepartureTime?: string;
  privatePlaneArrivalDate?: string;
  privatePlaneArrivalTime?: string;
  privatePlaneDepartureDate?: string;
  privatePlaneDepartureTime?: string;
  containerService?: string;
  containerItemCount?: number | null;
  containerShippingNotes?: string;
  wantsBikeRental?: boolean;
  bikeTypePreference?: string;
  dietaryRestrictions?: string[];
  hasEpipen?: boolean;
  tshirtSize?: string;
  cookOrCleanPreference?: string;
  ticketStatus?: string;
  selectedDuesTier?: string;
  pushNotificationPrefs?: PushNotificationPrefs;
  /** Opt-in to Community Updates email (events, news, announcements). */
  emailMarketingOptIn?: boolean;
  marketingOptInAt?: string | null;
  marketingOptOutAt?: string | null;
  ticketConfirmationNumber?: string;
  hasWillCallTicket?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentSummary {
  status?: string;
  amountOwed?: number;
  amountPaid?: number;
  remaining?: number;
}

export interface ShelterInfo {
  id: string;
  name?: string;
  type: string;
}

export interface UpcomingShift {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type?: string;
}

export interface ImportantDate {
  id: string;
  title: string;
  date: string;
  description?: string;
  category?: string;
}

export interface DashboardProfile {
  id: string;
  name?: string;
  email?: string;
  role?: string;
  status?: string;
  isAttendingThisYear?: boolean;
  profilePhotoUrl?: string;
  playaName?: string;
  homeCity?: string;
}

export interface DashboardResponse {
  profile: DashboardProfile;
  hasPaidBaseDues: boolean;
  payment?: PaymentSummary;
  shelter?: ShelterInfo;
  upcomingShifts: UpcomingShift[];
  unsignedDocumentsCount: number;
  importantDates: ImportantDate[];
  referralLink: string;
  /** Sections that failed to load (logged to Sentry, UI should show inline indicators). */
  failedSections: Set<string>;
}
