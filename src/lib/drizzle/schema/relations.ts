import { relations } from "drizzle-orm/relations";
import { pushQueue, pushSettings, userProfiles, campaigns, campaignEmailLogs, feeTiers, pricingWindows, shelterAssignments, shelters, profiles, shiftTypes, shifts, payments, shiftSignups, emailBroadcasts, documents, documentReminders, emailLogs, campHistory, membersBackup, discountCodes, documentSignatures, applications, discountsApplied, feeAssignments, applicationAuditLogs, applicationMessages, sapAssignments, bikeInventory, bikeRentals, bikeTypes, vendors, vendorPayments, budgetItems, inventoryItems, inventoryTransactions, tasks, taskComments, emailBroadcastRecipients, emailFilterPresets, phoneVerifications, chatGroups, chatGroupAccessLogs, rideshareOffers, rideshareRequests, caravans, caravanVehicles, ridesharePassengers, summerCampEvents, summerCampTasks, summerCampTaskSignups, summerCampRsvps, menuItems, menuIngredients, kitchenDailyNotes, campGamesTeams, campGamesTeamMembers, campGamesEvents, campGamesRoles, interviewers, interviewerAvailability, availabilityOverrides, deviceTokens, interviewBookings, bookingLinks, duesPayments, chatGroupInvitations, scholarships, packingListCategories, packingListItems, memberPackingItems, memberCustomPackingItems, memberTagAssignments, memberTags, listings, listingImages, listingReplies, listingFlags, campSettings, campYears, vendorQuotes, checkinLog, adminTeams, adminTeamMembers, profileEditLogs, adminGoogleTokens, meetings, meetingDateOptions, meetingRsvps, inventoryAuditLogs, checklistCategories, checklistItems, memberChecklistProgress, memberCustomChecklistItems, memberCampYears } from "./schema";

export const pushQueueRelations = relations(pushQueue, () => ({}));

export const pushSettingsRelations = relations(pushSettings, () => ({}));

export const userProfilesRelations = relations(userProfiles, ({ many }) => ({
	campaignEmailLogs: many(campaignEmailLogs),
}));

export const campaignsRelations = relations(campaigns, ({ many }) => ({
	campaignEmailLogs: many(campaignEmailLogs),
}));

export const campaignEmailLogsRelations = relations(campaignEmailLogs, ({one}) => ({
	campaign: one(campaigns, {
		fields: [campaignEmailLogs.campaignId],
		references: [campaigns.id]
	}),
	userProfile: one(userProfiles, {
		fields: [campaignEmailLogs.userId],
		references: [userProfiles.id]
	}),
}));

export const pricingWindowsRelations = relations(pricingWindows, ({one}) => ({
	feeTier: one(feeTiers, {
		fields: [pricingWindows.feeTierId],
		references: [feeTiers.id]
	}),
}));

export const feeTiersRelations = relations(feeTiers, ({many}) => ({
	pricingWindows: many(pricingWindows),
	membersBackups: many(membersBackup),
	feeAssignments: many(feeAssignments),
}));

export const shelterAssignmentsRelations = relations(shelterAssignments, ({ one }) => ({
	shelter: one(shelters, {
		fields: [shelterAssignments.shelterId],
		references: [shelters.id]
	}),
	profile: one(profiles, {
		fields: [shelterAssignments.userId],
		references: [profiles.id]
	}),
}));

export const sheltersRelations = relations(shelters, ({one, many}) => ({
	shelterAssignments: many(shelterAssignments),
	profile: one(profiles, {
		fields: [shelters.ownerUserId],
		references: [profiles.id]
	}),
}));

