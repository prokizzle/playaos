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
  orgAbilities,
  organizations,
  orgContent,
  packingListCategories,
  packingListItems,
  payments,
  phoneVerifications,
  pricingWindows,
  profileEditLogs,
  profiles,
  pushQueue,
  pushSettings,
  rideshareOffers,
  ridesharePassengers,
  rideshareRequests,
  sapAssignments,
  scholarships,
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
} from "./schema";

export const organizationsRelations = relations(organizations, ({ many }) => ({
  profiles: many(profiles),
  pushQueue: many(pushQueue),
  pushSettings: many(pushSettings),
  userProfiles: many(userProfiles),
  campaigns: many(campaigns),
  campaignEmailLogs: many(campaignEmailLogs),
  feeTiers: many(feeTiers),
  pricingWindows: many(pricingWindows),
  shelterAssignments: many(shelterAssignments),
  shelters: many(shelters),
  shiftTypes: many(shiftTypes),
  shifts: many(shifts),
  payments: many(payments),
  shiftSignups: many(shiftSignups),
  emailBroadcasts: many(emailBroadcasts),
  documents: many(documents),
  documentReminders: many(documentReminders),
  emailLogs: many(emailLogs),
  campHistory: many(campHistory),
  membersBackup: many(membersBackup),
  discountCodes: many(discountCodes),
  documentSignatures: many(documentSignatures),
  applications: many(applications),
  discountsApplied: many(discountsApplied),
  feeAssignments: many(feeAssignments),
  applicationAuditLogs: many(applicationAuditLogs),
  applicationMessages: many(applicationMessages),
  sapAssignments: many(sapAssignments),
  bikeInventory: many(bikeInventory),
  bikeRentals: many(bikeRentals),
  bikeTypes: many(bikeTypes),
  vendors: many(vendors),
  vendorPayments: many(vendorPayments),
  budgetItems: many(budgetItems),
  inventoryItems: many(inventoryItems),
  inventoryTransactions: many(inventoryTransactions),
  tasks: many(tasks),
  taskComments: many(taskComments),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailFilterPresets: many(emailFilterPresets),
  phoneVerifications: many(phoneVerifications),
  chatGroups: many(chatGroups),
  chatGroupAccessLogs: many(chatGroupAccessLogs),
  rideshareOffers: many(rideshareOffers),
  rideshareRequests: many(rideshareRequests),
  caravans: many(caravans),
  caravanVehicles: many(caravanVehicles),
  ridesharePassengers: many(ridesharePassengers),
  summerCampEvents: many(summerCampEvents),
  summerCampTasks: many(summerCampTasks),
  summerCampTaskSignups: many(summerCampTaskSignups),
  summerCampRsvps: many(summerCampRsvps),
  menuItems: many(menuItems),
  menuIngredients: many(menuIngredients),
  kitchenDailyNotes: many(kitchenDailyNotes),
  campGamesTeams: many(campGamesTeams),
  campGamesTeamMembers: many(campGamesTeamMembers),
  campGamesEvents: many(campGamesEvents),
  campGamesRoles: many(campGamesRoles),
  interviewers: many(interviewers),
  interviewerAvailability: many(interviewerAvailability),
  availabilityOverrides: many(availabilityOverrides),
  deviceTokens: many(deviceTokens),
  interviewBookings: many(interviewBookings),
  bookingLinks: many(bookingLinks),
  duesPayments: many(duesPayments),
  chatGroupInvitations: many(chatGroupInvitations),
  scholarships: many(scholarships),
  packingListCategories: many(packingListCategories),
  packingListItems: many(packingListItems),
  memberPackingItems: many(memberPackingItems),
  memberCustomPackingItems: many(memberCustomPackingItems),
  memberTagAssignments: many(memberTagAssignments),
  memberTags: many(memberTags),
  listings: many(listings),
  listingImages: many(listingImages),
  listingReplies: many(listingReplies),
  listingFlags: many(listingFlags),
  campSettings: many(campSettings),
  campYears: many(campYears),
  vendorQuotes: many(vendorQuotes),
  checkinLog: many(checkinLog),
  adminTeams: many(adminTeams),
  adminTeamMembers: many(adminTeamMembers),
  profileEditLogs: many(profileEditLogs),
  adminGoogleTokens: many(adminGoogleTokens),
  meetings: many(meetings),
  meetingDateOptions: many(meetingDateOptions),
  meetingRsvps: many(meetingRsvps),
  inventoryAuditLogs: many(inventoryAuditLogs),
  checklistCategories: many(checklistCategories),
  checklistItems: many(checklistItems),
  memberChecklistProgress: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCampYears: many(memberCampYears),
  orgAbilities: many(orgAbilities),
  orgContent: many(orgContent),
  emailTemplates: many(emailTemplates),
}));

