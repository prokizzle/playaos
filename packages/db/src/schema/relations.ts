import { relations } from "drizzle-orm/relations";

import {
  accountMergeLogs,
  adminGoogleTokens,
  adminTeamMembers,
  adminTeams,
  apiKeys,
  appConfig,
  applicationAuditLogs,
  applicationMessages,
  applications,
  availabilityOverrides,
  bikeInventory,
  bikeRentalConsents,
  bikeRentals,
  bikeTypes,
  bookingLinks,
  budgetItems,
  campParticipationDetails,
  campSettings,
  campYears,
  checkinLog,
  checklistCategories,
  checklistItems,
  deviceTokens,
  discountCodes,
  discountsApplied,
  dismissedDuplicates,
  documentReminders,
  documentSignatures,
  documents,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  emailTemplates,
  eventParticipationRoles,
  eventParticipations,
  eventPhases,
  events,
  exchangeCodes,
  feeAssignments,
  feeTiers,
  givebutterWidgets,
  importantDates,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  inventoryAuditLogs,
  inventoryItems,
  inventoryLocations,
  inventoryTransactions,
  kitchenDailyNotes,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberCampYears,
  memberChecklistProgress,
  memberCustomChecklistItems,
  memberCustomPackingItems,
  memberPackingItems,
  memberTagAssignments,
  memberTags,
  menuIngredients,
  menuItems,
  notificationLog,
  oauthClients,
  orgAbilities,
  organizations,
  orgConfigs,
  orgContent,
  orgIntegrations,
  packingListCategories,
  packingListItems,
  pageBlocks,
  payments,
  phoneVerifications,
  playaResources,
  pricingWindows,
  profileEditLogs,
  profiles,
  pushLogs,
  pushQueue,
  pushSettings,
  rateLimits,
  refreshTokens,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  scholarships,
  securityEvents,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
  taskComments,
  tasks,
  vendorPayments,
  vendorQuotes,
  vendors,
  waiverTemplates,
  webhookLogs,
} from "./schema";