export const profilesRelations = relations(profiles, ({one, many}) => ({
	shelterAssignments: many(shelterAssignments),
	shelters: many(shelters),
	payments: many(payments),
	shiftSignups_signedUpByUserId: many(shiftSignups, {
		relationName: "shiftSignups_signedUpByUserId_profiles_id"
	}),
	shiftSignups_userId: many(shiftSignups, {
		relationName: "shiftSignups_userId_profiles_id"
	}),
	emailBroadcasts: many(emailBroadcasts),
	documentReminders: many(documentReminders),
	emailLogs: many(emailLogs),
	campHistories: many(campHistory),
	documentSignatures: many(documentSignatures),
	applications_assignedInterviewerId: many(applications, {
		relationName: "applications_assignedInterviewerId_profiles_id"
	}),
	applications_decisionMadeByUserId: many(applications, {
		relationName: "applications_decisionMadeByUserId_profiles_id"
	}),
	applications_referredByUserId: many(applications, {
		relationName: "applications_referredByUserId_profiles_id"
	}),
	applications_reviewedByUserId: many(applications, {
		relationName: "applications_reviewedByUserId_profiles_id"
	}),
	applications_userId: many(applications, {
		relationName: "applications_userId_profiles_id"
	}),
	discountsApplieds_appliedBy: many(discountsApplied, {
		relationName: "discountsApplied_appliedBy_profiles_id"
	}),
	discountsApplieds_userId: many(discountsApplied, {
		relationName: "discountsApplied_userId_profiles_id"
	}),
	feeAssignments_assignedBy: many(feeAssignments, {
		relationName: "feeAssignments_assignedBy_profiles_id"
	}),
	feeAssignments_userId: many(feeAssignments, {
		relationName: "feeAssignments_userId_profiles_id"
	}),
	sapAssignments: many(sapAssignments),
	bikeRentals_checkedOutBy: many(bikeRentals, {
		relationName: "bikeRentals_checkedOutBy_profiles_id"
	}),
	bikeRentals_memberId: many(bikeRentals, {
		relationName: "bikeRentals_memberId_profiles_id"
	}),
	bikeRentals_returnedTo: many(bikeRentals, {
		relationName: "bikeRentals_returnedTo_profiles_id"
	}),
	inventoryTransactions: many(inventoryTransactions),
	inventoryItems: many(inventoryItems),
	tasks_assigneeId: many(tasks, {
		relationName: "tasks_assigneeId_profiles_id"
	}),
	tasks_completedBy: many(tasks, {
		relationName: "tasks_completedBy_profiles_id"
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
		relationName: "bikeInventory_currentRenterId_profiles_id"
	}),
	bikeInventories_ownerId: many(bikeInventory, {
		relationName: "bikeInventory_ownerId_profiles_id"
	}),
	interviewers: many(interviewers),
	duesPayments_paidByUserId: many(duesPayments, {
		relationName: "duesPayments_paidByUserId_profiles_id"
	}),
	duesPayments_userId: many(duesPayments, {
		relationName: "duesPayments_userId_profiles_id"
	}),
	chatGroupInvitations_invitedByUserId: many(chatGroupInvitations, {
		relationName: "chatGroupInvitations_invitedByUserId_profiles_id"
	}),
	chatGroupInvitations_userId: many(chatGroupInvitations, {
		relationName: "chatGroupInvitations_userId_profiles_id"
	}),
	scholarships: many(scholarships),
	profile: one(profiles, {
		fields: [profiles.referredByUserId],
		references: [profiles.id],
		relationName: "profiles_referredByUserId_profiles_id"
	}),
	profiles: many(profiles, {
		relationName: "profiles_referredByUserId_profiles_id"
	}),
	memberPackingItems: many(memberPackingItems),
	memberCustomPackingItems: many(memberCustomPackingItems),
	memberTagAssignments_assignedBy: many(memberTagAssignments, {
		relationName: "memberTagAssignments_assignedBy_profiles_id"
	}),
	memberTagAssignments_userId: many(memberTagAssignments, {
		relationName: "memberTagAssignments_userId_profiles_id"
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
}));

export const shiftsRelations = relations(shifts, ({one, many}) => ({
	shiftType: one(shiftTypes, {
		fields: [shifts.shiftTypeId],
		references: [shiftTypes.id]
	}),
	shiftSignups: many(shiftSignups),
}));

export const shiftTypesRelations = relations(shiftTypes, ({many}) => ({
	shifts: many(shifts),
}));

export const paymentsRelations = relations(payments, ({one, many}) => ({
	profile: one(profiles, {
		fields: [payments.userId],
		references: [profiles.id]
	}),
	duesPayments: many(duesPayments),
}));

export const shiftSignupsRelations = relations(shiftSignups, ({one}) => ({
	shift: one(shifts, {
		fields: [shiftSignups.shiftId],
		references: [shifts.id]
	}),
	profile_signedUpByUserId: one(profiles, {
		fields: [shiftSignups.signedUpByUserId],
		references: [profiles.id],
		relationName: "shiftSignups_signedUpByUserId_profiles_id"
	}),
	profile_userId: one(profiles, {
		fields: [shiftSignups.userId],
		references: [profiles.id],
		relationName: "shiftSignups_userId_profiles_id"
	}),
}));

export const emailBroadcastsRelations = relations(emailBroadcasts, ({one, many}) => ({
	profile: one(profiles, {
		fields: [emailBroadcasts.sentBy],
		references: [profiles.id]
	}),
	emailLogs: many(emailLogs),
	emailBroadcastRecipients: many(emailBroadcastRecipients),
}));

export const documentRemindersRelations = relations(documentReminders, ({one}) => ({
	document: one(documents, {
		fields: [documentReminders.documentId],
		references: [documents.id]
	}),
	profile: one(profiles, {
		fields: [documentReminders.userId],
		references: [profiles.id]
	}),
}));

export const documentsRelations = relations(documents, ({many}) => ({
	documentReminders: many(documentReminders),
	documentSignatures: many(documentSignatures),
	bikeRentals: many(bikeRentals),
}));

export const emailLogsRelations = relations(emailLogs, ({one}) => ({
	emailBroadcast: one(emailBroadcasts, {
		fields: [emailLogs.broadcastId],
		references: [emailBroadcasts.id]
	}),
	profile: one(profiles, {
		fields: [emailLogs.userId],
		references: [profiles.id]
	}),
}));

export const campHistoryRelations = relations(campHistory, ({one}) => ({
	profile: one(profiles, {
		fields: [campHistory.userId],
		references: [profiles.id]
	}),
}));

export const membersBackupRelations = relations(membersBackup, ({ one }) => ({
	discountCode: one(discountCodes, {
		fields: [membersBackup.discountCodeId],
		references: [discountCodes.id]
	}),
	feeTier: one(feeTiers, {
		fields: [membersBackup.feeTierId],
		references: [feeTiers.id]
	}),
}));

export const discountCodesRelations = relations(discountCodes, ({many}) => ({
	membersBackups: many(membersBackup),
	discountsApplieds: many(discountsApplied),
	scholarships: many(scholarships),
}));

export const documentSignaturesRelations = relations(documentSignatures, ({one}) => ({
	document: one(documents, {
		fields: [documentSignatures.documentId],
		references: [documents.id]
	}),
	profile: one(profiles, {
		fields: [documentSignatures.userId],
		references: [profiles.id]
	}),
}));

export const applicationsRelations = relations(applications, ({one, many}) => ({
	profile_assignedInterviewerId: one(profiles, {
		fields: [applications.assignedInterviewerId],
		references: [profiles.id],
		relationName: "applications_assignedInterviewerId_profiles_id"
	}),
	profile_decisionMadeByUserId: one(profiles, {
		fields: [applications.decisionMadeByUserId],
		references: [profiles.id],
		relationName: "applications_decisionMadeByUserId_profiles_id"
	}),
	profile_referredByUserId: one(profiles, {
		fields: [applications.referredByUserId],
		references: [profiles.id],
		relationName: "applications_referredByUserId_profiles_id"
	}),
	profile_reviewedByUserId: one(profiles, {
		fields: [applications.reviewedByUserId],
		references: [profiles.id],
		relationName: "applications_reviewedByUserId_profiles_id"
	}),
	profile_userId: one(profiles, {
		fields: [applications.userId],
		references: [profiles.id],
		relationName: "applications_userId_profiles_id"
	}),
	applicationAuditLogs: many(applicationAuditLogs),
	applicationMessages: many(applicationMessages),
	interviewBookings: many(interviewBookings),
}));

export const discountsAppliedRelations = relations(discountsApplied, ({one}) => ({
	profile_appliedBy: one(profiles, {
		fields: [discountsApplied.appliedBy],
		references: [profiles.id],
		relationName: "discountsApplied_appliedBy_profiles_id"
	}),
	discountCode: one(discountCodes, {
		fields: [discountsApplied.discountCodeId],
		references: [discountCodes.id]
	}),
	profile_userId: one(profiles, {
		fields: [discountsApplied.userId],
		references: [profiles.id],
		relationName: "discountsApplied_userId_profiles_id"
	}),
}));

export const feeAssignmentsRelations = relations(feeAssignments, ({one}) => ({
	profile_assignedBy: one(profiles, {
		fields: [feeAssignments.assignedBy],
		references: [profiles.id],
		relationName: "feeAssignments_assignedBy_profiles_id"
	}),
	feeTier: one(feeTiers, {
		fields: [feeAssignments.feeTierId],
		references: [feeTiers.id]
	}),
	profile_userId: one(profiles, {
		fields: [feeAssignments.userId],
		references: [profiles.id],
		relationName: "feeAssignments_userId_profiles_id"
	}),
}));

export const applicationAuditLogsRelations = relations(applicationAuditLogs, ({ one }) => ({
	application: one(applications, {
		fields: [applicationAuditLogs.applicationId],
		references: [applications.id]
	}),
}));

export const applicationMessagesRelations = relations(applicationMessages, ({ one }) => ({
	application: one(applications, {
		fields: [applicationMessages.applicationId],
		references: [applications.id]
	}),
}));

export const sapAssignmentsRelations = relations(sapAssignments, ({one}) => ({
	profile: one(profiles, {
		fields: [sapAssignments.userId],
		references: [profiles.id]
	}),
}));

export const bikeRentalsRelations = relations(bikeRentals, ({one}) => ({
	bikeInventory: one(bikeInventory, {
		fields: [bikeRentals.bikeId],
		references: [bikeInventory.id]
	}),
	profile_checkedOutBy: one(profiles, {
		fields: [bikeRentals.checkedOutBy],
		references: [profiles.id],
		relationName: "bikeRentals_checkedOutBy_profiles_id"
	}),
	profile_memberId: one(profiles, {
		fields: [bikeRentals.memberId],
		references: [profiles.id],
		relationName: "bikeRentals_memberId_profiles_id"
	}),
	profile_returnedTo: one(profiles, {
		fields: [bikeRentals.returnedTo],
		references: [profiles.id],
		relationName: "bikeRentals_returnedTo_profiles_id"
	}),
	bikeType: one(bikeTypes, {
		fields: [bikeRentals.typeId],
		references: [bikeTypes.id]
	}),
	document: one(documents, {
		fields: [bikeRentals.waiverDocumentId],
		references: [documents.id]
	}),
}));

export const bikeInventoryRelations = relations(bikeInventory, ({one, many}) => ({
	bikeRentals: many(bikeRentals),
	profile_currentRenterId: one(profiles, {
		fields: [bikeInventory.currentRenterId],
		references: [profiles.id],
		relationName: "bikeInventory_currentRenterId_profiles_id"
	}),
	profile_ownerId: one(profiles, {
		fields: [bikeInventory.ownerId],
		references: [profiles.id],
		relationName: "bikeInventory_ownerId_profiles_id"
	}),
	bikeType: one(bikeTypes, {
		fields: [bikeInventory.typeId],
		references: [bikeTypes.id]
	}),
}));

export const bikeTypesRelations = relations(bikeTypes, ({many}) => ({
	bikeRentals: many(bikeRentals),
	bikeInventories: many(bikeInventory),
}));

export const vendorPaymentsRelations = relations(vendorPayments, ({one}) => ({
	vendor: one(vendors, {
		fields: [vendorPayments.vendorId],
		references: [vendors.id]
	}),
}));

export const vendorsRelations = relations(vendors, ({many}) => ({
	vendorPayments: many(vendorPayments),
	budgetItems: many(budgetItems),
	vendorQuotes: many(vendorQuotes),
}));

export const budgetItemsRelations = relations(budgetItems, ({one}) => ({
	vendor: one(vendors, {
		fields: [budgetItems.vendorId],
		references: [vendors.id]
	}),
}));

export const inventoryTransactionsRelations = relations(inventoryTransactions, ({one}) => ({
	inventoryItem: one(inventoryItems, {
		fields: [inventoryTransactions.itemId],
		references: [inventoryItems.id]
	}),
	profile: one(profiles, {
		fields: [inventoryTransactions.performedBy],
		references: [profiles.id]
	}),
}));

export const inventoryItemsRelations = relations(inventoryItems, ({one, many}) => ({
	inventoryTransactions: many(inventoryTransactions),
	profile: one(profiles, {
		fields: [inventoryItems.auditedBy],
		references: [profiles.id]
	}),
	inventoryAuditLogs: many(inventoryAuditLogs),
}));

export const tasksRelations = relations(tasks, ({one, many}) => ({
	profile_assigneeId: one(profiles, {
		fields: [tasks.assigneeId],
		references: [profiles.id],
		relationName: "tasks_assigneeId_profiles_id"
	}),
	profile_completedBy: one(profiles, {
		fields: [tasks.completedBy],
		references: [profiles.id],
		relationName: "tasks_completedBy_profiles_id"
	}),
	task: one(tasks, {
		fields: [tasks.parentTaskId],
		references: [tasks.id],
		relationName: "tasks_parentTaskId_tasks_id"
	}),
	tasks: many(tasks, {
		relationName: "tasks_parentTaskId_tasks_id"
	}),
	taskComments: many(taskComments),
}));

export const taskCommentsRelations = relations(taskComments, ({one}) => ({
	task: one(tasks, {
		fields: [taskComments.taskId],
		references: [tasks.id]
	}),
	profile: one(profiles, {
		fields: [taskComments.userId],
		references: [profiles.id]
	}),
}));

export const emailBroadcastRecipientsRelations = relations(emailBroadcastRecipients, ({one}) => ({
	emailBroadcast: one(emailBroadcasts, {
		fields: [emailBroadcastRecipients.broadcastId],
		references: [emailBroadcasts.id]
	}),
	profile: one(profiles, {
		fields: [emailBroadcastRecipients.userId],
		references: [profiles.id]
	}),
}));

export const emailFilterPresetsRelations = relations(emailFilterPresets, ({one}) => ({
	profile: one(profiles, {
		fields: [emailFilterPresets.createdBy],
		references: [profiles.id]
	}),
}));

export const phoneVerificationsRelations = relations(phoneVerifications, ({one}) => ({
	profile: one(profiles, {
		fields: [phoneVerifications.userId],
		references: [profiles.id]
	}),
}));

export const chatGroupAccessLogsRelations = relations(chatGroupAccessLogs, ({one}) => ({
	chatGroup: one(chatGroups, {
		fields: [chatGroupAccessLogs.chatGroupId],
		references: [chatGroups.id]
	}),
	profile: one(profiles, {
		fields: [chatGroupAccessLogs.userId],
		references: [profiles.id]
	}),
}));

export const chatGroupsRelations = relations(chatGroups, ({many}) => ({
	chatGroupAccessLogs: many(chatGroupAccessLogs),
	chatGroupInvitations: many(chatGroupInvitations),
}));

export const rideshareOffersRelations = relations(rideshareOffers, ({one, many}) => ({
	profile: one(profiles, {
		fields: [rideshareOffers.driverId],
		references: [profiles.id]
	}),
	rideshareRequests: many(rideshareRequests),
	caravanVehicles: many(caravanVehicles),
	ridesharePassengers: many(ridesharePassengers),
}));

export const rideshareRequestsRelations = relations(rideshareRequests, ({one}) => ({
	rideshareOffer: one(rideshareOffers, {
		fields: [rideshareRequests.matchedOfferId],
		references: [rideshareOffers.id]
	}),
	profile: one(profiles, {
		fields: [rideshareRequests.passengerId],
		references: [profiles.id]
	}),
}));

export const caravansRelations = relations(caravans, ({one, many}) => ({
	profile: one(profiles, {
		fields: [caravans.createdBy],
		references: [profiles.id]
	}),
	caravanVehicles: many(caravanVehicles),
}));

export const caravanVehiclesRelations = relations(caravanVehicles, ({one}) => ({
	caravan: one(caravans, {
		fields: [caravanVehicles.caravanId],
		references: [caravans.id]
	}),
	rideshareOffer: one(rideshareOffers, {
		fields: [caravanVehicles.rideshareOfferId],
		references: [rideshareOffers.id]
	}),
}));

export const ridesharePassengersRelations = relations(ridesharePassengers, ({one}) => ({
	rideshareOffer: one(rideshareOffers, {
		fields: [ridesharePassengers.offerId],
		references: [rideshareOffers.id]
	}),
	profile: one(profiles, {
		fields: [ridesharePassengers.passengerId],
		references: [profiles.id]
	}),
}));

export const summerCampTasksRelations = relations(summerCampTasks, ({one, many}) => ({
	summerCampEvent: one(summerCampEvents, {
		fields: [summerCampTasks.eventId],
		references: [summerCampEvents.id]
	}),
	summerCampTaskSignups: many(summerCampTaskSignups),
}));

export const summerCampEventsRelations = relations(summerCampEvents, ({many}) => ({
	summerCampTasks: many(summerCampTasks),
	summerCampRsvps: many(summerCampRsvps),
}));

export const summerCampTaskSignupsRelations = relations(summerCampTaskSignups, ({one}) => ({
	summerCampTask: one(summerCampTasks, {
		fields: [summerCampTaskSignups.taskId],
		references: [summerCampTasks.id]
	}),
	profile: one(profiles, {
		fields: [summerCampTaskSignups.userId],
		references: [profiles.id]
	}),
}));

export const summerCampRsvpsRelations = relations(summerCampRsvps, ({one}) => ({
	summerCampEvent: one(summerCampEvents, {
		fields: [summerCampRsvps.eventId],
		references: [summerCampEvents.id]
	}),
	profile: one(profiles, {
		fields: [summerCampRsvps.userId],
		references: [profiles.id]
	}),
}));

export const menuIngredientsRelations = relations(menuIngredients, ({one}) => ({
	menuItem: one(menuItems, {
		fields: [menuIngredients.menuItemId],
		references: [menuItems.id]
	}),
}));

export const menuItemsRelations = relations(menuItems, ({one, many}) => ({
	menuIngredients: many(menuIngredients),
	profile: one(profiles, {
		fields: [menuItems.createdBy],
		references: [profiles.id]
	}),
}));

export const kitchenDailyNotesRelations = relations(kitchenDailyNotes, ({one}) => ({
	profile: one(profiles, {
		fields: [kitchenDailyNotes.createdBy],
		references: [profiles.id]
	}),
}));

export const campGamesTeamMembersRelations = relations(campGamesTeamMembers, ({one}) => ({
	campGamesTeam: one(campGamesTeams, {
		fields: [campGamesTeamMembers.teamId],
		references: [campGamesTeams.id]
	}),
	profile: one(profiles, {
		fields: [campGamesTeamMembers.userId],
		references: [profiles.id]
	}),
}));

export const campGamesTeamsRelations = relations(campGamesTeams, ({many}) => ({
	campGamesTeamMembers: many(campGamesTeamMembers),
}));

export const campGamesRolesRelations = relations(campGamesRoles, ({one}) => ({
	campGamesEvent: one(campGamesEvents, {
		fields: [campGamesRoles.eventId],
		references: [campGamesEvents.id]
	}),
	profile: one(profiles, {
		fields: [campGamesRoles.userId],
		references: [profiles.id]
	}),
}));

export const campGamesEventsRelations = relations(campGamesEvents, ({many}) => ({
	campGamesRoles: many(campGamesRoles),
}));

export const interviewerAvailabilityRelations = relations(interviewerAvailability, ({one}) => ({
	interviewer: one(interviewers, {
		fields: [interviewerAvailability.interviewerId],
		references: [interviewers.id]
	}),
}));

export const interviewersRelations = relations(interviewers, ({one, many}) => ({
	interviewerAvailabilities: many(interviewerAvailability),
	availabilityOverrides: many(availabilityOverrides),
	interviewBookings: many(interviewBookings),
	profile: one(profiles, {
		fields: [interviewers.userId],
		references: [profiles.id]
	}),
}));

export const availabilityOverridesRelations = relations(availabilityOverrides, ({one}) => ({
	interviewer: one(interviewers, {
		fields: [availabilityOverrides.interviewerId],
		references: [interviewers.id]
	}),
}));

export const deviceTokensRelations = relations(deviceTokens, () => ({}));

export const interviewBookingsRelations = relations(interviewBookings, ({one}) => ({
	application: one(applications, {
		fields: [interviewBookings.applicationId],
		references: [applications.id]
	}),
	bookingLink: one(bookingLinks, {
		fields: [interviewBookings.bookingLinkId],
		references: [bookingLinks.id]
	}),
	interviewer: one(interviewers, {
		fields: [interviewBookings.interviewerId],
		references: [interviewers.id]
	}),
}));

export const bookingLinksRelations = relations(bookingLinks, ({many}) => ({
	interviewBookings: many(interviewBookings),
}));

export const duesPaymentsRelations = relations(duesPayments, ({one}) => ({
	feeTier: one(feeTiers, {
		fields: [duesPayments.feeTierId],
		references: [feeTiers.id]
	}),
	profile_paidByUserId: one(profiles, {
		fields: [duesPayments.paidByUserId],
		references: [profiles.id],
		relationName: "duesPayments_paidByUserId_profiles_id"
	}),
	payment: one(payments, {
		fields: [duesPayments.paymentId],
		references: [payments.id]
	}),
	profile_userId: one(profiles, {
		fields: [duesPayments.userId],
		references: [profiles.id],
		relationName: "duesPayments_userId_profiles_id"
	}),
}));

export const chatGroupInvitationsRelations = relations(chatGroupInvitations, ({one}) => ({
	chatGroup: one(chatGroups, {
		fields: [chatGroupInvitations.chatGroupId],
		references: [chatGroups.id]
	}),
	profile_invitedByUserId: one(profiles, {
		fields: [chatGroupInvitations.invitedByUserId],
		references: [profiles.id],
		relationName: "chatGroupInvitations_invitedByUserId_profiles_id"
	}),
	profile_userId: one(profiles, {
		fields: [chatGroupInvitations.userId],
		references: [profiles.id],
		relationName: "chatGroupInvitations_userId_profiles_id"
	}),
}));

export const scholarshipsRelations = relations(scholarships, ({one}) => ({
	discountCode: one(discountCodes, {
		fields: [scholarships.discountCodeId],
		references: [discountCodes.id]
	}),
	profile: one(profiles, {
		fields: [scholarships.userId],
		references: [profiles.id]
	}),
}));

export const packingListItemsRelations = relations(packingListItems, ({one, many}) => ({
	packingListCategory: one(packingListCategories, {
		fields: [packingListItems.categoryId],
		references: [packingListCategories.id]
	}),
	memberPackingItems: many(memberPackingItems),
}));

export const packingListCategoriesRelations = relations(packingListCategories, ({many}) => ({
	packingListItems: many(packingListItems),
	memberCustomPackingItems: many(memberCustomPackingItems),
}));

export const memberPackingItemsRelations = relations(memberPackingItems, ({one}) => ({
	packingListItem: one(packingListItems, {
		fields: [memberPackingItems.itemId],
		references: [packingListItems.id]
	}),
	profile: one(profiles, {
		fields: [memberPackingItems.userId],
		references: [profiles.id]
	}),
}));

export const memberCustomPackingItemsRelations = relations(memberCustomPackingItems, ({one}) => ({
	packingListCategory: one(packingListCategories, {
		fields: [memberCustomPackingItems.categoryId],
		references: [packingListCategories.id]
	}),
	profile: one(profiles, {
		fields: [memberCustomPackingItems.userId],
		references: [profiles.id]
	}),
}));

export const memberTagAssignmentsRelations = relations(memberTagAssignments, ({one}) => ({
	profile_assignedBy: one(profiles, {
		fields: [memberTagAssignments.assignedBy],
		references: [profiles.id],
		relationName: "memberTagAssignments_assignedBy_profiles_id"
	}),
	memberTag: one(memberTags, {
		fields: [memberTagAssignments.tagId],
		references: [memberTags.id]
	}),
	profile_userId: one(profiles, {
		fields: [memberTagAssignments.userId],
		references: [profiles.id],
		relationName: "memberTagAssignments_userId_profiles_id"
	}),
}));

export const memberTagsRelations = relations(memberTags, ({many}) => ({
	memberTagAssignments: many(memberTagAssignments),
}));

export const listingImagesRelations = relations(listingImages, ({one}) => ({
	listing: one(listings, {
		fields: [listingImages.listingId],
		references: [listings.id]
	}),
}));

export const listingsRelations = relations(listings, ({ one, many }) => ({
	listingImages: many(listingImages),
	listingReplies: many(listingReplies),
	listingFlags: many(listingFlags),
}));

export const listingRepliesRelations = relations(listingReplies, ({ one }) => ({
	listing: one(listings, {
		fields: [listingReplies.listingId],
		references: [listings.id]
	}),
}));

export const listingFlagsRelations = relations(listingFlags, ({ one }) => ({
	listing: one(listings, {
		fields: [listingFlags.listingId],
		references: [listings.id]
	}),
}));

export const campSettingsRelations = relations(campSettings, () => ({}));

export const campYearsRelations = relations(campYears, ({one, many}) => ({
	campYear: one(campYears, {
		fields: [campYears.rolledFromYear],
		references: [campYears.year],
		relationName: "campYears_rolledFromYear_campYears_year"
	}),
	campYears: many(campYears, {
		relationName: "campYears_rolledFromYear_campYears_year"
	}),
}));

export const vendorQuotesRelations = relations(vendorQuotes, ({one}) => ({
	vendor: one(vendors, {
		fields: [vendorQuotes.vendorId],
		references: [vendors.id]
	}),
}));

export const checkinLogRelations = relations(checkinLog, ({one}) => ({
	profile: one(profiles, {
		fields: [checkinLog.userId],
		references: [profiles.id]
	}),
}));

export const adminTeamMembersRelations = relations(adminTeamMembers, ({one}) => ({
	adminTeam: one(adminTeams, {
		fields: [adminTeamMembers.teamId],
		references: [adminTeams.id]
	}),
	profile: one(profiles, {
		fields: [adminTeamMembers.userId],
		references: [profiles.id]
	}),
}));

export const adminTeamsRelations = relations(adminTeams, ({many}) => ({
	adminTeamMembers: many(adminTeamMembers),
}));

export const profileEditLogsRelations = relations(profileEditLogs, ({ one }) => ({
	profile: one(profiles, {
		fields: [profileEditLogs.profileId],
		references: [profiles.id]
	}),
}));

export const adminGoogleTokensRelations = relations(adminGoogleTokens, () => ({}));

export const meetingsRelations = relations(meetings, ({one, many}) => ({
	profile: one(profiles, {
		fields: [meetings.createdBy],
		references: [profiles.id]
	}),
	meetingDateOptions: many(meetingDateOptions),
	meetingRsvps: many(meetingRsvps),
}));

export const meetingDateOptionsRelations = relations(meetingDateOptions, ({one, many}) => ({
	meeting: one(meetings, {
		fields: [meetingDateOptions.meetingId],
		references: [meetings.id]
	}),
	meetingRsvps: many(meetingRsvps),
}));

export const meetingRsvpsRelations = relations(meetingRsvps, ({one}) => ({
	meetingDateOption: one(meetingDateOptions, {
		fields: [meetingRsvps.dateOptionId],
		references: [meetingDateOptions.id]
	}),
	meeting: one(meetings, {
		fields: [meetingRsvps.meetingId],
		references: [meetings.id]
	}),
	profile: one(profiles, {
		fields: [meetingRsvps.userId],
		references: [profiles.id]
	}),
}));

export const inventoryAuditLogsRelations = relations(inventoryAuditLogs, ({one}) => ({
	profile: one(profiles, {
		fields: [inventoryAuditLogs.auditedBy],
		references: [profiles.id]
	}),
	inventoryItem: one(inventoryItems, {
		fields: [inventoryAuditLogs.itemId],
		references: [inventoryItems.id]
	}),
}));

export const checklistItemsRelations = relations(checklistItems, ({one, many}) => ({
	checklistCategory: one(checklistCategories, {
		fields: [checklistItems.categoryId],
		references: [checklistCategories.id]
	}),
	memberChecklistProgresses: many(memberChecklistProgress),
}));

export const checklistCategoriesRelations = relations(checklistCategories, ({many}) => ({
	checklistItems: many(checklistItems),
	memberCustomChecklistItems: many(memberCustomChecklistItems),
}));

export const memberChecklistProgressRelations = relations(memberChecklistProgress, ({one}) => ({
	checklistItem: one(checklistItems, {
		fields: [memberChecklistProgress.itemId],
		references: [checklistItems.id]
	}),
	profile: one(profiles, {
		fields: [memberChecklistProgress.userId],
		references: [profiles.id]
	}),
}));

export const memberCustomChecklistItemsRelations = relations(memberCustomChecklistItems, ({one}) => ({
	checklistCategory: one(checklistCategories, {
		fields: [memberCustomChecklistItems.categoryId],
		references: [checklistCategories.id]
	}),
	profile: one(profiles, {
		fields: [memberCustomChecklistItems.userId],
		references: [profiles.id]
	}),
}));

export const memberCampYearsRelations = relations(memberCampYears, ({one}) => ({
	profile: one(profiles, {
		fields: [memberCampYears.userId],
		references: [profiles.id]
	}),
}));