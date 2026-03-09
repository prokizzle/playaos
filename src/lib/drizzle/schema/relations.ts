import { relations } from "drizzle-orm/relations";

import {
  adminGoogleTokens,
  adminTeamMembers,
  adminTeams,
  applicationAuditLogs,
  applicationMessages,
  applications,
  availabilityOverrides,
  bikeInventory,
  bikeRentals,
  bikeTypes,
  bookingLinks,
  budgetItems,
  campaignEmailLogs,
  campaigns,
  campGamesEvents,
  campGamesMedals,
  campGamesRoles,
  campGamesTeamMembers,
  campGamesTeams,
  campHistory,
  campSettings,
  campYears,
  caravans,
  caravanVehicles,
  chatGroupAccessLogs,
  chatGroupInvitations,
  chatGroups,
  checkinLog,
  checklistCategories,
  checklistItems,
  deviceTokens,
  discountCodes,
  discountsApplied,
  documentReminders,
  documentSignatures,
  documents,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailFilterPresets,
  emailLogs,
  emailTemplates,
  feeAssignments,
  feeTiers,
  givebutterWidgets,
  importantDates,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  inventoryAuditLogs,
  inventoryItems,
  inventoryTransactions,
  kitchenDailyNotes,
  listingFlags,
  listingImages,
  listingReplies,
  listings,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberCampYears,
  memberChecklistProgress,
  memberCustomChecklistItems,
  memberCustomPackingItems,
  memberPackingItems,
  membersBackup,
  memberTagAssignments,
  memberTags,
  menuIngredients,
  menuItems,
  notificationLog,
  orgAbilities,
  organizations,
  orgContent,
  orgIntegrations,
  packingListCategories,
  packingListItems,
  payments,
  phoneVerifications,
  playaResources,
  pricingWindows,
  profileEditLogs,
  profiles,
  pushLogs,
  pushQueue,
  pushSettings,
  rideshareOffers,
  ridesharePassengers,
  rideshareRequests,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  scholarships,
  segmentTemplates,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
  summerCampEvents,
  summerCampRsvps,
  summerCampTaskSignups,
  summerCampTasks,
  taskComments,
  tasks,
  userProfiles,
  vendorPayments,
  vendorQuotes,
  vendors,
  webhookLogs,
} from "./schema";

export const adminTeamMembersRelations = relations(adminTeamMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [adminTeamMembers.orgId],
    references: [organizations.id],
  }),
  adminTeam: one(adminTeams, {
    fields: [adminTeamMembers.teamId],
    references: [adminTeams.id],
  }),
  profile: one(profiles, {
    fields: [adminTeamMembers.userId],
    references: [profiles.id],
  }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  adminTeamMembers: many(adminTeamMembers),
  adminTeams: many(adminTeams),
  applicationAuditLogs: many(applicationAuditLogs),
  applications: many(applications),
  bikeInventories: many(bikeInventory),
  availabilityOverrides: many(availabilityOverrides),
  applicationMessages: many(applicationMessages),
  adminGoogleTokens: many(adminGoogleTokens),
  bikeRentals: many(bikeRentals),
  bookingLinks: many(bookingLinks),
  budgetItems: many(budgetItems),
  bikeTypes: many(bikeTypes),
  campGamesEvents: many(campGamesEvents),
  campGamesTeamMembers: many(campGamesTeamMembers),
  campGamesTeams: many(campGamesTeams),
  campHistories: many(campHistory),
  campSettings: many(campSettings),
  campYears: many(campYears),
  campGamesMedals: many(campGamesMedals),
  campGamesRoles: many(campGamesRoles),
  campaigns: many(campaigns),
  caravanVehicles: many(caravanVehicles),
  chatGroupAccessLogs: many(chatGroupAccessLogs),
  campaignEmailLogs: many(campaignEmailLogs),
  chatGroupInvitations: many(chatGroupInvitations),
  caravans: many(caravans),
  chatGroups: many(chatGroups),
  checkinLogs: many(checkinLog),
  deviceTokens: many(deviceTokens),
  checklistItems: many(checklistItems),
  documentSignatures: many(documentSignatures),
  duesPayments: many(duesPayments),
  discountCodes: many(discountCodes),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailBroadcasts: many(emailBroadcasts),
  emailFilterPresets: many(emailFilterPresets),
  emailLogs: many(emailLogs),
  emailTemplates: many(emailTemplates),
  documents: many(documents),
  discountsApplieds: many(discountsApplied),
  documentReminders: many(documentReminders),
  givebutterWidgets: many(givebutterWidgets),
  feeAssignments: many(feeAssignments),
  feeTiers: many(feeTiers),
  importantDates: many(importantDates),
  interviewBookings: many(interviewBookings),
  interviewerAvailabilities: many(interviewerAvailability),
  inventoryAuditLogs: many(inventoryAuditLogs),
  inventoryItems: many(inventoryItems),
  inventoryTransactions: many(inventoryTransactions),
  interviewers: many(interviewers),
  listingFlags: many(listingFlags),
  listings: many(listings),
  listingReplies: many(listingReplies),
  listingImages: many(listingImages),
  meetings: many(meetings),
  meetingRsvps: many(meetingRsvps),
  memberChecklistProgresses: many(memberChecklistProgress),
  kitchenDailyNotes: many(kitchenDailyNotes),
  meetingDateOptions: many(meetingDateOptions),
  memberCampYears: many(memberCampYears),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberPackingItems: many(memberPackingItems),
  memberTagAssignments: many(memberTagAssignments),
  membersBackups: many(membersBackup),
  menuIngredients: many(menuIngredients),
  menuItems: many(menuItems),
  orgContents: many(orgContent),
  orgIntegrations: many(orgIntegrations),
  notificationLogs: many(notificationLog),
  orgAbilities: many(orgAbilities),
  memberCustomPackingItems: many(memberCustomPackingItems),
  memberTags: many(memberTags),
  packingListItems: many(packingListItems),
  pushLogs: many(pushLogs),
  phoneVerifications: many(phoneVerifications),
  packingListCategories: many(packingListCategories),
  playaResources: many(playaResources),
  pricingWindows: many(pricingWindows),
  profileEditLogs: many(profileEditLogs),
  payments: many(payments),
  profiles: many(profiles),
  pushQueues: many(pushQueue),
  rideshareRequests: many(rideshareRequests),
  sapAllocations: many(sapAllocations),
  sapAssignments: many(sapAssignments),
  sapDayAllocations: many(sapDayAllocations),
  scholarships: many(scholarships),
  segmentTemplates: many(segmentTemplates),
  rideshareOffers: many(rideshareOffers),
  pushSettings: many(pushSettings),
  ridesharePassengers: many(ridesharePassengers),
  taskComments: many(taskComments),
  shiftSignups: many(shiftSignups),
  shifts: many(shifts),
  summerCampEvents: many(summerCampEvents),
  shiftTypes: many(shiftTypes),
  summerCampRsvps: many(summerCampRsvps),
  summerCampTaskSignups: many(summerCampTaskSignups),
  summerCampTasks: many(summerCampTasks),
  shelterAssignments: many(shelterAssignments),
  shelters: many(shelters),
  vendors: many(vendors),
  userProfiles: many(userProfiles),
  checklistCategories: many(checklistCategories),
  tasks: many(tasks),
  vendorPayments: many(vendorPayments),
  vendorQuotes: many(vendorQuotes),
  webhookLogs: many(webhookLogs),
}));