export const pushQueueRelations = relations(pushQueue, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushQueue.orgId],
    references: [organizations.id],
  }),
}));

export const pushSettingsRelations = relations(pushSettings, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushSettings.orgId],
    references: [organizations.id],
  }),
}));

export const userProfilesRelations = relations(userProfiles, ({ one, many }) => ({
  campaignEmailLogs: many(campaignEmailLogs),
  organization: one(organizations, {
    fields: [userProfiles.orgId],
    references: [organizations.id],
  }),
}));

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
  campaignEmailLogs: many(campaignEmailLogs),
  organization: one(organizations, {
    fields: [campaigns.orgId],
    references: [organizations.id],
  }),
}));

export const campaignEmailLogsRelations = relations(campaignEmailLogs, ({ one }) => ({
  campaign: one(campaigns, {
    fields: [campaignEmailLogs.campaignId],
    references: [campaigns.id],
  }),
  userProfile: one(userProfiles, {
    fields: [campaignEmailLogs.userId],
    references: [userProfiles.id],
  }),
  organization: one(organizations, {
    fields: [campaignEmailLogs.orgId],
    references: [organizations.id],
  }),
}));

export const pricingWindowsRelations = relations(pricingWindows, ({ one }) => ({
  feeTier: one(feeTiers, {
    fields: [pricingWindows.feeTierId],
    references: [feeTiers.id],
  }),
  organization: one(organizations, {
    fields: [pricingWindows.orgId],
    references: [organizations.id],
  }),
}));

export const feeTiersRelations = relations(feeTiers, ({ one, many }) => ({
  pricingWindows: many(pricingWindows),
  membersBackups: many(membersBackup),
  feeAssignments: many(feeAssignments),
  organization: one(organizations, {
    fields: [feeTiers.orgId],
    references: [organizations.id],
  }),
}));

