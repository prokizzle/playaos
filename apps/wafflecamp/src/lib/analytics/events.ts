/**
 * Analytics event name constants.
 * Naming convention: "{Object} {Past Tense Action}"
 */
export const EVENTS = {
  // Member — Profile
  PROFILE_UPDATED: "Profile Updated",
  PROFILE_PHOTO_UPLOADED: "Profile Photo Uploaded",
  COMMUNICATION_PREFERENCES_UPDATED: "Communication Preferences Updated",

  // Member — Shelter
  SHELTER_CREATED: "Shelter Created",
  SHELTER_JOINED: "Shelter Joined",
  SHELTER_LEFT: "Shelter Left",
  SHELTER_INVITE_SENT: "Shelter Invite Sent",
  SHELTER_INVITE_RESPONDED: "Shelter Invite Responded",
  SHELTER_UPDATED: "Shelter Updated",
  SHELTER_DELETED: "Shelter Deleted",

  // Member — Documents
  DOCUMENT_SIGNED: "Document Signed",
  SIGNING_REQUEST_CREATED: "Signing Request Created",

  // Member — Pay Dues
  DUES_TIER_SELECTED: "Dues Tier Selected",

  // Member — Meetings
  MEETING_RSVP_CREATED: "Meeting RSVP Created",
  MEETING_RSVP_CANCELLED: "Meeting RSVP Cancelled",

  // Member — Summer Camp
  SUMMER_CAMP_RSVP_SUBMITTED: "Summer Camp RSVP Submitted",
  SUMMER_CAMP_RSVP_CANCELLED: "Summer Camp RSVP Cancelled",
  SUMMER_CAMP_TASK_SIGNUP: "Summer Camp Task Signup",
  SUMMER_CAMP_TASK_CANCELLED: "Summer Camp Task Cancelled",

  // Member — Rideshare
  RIDE_OFFER_CREATED: "Ride Offer Created",
  RIDE_REQUEST_CREATED: "Ride Request Created",
  RIDE_JOIN_REQUESTED: "Ride Join Requested",
  RIDE_OFFER_CANCELLED: "Ride Offer Cancelled",
  RIDE_REQUEST_CANCELLED: "Ride Request Cancelled",

  // Member — Bikes
  BIKE_RESERVED: "Bike Reserved",
  BIKE_RENTAL_CANCELLED: "Bike Rental Cancelled",

  // Member — Packing
  PACKING_ITEM_UPDATED: "Packing Item Updated",
  CUSTOM_PACKING_ITEM_ADDED: "Custom Packing Item Added",
  CUSTOM_PACKING_ITEM_DELETED: "Custom Packing Item Deleted",

  // Member — Pack Organizer
  PACK_BIN_CREATED: "Pack Bin Created",
  PACK_BIN_UPDATED: "Pack Bin Updated",
  PACK_BIN_DELETED: "Pack Bin Deleted",
  PACK_BIN_ITEM_ASSIGNED: "Pack Bin Item Assigned",
  PACK_BIN_ITEM_REMOVED: "Pack Bin Item Removed",

  // Member — Checklist
  CHECKLIST_ITEM_TOGGLED: "Checklist Item Toggled",
  CUSTOM_CHECKLIST_ITEM_ADDED: "Custom Checklist Item Added",
  CUSTOM_CHECKLIST_ITEM_DELETED: "Custom Checklist Item Deleted",

  // Admin — Applications
  INTERVIEW_INVITE_SENT: "Interview Invite Sent",
  APPLICATION_APPROVED: "Application Approved",
  APPLICATION_REJECTED: "Application Rejected",
  APPLICATION_WAITLISTED: "Application Waitlisted",
  INTERVIEWER_ASSIGNED: "Interviewer Assigned",
  INTERVIEW_COMPLETED: "Interview Completed",
  INTERVIEW_SCHEDULED_MANUAL: "Interview Scheduled (Manual)",
  RED_FLAG_ADDED: "Red Flag Added",
  INTERVIEW_NOTE_ADDED: "Interview Note Added",

  // Admin — Members
  USER_INVITED: "User Invited",
  PROFILE_STATUS_UPDATED: "Profile Status Updated",
  PROFILE_ROLE_UPDATED: "Profile Role Updated",
  PROFILE_UPDATED_ADMIN: "Profile Updated (Admin)",
  PROFILE_DELETED: "Profile Deleted",

  // Admin — Payments
  MANUAL_PAYMENT_RECORDED: "Manual Payment Recorded",
  FEE_TIER_ASSIGNED: "Fee Tier Assigned",
  DISCOUNT_APPLIED: "Discount Applied",

  // Admin — Documents
  DOCUMENT_CREATED: "Document Created",
  DOCUMENT_TOGGLED: "Document Toggled",
  SIGNATURE_DELETED: "Signature Deleted",
  DOCUMENT_DELETED: "Document Deleted",

  // Admin — Shelters
  SHELTER_ASSIGNED_TO_POD: "Shelter Assigned to Pod",
  SHELTER_ASSIGNMENT_APPROVED: "Shelter Assignment Approved",
  SHELTER_ASSIGNMENT_REMOVED: "Shelter Assignment Removed",
  MEMBER_ASSIGNED_TO_SHELTER: "Member Assigned to Shelter",
  SHELTER_PLACEMENT_UPDATED: "Shelter Placement Updated",

  // Admin — Shifts
  SHIFT_CREATED: "Shift Created",
  SHIFTS_BULK_CREATED: "Shifts Bulk Created",
  SHIFT_DELETED: "Shift Deleted",
  SHIFT_ASSIGNMENT_CREATED: "Shift Assignment Created",
  SHIFT_SIGNUP_REMOVED: "Shift Signup Removed",
  SHIFT_ASSIGNMENTS_PUBLISHED: "Shift Assignments Published",

  // Admin — Meetings
  MEETING_CREATED: "Meeting Created",
  MEETING_DELETED: "Meeting Deleted",

  // Admin — Email
  BROADCAST_SENT: "Broadcast Sent",
  // Resend/audience segment broadcast, not the removed Segment analytics vendor.
  SEGMENT_BROADCAST_SENT: "Segment Broadcast Sent",
  CONTACT_SYNC_TRIGGERED: "Contact Sync Triggered",

  // Admin — Checkin
  MEMBER_CHECKED_IN: "Member Checked In",
  MEMBER_CHECKED_OUT: "Member Checked Out",

  // Admin — Bikes
  BIKE_CHECKED_OUT: "Bike Checked Out",
  BIKE_RETURNED: "Bike Returned",
  BIKE_ADDED_TO_INVENTORY: "Bike Added to Inventory",

  // Admin — Kitchen
  MENU_ITEM_CREATED: "Menu Item Created",
  MENU_ITEM_UPDATED: "Menu Item Updated",
  MENU_ITEM_DELETED: "Menu Item Deleted",

  // Admin — Scholarships
  SCHOLARSHIP_CREATED: "Scholarship Created",
  SCHOLARSHIP_STATUS_UPDATED: "Scholarship Status Updated",

  // Admin — Waffolympics
  WAFFOLYMPICS_TEAM_CREATED: "Waffolympics Team Created",
  WAFFOLYMPICS_EVENT_CREATED: "Waffolympics Event Created",

  // Public / Auth
  MAGIC_LINK_REQUESTED: "Magic Link Requested",
  PASSWORD_SIGN_IN: "Password Sign In",
  PASSWORD_RESET_REQUESTED: "Password Reset Requested",
  APPLICATION_DRAFT_SAVED: "Application Draft Saved",
  APPLICATION_SUBMITTED: "Application Submitted",

  // Webhooks
  PAYMENT_RECEIVED: "Payment Received",
  TICKET_CREATED: "Ticket Created",
} as const;

export type EventName = (typeof EVENTS)[keyof typeof EVENTS];

/**
 * Build analytics identify traits from a profile record.
 * Accepts a partial profile — only includes fields that are present.
 */
export function profileTraits(profile: Record<string, unknown>): Record<string, unknown> {
  const traits: Record<string, unknown> = {};

  const map: Record<string, string> = {
    email: "email",
    first_name: "firstName",
    last_name: "lastName",
    name: "name",
    role: "role",
    status: "status",
    home_city: "homeCity",
    playa_name: "playaName",
    phone: "phone",
    created_at: "createdAt",
    year_joined: "yearJoined",
    email_marketing_opt_in: "emailMarketingOptIn",
    ticket_status: "ticketStatus",
    selected_dues_tier: "selectedDuesTier",
    referral_code: "referralCode",
  };

  for (const [dbKey, traitKey] of Object.entries(map)) {
    if (dbKey in profile && profile[dbKey] != null) {
      traits[traitKey] = profile[dbKey];
    }
  }

  return traits;
}