export const adminTeamsRelations = relations(adminTeams, ({ one, many }) => ({
  adminTeamMembers: many(adminTeamMembers),
  organization: one(organizations, {
    fields: [adminTeams.orgId],
    references: [organizations.id],
  }),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  adminTeamMembers: many(adminTeamMembers),
  applications_assignedInterviewerId: many(applications, {
    relationName: "applications_assignedInterviewerId_profiles_id",
  }),
  applications_decisionMadeByUserId: many(applications, {
    relationName: "applications_decisionMadeByUserId_profiles_id",
  }),
  applications_referredByUserId: many(applications, {
    relationName: "applications_referredByUserId_profiles_id",
  }),
  applications_reviewedByUserId: many(applications, {
    relationName: "applications_reviewedByUserId_profiles_id",
  }),
  applications_userId: many(applications, {
    relationName: "applications_userId_profiles_id",
  }),
  bikeInventories_currentRenterId: many(bikeInventory, {
    relationName: "bikeInventory_currentRenterId_profiles_id",
  }),
  bikeInventories_ownerId: many(bikeInventory, {
    relationName: "bikeInventory_ownerId_profiles_id",
  }),
  bikeRentals_checkedOutBy: many(bikeRentals, {
    relationName: "bikeRentals_checkedOutBy_profiles_id",
  }),
  bikeRentals_memberId: many(bikeRentals, {
    relationName: "bikeRentals_memberId_profiles_id",
  }),
  bikeRentals_returnedTo: many(bikeRentals, {
    relationName: "bikeRentals_returnedTo_profiles_id",
  }),
  campGamesTeamMembers: many(campGamesTeamMembers),
  campHistories: many(campHistory),
  campGamesRoles: many(campGamesRoles),
  chatGroupAccessLogs: many(chatGroupAccessLogs),
  chatGroupInvitations_invitedByUserId: many(chatGroupInvitations, {
    relationName: "chatGroupInvitations_invitedByUserId_profiles_id",
  }),
  chatGroupInvitations_userId: many(chatGroupInvitations, {
    relationName: "chatGroupInvitations_userId_profiles_id",
  }),
  caravans: many(caravans),
  checkinLogs: many(checkinLog),
  documentSignatures: many(documentSignatures),
  duesPayments_paidByUserId: many(duesPayments, {
    relationName: "duesPayments_paidByUserId_profiles_id",
  }),
  duesPayments_userId: many(duesPayments, {
    relationName: "duesPayments_userId_profiles_id",
  }),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailBroadcasts: many(emailBroadcasts),
  emailFilterPresets: many(emailFilterPresets),
  emailLogs: many(emailLogs),
  emailTemplates: many(emailTemplates),
  discountsApplieds_appliedBy: many(discountsApplied, {
    relationName: "discountsApplied_appliedBy_profiles_id",
  }),
  discountsApplieds_userId: many(discountsApplied, {
    relationName: "discountsApplied_userId_profiles_id",
  }),
  documentReminders: many(documentReminders),
  feeAssignments_assignedBy: many(feeAssignments, {
    relationName: "feeAssignments_assignedBy_profiles_id",
  }),
  feeAssignments_userId: many(feeAssignments, {
    relationName: "feeAssignments_userId_profiles_id",
  }),
  inventoryAuditLogs: many(inventoryAuditLogs),
  inventoryItems: many(inventoryItems),
  inventoryTransactions: many(inventoryTransactions),
  interviewers: many(interviewers),
  meetings: many(meetings),
  meetingRsvps: many(meetingRsvps),
  memberChecklistProgresses: many(memberChecklistProgress),
  kitchenDailyNotes: many(kitchenDailyNotes),
  memberCampYears: many(memberCampYears),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberPackingItems: many(memberPackingItems),
  memberTagAssignments_assignedBy: many(memberTagAssignments, {
    relationName: "memberTagAssignments_assignedBy_profiles_id",
  }),
  memberTagAssignments_userId: many(memberTagAssignments, {
    relationName: "memberTagAssignments_userId_profiles_id",
  }),
  menuItems: many(menuItems),
  orgContents: many(orgContent),
  memberCustomPackingItems: many(memberCustomPackingItems),
  phoneVerifications: many(phoneVerifications),
  profileEditLogs: many(profileEditLogs),
  payments: many(payments),
  organization: one(organizations, {
    fields: [profiles.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [profiles.referredByUserId],
    references: [profiles.id],
    relationName: "profiles_referredByUserId_profiles_id",
  }),
  profiles: many(profiles, {
    relationName: "profiles_referredByUserId_profiles_id",
  }),
  rideshareRequests: many(rideshareRequests),
  sapAssignments: many(sapAssignments),
  scholarships: many(scholarships),
  rideshareOffers: many(rideshareOffers),
  ridesharePassengers: many(ridesharePassengers),
  taskComments: many(taskComments),
  shiftSignups_signedUpByUserId: many(shiftSignups, {
    relationName: "shiftSignups_signedUpByUserId_profiles_id",
  }),
  shiftSignups_userId: many(shiftSignups, {
    relationName: "shiftSignups_userId_profiles_id",
  }),
  summerCampRsvps: many(summerCampRsvps),
  summerCampTaskSignups: many(summerCampTaskSignups),
  shelterAssignments: many(shelterAssignments),
  shelters: many(shelters),
  tasks_assigneeId: many(tasks, {
    relationName: "tasks_assigneeId_profiles_id",
  }),
  tasks_completedBy: many(tasks, {
    relationName: "tasks_completedBy_profiles_id",
  }),
}));

export const applicationAuditLogsRelations = relations(applicationAuditLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [applicationAuditLogs.orgId],
    references: [organizations.id],
  }),
  application: one(applications, {
    fields: [applicationAuditLogs.applicationId],
    references: [applications.id],
  }),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
  applicationAuditLogs: many(applicationAuditLogs),
  organization: one(organizations, {
    fields: [applications.orgId],
    references: [organizations.id],
  }),
  profile_assignedInterviewerId: one(profiles, {
    fields: [applications.assignedInterviewerId],
    references: [profiles.id],
    relationName: "applications_assignedInterviewerId_profiles_id",
  }),
  profile_decisionMadeByUserId: one(profiles, {
    fields: [applications.decisionMadeByUserId],
    references: [profiles.id],
    relationName: "applications_decisionMadeByUserId_profiles_id",
  }),
  profile_referredByUserId: one(profiles, {
    fields: [applications.referredByUserId],
    references: [profiles.id],
    relationName: "applications_referredByUserId_profiles_id",
  }),
  profile_reviewedByUserId: one(profiles, {
    fields: [applications.reviewedByUserId],
    references: [profiles.id],
    relationName: "applications_reviewedByUserId_profiles_id",
  }),
  profile_userId: one(profiles, {
    fields: [applications.userId],
    references: [profiles.id],
    relationName: "applications_userId_profiles_id",
  }),
  applicationMessages: many(applicationMessages),
  interviewBookings: many(interviewBookings),
}));