export const shelterAssignmentsRelations = relations(shelterAssignments, ({ one }) => ({
  shelter: one(shelters, {
    fields: [shelterAssignments.shelterId],
    references: [shelters.id],
  }),
  profile: one(profiles, {
    fields: [shelterAssignments.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [shelterAssignments.orgId],
    references: [organizations.id],
  }),
}));

export const sheltersRelations = relations(shelters, ({ one, many }) => ({
  shelterAssignments: many(shelterAssignments),
  profile: one(profiles, {
    fields: [shelters.ownerUserId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [shelters.orgId],
    references: [organizations.id],
  }),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  shelterAssignments: many(shelterAssignments),
  shelters: many(shelters),
  payments: many(payments),
  shiftSignups_signedUpByUserId: many(shiftSignups, {
    relationName: "shiftSignups_signedUpByUserId_profiles_id",
  }),
  shiftSignups_userId: many(shiftSignups, {
    relationName: "shiftSignups_userId_profiles_id",
  }),
  emailBroadcasts: many(emailBroadcasts),
  documentReminders: many(documentReminders),
  emailLogs: many(emailLogs),
  campHistories: many(campHistory),
  documentSignatures: many(documentSignatures),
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
  discountsApplieds_appliedBy: many(discountsApplied, {
    relationName: "discountsApplied_appliedBy_profiles_id",
  }),
  discountsApplieds_userId: many(discountsApplied, {
    relationName: "discountsApplied_userId_profiles_id",
  }),
  feeAssignments_assignedBy: many(feeAssignments, {
    relationName: "feeAssignments_assignedBy_profiles_id",
  }),
  feeAssignments_userId: many(feeAssignments, {
    relationName: "feeAssignments_userId_profiles_id",
  }),
  sapAssignments: many(sapAssignments),
  bikeRentals_checkedOutBy: many(bikeRentals, {
    relationName: "bikeRentals_checkedOutBy_profiles_id",
  }),
  bikeRentals_memberId: many(bikeRentals, {
    relationName: "bikeRentals_memberId_profiles_id",
  }),
  bikeRentals_returnedTo: many(bikeRentals, {
    relationName: "bikeRentals_returnedTo_profiles_id",
  }),
  inventoryTransactions: many(inventoryTransactions),
  inventoryItems: many(inventoryItems),
  tasks_assigneeId: many(tasks, {
    relationName: "tasks_assigneeId_profiles_id",
  }),
  tasks_completedBy: many(tasks, {
    relationName: "tasks_completedBy_profiles_id",
  }),
  taskComments: many(taskComments),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailFilterPresets: many(emailFilterPresets),
  phoneVerifications: many(phoneVerifications),
  chatGroupAccessLogs: many(chatGroupAccessLogs),
  rideshareOffers: many(rideshareOffers),
  rideshareRequests: many(rideshareRequests),
  caravans: many(caravans),
  ridesharePassengers: many(ridesharePassengers),
  summerCampTaskSignups: many(summerCampTaskSignups),
  summerCampRsvps: many(summerCampRsvps),
  kitchenDailyNotes: many(kitchenDailyNotes),
  menuItems: many(menuItems),
  campGamesTeamMembers: many(campGamesTeamMembers),
  campGamesRoles: many(campGamesRoles),
  bikeInventories_currentRenterId: many(bikeInventory, {
    relationName: "bikeInventory_currentRenterId_profiles_id",
  }),
  bikeInventories_ownerId: many(bikeInventory, {
    relationName: "bikeInventory_ownerId_profiles_id",
  }),
  interviewers: many(interviewers),
  duesPayments_paidByUserId: many(duesPayments, {
    relationName: "duesPayments_paidByUserId_profiles_id",
  }),
  duesPayments_userId: many(duesPayments, {
    relationName: "duesPayments_userId_profiles_id",
  }),
  chatGroupInvitations_invitedByUserId: many(chatGroupInvitations, {
    relationName: "chatGroupInvitations_invitedByUserId_profiles_id",
  }),
  chatGroupInvitations_userId: many(chatGroupInvitations, {
    relationName: "chatGroupInvitations_userId_profiles_id",
  }),
  scholarships: many(scholarships),
  profile: one(profiles, {
    fields: [profiles.referredByUserId],
    references: [profiles.id],
    relationName: "profiles_referredByUserId_profiles_id",
  }),
  profiles: many(profiles, {
    relationName: "profiles_referredByUserId_profiles_id",
  }),
  memberPackingItems: many(memberPackingItems),
  memberCustomPackingItems: many(memberCustomPackingItems),
  memberTagAssignments_assignedBy: many(memberTagAssignments, {
    relationName: "memberTagAssignments_assignedBy_profiles_id",
  }),
  memberTagAssignments_userId: many(memberTagAssignments, {
    relationName: "memberTagAssignments_userId_profiles_id",
  }),
  checkinLogs: many(checkinLog),
  adminTeamMembers: many(adminTeamMembers),
  profileEditLogs: many(profileEditLogs),
  meetings: many(meetings),
  meetingRsvps: many(meetingRsvps),
  inventoryAuditLogs: many(inventoryAuditLogs),
  memberChecklistProgresses: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCampYears: many(memberCampYears),
  organization: one(organizations, {
    fields: [profiles.orgId],
    references: [organizations.id],
  }),
}));

export const shiftsRelations = relations(shifts, ({ one, many }) => ({
  shiftType: one(shiftTypes, {
    fields: [shifts.shiftTypeId],
    references: [shiftTypes.id],
  }),
  shiftSignups: many(shiftSignups),
  organization: one(organizations, {
    fields: [shifts.orgId],
    references: [organizations.id],
  }),
}));

export const shiftTypesRelations = relations(shiftTypes, ({ one, many }) => ({
  shifts: many(shifts),
  organization: one(organizations, {
    fields: [shiftTypes.orgId],
    references: [organizations.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [payments.userId],
    references: [profiles.id],
  }),
  duesPayments: many(duesPayments),
  organization: one(organizations, {
    fields: [payments.orgId],
    references: [organizations.id],
  }),
}));

export const shiftSignupsRelations = relations(shiftSignups, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [shiftSignups.orgId],
    references: [organizations.id],
  }),
}));

export const emailBroadcastsRelations = relations(emailBroadcasts, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [emailBroadcasts.sentBy],
    references: [profiles.id],
  }),
  emailLogs: many(emailLogs),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  organization: one(organizations, {
    fields: [emailBroadcasts.orgId],
    references: [organizations.id],
  }),
}));