export const oauthClientsRelations = relations(oauthClients, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [oauthClients.orgId],
    references: [organizations.id],
  }),
  exchangeCodes: many(exchangeCodes),
  securityEvents: many(securityEvents),
  refreshTokens: many(refreshTokens),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  events: many(events),
  oauthClients: many(oauthClients),
  exchangeCodes: many(exchangeCodes),
  securityEvents: many(securityEvents),
  refreshTokens: many(refreshTokens),
  adminGoogleTokens: many(adminGoogleTokens),
  adminTeamMembers: many(adminTeamMembers),
  accountMergeLogs: many(accountMergeLogs),
  applications: many(applications),
  adminTeams: many(adminTeams),
  applicationAuditLogs: many(applicationAuditLogs),
  applicationMessages: many(applicationMessages),
  availabilityOverrides: many(availabilityOverrides),
  bikeInventories: many(bikeInventory),
  bikeRentalConsents: many(bikeRentalConsents),
  bikeRentals: many(bikeRentals),
  bikeTypes: many(bikeTypes),
  bookingLinks: many(bookingLinks),
  budgetItems: many(budgetItems),
  campSettings: many(campSettings),
  campYears: many(campYears),
  memberCampYears: many(memberCampYears),
  eventParticipations: many(eventParticipations),
  tasks: many(tasks),
  checkinLogs: many(checkinLog),
  checklistCategories: many(checklistCategories),
  checklistItems: many(checklistItems),
  deviceTokens: many(deviceTokens),
  discountCodes: many(discountCodes),
  discountsApplieds: many(discountsApplied),
  dismissedDuplicates: many(dismissedDuplicates),
  payments: many(payments),
  duesPayments: many(duesPayments),
  documentReminders: many(documentReminders),
  documents: many(documents),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailBroadcasts: many(emailBroadcasts),
  feeTiers: many(feeTiers),
  documentSignatures: many(documentSignatures),
  emailLogs: many(emailLogs),
  emailTemplates: many(emailTemplates),
  feeAssignments: many(feeAssignments),
  givebutterWidgets: many(givebutterWidgets),
  interviewBookings: many(interviewBookings),
  interviewerAvailabilities: many(interviewerAvailability),
  interviewers: many(interviewers),
  inventoryAuditLogs: many(inventoryAuditLogs),
  inventoryTransactions: many(inventoryTransactions),
  kitchenDailyNotes: many(kitchenDailyNotes),
  meetingDateOptions: many(meetingDateOptions),
  menuItems: many(menuItems),
  meetingRsvps: many(meetingRsvps),
  meetings: many(meetings),
  memberChecklistProgresses: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCustomPackingItems: many(memberCustomPackingItems),
  memberPackingItems: many(memberPackingItems),
  shelters: many(shelters),
  memberTagAssignments: many(memberTagAssignments),
  memberTags: many(memberTags),
  menuIngredients: many(menuIngredients),
  notificationLogs: many(notificationLog),
  orgAbilities: many(orgAbilities),
  orgContents: many(orgContent),
  packingListCategories: many(packingListCategories),
  packingListItems: many(packingListItems),
  phoneVerifications: many(phoneVerifications),
  playaResources: many(playaResources),
  pricingWindows: many(pricingWindows),
  profileEditLogs: many(profileEditLogs),
  pushLogs: many(pushLogs),
  pushQueues: many(pushQueue),
  pushSettings: many(pushSettings),
  sapAllocations: many(sapAllocations),
  sapAssignments: many(sapAssignments),
  sapDayAllocations: many(sapDayAllocations),
  scholarships: many(scholarships),
  shelterAssignments: many(shelterAssignments),
  shiftSignups: many(shiftSignups),
  shiftTypes: many(shiftTypes),
  shifts: many(shifts),
  taskComments: many(taskComments),
  vendorPayments: many(vendorPayments),
  vendorQuotes: many(vendorQuotes),
  vendors: many(vendors),
  importantDates: many(importantDates),
  waiverTemplates: many(waiverTemplates),
  appConfigs: many(appConfig),
  profiles: many(profiles),
  apiKeys: many(apiKeys),
  inventoryItems: many(inventoryItems),
  inventoryLocations: many(inventoryLocations),
  webhookLogs: many(webhookLogs),
  orgConfigs: many(orgConfigs),
  pageBlocks: many(pageBlocks),
  orgIntegrations: many(orgIntegrations),
  rateLimits: many(rateLimits),
}));