export const bikeInventoryRelations = relations(bikeInventory, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [bikeInventory.orgId],
    references: [organizations.id],
  }),
  profile_currentRenterId: one(profiles, {
    fields: [bikeInventory.currentRenterId],
    references: [profiles.id],
    relationName: "bikeInventory_currentRenterId_profiles_id",
  }),
  profile_ownerId: one(profiles, {
    fields: [bikeInventory.ownerId],
    references: [profiles.id],
    relationName: "bikeInventory_ownerId_profiles_id",
  }),
  bikeType: one(bikeTypes, {
    fields: [bikeInventory.typeId],
    references: [bikeTypes.id],
  }),
  bikeRentals: many(bikeRentals),
}));

export const bikeTypesRelations = relations(bikeTypes, ({ one, many }) => ({
  bikeInventories: many(bikeInventory),
  bikeRentals: many(bikeRentals),
  organization: one(organizations, {
    fields: [bikeTypes.orgId],
    references: [organizations.id],
  }),
}));

export const availabilityOverridesRelations = relations(availabilityOverrides, ({ one }) => ({
  organization: one(organizations, {
    fields: [availabilityOverrides.orgId],
    references: [organizations.id],
  }),
  interviewer: one(interviewers, {
    fields: [availabilityOverrides.interviewerId],
    references: [interviewers.id],
  }),
}));

export const interviewersRelations = relations(interviewers, ({ one, many }) => ({
  availabilityOverrides: many(availabilityOverrides),
  interviewBookings: many(interviewBookings),
  interviewerAvailabilities: many(interviewerAvailability),
  organization: one(organizations, {
    fields: [interviewers.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [interviewers.userId],
    references: [profiles.id],
  }),
}));

export const applicationMessagesRelations = relations(applicationMessages, ({ one }) => ({
  organization: one(organizations, {
    fields: [applicationMessages.orgId],
    references: [organizations.id],
  }),
  application: one(applications, {
    fields: [applicationMessages.applicationId],
    references: [applications.id],
  }),
}));

export const adminGoogleTokensRelations = relations(adminGoogleTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [adminGoogleTokens.orgId],
    references: [organizations.id],
  }),
}));

export const bikeRentalsRelations = relations(bikeRentals, ({ one }) => ({
  organization: one(organizations, {
    fields: [bikeRentals.orgId],
    references: [organizations.id],
  }),
  bikeInventory: one(bikeInventory, {
    fields: [bikeRentals.bikeId],
    references: [bikeInventory.id],
  }),
  profile_checkedOutBy: one(profiles, {
    fields: [bikeRentals.checkedOutBy],
    references: [profiles.id],
    relationName: "bikeRentals_checkedOutBy_profiles_id",
  }),
  profile_memberId: one(profiles, {
    fields: [bikeRentals.memberId],
    references: [profiles.id],
    relationName: "bikeRentals_memberId_profiles_id",
  }),
  profile_returnedTo: one(profiles, {
    fields: [bikeRentals.returnedTo],
    references: [profiles.id],
    relationName: "bikeRentals_returnedTo_profiles_id",
  }),
  bikeType: one(bikeTypes, {
    fields: [bikeRentals.typeId],
    references: [bikeTypes.id],
  }),
  document: one(documents, {
    fields: [bikeRentals.waiverDocumentId],
    references: [documents.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  bikeRentals: many(bikeRentals),
  documentSignatures: many(documentSignatures),
  organization: one(organizations, {
    fields: [documents.orgId],
    references: [organizations.id],
  }),
  documentReminders: many(documentReminders),
}));

export const bookingLinksRelations = relations(bookingLinks, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [bookingLinks.orgId],
    references: [organizations.id],
  }),
  interviewBookings: many(interviewBookings),
}));

export const budgetItemsRelations = relations(budgetItems, ({ one }) => ({
  organization: one(organizations, {
    fields: [budgetItems.orgId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [budgetItems.vendorId],
    references: [vendors.id],
  }),
}));

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  budgetItems: many(budgetItems),
  organization: one(organizations, {
    fields: [vendors.orgId],
    references: [organizations.id],
  }),
  vendorPayments: many(vendorPayments),
  vendorQuotes: many(vendorQuotes),
}));