export const documentRemindersRelations = relations(documentReminders, ({ one }) => ({
  document: one(documents, {
    fields: [documentReminders.documentId],
    references: [documents.id],
  }),
  profile: one(profiles, {
    fields: [documentReminders.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [documentReminders.orgId],
    references: [organizations.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  documentReminders: many(documentReminders),
  documentSignatures: many(documentSignatures),
  bikeRentals: many(bikeRentals),
  organization: one(organizations, {
    fields: [documents.orgId],
    references: [organizations.id],
  }),
}));

export const emailLogsRelations = relations(emailLogs, ({ one }) => ({
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailLogs.broadcastId],
    references: [emailBroadcasts.id],
  }),
  profile: one(profiles, {
    fields: [emailLogs.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [emailLogs.orgId],
    references: [organizations.id],
  }),
}));

export const campHistoryRelations = relations(campHistory, ({ one }) => ({
  profile: one(profiles, {
    fields: [campHistory.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [campHistory.orgId],
    references: [organizations.id],
  }),
}));

export const membersBackupRelations = relations(membersBackup, ({ one }) => ({
  discountCode: one(discountCodes, {
    fields: [membersBackup.discountCodeId],
    references: [discountCodes.id],
  }),
  feeTier: one(feeTiers, {
    fields: [membersBackup.feeTierId],
    references: [feeTiers.id],
  }),
  organization: one(organizations, {
    fields: [membersBackup.orgId],
    references: [organizations.id],
  }),
}));

export const discountCodesRelations = relations(discountCodes, ({ one, many }) => ({
  membersBackups: many(membersBackup),
  discountsApplieds: many(discountsApplied),
  scholarships: many(scholarships),
  organization: one(organizations, {
    fields: [discountCodes.orgId],
    references: [organizations.id],
  }),
}));

export const documentSignaturesRelations = relations(documentSignatures, ({ one }) => ({
  document: one(documents, {
    fields: [documentSignatures.documentId],
    references: [documents.id],
  }),
  profile: one(profiles, {
    fields: [documentSignatures.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [documentSignatures.orgId],
    references: [organizations.id],
  }),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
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
  applicationAuditLogs: many(applicationAuditLogs),
  applicationMessages: many(applicationMessages),
  interviewBookings: many(interviewBookings),
  organization: one(organizations, {
    fields: [applications.orgId],
    references: [organizations.id],
  }),
}));

export const discountsAppliedRelations = relations(discountsApplied, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [discountsApplied.orgId],
    references: [organizations.id],
  }),
}));

export const feeAssignmentsRelations = relations(feeAssignments, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [feeAssignments.orgId],
    references: [organizations.id],
  }),
}));

export const applicationAuditLogsRelations = relations(applicationAuditLogs, ({ one }) => ({
  application: one(applications, {
    fields: [applicationAuditLogs.applicationId],
    references: [applications.id],
  }),
  organization: one(organizations, {
    fields: [applicationAuditLogs.orgId],
    references: [organizations.id],
  }),
}));

export const applicationMessagesRelations = relations(applicationMessages, ({ one }) => ({
  application: one(applications, {
    fields: [applicationMessages.applicationId],
    references: [applications.id],
  }),
  organization: one(organizations, {
    fields: [applicationMessages.orgId],
    references: [organizations.id],
  }),
}));

export const sapAssignmentsRelations = relations(sapAssignments, ({ one }) => ({
  profile: one(profiles, {
    fields: [sapAssignments.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [sapAssignments.orgId],
    references: [organizations.id],
  }),
}));

export const bikeRentalsRelations = relations(bikeRentals, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [bikeRentals.orgId],
    references: [organizations.id],
  }),
}));

export const bikeInventoryRelations = relations(bikeInventory, ({ one, many }) => ({
  bikeRentals: many(bikeRentals),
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
  organization: one(organizations, {
    fields: [bikeInventory.orgId],
    references: [organizations.id],
  }),
}));

export const bikeTypesRelations = relations(bikeTypes, ({ one, many }) => ({
  bikeRentals: many(bikeRentals),
  bikeInventories: many(bikeInventory),
  organization: one(organizations, {
    fields: [bikeTypes.orgId],
    references: [organizations.id],
  }),
}));

export const vendorPaymentsRelations = relations(vendorPayments, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorPayments.vendorId],
    references: [vendors.id],
  }),
  organization: one(organizations, {
    fields: [vendorPayments.orgId],
    references: [organizations.id],
  }),
}));

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  vendorPayments: many(vendorPayments),
  budgetItems: many(budgetItems),
  vendorQuotes: many(vendorQuotes),
  organization: one(organizations, {
    fields: [vendors.orgId],
    references: [organizations.id],
  }),
}));

export const budgetItemsRelations = relations(budgetItems, ({ one }) => ({
  vendor: one(vendors, {
    fields: [budgetItems.vendorId],
    references: [vendors.id],
  }),
  organization: one(organizations, {
    fields: [budgetItems.orgId],
    references: [organizations.id],
  }),
}));