export const exchangeCodesRelations = relations(exchangeCodes, ({ one }) => ({
  oauthClient: one(oauthClients, {
    fields: [exchangeCodes.clientId],
    references: [oauthClients.clientId],
  }),
  organization: one(organizations, {
    fields: [exchangeCodes.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [exchangeCodes.profileId],
    references: [profiles.id],
  }),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  eventParticipations: many(eventParticipations),
  exchangeCodes: many(exchangeCodes),
  securityEvents: many(securityEvents),
  refreshTokens: many(refreshTokens),
  adminTeamMembers: many(adminTeamMembers),
  accountMergeLogs_mergedBy: many(accountMergeLogs, {
    relationName: "accountMergeLogs_mergedBy_profiles_id",
  }),
  accountMergeLogs_primaryProfileId: many(accountMergeLogs, {
    relationName: "accountMergeLogs_primaryProfileId_profiles_id",
  }),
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
  bikeRentalConsents: many(bikeRentalConsents),
  bikeRentals_checkedOutBy: many(bikeRentals, {
    relationName: "bikeRentals_checkedOutBy_profiles_id",
  }),
  bikeRentals_memberId: many(bikeRentals, {
    relationName: "bikeRentals_memberId_profiles_id",
  }),
  bikeRentals_returnedTo: many(bikeRentals, {
    relationName: "bikeRentals_returnedTo_profiles_id",
  }),
  memberCampYears: many(memberCampYears),
  tasks_assigneeId: many(tasks, {
    relationName: "tasks_assigneeId_profiles_id",
  }),
  tasks_completedBy: many(tasks, {
    relationName: "tasks_completedBy_profiles_id",
  }),
  checkinLogs: many(checkinLog),
  discountsApplieds_appliedBy: many(discountsApplied, {
    relationName: "discountsApplied_appliedBy_profiles_id",
  }),
  discountsApplieds_userId: many(discountsApplied, {
    relationName: "discountsApplied_userId_profiles_id",
  }),
  dismissedDuplicates: many(dismissedDuplicates),
  payments: many(payments),
  duesPayments_paidByUserId: many(duesPayments, {
    relationName: "duesPayments_paidByUserId_profiles_id",
  }),
  duesPayments_userId: many(duesPayments, {
    relationName: "duesPayments_userId_profiles_id",
  }),
  documentReminders: many(documentReminders),
  emailBroadcastRecipients: many(emailBroadcastRecipients),
  emailBroadcasts: many(emailBroadcasts),
  documentSignatures: many(documentSignatures),
  emailLogs: many(emailLogs),
  emailTemplates: many(emailTemplates),
  feeAssignments_assignedBy: many(feeAssignments, {
    relationName: "feeAssignments_assignedBy_profiles_id",
  }),
  feeAssignments_userId: many(feeAssignments, {
    relationName: "feeAssignments_userId_profiles_id",
  }),
  interviewers: many(interviewers),
  inventoryAuditLogs: many(inventoryAuditLogs),
  inventoryTransactions: many(inventoryTransactions),
  kitchenDailyNotes: many(kitchenDailyNotes),
  menuItems: many(menuItems),
  meetingRsvps: many(meetingRsvps),
  meetings: many(meetings),
  memberChecklistProgresses: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCustomPackingItems: many(memberCustomPackingItems),
  memberPackingItems: many(memberPackingItems),
  shelters_ownerUserId: many(shelters, {
    relationName: "shelters_ownerUserId_profiles_id",
  }),
  shelters_rvDuesPayerUserId: many(shelters, {
    relationName: "shelters_rvDuesPayerUserId_profiles_id",
  }),
  memberTagAssignments_assignedBy: many(memberTagAssignments, {
    relationName: "memberTagAssignments_assignedBy_profiles_id",
  }),
  memberTagAssignments_userId: many(memberTagAssignments, {
    relationName: "memberTagAssignments_userId_profiles_id",
  }),
  orgContents: many(orgContent),
  phoneVerifications: many(phoneVerifications),
  profileEditLogs: many(profileEditLogs),
  sapAssignments: many(sapAssignments),
  scholarships: many(scholarships),
  shelterAssignments: many(shelterAssignments),
  shiftSignups_signedUpByUserId: many(shiftSignups, {
    relationName: "shiftSignups_signedUpByUserId_profiles_id",
  }),
  shiftSignups_userId: many(shiftSignups, {
    relationName: "shiftSignups_userId_profiles_id",
  }),
  taskComments: many(taskComments),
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
  apiKeys: many(apiKeys),
  inventoryItems: many(inventoryItems),
  pageBlocks: many(pageBlocks),
}));

export const securityEventsRelations = relations(securityEvents, ({ one }) => ({
  oauthClient: one(oauthClients, {
    fields: [securityEvents.clientId],
    references: [oauthClients.clientId],
  }),
  organization: one(organizations, {
    fields: [securityEvents.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [securityEvents.profileId],
    references: [profiles.id],
  }),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one, many }) => ({
  oauthClient: one(oauthClients, {
    fields: [refreshTokens.clientId],
    references: [oauthClients.clientId],
  }),
  organization: one(organizations, {
    fields: [refreshTokens.orgId],
    references: [organizations.id],
  }),
  parent: one(refreshTokens, {
    fields: [refreshTokens.parentId],
    references: [refreshTokens.id],
    relationName: "refresh_tokens_rotation_chain",
  }),
  children: many(refreshTokens, { relationName: "refresh_tokens_rotation_chain" }),
  profile: one(profiles, {
    fields: [refreshTokens.profileId],
    references: [profiles.id],
  }),
}));

export const adminGoogleTokensRelations = relations(adminGoogleTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [adminGoogleTokens.orgId],
    references: [organizations.id],
  }),
}));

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

