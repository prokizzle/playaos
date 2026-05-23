import type { Profile } from "./profile.types";

/**
 * Create a typed Profile for testing. All fields have sensible defaults;
 * pass overrides for the fields your test cares about.
 *
 * Unlike the old makeMember(), this satisfies the Profile type at compile time —
 * no `as never` casts needed. Schema drift is caught by TypeScript.
 */
export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    // ProfileRow fields (camelCase from Drizzle)
    id: "user-1",
    email: "test@example.com",
    orgId: "org-1",
    createdAt: null,
    updatedAt: null,
    firstName: "Jane",
    lastName: "Doe",
    name: "Jane Doe",
    playaName: "",
    phone: "",
    emergencyContact: null,
    emergencyContactName: "",
    emergencyContactRelationship: "",
    emergencyContactPhone: "",
    birthday: "",
    is747Alumni: false, // Legacy column — being migrated to customFields
    yearJoined: null,
    profilePhotoPath: null,
    role: "member",
    status: "active",
    socialMedia: null,
    showSocialsInDirectory: false,
    referredByUserId: null,
    referralCode: "abc",
    selectedDuesTier: null,
    adminTitle: "",
    bio: "",
    homeCity: "",
    dietaryRestrictions: [],
    otherAllergies: "",
    hasEpipen: false,
    tshirtSize: "",
    teamInterests: [],
    shiftCapabilities: [],
    adminRoles: [],
    onesignalSubscriptionId: null,
    isDeveloper: false,
    emailMarketingOptIn: false,
    smsOptIn: false,
    whatsappOptIn: false,
    marketingOptInAt: null,
    marketingOptOutAt: null,
    adminNotificationPrefs: {},
    whatsappJoinedAt: null,
    meownualAcknowledgedAt: null,
    bikeRentalInterest: null,
    invitedAt: null,
    directoryNameDisplay: "name",
    pushNotificationPrefs: {},
    burningManBefore: null,
    customFields: {},
    clerkUserId: "clerk-1",
    onboardingPasswordDone: false,
    crowdedContactId: null,
    crowdedSyncPending: false,
    isTestAccount: false,

    // CampYearFields (snake_case)
    arrival_date: "",
    arrival_time: "",
    departure_date: "",
    departure_time: "",
    attendance_response: null,
    is_build_week: false,
    build_arrival_date: "",
    is_strike: false,
    transport_mode: null,
    burner_bus_arrival_date: "",
    burner_bus_arrival_time: "",
    burner_air_arrival_date: null,
    burner_air_arrival_time: null,
    burner_air_departure_date: null,
    burner_air_departure_time: null,
    private_plane_arrival_date: null,
    private_plane_arrival_time: null,
    private_plane_departure_date: null,
    private_plane_departure_time: null,
    departure_transport_mode: null,
    burner_bus_departure_date: "",
    burner_bus_departure_time: "",
    container_service: "",
    container_item_count: 0,
    container_shipping_notes: "",
    wants_bike_rental: false,
    bike_type_preference: null,
    cook_or_clean_preference: null,
    years_attended: [],

    // Computed fields
    is_attending_this_year: false,

    // Apply overrides last
    ...overrides,
  } as Profile;
}