export const campGamesEventsRelations = relations(campGamesEvents, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [campGamesEvents.orgId],
    references: [organizations.id],
  }),
  campGamesRoles: many(campGamesRoles),
}));

export const campGamesTeamMembersRelations = relations(campGamesTeamMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [campGamesTeamMembers.orgId],
    references: [organizations.id],
  }),
  campGamesTeam: one(campGamesTeams, {
    fields: [campGamesTeamMembers.teamId],
    references: [campGamesTeams.id],
  }),
  profile: one(profiles, {
    fields: [campGamesTeamMembers.userId],
    references: [profiles.id],
  }),
}));

export const campGamesTeamsRelations = relations(campGamesTeams, ({ one, many }) => ({
  campGamesTeamMembers: many(campGamesTeamMembers),
  organization: one(organizations, {
    fields: [campGamesTeams.orgId],
    references: [organizations.id],
  }),
}));

export const campHistoryRelations = relations(campHistory, ({ one }) => ({
  organization: one(organizations, {
    fields: [campHistory.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [campHistory.userId],
    references: [profiles.id],
  }),
}));

export const campSettingsRelations = relations(campSettings, ({ one }) => ({
  organization: one(organizations, {
    fields: [campSettings.orgId],
    references: [organizations.id],
  }),
}));

export const campYearsRelations = relations(campYears, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [campYears.orgId],
    references: [organizations.id],
  }),
  campYear: one(campYears, {
    fields: [campYears.rolledFromYear],
    references: [campYears.year],
    relationName: "campYears_rolledFromYear_campYears_year",
  }),
  campYears: many(campYears, {
    relationName: "campYears_rolledFromYear_campYears_year",
  }),
}));

export const campGamesMedalsRelations = relations(campGamesMedals, ({ one }) => ({
  organization: one(organizations, {
    fields: [campGamesMedals.orgId],
    references: [organizations.id],
  }),
}));

export const campGamesRolesRelations = relations(campGamesRoles, ({ one }) => ({
  organization: one(organizations, {
    fields: [campGamesRoles.orgId],
    references: [organizations.id],
  }),
  campGamesEvent: one(campGamesEvents, {
    fields: [campGamesRoles.eventId],
    references: [campGamesEvents.id],
  }),
  profile: one(profiles, {
    fields: [campGamesRoles.userId],
    references: [profiles.id],
  }),
}));

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [campaigns.orgId],
    references: [organizations.id],
  }),
  campaignEmailLogs: many(campaignEmailLogs),
}));

export const caravanVehiclesRelations = relations(caravanVehicles, ({ one }) => ({
  organization: one(organizations, {
    fields: [caravanVehicles.orgId],
    references: [organizations.id],
  }),
  caravan: one(caravans, {
    fields: [caravanVehicles.caravanId],
    references: [caravans.id],
  }),
  rideshareOffer: one(rideshareOffers, {
    fields: [caravanVehicles.rideshareOfferId],
    references: [rideshareOffers.id],
  }),
}));

export const caravansRelations = relations(caravans, ({ one, many }) => ({
  caravanVehicles: many(caravanVehicles),
  organization: one(organizations, {
    fields: [caravans.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [caravans.createdBy],
    references: [profiles.id],
  }),
}));

export const rideshareOffersRelations = relations(rideshareOffers, ({ one, many }) => ({
  caravanVehicles: many(caravanVehicles),
  rideshareRequests: many(rideshareRequests),
  organization: one(organizations, {
    fields: [rideshareOffers.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [rideshareOffers.driverId],
    references: [profiles.id],
  }),
  ridesharePassengers: many(ridesharePassengers),
}));

export const chatGroupAccessLogsRelations = relations(chatGroupAccessLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [chatGroupAccessLogs.orgId],
    references: [organizations.id],
  }),
  chatGroup: one(chatGroups, {
    fields: [chatGroupAccessLogs.chatGroupId],
    references: [chatGroups.id],
  }),
  profile: one(profiles, {
    fields: [chatGroupAccessLogs.userId],
    references: [profiles.id],
  }),
}));

export const chatGroupsRelations = relations(chatGroups, ({ one, many }) => ({
  chatGroupAccessLogs: many(chatGroupAccessLogs),
  chatGroupInvitations: many(chatGroupInvitations),
  organization: one(organizations, {
    fields: [chatGroups.orgId],
    references: [organizations.id],
  }),
}));

export const campaignEmailLogsRelations = relations(campaignEmailLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [campaignEmailLogs.orgId],
    references: [organizations.id],
  }),
  campaign: one(campaigns, {
    fields: [campaignEmailLogs.campaignId],
    references: [campaigns.id],
  }),
  userProfile: one(userProfiles, {
    fields: [campaignEmailLogs.userId],
    references: [userProfiles.id],
  }),
}));

export const userProfilesRelations = relations(userProfiles, ({ one, many }) => ({
  campaignEmailLogs: many(campaignEmailLogs),
  organization: one(organizations, {
    fields: [userProfiles.orgId],
    references: [organizations.id],
  }),
}));

export const chatGroupInvitationsRelations = relations(chatGroupInvitations, ({ one }) => ({
  organization: one(organizations, {
    fields: [chatGroupInvitations.orgId],
    references: [organizations.id],
  }),
  chatGroup: one(chatGroups, {
    fields: [chatGroupInvitations.chatGroupId],
    references: [chatGroups.id],
  }),
  profile_invitedByUserId: one(profiles, {
    fields: [chatGroupInvitations.invitedByUserId],
    references: [profiles.id],
    relationName: "chatGroupInvitations_invitedByUserId_profiles_id",
  }),
  profile_userId: one(profiles, {
    fields: [chatGroupInvitations.userId],
    references: [profiles.id],
    relationName: "chatGroupInvitations_userId_profiles_id",
  }),
}));