export const adminTeamsRelations = relations(adminTeams, ({ one, many }) => ({
  adminTeamMembers: many(adminTeamMembers),
  organization: one(organizations, {
    fields: [adminTeams.orgId],
    references: [organizations.id],
  }),
}));

export const accountMergeLogsRelations = relations(accountMergeLogs, ({ one }) => ({
  profile_mergedBy: one(profiles, {
    fields: [accountMergeLogs.mergedBy],
    references: [profiles.id],
    relationName: "accountMergeLogs_mergedBy_profiles_id",
  }),
  organization: one(organizations, {
    fields: [accountMergeLogs.orgId],
    references: [organizations.id],
  }),
  profile_primaryProfileId: one(profiles, {
    fields: [accountMergeLogs.primaryProfileId],
    references: [profiles.id],
    relationName: "accountMergeLogs_primaryProfileId_profiles_id",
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
  organization: one(organizations, {
    fields: [applications.orgId],
    references: [organizations.id],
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
  documentSignatures: many(documentSignatures),
  interviewBookings: many(interviewBookings),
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

export const bikeInventoryRelations = relations(bikeInventory, ({ one, many }) => ({
  profile_currentRenterId: one(profiles, {
    fields: [bikeInventory.currentRenterId],
    references: [profiles.id],
    relationName: "bikeInventory_currentRenterId_profiles_id",
  }),
  organization: one(organizations, {
    fields: [bikeInventory.orgId],
    references: [organizations.id],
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
  organization: one(organizations, {
    fields: [bikeRentals.orgId],
    references: [organizations.id],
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

export const bikeRentalConsentsRelations = relations(bikeRentalConsents, ({ one }) => ({
  organization: one(organizations, {
    fields: [bikeRentalConsents.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [bikeRentalConsents.profileId],
    references: [profiles.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  bikeRentals: many(bikeRentals),
  documentReminders: many(documentReminders),
  organization: one(organizations, {
    fields: [documents.orgId],
    references: [organizations.id],
  }),
  documentSignatures: many(documentSignatures),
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
  vendorPayments: many(vendorPayments),
  vendorQuotes: many(vendorQuotes),
  organization: one(organizations, {
    fields: [vendors.orgId],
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
  organization: one(organizations, {
    fields: [tasks.orgId],
    references: [organizations.id],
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

export const checklistCategoriesRelations = relations(checklistCategories, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [checklistCategories.orgId],
    references: [organizations.id],
  }),
  checklistItems: many(checklistItems),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one, many }) => ({
  checklistCategory: one(checklistCategories, {
    fields: [checklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  organization: one(organizations, {
    fields: [checklistItems.orgId],
    references: [organizations.id],
  }),
  memberChecklistProgresses: many(memberChecklistProgress),
}));

export const deviceTokensRelations = relations(deviceTokens, ({ one }) => ({
  organization: one(organizations, {
    fields: [deviceTokens.orgId],
    references: [organizations.id],
  }),
}));

export const discountCodesRelations = relations(discountCodes, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [discountCodes.orgId],
    references: [organizations.id],
  }),
  discountsApplieds: many(discountsApplied),
  scholarships: many(scholarships),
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
  organization: one(organizations, {
    fields: [discountsApplied.orgId],
    references: [organizations.id],
  }),
  profile_userId: one(profiles, {
    fields: [discountsApplied.userId],
    references: [profiles.id],
    relationName: "discountsApplied_userId_profiles_id",
  }),
}));

export const dismissedDuplicatesRelations = relations(dismissedDuplicates, ({ one }) => ({
  profile: one(profiles, {
    fields: [dismissedDuplicates.dismissedBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [dismissedDuplicates.orgId],
    references: [organizations.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [payments.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [payments.userId],
    references: [profiles.id],
  }),
  duesPayments: many(duesPayments),
}));

export const duesPaymentsRelations = relations(duesPayments, ({ one }) => ({
  feeTier: one(feeTiers, {
    fields: [duesPayments.feeTierId],
    references: [feeTiers.id],
  }),
  organization: one(organizations, {
    fields: [duesPayments.orgId],
    references: [organizations.id],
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
  organization: one(organizations, {
    fields: [feeTiers.orgId],
    references: [organizations.id],
  }),
  feeAssignments: many(feeAssignments),
  pricingWindows: many(pricingWindows),
}));

export const documentRemindersRelations = relations(documentReminders, ({ one }) => ({
  document: one(documents, {
    fields: [documentReminders.documentId],
    references: [documents.id],
  }),
  organization: one(organizations, {
    fields: [documentReminders.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [documentReminders.userId],
    references: [profiles.id],
  }),
}));

export const emailBroadcastRecipientsRelations = relations(emailBroadcastRecipients, ({ one }) => ({
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailBroadcastRecipients.broadcastId],
    references: [emailBroadcasts.id],
  }),
  organization: one(organizations, {
    fields: [emailBroadcastRecipients.orgId],
    references: [organizations.id],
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

export const documentSignaturesRelations = relations(documentSignatures, ({ one }) => ({
  application: one(applications, {
    fields: [documentSignatures.applicationId],
    references: [applications.id],
  }),
  document: one(documents, {
    fields: [documentSignatures.documentId],
    references: [documents.id],
  }),
  organization: one(organizations, {
    fields: [documentSignatures.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [documentSignatures.userId],
    references: [profiles.id],
  }),
}));

export const emailLogsRelations = relations(emailLogs, ({ one }) => ({
  emailBroadcast: one(emailBroadcasts, {
    fields: [emailLogs.broadcastId],
    references: [emailBroadcasts.id],
  }),
  organization: one(organizations, {
    fields: [emailLogs.orgId],
    references: [organizations.id],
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
  organization: one(organizations, {
    fields: [feeAssignments.orgId],
    references: [organizations.id],
  }),
  profile_userId: one(profiles, {
    fields: [feeAssignments.userId],
    references: [profiles.id],
    relationName: "feeAssignments_userId_profiles_id",
  }),
}));

export const givebutterWidgetsRelations = relations(givebutterWidgets, ({ one }) => ({
  organization: one(organizations, {
    fields: [givebutterWidgets.orgId],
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

export const inventoryItemsRelations = relations(inventoryItems, ({ one, many }) => ({
  inventoryAuditLogs: many(inventoryAuditLogs),
  inventoryTransactions: many(inventoryTransactions),
  profile: one(profiles, {
    fields: [inventoryItems.auditedBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [inventoryItems.orgId],
    references: [organizations.id],
  }),
  inventoryLocation: one(inventoryLocations, {
    fields: [inventoryItems.orgId, inventoryItems.locationId],
    references: [inventoryLocations.orgId, inventoryLocations.id],
  }),
}));

export const inventoryTransactionsRelations = relations(inventoryTransactions, ({ one }) => ({
  inventoryItem: one(inventoryItems, {
    fields: [inventoryTransactions.itemId],
    references: [inventoryItems.id],
  }),
  organization: one(organizations, {
    fields: [inventoryTransactions.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [inventoryTransactions.performedBy],
    references: [profiles.id],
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

export const meetingDateOptionsRelations = relations(meetingDateOptions, ({ one, many }) => ({
  meeting: one(meetings, {
    fields: [meetingDateOptions.meetingId],
    references: [meetings.id],
  }),
  organization: one(organizations, {
    fields: [meetingDateOptions.orgId],
    references: [organizations.id],
  }),
  meetingRsvps: many(meetingRsvps),
}));

export const meetingsRelations = relations(meetings, ({ one, many }) => ({
  meetingDateOptions: many(meetingDateOptions),
  meetingRsvps: many(meetingRsvps),
  profile: one(profiles, {
    fields: [meetings.createdBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [meetings.orgId],
    references: [organizations.id],
  }),
}));

export const menuItemsRelations = relations(menuItems, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [menuItems.createdBy],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [menuItems.orgId],
    references: [organizations.id],
  }),
  menuIngredients: many(menuIngredients),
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
  organization: one(organizations, {
    fields: [meetingRsvps.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [meetingRsvps.userId],
    references: [profiles.id],
  }),
}));

export const memberChecklistProgressRelations = relations(memberChecklistProgress, ({ one }) => ({
  checklistItem: one(checklistItems, {
    fields: [memberChecklistProgress.itemId],
    references: [checklistItems.id],
  }),
  organization: one(organizations, {
    fields: [memberChecklistProgress.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberChecklistProgress.userId],
    references: [profiles.id],
  }),
}));

export const memberCustomChecklistItemsRelations = relations(memberCustomChecklistItems, ({ one }) => ({
  checklistCategory: one(checklistCategories, {
    fields: [memberCustomChecklistItems.categoryId],
    references: [checklistCategories.id],
  }),
  organization: one(organizations, {
    fields: [memberCustomChecklistItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomChecklistItems.userId],
    references: [profiles.id],
  }),
}));

export const memberCustomPackingItemsRelations = relations(memberCustomPackingItems, ({ one }) => ({
  packingListCategory: one(packingListCategories, {
    fields: [memberCustomPackingItems.categoryId],
    references: [packingListCategories.id],
  }),
  organization: one(organizations, {
    fields: [memberCustomPackingItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomPackingItems.userId],
    references: [profiles.id],
  }),
}));

export const packingListCategoriesRelations = relations(packingListCategories, ({ one, many }) => ({
  memberCustomPackingItems: many(memberCustomPackingItems),
  organization: one(organizations, {
    fields: [packingListCategories.orgId],
    references: [organizations.id],
  }),
  packingListItems: many(packingListItems),
}));

export const memberPackingItemsRelations = relations(memberPackingItems, ({ one }) => ({
  packingListItem: one(packingListItems, {
    fields: [memberPackingItems.itemId],
    references: [packingListItems.id],
  }),
  organization: one(organizations, {
    fields: [memberPackingItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberPackingItems.userId],
    references: [profiles.id],
  }),
}));

export const packingListItemsRelations = relations(packingListItems, ({ one, many }) => ({
  memberPackingItems: many(memberPackingItems),
  packingListCategory: one(packingListCategories, {
    fields: [packingListItems.categoryId],
    references: [packingListCategories.id],
  }),
  organization: one(organizations, {
    fields: [packingListItems.orgId],
    references: [organizations.id],
  }),
}));

export const sheltersRelations = relations(shelters, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [shelters.orgId],
    references: [organizations.id],
  }),
  profile_ownerUserId: one(profiles, {
    fields: [shelters.ownerUserId],
    references: [profiles.id],
    relationName: "shelters_ownerUserId_profiles_id",
  }),
  profile_rvDuesPayerUserId: one(profiles, {
    fields: [shelters.rvDuesPayerUserId],
    references: [profiles.id],
    relationName: "shelters_rvDuesPayerUserId_profiles_id",
  }),
  shelterAssignments: many(shelterAssignments),
}));

export const memberTagAssignmentsRelations = relations(memberTagAssignments, ({ one }) => ({
  profile_assignedBy: one(profiles, {
    fields: [memberTagAssignments.assignedBy],
    references: [profiles.id],
    relationName: "memberTagAssignments_assignedBy_profiles_id",
  }),
  organization: one(organizations, {
    fields: [memberTagAssignments.orgId],
    references: [organizations.id],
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
  feeTier: one(feeTiers, {
    fields: [pricingWindows.feeTierId],
    references: [feeTiers.id],
  }),
  organization: one(organizations, {
    fields: [pricingWindows.orgId],
    references: [organizations.id],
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

export const pushLogsRelations = relations(pushLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [pushLogs.orgId],
    references: [organizations.id],
  }),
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
  discountCode: one(discountCodes, {
    fields: [scholarships.discountCodeId],
    references: [discountCodes.id],
  }),
  organization: one(organizations, {
    fields: [scholarships.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [scholarships.userId],
    references: [profiles.id],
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
  organization: one(organizations, {
    fields: [shiftTypes.orgId],
    references: [organizations.id],
  }),
  shifts: many(shifts),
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

export const importantDatesRelations = relations(importantDates, ({ one }) => ({
  organization: one(organizations, {
    fields: [importantDates.orgId],
    references: [organizations.id],
  }),
}));

export const waiverTemplatesRelations = relations(waiverTemplates, ({ one }) => ({
  organization: one(organizations, {
    fields: [waiverTemplates.orgId],
    references: [organizations.id],
  }),
}));

export const appConfigRelations = relations(appConfig, ({ one }) => ({
  organization: one(organizations, {
    fields: [appConfig.orgId],
    references: [organizations.id],
  }),
}));

export const apiKeysRelations = relations(apiKeys, ({ one }) => ({
  profile: one(profiles, {
    fields: [apiKeys.createdByUserId],
    references: [profiles.id],
  }),
  organization: one(organizations, {
    fields: [apiKeys.orgId],
    references: [organizations.id],
  }),
}));

export const inventoryLocationsRelations = relations(inventoryLocations, ({ one, many }) => ({
  inventoryItems: many(inventoryItems),
  organization: one(organizations, {
    fields: [inventoryLocations.orgId],
    references: [organizations.id],
  }),
}));

export const webhookLogsRelations = relations(webhookLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [webhookLogs.orgId],
    references: [organizations.id],
  }),
}));

export const orgConfigsRelations = relations(orgConfigs, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgConfigs.orgId],
    references: [organizations.id],
  }),
}));

export const pageBlocksRelations = relations(pageBlocks, ({ one }) => ({
  organization: one(organizations, {
    fields: [pageBlocks.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [pageBlocks.updatedBy],
    references: [profiles.id],
  }),
}));

export const orgIntegrationsRelations = relations(orgIntegrations, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgIntegrations.orgId],
    references: [organizations.id],
  }),
}));

export const rateLimitsRelations = relations(rateLimits, ({ one }) => ({
  organization: one(organizations, {
    fields: [rateLimits.orgId],
    references: [organizations.id],
  }),
}));

export const eventsRelations = relations(events, ({ one, many }) => ({
  organization: one(organizations, { fields: [events.orgId], references: [organizations.id] }),
  phases: many(eventPhases),
  participations: many(eventParticipations),
  sourceEvent: one(events, {
    fields: [events.orgId, events.sourceEventId],
    references: [events.orgId, events.id],
    relationName: "eventSource",
  }),
  derivedEvents: many(events, { relationName: "eventSource" }),
}));

export const eventPhasesRelations = relations(eventPhases, ({ one }) => ({
  event: one(events, {
    fields: [eventPhases.orgId, eventPhases.eventId],
    references: [events.orgId, events.id],
  }),
}));

export const eventParticipationsRelations = relations(eventParticipations, ({ one, many }) => ({
  organization: one(organizations, { fields: [eventParticipations.orgId], references: [organizations.id] }),
  event: one(events, {
    fields: [eventParticipations.orgId, eventParticipations.eventId],
    references: [events.orgId, events.id],
  }),
  profile: one(profiles, {
    fields: [eventParticipations.orgId, eventParticipations.profileId],
    references: [profiles.orgId, profiles.id],
  }),
  campDetails: one(campParticipationDetails),
  roles: many(eventParticipationRoles),
}));

export const campParticipationDetailsRelations = relations(campParticipationDetails, ({ one }) => ({
  participation: one(eventParticipations, {
    fields: [
      campParticipationDetails.orgId,
      campParticipationDetails.eventId,
      campParticipationDetails.participationId,
    ],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
  }),
}));

export const eventParticipationRolesRelations = relations(eventParticipationRoles, ({ one }) => ({
  participation: one(eventParticipations, {
    fields: [eventParticipationRoles.orgId, eventParticipationRoles.eventId, eventParticipationRoles.participationId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
  }),
}));
