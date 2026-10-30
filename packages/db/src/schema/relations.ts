import { relations } from "drizzle-orm/relations";

import {
  accountMergeLogs,
  addOns,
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
  commitments,
  deviceTokens,
  discountCodeEvents,
  discountCodes,
  discountsApplied,
  dismissedDuplicates,
  documentReminders,
  documentSignatures,
  documents,
  duesCollections,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  emailTemplates,
  eventParticipationRoles,
  eventParticipations,
  eventPhases,
  eventRequirementCompletions,
  eventRequirements,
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
  memberAddOns,
  memberCampYears,
  memberChecklistProgress,
  memberCommitments,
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
  shoppingItems,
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
  eventRequirementCompletionsCompletedBy: many(eventRequirementCompletions, {
    relationName: "event_requirement_completions_completed_by",
  }),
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
  event: one(events, {
    fields: [adminTeams.orgId, adminTeams.eventId],
    references: [events.orgId, events.id],
  }),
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
  event: one(events, {
    fields: [applications.orgId, applications.eventId],
    references: [events.orgId, events.id],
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
    fields: [bikeInventory.orgId, bikeInventory.currentRenterId],
    references: [profiles.orgId, profiles.id],
    relationName: "bikeInventory_currentRenterId_profiles_id",
  }),
  organization: one(organizations, {
    fields: [bikeInventory.orgId],
    references: [organizations.id],
  }),
  profile_ownerId: one(profiles, {
    fields: [bikeInventory.orgId, bikeInventory.ownerId],
    references: [profiles.orgId, profiles.id],
    relationName: "bikeInventory_ownerId_profiles_id",
  }),
  bikeType: one(bikeTypes, {
    fields: [bikeInventory.orgId, bikeInventory.typeId],
    references: [bikeTypes.orgId, bikeTypes.id],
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
    fields: [bikeRentals.orgId, bikeRentals.bikeId],
    references: [bikeInventory.orgId, bikeInventory.id],
  }),
  profile_checkedOutBy: one(profiles, {
    fields: [bikeRentals.checkedOutBy],
    references: [profiles.id],
    relationName: "bikeRentals_checkedOutBy_profiles_id",
  }),
  profile_memberId: one(profiles, {
    fields: [bikeRentals.orgId, bikeRentals.memberId],
    references: [profiles.orgId, profiles.id],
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
    fields: [bikeRentals.orgId, bikeRentals.typeId],
    references: [bikeTypes.orgId, bikeTypes.id],
  }),
  event: one(events, {
    fields: [bikeRentals.orgId, bikeRentals.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [bikeRentals.orgId, bikeRentals.eventId, bikeRentals.memberId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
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
  event: one(events, {
    fields: [documents.orgId, documents.eventId],
    references: [events.orgId, events.id],
  }),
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
  event: one(events, { fields: [budgetItems.orgId, budgetItems.eventId], references: [events.orgId, events.id] }),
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
    fields: [tasks.orgId, tasks.assigneeId],
    references: [profiles.orgId, profiles.id],
    relationName: "tasks_assigneeId_profiles_id",
  }),
  profile_completedBy: one(profiles, {
    fields: [tasks.orgId, tasks.completedBy],
    references: [profiles.orgId, profiles.id],
    relationName: "tasks_completedBy_profiles_id",
  }),
  organization: one(organizations, {
    fields: [tasks.orgId],
    references: [organizations.id],
  }),
  task: one(tasks, {
    fields: [tasks.orgId, tasks.eventId, tasks.parentTaskId],
    references: [tasks.orgId, tasks.eventId, tasks.id],
    relationName: "tasks_parent_same_event",
  }),
  legacyParentTask: one(tasks, {
    fields: [tasks.orgId, tasks.parentTaskId],
    references: [tasks.orgId, tasks.id],
    relationName: "tasks_parent_same_org",
  }),
  tasks: many(tasks, {
    relationName: "tasks_parent_same_event",
  }),
  legacyChildren: many(tasks, {
    relationName: "tasks_parent_same_org",
  }),
  taskComments: many(taskComments, { relationName: "taskComments_same_event" }),
  legacyTaskComments: many(taskComments, { relationName: "taskComments_same_org" }),
  event: one(events, {
    fields: [tasks.orgId, tasks.eventId],
    references: [events.orgId, events.id],
  }),
  assigneeParticipation: one(eventParticipations, {
    fields: [tasks.orgId, tasks.eventId, tasks.assigneeId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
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
    fields: [checklistItems.orgId, checklistItems.categoryId],
    references: [checklistCategories.orgId, checklistCategories.id],
  }),
  organization: one(organizations, {
    fields: [checklistItems.orgId],
    references: [organizations.id],
  }),
  memberChecklistProgresses: many(memberChecklistProgress),
  eventRequirements: many(eventRequirements),
}));

export const eventRequirementsRelations = relations(eventRequirements, ({ one, many }) => ({
  event: one(events, {
    fields: [eventRequirements.orgId, eventRequirements.eventId],
    references: [events.orgId, events.id],
  }),
  templateItem: one(checklistItems, {
    fields: [eventRequirements.orgId, eventRequirements.templateItemId],
    references: [checklistItems.orgId, checklistItems.id],
  }),
  completions: many(eventRequirementCompletions),
}));

export const eventRequirementCompletionsRelations = relations(eventRequirementCompletions, ({ one }) => ({
  event: one(events, {
    fields: [eventRequirementCompletions.orgId, eventRequirementCompletions.eventId],
    references: [events.orgId, events.id],
    relationName: "event_requirement_completions_event",
  }),
  requirement: one(eventRequirements, {
    fields: [
      eventRequirementCompletions.orgId,
      eventRequirementCompletions.eventId,
      eventRequirementCompletions.requirementId,
    ],
    references: [eventRequirements.orgId, eventRequirements.eventId, eventRequirements.id],
  }),
  participation: one(eventParticipations, {
    fields: [
      eventRequirementCompletions.orgId,
      eventRequirementCompletions.eventId,
      eventRequirementCompletions.profileId,
    ],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
  completedBy: one(profiles, {
    fields: [eventRequirementCompletions.orgId, eventRequirementCompletions.completedByProfileId],
    references: [profiles.orgId, profiles.id],
    relationName: "event_requirement_completions_completed_by",
  }),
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
  eventEligibility: many(discountCodeEvents),
  scholarships: many(scholarships),
}));

export const discountCodeEventsRelations = relations(discountCodeEvents, ({ one }) => ({
  discountCode: one(discountCodes, {
    fields: [discountCodeEvents.orgId, discountCodeEvents.discountCodeId],
    references: [discountCodes.orgId, discountCodes.id],
  }),
  event: one(events, {
    fields: [discountCodeEvents.orgId, discountCodeEvents.eventId],
    references: [events.orgId, events.id],
  }),
}));

export const discountsAppliedRelations = relations(discountsApplied, ({ one }) => ({
  event: one(events, {
    fields: [discountsApplied.orgId, discountsApplied.eventId],
    references: [events.orgId, events.id],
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
  duesCollection: one(duesCollections, {
    fields: [payments.orgId, payments.duesCollectionId],
    references: [duesCollections.orgId, duesCollections.id],
  }),
  duesPayments: many(duesPayments),
}));

export const duesPaymentsRelations = relations(duesPayments, ({ one }) => ({
  event: one(events, { fields: [duesPayments.orgId, duesPayments.eventId], references: [events.orgId, events.id] }),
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
  event: one(events, { fields: [feeTiers.orgId, feeTiers.eventId], references: [events.orgId, events.id] }),
  duesPayments: many(duesPayments),
  organization: one(organizations, {
    fields: [feeTiers.orgId],
    references: [organizations.id],
  }),
  feeAssignments: many(feeAssignments),
  pricingWindows: many(pricingWindows),
}));

export const duesCollectionsRelations = relations(duesCollections, ({ one, many }) => ({
  event: one(events, {
    fields: [duesCollections.orgId, duesCollections.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, { fields: [duesCollections.orgId], references: [organizations.id] }),
  payments: many(payments),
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
  event: one(events, {
    fields: [emailBroadcasts.orgId, emailBroadcasts.eventId],
    references: [events.orgId, events.id],
  }),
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
  event: one(events, { fields: [feeAssignments.orgId, feeAssignments.eventId], references: [events.orgId, events.id] }),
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
  event: one(events, {
    fields: [givebutterWidgets.orgId, givebutterWidgets.eventId],
    references: [events.orgId, events.id],
  }),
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
  event: one(events, {
    fields: [kitchenDailyNotes.orgId, kitchenDailyNotes.eventId],
    references: [events.orgId, events.id],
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
  event: one(events, {
    fields: [meetingDateOptions.orgId, meetingDateOptions.eventId],
    references: [events.orgId, events.id],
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
  event: one(events, {
    fields: [meetings.orgId, meetings.eventId],
    references: [events.orgId, events.id],
  }),
}));

export const menuItemsRelations = relations(menuItems, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [menuItems.orgId, menuItems.createdBy],
    references: [profiles.orgId, profiles.id],
  }),
  organization: one(organizations, {
    fields: [menuItems.orgId],
    references: [organizations.id],
  }),
  menuIngredients: many(menuIngredients, { relationName: "menuIngredients_same_event" }),
  legacyMenuIngredients: many(menuIngredients, { relationName: "menuIngredients_same_org" }),
  event: one(events, {
    fields: [menuItems.orgId, menuItems.eventId],
    references: [events.orgId, events.id],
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
  organization: one(organizations, {
    fields: [meetingRsvps.orgId],
    references: [organizations.id],
  }),
  event: one(events, {
    fields: [meetingRsvps.orgId, meetingRsvps.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [meetingRsvps.orgId, meetingRsvps.eventId, meetingRsvps.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
  profile: one(profiles, {
    fields: [meetingRsvps.userId],
    references: [profiles.id],
  }),
}));

export const memberChecklistProgressRelations = relations(memberChecklistProgress, ({ one }) => ({
  checklistItem: one(checklistItems, {
    fields: [memberChecklistProgress.orgId, memberChecklistProgress.itemId],
    references: [checklistItems.orgId, checklistItems.id],
  }),
  organization: one(organizations, {
    fields: [memberChecklistProgress.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberChecklistProgress.orgId, memberChecklistProgress.userId],
    references: [profiles.orgId, profiles.id],
  }),
  event: one(events, {
    fields: [memberChecklistProgress.orgId, memberChecklistProgress.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [memberChecklistProgress.orgId, memberChecklistProgress.eventId, memberChecklistProgress.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
}));

export const memberCustomChecklistItemsRelations = relations(memberCustomChecklistItems, ({ one }) => ({
  checklistCategory: one(checklistCategories, {
    fields: [memberCustomChecklistItems.orgId, memberCustomChecklistItems.categoryId],
    references: [checklistCategories.orgId, checklistCategories.id],
  }),
  organization: one(organizations, {
    fields: [memberCustomChecklistItems.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberCustomChecklistItems.orgId, memberCustomChecklistItems.userId],
    references: [profiles.orgId, profiles.id],
  }),
  event: one(events, {
    fields: [memberCustomChecklistItems.orgId, memberCustomChecklistItems.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [memberCustomChecklistItems.orgId, memberCustomChecklistItems.eventId, memberCustomChecklistItems.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
}));

export const memberCommitmentsRelations = relations(memberCommitments, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberCommitments.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberCommitments.orgId, memberCommitments.memberId],
    references: [profiles.orgId, profiles.id],
  }),
  commitment: one(commitments, {
    fields: [memberCommitments.commitmentId, memberCommitments.orgId],
    references: [commitments.id, commitments.orgId],
  }),
  event: one(events, {
    fields: [memberCommitments.orgId, memberCommitments.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [memberCommitments.orgId, memberCommitments.eventId, memberCommitments.memberId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
}));

export const memberAddOnsRelations = relations(memberAddOns, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberAddOns.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [memberAddOns.orgId, memberAddOns.memberId],
    references: [profiles.orgId, profiles.id],
  }),
  addOn: one(addOns, {
    fields: [memberAddOns.addOnId, memberAddOns.orgId],
    references: [addOns.id, addOns.orgId],
  }),
  event: one(events, {
    fields: [memberAddOns.orgId, memberAddOns.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [memberAddOns.orgId, memberAddOns.eventId, memberAddOns.memberId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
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
  event: one(events, {
    fields: [shelters.orgId, shelters.eventId],
    references: [events.orgId, events.id],
  }),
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
  ownerParticipation: one(eventParticipations, {
    fields: [shelters.orgId, shelters.eventId, shelters.ownerUserId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
  shelterAssignments: many(shelterAssignments, { relationName: "shelterAssignmentByOrg" }),
  eventShelterAssignments: many(shelterAssignments, { relationName: "shelterAssignmentByEvent" }),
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
    fields: [menuIngredients.orgId, menuIngredients.eventId, menuIngredients.menuItemId],
    references: [menuItems.orgId, menuItems.eventId, menuItems.id],
    relationName: "menuIngredients_same_event",
  }),
  legacyMenuItem: one(menuItems, {
    fields: [menuIngredients.orgId, menuIngredients.menuItemId],
    references: [menuItems.orgId, menuItems.id],
    relationName: "menuIngredients_same_org",
  }),
  organization: one(organizations, {
    fields: [menuIngredients.orgId],
    references: [organizations.id],
  }),
  event: one(events, {
    fields: [menuIngredients.orgId, menuIngredients.eventId],
    references: [events.orgId, events.id],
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
  event: one(events, { fields: [pricingWindows.orgId, pricingWindows.eventId], references: [events.orgId, events.id] }),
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
  event: one(events, {
    fields: [sapAllocations.orgId, sapAllocations.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [sapAllocations.orgId],
    references: [organizations.id],
  }),
}));

export const sapAssignmentsRelations = relations(sapAssignments, ({ one }) => ({
  event: one(events, {
    fields: [sapAssignments.orgId, sapAssignments.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [sapAssignments.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [sapAssignments.orgId, sapAssignments.userId],
    references: [profiles.orgId, profiles.id],
  }),
  participation: one(eventParticipations, {
    fields: [sapAssignments.orgId, sapAssignments.eventId, sapAssignments.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
}));

export const sapDayAllocationsRelations = relations(sapDayAllocations, ({ one }) => ({
  event: one(events, {
    fields: [sapDayAllocations.orgId, sapDayAllocations.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [sapDayAllocations.orgId],
    references: [organizations.id],
  }),
}));

export const scholarshipsRelations = relations(scholarships, ({ one }) => ({
  event: one(events, {
    fields: [scholarships.orgId, scholarships.eventId],
    references: [events.orgId, events.id],
  }),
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
    fields: [shelterAssignments.orgId, shelterAssignments.shelterId],
    references: [shelters.orgId, shelters.id],
    relationName: "shelterAssignmentByOrg",
  }),
  eventShelter: one(shelters, {
    fields: [shelterAssignments.orgId, shelterAssignments.eventId, shelterAssignments.shelterId],
    references: [shelters.orgId, shelters.eventId, shelters.id],
    relationName: "shelterAssignmentByEvent",
  }),
  profile: one(profiles, {
    fields: [shelterAssignments.orgId, shelterAssignments.userId],
    references: [profiles.orgId, profiles.id],
  }),
  participation: one(eventParticipations, {
    fields: [shelterAssignments.orgId, shelterAssignments.eventId, shelterAssignments.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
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
  event: one(events, {
    fields: [shiftSignups.orgId, shiftSignups.eventId],
    references: [events.orgId, events.id],
  }),
  participation: one(eventParticipations, {
    fields: [shiftSignups.orgId, shiftSignups.eventId, shiftSignups.userId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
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
  event: one(events, {
    fields: [shifts.orgId, shifts.eventId],
    references: [events.orgId, events.id],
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
    fields: [taskComments.orgId, taskComments.eventId, taskComments.taskId],
    references: [tasks.orgId, tasks.eventId, tasks.id],
    relationName: "taskComments_same_event",
  }),
  legacyTask: one(tasks, {
    fields: [taskComments.orgId, taskComments.taskId],
    references: [tasks.orgId, tasks.id],
    relationName: "taskComments_same_org",
  }),
  profile: one(profiles, {
    fields: [taskComments.orgId, taskComments.userId],
    references: [profiles.orgId, profiles.id],
  }),
  event: one(events, {
    fields: [taskComments.orgId, taskComments.eventId],
    references: [events.orgId, events.id],
  }),
}));

export const vendorPaymentsRelations = relations(vendorPayments, ({ one }) => ({
  event: one(events, {
    fields: [vendorPayments.orgId, vendorPayments.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [vendorPayments.orgId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [vendorPayments.orgId, vendorPayments.vendorId],
    references: [vendors.orgId, vendors.id],
  }),
}));

export const vendorQuotesRelations = relations(vendorQuotes, ({ one }) => ({
  event: one(events, {
    fields: [vendorQuotes.orgId, vendorQuotes.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [vendorQuotes.orgId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [vendorQuotes.orgId, vendorQuotes.vendorId],
    references: [vendors.orgId, vendors.id],
  }),
}));

export const importantDatesRelations = relations(importantDates, ({ one }) => ({
  event: one(events, {
    fields: [importantDates.orgId, importantDates.eventId],
    references: [events.orgId, events.id],
  }),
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
  applications: many(applications),
  eventRequirements: many(eventRequirements),
  eventRequirementCompletions: many(eventRequirementCompletions, {
    relationName: "event_requirement_completions_event",
  }),
  discountCodeEvents: many(discountCodeEvents),
  duesCollections: many(duesCollections),
  duesPayments: many(duesPayments),
  feeAssignments: many(feeAssignments),
  feeTiers: many(feeTiers),
  scholarships: many(scholarships),
  pricingWindows: many(pricingWindows),
  budgetItems: many(budgetItems),
  vendorQuotes: many(vendorQuotes),
  vendorPayments: many(vendorPayments),
  givebutterWidgets: many(givebutterWidgets),
  adminTeams: many(adminTeams),
  documents: many(documents),
  bikeRentals: many(bikeRentals),
  shelters: many(shelters),
  sapAllocations: many(sapAllocations),
  sapAssignments: many(sapAssignments),
  sapDayAllocations: many(sapDayAllocations),
  shoppingItems: many(shoppingItems),
  memberChecklistProgress: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCommitments: many(memberCommitments),
  memberAddOns: many(memberAddOns),
  taskComments: many(taskComments),
  menuItems: many(menuItems),
  menuIngredients: many(menuIngredients),
  kitchenDailyNotes: many(kitchenDailyNotes),
  emailBroadcasts: many(emailBroadcasts),
  importantDates: many(importantDates),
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
  memberChecklistProgress: many(memberChecklistProgress),
  memberCustomChecklistItems: many(memberCustomChecklistItems),
  memberCommitments: many(memberCommitments),
  memberAddOns: many(memberAddOns),
  shelterAssignments: many(shelterAssignments),
  bikeRentals: many(bikeRentals),
  sapAssignments: many(sapAssignments),
  shoppingItems: many(shoppingItems),
}));

export const shoppingItemsRelations = relations(shoppingItems, ({ one }) => ({
  event: one(events, {
    fields: [shoppingItems.orgId, shoppingItems.eventId],
    references: [events.orgId, events.id],
  }),
  organization: one(organizations, {
    fields: [shoppingItems.orgId],
    references: [organizations.id],
  }),
  assignee: one(profiles, {
    fields: [shoppingItems.orgId, shoppingItems.assigneeId],
    references: [profiles.orgId, profiles.id],
  }),
  participation: one(eventParticipations, {
    fields: [shoppingItems.orgId, shoppingItems.eventId, shoppingItems.assigneeId],
    references: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
  }),
  inventoryItem: one(inventoryItems, {
    fields: [shoppingItems.orgId, shoppingItems.inventoryItemId],
    references: [inventoryItems.orgId, inventoryItems.id],
  }),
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