export const checkinLogRelations = relations(checkinLog, ({ one }) => ({
  organization: one(organizations, {
    fields: [checkinLog.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [checkinLog.userId],
    references: [profiles.id],
  }),
}));

export const deviceTokensRelations = relations(deviceTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [deviceTokens.orgId],
    references: [organizations.id],
  }),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [checklistItems.orgId],
    references: [organizations.id],
  }),
  checklistCategory: one(checklistCategories, {
    fields: [checklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  memberChecklistProgresses: many(memberChecklistProgress),
}));

export const checklistCategoriesRelations = relations(checklistCategories, ({ one, many }) => ({
  checklistItems: many(checklistItems),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  organization: one(organizations, {
    fields: [checklistCategories.orgId],
    references: [organizations.id],
  }),
}));

export const documentSignaturesRelations = relations(documentSignatures, ({ one }) => ({
  organization: one(organizations, {
    fields: [documentSignatures.orgId],
    references: [organizations.id],
  }),
  document: one(documents, {
    fields: [documentSignatures.documentId],
    references: [documents.id],
  }),
  profile: one(profiles, {
    fields: [documentSignatures.userId],
    references: [profiles.id],
  }),
}));

export const duesPaymentsRelations = relations(duesPayments, ({ one }) => ({
  organization: one(organizations, {
    fields: [duesPayments.orgId],
    references: [organizations.id],
  }),
  feeTier: one(feeTiers, {
    fields: [duesPayments.feeTierId],
    references: [feeTiers.id],
  }),
  profile_paidByUserId: one(profiles, {
    fields: [duesPayments.paidByUserId],
    references: [profiles.id],
    relationName: "duesPayments_paidByUserId_profiles_id",
  }),
  payment: one(payments, {
    fields: [duesPayments.paymentId],
    references: [payments.id],
  }),
  profile_userId: one(profiles, {
    fields: [duesPayments.userId],
    references: [profiles.id],
    relationName: "duesPayments_userId_profiles_id",
  }),
}));

export const feeTiersRelations = relations(feeTiers, ({ one, many }) => ({
  duesPayments: many(duesPayments),
  feeAssignments: many(feeAssignments),
  organization: one(organizations, {
    fields: [feeTiers.orgId],
    references: [organizations.id],
  }),
  membersBackups: many(membersBackup),
  pricingWindows: many(pricingWindows),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  duesPayments: many(duesPayments),
  organization: one(organizations, {
    fields: [payments.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [payments.userId],
    references: [profiles.id],
  }),
}));

export const discountCodesRelations = relations(discountCodes, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [discountCodes.orgId],
    references: [organizations.id],
  }),
  discountsApplieds: many(discountsApplied),
  membersBackups: many(membersBackup),
  scholarships: many(scholarships),
}));

export const emailBroadcastRecipientsRelations = relations(emailBroadcastRecipients, ({ one }) => ({
  organization: one(organizations, {
    fields: [emailBroadcastRecipients.orgId],
    references: [organizations.id],
  }),
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailBroadcastRecipients.broadcastId],
    references: [emailBroadcasts.id],
  }),
  profile: one(profiles, {
    fields: [emailBroadcastRecipients.userId],
    references: [profiles.id],
  }),
}));

export const emailBroadcastsRelations = relations(emailBroadcasts, ({ one, many }) => ({
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  organization: one(organizations, {
    fields: [emailBroadcasts.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [emailBroadcasts.sentBy],
    references: [profiles.id],
  }),
  emailLogs: many(emailLogs),
}));

export const emailFilterPresetsRelations = relations(emailFilterPresets, ({ one }) => ({
  organization: one(organizations, {
    fields: [emailFilterPresets.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [emailFilterPresets.createdBy],
    references: [profiles.id],
  }),
}));

export const emailLogsRelations = relations(emailLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [emailLogs.orgId],
    references: [organizations.id],
  }),
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailLogs.broadcastId],
    references: [emailBroadcasts.id],
  }),
  profile: one(profiles, {
    fields: [emailLogs.userId],
    references: [profiles.id],
  }),
}));

export const emailTemplatesRelations = relations(emailTemplates, ({ one }) => ({
  organization: one(organizations, {
    fields: [emailTemplates.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [emailTemplates.updatedBy],
    references: [profiles.id],
  }),
}));

export const discountsAppliedRelations = relations(discountsApplied, ({ one }) => ({
  organization: one(organizations, {
    fields: [discountsApplied.orgId],
    references: [organizations.id],
  }),
  profile_appliedBy: one(profiles, {
    fields: [discountsApplied.appliedBy],
    references: [profiles.id],
    relationName: "discountsApplied_appliedBy_profiles_id",
  }),
  discountCode: one(discountCodes, {
    fields: [discountsApplied.discountCodeId],
    references: [discountCodes.id],
  }),
  profile_userId: one(profiles, {
    fields: [discountsApplied.userId],
    references: [profiles.id],
    relationName: "discountsApplied_userId_profiles_id",
  }),
}));

export const documentRemindersRelations = relations(documentReminders, ({ one }) => ({
  organization: one(organizations, {
    fields: [documentReminders.orgId],
    references: [organizations.id],
  }),
  document: one(documents, {
    fields: [documentReminders.documentId],
    references: [documents.id],
  }),
  profile: one(profiles, {
    fields: [documentReminders.userId],
    references: [profiles.id],
  }),
}));

export const givebutterWidgetsRelations = relations(givebutterWidgets, ({ one }) => ({
  organization: one(organizations, {
    fields: [givebutterWidgets.orgId],
    references: [organizations.id],
  }),
}));

export const feeAssignmentsRelations = relations(feeAssignments, ({ one }) => ({
  organization: one(organizations, {
    fields: [feeAssignments.orgId],
    references: [organizations.id],
  }),
  profile_assignedBy: one(profiles, {
    fields: [feeAssignments.assignedBy],
    references: [profiles.id],
    relationName: "feeAssignments_assignedBy_profiles_id",
  }),
  feeTier: one(feeTiers, {
    fields: [feeAssignments.feeTierId],
    references: [feeTiers.id],
  }),
  profile_userId: one(profiles, {
    fields: [feeAssignments.userId],
    references: [profiles.id],
    relationName: "feeAssignments_userId_profiles_id",
  }),
}));

export const importantDatesRelations = relations(importantDates, ({ one }) => ({
  organization: one(organizations, {
    fields: [importantDates.orgId],
    references: [organizations.id],
  }),
}));

export const interviewBookingsRelations = relations(interviewBookings, ({ one }) => ({
  organization: one(organizations, {
    fields: [interviewBookings.orgId],
    references: [organizations.id],
  }),
  application: one(applications, {
    fields: [interviewBookings.applicationId],
    references: [applications.id],
  }),
  bookingLink: one(bookingLinks, {
    fields: [interviewBookings.bookingLinkId],
    references: [bookingLinks.id],
  }),
  interviewer: one(interviewers, {
    fields: [interviewBookings.interviewerId],
    references: [interviewers.id],
  }),
}));

export const interviewerAvailabilityRelations = relations(interviewerAvailability, ({ one }) => ({
  organization: one(organizations, {
    fields: [interviewerAvailability.orgId],
    references: [organizations.id],
  }),
  interviewer: one(interviewers, {
    fields: [interviewerAvailability.interviewerId],
    references: [interviewers.id],
  }),
}));

export const inventoryAuditLogsRelations = relations(inventoryAuditLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [inventoryAuditLogs.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [inventoryAuditLogs.auditedBy],
    references: [profiles.id],
  }),
  inventoryItem: one(inventoryItems, {
    fields: [inventoryAuditLogs.itemId],
    references: [inventoryItems.id],
  }),
}));