export const inventoryTransactionsRelations = relations(inventoryTransactions, ({ one }) => ({
  inventoryItem: one(inventoryItems, {
    fields: [inventoryTransactions.itemId],
    references: [inventoryItems.id],
  }),
  profile: one(profiles, {
    fields: [inventoryTransactions.performedBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [inventoryTransactions.orgId],
    references: [organizations.id],
  }),
}));

export const inventoryItemsRelations = relations(inventoryItems, ({ one, many }) => ({
  inventoryTransactions: many(inventoryTransactions),
  profile: one(profiles, {
    fields: [inventoryItems.auditedBy],
    references: [profiles.id],
  }),
  inventoryAuditLogs: many(inventoryAuditLogs),
  organization: one(organizations, {
    fields: [inventoryItems.orgId],
    references: [organizations.id],
  }),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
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
  taskComments: many(taskComments),
  organization: one(organizations, {
    fields: [tasks.orgId],
    references: [organizations.id],
  }),
}));

export const taskCommentsRelations = relations(taskComments, ({ one }) => ({
  task: one(tasks, {
    fields: [taskComments.taskId],
    references: [tasks.id],
  }),
  profile: one(profiles, {
    fields: [taskComments.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [taskComments.orgId],
    references: [organizations.id],
  }),
}));

export const emailBroadcastRecipientsRelations = relations(emailBroadcastRecipients, ({ one }) => ({
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailBroadcastRecipients.broadcastId],
    references: [emailBroadcasts.id],
  }),
  profile: one(profiles, {
    fields: [emailBroadcastRecipients.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [emailBroadcastRecipients.orgId],
    references: [organizations.id],
  }),
}));

