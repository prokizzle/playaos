import type { Profile } from "@/app/(portal)/member/profile/profile.types";

export function toMobileProfile(profile: Profile) {
  return {
    id: profile.id,
    name: profile.name,
    firstName: profile.first_name ?? null,
    lastName: profile.last_name ?? null,
    playaName: profile.playa_name ?? null,
    homeCity: profile.home_city ?? null,
    socialMedia: profile.social_media ?? null,
    showSocialsInDirectory: profile.show_socials_in_directory ?? null,
    directoryNameDisplay: profile.directory_name_display ?? null,
    teamInterests: profile.team_interests ?? null,

    email: profile.email,
    phone: profile.phone,
    birthday: profile.birthday,
    bio: profile.bio,
    role: profile.role,
    status: profile.status,
    profilePhotoUrl: profile.profile_photo_path,
    referralCode: profile.referral_code,
    isAttendingThisYear: profile.is_attending_this_year,
    createdAt: profile.created_at,
    // Emergency contact (legacy + new structured fields)
    emergencyContact: profile.emergency_contact,
    emergencyContactName: profile.emergency_contact_name,
    emergencyContactRelationship: profile.emergency_contact_relationship,
    emergencyContactPhone: profile.emergency_contact_phone,
    // Attendance dates
    attendanceResponse: profile.attendance_response ?? null,
    arrivalTime: profile.arrival_time ?? null,
    departureTime: profile.departure_time ?? null,
    departureTransportMode: profile.departure_transport_mode ?? null,
    burnerBusDepartureDate: profile.burner_bus_departure_date ?? null,
    burnerBusDepartureTime: profile.burner_bus_departure_time ?? null,
    burnerAirArrivalDate: profile.burner_air_arrival_date ?? null,
    burnerAirArrivalTime: profile.burner_air_arrival_time ?? null,
    burnerAirDepartureDate: profile.burner_air_departure_date ?? null,
    burnerAirDepartureTime: profile.burner_air_departure_time ?? null,
    privatePlaneArrivalDate: profile.private_plane_arrival_date ?? null,
    privatePlaneArrivalTime: profile.private_plane_arrival_time ?? null,
    privatePlaneDepartureDate: profile.private_plane_departure_date ?? null,
    privatePlaneDepartureTime: profile.private_plane_departure_time ?? null,
    arrivalDate: profile.arrival_date ?? null,
    departureDate: profile.departure_date ?? null,
    isBuildWeek: profile.is_build_week ?? null,
    buildArrivalDate: profile.build_arrival_date ?? null,
    isStrike: profile.is_strike ?? null,
    // Transport
    transportMode: profile.transport_mode ?? null,
    burnerBusArrivalDate: profile.burner_bus_arrival_date ?? null,
    burnerBusArrivalTime: profile.burner_bus_arrival_time ?? null,
    // Container shipping
    containerService: profile.container_service ?? null,
    containerItemCount: profile.container_item_count ?? null,
    containerShippingNotes: profile.container_shipping_notes ?? null,
    // Bike rental
    wantsBikeRental: profile.wants_bike_rental ?? null,
    bikeTypePreference: profile.bike_type_preference ?? null,
    // Food & gear
    dietaryRestrictions: profile.dietary_restrictions,
    otherAllergies: profile.other_allergies ?? null,
    hasEpipen: profile.has_epipen,
    tshirtSize: profile.tshirt_size,
    cookOrCleanPreference: profile.cook_or_clean_preference ?? null,
    // Experience
    yearJoined: profile.year_joined,
    yearsAttended: profile.years_attended ?? [],
    is747Alumni: profile.is_747_alumni,
    // Admin fields
    adminTitle: null, // column dropped; kept for API compatibility
    adminRoles: profile.admin_roles,
    shiftCapabilities: profile.shift_capabilities,
    // Tickets
    ticketStatus: profile.ticket_status ?? null,
    ticketConfirmationNumber: profile.ticket_confirmation_number ?? null,
    ticketNotes: profile.ticket_notes ?? null,
    hasWillCallTicket: profile.has_will_call_ticket ?? null,
  };
}