export const inventoryItemsRelations = relations(inventoryItems, ({ one, many }) => ({
  inventoryAuditLogs: many(inventoryAuditLogs),
  organization: one(organizations, {
    fields: [inventoryItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [inventoryItems.auditedBy],
    references: [profiles.id],
  }),
  inventoryTransactions: many(inventoryTransactions),
}));

export const inventoryTransactionsRelations = relations(inventoryTransactions, ({ one }) => ({
  organization: one(organizations, {
    fields: [inventoryTransactions.orgId],
    references: [organizations.id],
  }),
  inventoryItem: one(inventoryItems, {
    fields: [inventoryTransactions.itemId],
    references: [inventoryItems.id],
  }),
  profile: one(profiles, {
    fields: [inventoryTransactions.performedBy],
    references: [profiles.id],
  }),
}));

export const listingFlagsRelations = relations(listingFlags, ({ one }) => ({
  organization: one(organizations, {
    fields: [listingFlags.orgId],
    references: [organizations.id],
  }),
  listing: one(listings, {
    fields: [listingFlags.listingId],
    references: [listings.id],
  }),
}));

export const listingsRelations = relations(listings, ({ one, many }) => ({
  listingFlags: many(listingFlags),
  organization: one(organizations, {
    fields: [listings.orgId],
    references: [organizations.id],
  }),
  listingReplies: many(listingReplies),
  listingImages: many(listingImages),
}));

export const listingRepliesRelations = relations(listingReplies, ({ one }) => ({
  organization: one(organizations, {
    fields: [listingReplies.orgId],
    references: [organizations.id],
  }),
  listing: one(listings, {
    fields: [listingReplies.listingId],
    references: [listings.id],
  }),
}));

export const listingImagesRelations = relations(listingImages, ({ one }) => ({
  organization: one(organizations, {
    fields: [listingImages.orgId],
    references: [organizations.id],
  }),
  listing: one(listings, {
    fields: [listingImages.listingId],
    references: [listings.id],
  }),
}));

export const meetingsRelations = relations(meetings, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [meetings.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [meetings.createdBy],
    references: [profiles.id],
  }),
  meetingRsvps: many(meetingRsvps),
  meetingDateOptions: many(meetingDateOptions),
}));

export const meetingRsvpsRelations = relations(meetingRsvps, ({ one }) => ({
  organization: one(organizations, {
    fields: [meetingRsvps.orgId],
    references: [organizations.id],
  }),
  meetingDateOption: one(meetingDateOptions, {
    fields: [meetingRsvps.dateOptionId],
    references: [meetingDateOptions.id],
  }),
  meeting: one(meetings, {
    fields: [meetingRsvps.meetingId],
    references: [meetings.id],
  }),
  profile: one(profiles, {
    fields: [meetingRsvps.userId],
    references: [profiles.id],
  }),
}));

export const meetingDateOptionsRelations = relations(meetingDateOptions, ({ one, many }) => ({
  meetingRsvps: many(meetingRsvps),
  organization: one(organizations, {
    fields: [meetingDateOptions.orgId],
    references: [organizations.id],
  }),
  meeting: one(meetings, {
    fields: [meetingDateOptions.meetingId],
    references: [meetings.id],
  }),
}));

export const memberChecklistProgressRelations = relations(memberChecklistProgress, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberChecklistProgress.orgId],
    references: [organizations.id],
  }),
  checklistItem: one(checklistItems, {
    fields: [memberChecklistProgress.itemId],
    references: [checklistItems.id],
  }),
  profile: one(profiles, {
    fields: [memberChecklistProgress.userId],
    references: [profiles.id],
  }),
}));

export const kitchenDailyNotesRelations = relations(kitchenDailyNotes, ({ one }) => ({
  organization: one(organizations, {
    fields: [kitchenDailyNotes.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [kitchenDailyNotes.createdBy],
    references: [profiles.id],
  }),
}));

export const memberCampYearsRelations = relations(memberCampYears, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberCampYears.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberCampYears.userId],
    references: [profiles.id],
  }),
}));

export const memberCustomChecklistItemsRelations = relations(memberCustomChecklistItems, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberCustomChecklistItems.orgId],
    references: [organizations.id],
  }),
  checklistCategory: one(checklistCategories, {
    fields: [memberCustomChecklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomChecklistItems.userId],
    references: [profiles.id],
  }),
}));

export const memberPackingItemsRelations = relations(memberPackingItems, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberPackingItems.orgId],
    references: [organizations.id],
  }),
  packingListItem: one(packingListItems, {
    fields: [memberPackingItems.itemId],
    references: [packingListItems.id],
  }),
  profile: one(profiles, {
    fields: [memberPackingItems.userId],
    references: [profiles.id],
  }),
}));