export const emailFilterPresetsRelations = relations(emailFilterPresets, ({ one }) => ({
  profile: one(profiles, {
    fields: [emailFilterPresets.createdBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [emailFilterPresets.orgId],
    references: [organizations.id],
  }),
}));

export const phoneVerificationsRelations = relations(phoneVerifications, ({ one }) => ({
  profile: one(profiles, {
    fields: [phoneVerifications.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [phoneVerifications.orgId],
    references: [organizations.id],
  }),
}));

export const chatGroupAccessLogsRelations = relations(chatGroupAccessLogs, ({ one }) => ({
  chatGroup: one(chatGroups, {
    fields: [chatGroupAccessLogs.chatGroupId],
    references: [chatGroups.id],
  }),
  profile: one(profiles, {
    fields: [chatGroupAccessLogs.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [chatGroupAccessLogs.orgId],
    references: [organizations.id],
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

export const rideshareOffersRelations = relations(rideshareOffers, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [rideshareOffers.driverId],
    references: [profiles.id],
  }),
  rideshareRequests: many(rideshareRequests),
  caravanVehicles: many(caravanVehicles),
  ridesharePassengers: many(ridesharePassengers),
  organization: one(organizations, {
    fields: [rideshareOffers.orgId],
    references: [organizations.id],
  }),
}));

export const rideshareRequestsRelations = relations(rideshareRequests, ({ one }) => ({
  rideshareOffer: one(rideshareOffers, {
    fields: [rideshareRequests.matchedOfferId],
    references: [rideshareOffers.id],
  }),
  profile: one(profiles, {
    fields: [rideshareRequests.passengerId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [rideshareRequests.orgId],
    references: [organizations.id],
  }),
}));

export const caravansRelations = relations(caravans, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [caravans.createdBy],
    references: [profiles.id],
  }),
  caravanVehicles: many(caravanVehicles),
  organization: one(organizations, {
    fields: [caravans.orgId],
    references: [organizations.id],
  }),
}));

export const caravanVehiclesRelations = relations(caravanVehicles, ({ one }) => ({
  caravan: one(caravans, {
    fields: [caravanVehicles.caravanId],
    references: [caravans.id],
  }),
  rideshareOffer: one(rideshareOffers, {
    fields: [caravanVehicles.rideshareOfferId],
    references: [rideshareOffers.id],
  }),
  organization: one(organizations, {
    fields: [caravanVehicles.orgId],
    references: [organizations.id],
  }),
}));

export const ridesharePassengersRelations = relations(ridesharePassengers, ({ one }) => ({
  rideshareOffer: one(rideshareOffers, {
    fields: [ridesharePassengers.offerId],
    references: [rideshareOffers.id],
  }),
  profile: one(profiles, {
    fields: [ridesharePassengers.passengerId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [ridesharePassengers.orgId],
    references: [organizations.id],
  }),
}));

export const summerCampTasksRelations = relations(summerCampTasks, ({ one, many }) => ({
  summerCampEvent: one(summerCampEvents, {
    fields: [summerCampTasks.eventId],
    references: [summerCampEvents.id],
  }),
  summerCampTaskSignups: many(summerCampTaskSignups),
  organization: one(organizations, {
    fields: [summerCampTasks.orgId],
    references: [organizations.id],
  }),
}));

export const summerCampEventsRelations = relations(summerCampEvents, ({ one, many }) => ({
  summerCampTasks: many(summerCampTasks),
  summerCampRsvps: many(summerCampRsvps),
  organization: one(organizations, {
    fields: [summerCampEvents.orgId],
    references: [organizations.id],
  }),
}));

export const summerCampTaskSignupsRelations = relations(summerCampTaskSignups, ({ one }) => ({
  summerCampTask: one(summerCampTasks, {
    fields: [summerCampTaskSignups.taskId],
    references: [summerCampTasks.id],
  }),
  profile: one(profiles, {
    fields: [summerCampTaskSignups.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [summerCampTaskSignups.orgId],
    references: [organizations.id],
  }),
}));

export const summerCampRsvpsRelations = relations(summerCampRsvps, ({ one }) => ({
  summerCampEvent: one(summerCampEvents, {
    fields: [summerCampRsvps.eventId],
    references: [summerCampEvents.id],
  }),
  profile: one(profiles, {
    fields: [summerCampRsvps.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [summerCampRsvps.orgId],
    references: [organizations.id],
  }),
}));

export const menuIngredientsRelations = relations(menuIngredients, ({ one }) => ({
  menuItem: one(menuItems, {
    fields: [menuIngredients.menuItemId],
    references: [menuItems.id],
  }),
  organization: one(organizations, {
    fields: [menuIngredients.orgId],
    references: [organizations.id],
  }),
}));

export const menuItemsRelations = relations(menuItems, ({ one, many }) => ({
  menuIngredients: many(menuIngredients),
  profile: one(profiles, {
    fields: [menuItems.createdBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [menuItems.orgId],
    references: [organizations.id],
  }),
}));

export const kitchenDailyNotesRelations = relations(kitchenDailyNotes, ({ one }) => ({
  profile: one(profiles, {
    fields: [kitchenDailyNotes.createdBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [kitchenDailyNotes.orgId],
    references: [organizations.id],
  }),
}));

export const campGamesTeamMembersRelations = relations(campGamesTeamMembers, ({ one }) => ({
  campGamesTeam: one(campGamesTeams, {
    fields: [campGamesTeamMembers.teamId],
    references: [campGamesTeams.id],
  }),
  profile: one(profiles, {
    fields: [campGamesTeamMembers.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [campGamesTeamMembers.orgId],
    references: [organizations.id],
  }),
}));

export const campGamesTeamsRelations = relations(campGamesTeams, ({ one, many }) => ({
  campGamesTeamMembers: many(campGamesTeamMembers),
  organization: one(organizations, {
    fields: [campGamesTeams.orgId],
    references: [organizations.id],
  }),
}));

export const campGamesRolesRelations = relations(campGamesRoles, ({ one }) => ({
  campGamesEvent: one(campGamesEvents, {
    fields: [campGamesRoles.eventId],
    references: [campGamesEvents.id],
  }),
  profile: one(profiles, {
    fields: [campGamesRoles.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [campGamesRoles.orgId],
    references: [organizations.id],
  }),
}));

export const campGamesEventsRelations = relations(campGamesEvents, ({ one, many }) => ({
  campGamesRoles: many(campGamesRoles),
  organization: one(organizations, {
    fields: [campGamesEvents.orgId],
    references: [organizations.id],
  }),
}));

export const interviewerAvailabilityRelations = relations(interviewerAvailability, ({ one }) => ({
  interviewer: one(interviewers, {
    fields: [interviewerAvailability.interviewerId],
    references: [interviewers.id],
  }),
  organization: one(organizations, {
    fields: [interviewerAvailability.orgId],
    references: [organizations.id],
  }),
}));

export const interviewersRelations = relations(interviewers, ({ one, many }) => ({
  interviewerAvailabilities: many(interviewerAvailability),
  availabilityOverrides: many(availabilityOverrides),
  interviewBookings: many(interviewBookings),
  profile: one(profiles, {
    fields: [interviewers.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [interviewers.orgId],
    references: [organizations.id],
  }),
}));

export const availabilityOverridesRelations = relations(availabilityOverrides, ({ one }) => ({
  interviewer: one(interviewers, {
    fields: [availabilityOverrides.interviewerId],
    references: [interviewers.id],
  }),
  organization: one(organizations, {
    fields: [availabilityOverrides.orgId],
    references: [organizations.id],
  }),
}));

export const deviceTokensRelations = relations(deviceTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [deviceTokens.orgId],
    references: [organizations.id],
  }),
}));

export const interviewBookingsRelations = relations(interviewBookings, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [interviewBookings.orgId],
    references: [organizations.id],
  }),
}));

export const bookingLinksRelations = relations(bookingLinks, ({ one, many }) => ({
  interviewBookings: many(interviewBookings),
  organization: one(organizations, {
    fields: [bookingLinks.orgId],
    references: [organizations.id],
  }),
}));

export const duesPaymentsRelations = relations(duesPayments, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [duesPayments.orgId],
    references: [organizations.id],
  }),
}));

export const chatGroupInvitationsRelations = relations(chatGroupInvitations, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [chatGroupInvitations.orgId],
    references: [organizations.id],
  }),
}));

export const scholarshipsRelations = relations(scholarships, ({ one }) => ({
  discountCode: one(discountCodes, {
    fields: [scholarships.discountCodeId],
    references: [discountCodes.id],
  }),
  profile: one(profiles, {
    fields: [scholarships.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [scholarships.orgId],
    references: [organizations.id],
  }),
}));

export const packingListItemsRelations = relations(packingListItems, ({ one, many }) => ({
  packingListCategory: one(packingListCategories, {
    fields: [packingListItems.categoryId],
    references: [packingListCategories.id],
  }),
  memberPackingItems: many(memberPackingItems),
  organization: one(organizations, {
    fields: [packingListItems.orgId],
    references: [organizations.id],
  }),
}));

export const packingListCategoriesRelations = relations(packingListCategories, ({ one, many }) => ({
  packingListItems: many(packingListItems),
  memberCustomPackingItems: many(memberCustomPackingItems),
  organization: one(organizations, {
    fields: [packingListCategories.orgId],
    references: [organizations.id],
  }),
}));

export const memberPackingItemsRelations = relations(memberPackingItems, ({ one }) => ({
  packingListItem: one(packingListItems, {
    fields: [memberPackingItems.itemId],
    references: [packingListItems.id],
  }),
  profile: one(profiles, {
    fields: [memberPackingItems.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [memberPackingItems.orgId],
    references: [organizations.id],
  }),
}));

export const memberCustomPackingItemsRelations = relations(memberCustomPackingItems, ({ one }) => ({
  packingListCategory: one(packingListCategories, {
    fields: [memberCustomPackingItems.categoryId],
    references: [packingListCategories.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomPackingItems.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [memberCustomPackingItems.orgId],
    references: [organizations.id],
  }),
}));

export const memberTagAssignmentsRelations = relations(memberTagAssignments, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [memberTagAssignments.orgId],
    references: [organizations.id],
  }),
}));

export const memberTagsRelations = relations(memberTags, ({ one, many }) => ({
  memberTagAssignments: many(memberTagAssignments),
  organization: one(organizations, {
    fields: [memberTags.orgId],
    references: [organizations.id],
  }),
}));

export const listingImagesRelations = relations(listingImages, ({ one }) => ({
  listing: one(listings, {
    fields: [listingImages.listingId],
    references: [listings.id],
  }),
  organization: one(organizations, {
    fields: [listingImages.orgId],
    references: [organizations.id],
  }),
}));

export const listingsRelations = relations(listings, ({ one, many }) => ({
  listingImages: many(listingImages),
  listingReplies: many(listingReplies),
  listingFlags: many(listingFlags),
  organization: one(organizations, {
    fields: [listings.orgId],
    references: [organizations.id],
  }),
}));

export const listingRepliesRelations = relations(listingReplies, ({ one }) => ({
  listing: one(listings, {
    fields: [listingReplies.listingId],
    references: [listings.id],
  }),
  organization: one(organizations, {
    fields: [listingReplies.orgId],
    references: [organizations.id],
  }),
}));

export const listingFlagsRelations = relations(listingFlags, ({ one }) => ({
  listing: one(listings, {
    fields: [listingFlags.listingId],
    references: [listings.id],
  }),
  organization: one(organizations, {
    fields: [listingFlags.orgId],
    references: [organizations.id],
  }),
}));

export const campSettingsRelations = relations(campSettings, ({ one }) => ({
  organization: one(organizations, {
    fields: [campSettings.orgId],
    references: [organizations.id],
  }),
}));

export const campYearsRelations = relations(campYears, ({ one, many }) => ({
  campYear: one(campYears, {
    fields: [campYears.rolledFromYear],
    references: [campYears.year],
    relationName: "campYears_rolledFromYear_campYears_year",
  }),
  campYears: many(campYears, {
    relationName: "campYears_rolledFromYear_campYears_year",
  }),
  organization: one(organizations, {
    fields: [campYears.orgId],
    references: [organizations.id],
  }),
}));

export const vendorQuotesRelations = relations(vendorQuotes, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorQuotes.vendorId],
    references: [vendors.id],
  }),
  organization: one(organizations, {
    fields: [vendorQuotes.orgId],
    references: [organizations.id],
  }),
}));