export const packingListItemsRelations = relations(packingListItems, ({ one, many }) => ({
  memberPackingItems: many(memberPackingItems),
  organization: one(organizations, {
    fields: [packingListItems.orgId],
    references: [organizations.id],
  }),
  packingListCategory: one(packingListCategories, {
    fields: [packingListItems.categoryId],
    references: [packingListCategories.id],
  }),
}));

export const memberTagAssignmentsRelations = relations(memberTagAssignments, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberTagAssignments.orgId],
    references: [organizations.id],
  }),
  profile_assignedBy: one(profiles, {
    fields: [memberTagAssignments.assignedBy],
    references: [profiles.id],
    relationName: "memberTagAssignments_assignedBy_profiles_id",
  }),
  memberTag: one(memberTags, {
    fields: [memberTagAssignments.tagId],
    references: [memberTags.id],
  }),
  profile_userId: one(profiles, {
    fields: [memberTagAssignments.userId],
    references: [profiles.id],
    relationName: "memberTagAssignments_userId_profiles_id",
  }),
}));

export const memberTagsRelations = relations(memberTags, ({ one, many }) => ({
  memberTagAssignments: many(memberTagAssignments),
  organization: one(organizations, {
    fields: [memberTags.orgId],
    references: [organizations.id],
  }),
}));

export const membersBackupRelations = relations(membersBackup, ({ one }) => ({
  organization: one(organizations, {
    fields: [membersBackup.orgId],
    references: [organizations.id],
  }),
  discountCode: one(discountCodes, {
    fields: [membersBackup.discountCodeId],
    references: [discountCodes.id],
  }),
  feeTier: one(feeTiers, {
    fields: [membersBackup.feeTierId],
    references: [feeTiers.id],
  }),
}));

export const menuIngredientsRelations = relations(menuIngredients, ({ one }) => ({
  organization: one(organizations, {
    fields: [menuIngredients.orgId],
    references: [organizations.id],
  }),
  menuItem: one(menuItems, {
    fields: [menuIngredients.menuItemId],
    references: [menuItems.id],
  }),
}));

export const menuItemsRelations = relations(menuItems, ({ one, many }) => ({
  menuIngredients: many(menuIngredients),
  organization: one(organizations, {
    fields: [menuItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [menuItems.createdBy],
    references: [profiles.id],
  }),
}));

export const orgContentRelations = relations(orgContent, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgContent.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [orgContent.updatedBy],
    references: [profiles.id],
  }),
}));

export const notificationLogRelations = relations(notificationLog, ({ one }) => ({
  organization: one(organizations, {
    fields: [notificationLog.orgId],
    references: [organizations.id],
  }),
}));

export const orgAbilitiesRelations = relations(orgAbilities, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgAbilities.orgId],
    references: [organizations.id],
  }),
}));

export const memberCustomPackingItemsRelations = relations(memberCustomPackingItems, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberCustomPackingItems.orgId],
    references: [organizations.id],
  }),
  packingListCategory: one(packingListCategories, {
    fields: [memberCustomPackingItems.categoryId],
    references: [packingListCategories.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomPackingItems.userId],
    references: [profiles.id],
  }),
}));

export const packingListCategoriesRelations = relations(packingListCategories, ({ one, many }) => ({
  memberCustomPackingItems: many(memberCustomPackingItems),
  packingListItems: many(packingListItems),
  organization: one(organizations, {
    fields: [packingListCategories.orgId],
    references: [organizations.id],
  }),
}));

export const pushLogsRelations = relations(pushLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushLogs.orgId],
    references: [organizations.id],
  }),
}));

export const phoneVerificationsRelations = relations(phoneVerifications, ({ one }) => ({
  organization: one(organizations, {
    fields: [phoneVerifications.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [phoneVerifications.userId],
    references: [profiles.id],
  }),
}));

export const playaResourcesRelations = relations(playaResources, ({ one }) => ({
  organization: one(organizations, {
    fields: [playaResources.orgId],
    references: [organizations.id],
  }),
}));

export const pricingWindowsRelations = relations(pricingWindows, ({ one }) => ({
  organization: one(organizations, {
    fields: [pricingWindows.orgId],
    references: [organizations.id],
  }),
  feeTier: one(feeTiers, {
    fields: [pricingWindows.feeTierId],
    references: [feeTiers.id],
  }),
}));

export const profileEditLogsRelations = relations(profileEditLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [profileEditLogs.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [profileEditLogs.profileId],
    references: [profiles.id],
  }),
}));

export const pushQueueRelations = relations(pushQueue, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushQueue.orgId],
    references: [organizations.id],
  }),
}));

export const rideshareRequestsRelations = relations(rideshareRequests, ({ one }) => ({
  organization: one(organizations, {
    fields: [rideshareRequests.orgId],
    references: [organizations.id],
  }),
  rideshareOffer: one(rideshareOffers, {
    fields: [rideshareRequests.matchedOfferId],
    references: [rideshareOffers.id],
  }),
  profile: one(profiles, {
    fields: [rideshareRequests.passengerId],
    references: [profiles.id],
  }),
}));

export const sapAllocationsRelations = relations(sapAllocations, ({ one }) => ({
  organization: one(organizations, {
    fields: [sapAllocations.orgId],
    references: [organizations.id],
  }),
}));

export const sapAssignmentsRelations = relations(sapAssignments, ({ one }) => ({
  organization: one(organizations, {
    fields: [sapAssignments.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [sapAssignments.userId],
    references: [profiles.id],
  }),
}));

export const sapDayAllocationsRelations = relations(sapDayAllocations, ({ one }) => ({
  organization: one(organizations, {
    fields: [sapDayAllocations.orgId],
    references: [organizations.id],
  }),
}));

export const scholarshipsRelations = relations(scholarships, ({ one }) => ({
  organization: one(organizations, {
    fields: [scholarships.orgId],
    references: [organizations.id],
  }),
  discountCode: one(discountCodes, {
    fields: [scholarships.discountCodeId],
    references: [discountCodes.id],
  }),
  profile: one(profiles, {
    fields: [scholarships.userId],
    references: [profiles.id],
  }),
}));

export const segmentTemplatesRelations = relations(segmentTemplates, ({ one }) => ({
  organization: one(organizations, {
    fields: [segmentTemplates.orgId],
    references: [organizations.id],
  }),
}));

export const pushSettingsRelations = relations(pushSettings, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushSettings.orgId],
    references: [organizations.id],
  }),
}));