export const checkinLogRelations = relations(checkinLog, ({ one }) => ({
  profile: one(profiles, {
    fields: [checkinLog.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [checkinLog.orgId],
    references: [organizations.id],
  }),
}));

export const adminTeamMembersRelations = relations(adminTeamMembers, ({ one }) => ({
  adminTeam: one(adminTeams, {
    fields: [adminTeamMembers.teamId],
    references: [adminTeams.id],
  }),
  profile: one(profiles, {
    fields: [adminTeamMembers.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [adminTeamMembers.orgId],
    references: [organizations.id],
  }),
}));

export const adminTeamsRelations = relations(adminTeams, ({ one, many }) => ({
  adminTeamMembers: many(adminTeamMembers),
  organization: one(organizations, {
    fields: [adminTeams.orgId],
    references: [organizations.id],
  }),
}));

export const profileEditLogsRelations = relations(profileEditLogs, ({ one }) => ({
  profile: one(profiles, {
    fields: [profileEditLogs.profileId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [profileEditLogs.orgId],
    references: [organizations.id],
  }),
}));

export const adminGoogleTokensRelations = relations(adminGoogleTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [adminGoogleTokens.orgId],
    references: [organizations.id],
  }),
}));

export const meetingsRelations = relations(meetings, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [meetings.createdBy],
    references: [profiles.id],
  }),
  meetingDateOptions: many(meetingDateOptions),
  meetingRsvps: many(meetingRsvps),
  organization: one(organizations, {
    fields: [meetings.orgId],
    references: [organizations.id],
  }),
}));

export const meetingDateOptionsRelations = relations(meetingDateOptions, ({ one, many }) => ({
  meeting: one(meetings, {
    fields: [meetingDateOptions.meetingId],
    references: [meetings.id],
  }),
  meetingRsvps: many(meetingRsvps),
  organization: one(organizations, {
    fields: [meetingDateOptions.orgId],
    references: [organizations.id],
  }),
}));

export const meetingRsvpsRelations = relations(meetingRsvps, ({ one }) => ({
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
  organization: one(organizations, {
    fields: [meetingRsvps.orgId],
    references: [organizations.id],
  }),
}));

export const inventoryAuditLogsRelations = relations(inventoryAuditLogs, ({ one }) => ({
  profile: one(profiles, {
    fields: [inventoryAuditLogs.auditedBy],
    references: [profiles.id],
  }),
  inventoryItem: one(inventoryItems, {
    fields: [inventoryAuditLogs.itemId],
    references: [inventoryItems.id],
  }),
  organization: one(organizations, {
    fields: [inventoryAuditLogs.orgId],
    references: [organizations.id],
  }),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one, many }) => ({
  checklistCategory: one(checklistCategories, {
    fields: [checklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  memberChecklistProgresses: many(memberChecklistProgress),
  organization: one(organizations, {
    fields: [checklistItems.orgId],
    references: [organizations.id],
  }),
}));

export const checklistCategoriesRelations = relations(checklistCategories, ({ one, many }) => ({
  checklistItems: many(checklistItems),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  organization: one(organizations, {
    fields: [checklistCategories.orgId],
    references: [organizations.id],
  }),
}));

export const memberChecklistProgressRelations = relations(memberChecklistProgress, ({ one }) => ({
  checklistItem: one(checklistItems, {
    fields: [memberChecklistProgress.itemId],
    references: [checklistItems.id],
  }),
  profile: one(profiles, {
    fields: [memberChecklistProgress.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [memberChecklistProgress.orgId],
    references: [organizations.id],
  }),
}));

export const memberCustomChecklistItemsRelations = relations(memberCustomChecklistItems, ({ one }) => ({
  checklistCategory: one(checklistCategories, {
    fields: [memberCustomChecklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomChecklistItems.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [memberCustomChecklistItems.orgId],
    references: [organizations.id],
  }),
}));

export const memberCampYearsRelations = relations(memberCampYears, ({ one }) => ({
  profile: one(profiles, {
    fields: [memberCampYears.userId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [memberCampYears.orgId],
    references: [organizations.id],
  }),
}));

export const orgAbilitiesRelations = relations(orgAbilities, ({ one }) => ({
  organization: one(organizations, { fields: [orgAbilities.orgId], references: [organizations.id] }),
}));

export const orgContentRelations = relations(orgContent, ({ one }) => ({
  organization: one(organizations, { fields: [orgContent.orgId], references: [organizations.id] }),
  updatedByProfile: one(profiles, { fields: [orgContent.updatedBy], references: [profiles.id] }),
}));

export const emailTemplatesRelations = relations(emailTemplates, ({ one }) => ({
  organization: one(organizations, { fields: [emailTemplates.orgId], references: [organizations.id] }),
  updatedByProfile: one(profiles, { fields: [emailTemplates.updatedBy], references: [profiles.id] }),
}));