export const ridesharePassengersRelations = relations(ridesharePassengers, ({ one }) => ({
  organization: one(organizations, {
    fields: [ridesharePassengers.orgId],
    references: [organizations.id],
  }),
  rideshareOffer: one(rideshareOffers, {
    fields: [ridesharePassengers.offerId],
    references: [rideshareOffers.id],
  }),
  profile: one(profiles, {
    fields: [ridesharePassengers.passengerId],
    references: [profiles.id],
  }),
}));

export const taskCommentsRelations = relations(taskComments, ({ one }) => ({
  organization: one(organizations, {
    fields: [taskComments.orgId],
    references: [organizations.id],
  }),
  task: one(tasks, {
    fields: [taskComments.taskId],
    references: [tasks.id],
  }),
  profile: one(profiles, {
    fields: [taskComments.userId],
    references: [profiles.id],
  }),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  taskComments: many(taskComments),
  organization: one(organizations, {
    fields: [tasks.orgId],
    references: [organizations.id],
  }),
  profile_assigneeId: one(profiles, {
    fields: [tasks.assigneeId],
    references: [profiles.id],
    relationName: "tasks_assigneeId_profiles_id",
  }),
  profile_completedBy: one(profiles, {
    fields: [tasks.completedBy],
    references: [profiles.id],
    relationName: "tasks_completedBy_profiles_id",
  }),
  task: one(tasks, {
    fields: [tasks.parentTaskId],
    references: [tasks.id],
    relationName: "tasks_parentTaskId_tasks_id",
  }),
  tasks: many(tasks, {
    relationName: "tasks_parentTaskId_tasks_id",
  }),
}));

export const shiftSignupsRelations = relations(shiftSignups, ({ one }) => ({
  organization: one(organizations, {
    fields: [shiftSignups.orgId],
    references: [organizations.id],
  }),
  shift: one(shifts, {
    fields: [shiftSignups.shiftId],
    references: [shifts.id],
  }),
  profile_signedUpByUserId: one(profiles, {
    fields: [shiftSignups.signedUpByUserId],
    references: [profiles.id],
    relationName: "shiftSignups_signedUpByUserId_profiles_id",
  }),
  profile_userId: one(profiles, {
    fields: [shiftSignups.userId],
    references: [profiles.id],
    relationName: "shiftSignups_userId_profiles_id",
  }),
}));

export const shiftsRelations = relations(shifts, ({ one, many }) => ({
  shiftSignups: many(shiftSignups),
  organization: one(organizations, {
    fields: [shifts.orgId],
    references: [organizations.id],
  }),
  shiftType: one(shiftTypes, {
    fields: [shifts.shiftTypeId],
    references: [shiftTypes.id],
  }),
}));

export const shiftTypesRelations = relations(shiftTypes, ({ one, many }) => ({
  shifts: many(shifts),
  organization: one(organizations, {
    fields: [shiftTypes.orgId],
    references: [organizations.id],
  }),
}));

export const summerCampEventsRelations = relations(summerCampEvents, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [summerCampEvents.orgId],
    references: [organizations.id],
  }),
  summerCampRsvps: many(summerCampRsvps),
  summerCampTasks: many(summerCampTasks),
}));

export const summerCampRsvpsRelations = relations(summerCampRsvps, ({ one }) => ({
  organization: one(organizations, {
    fields: [summerCampRsvps.orgId],
    references: [organizations.id],
  }),
  summerCampEvent: one(summerCampEvents, {
    fields: [summerCampRsvps.eventId],
    references: [summerCampEvents.id],
  }),
  profile: one(profiles, {
    fields: [summerCampRsvps.userId],
    references: [profiles.id],
  }),
}));

export const summerCampTaskSignupsRelations = relations(summerCampTaskSignups, ({ one }) => ({
  organization: one(organizations, {
    fields: [summerCampTaskSignups.orgId],
    references: [organizations.id],
  }),
  summerCampTask: one(summerCampTasks, {
    fields: [summerCampTaskSignups.taskId],
    references: [summerCampTasks.id],
  }),
  profile: one(profiles, {
    fields: [summerCampTaskSignups.userId],
    references: [profiles.id],
  }),
}));

export const summerCampTasksRelations = relations(summerCampTasks, ({ one, many }) => ({
  summerCampTaskSignups: many(summerCampTaskSignups),
  organization: one(organizations, {
    fields: [summerCampTasks.orgId],
    references: [organizations.id],
  }),
  summerCampEvent: one(summerCampEvents, {
    fields: [summerCampTasks.eventId],
    references: [summerCampEvents.id],
  }),
}));

export const shelterAssignmentsRelations = relations(shelterAssignments, ({ one }) => ({
  organization: one(organizations, {
    fields: [shelterAssignments.orgId],
    references: [organizations.id],
  }),
  shelter: one(shelters, {
    fields: [shelterAssignments.shelterId],
    references: [shelters.id],
  }),
  profile: one(profiles, {
    fields: [shelterAssignments.userId],
    references: [profiles.id],
  }),
}));

export const sheltersRelations = relations(shelters, ({ one, many }) => ({
  shelterAssignments: many(shelterAssignments),
  organization: one(organizations, {
    fields: [shelters.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [shelters.ownerUserId],
    references: [profiles.id],
  }),
}));

export const vendorPaymentsRelations = relations(vendorPayments, ({ one }) => ({
  organization: one(organizations, {
    fields: [vendorPayments.orgId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [vendorPayments.vendorId],
    references: [vendors.id],
  }),
}));

export const vendorQuotesRelations = relations(vendorQuotes, ({ one }) => ({
  organization: one(organizations, {
    fields: [vendorQuotes.orgId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [vendorQuotes.vendorId],
    references: [vendors.id],
  }),
}));

export const webhookLogsRelations = relations(webhookLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [webhookLogs.orgId],
    references: [organizations.id],
  }),
}));

export const orgIntegrationsRelations = relations(orgIntegrations, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgIntegrations.orgId],
    references: [organizations.id],
  }),
}));
