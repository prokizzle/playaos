/**
 * Compatibility barrel for `@playa-os/db/schema` — re-exports domain modules.
 * Prefer a domain subpath (ADR-064) when you only need one area.
 */

export { accountDeletions } from "./account-deletion";
export { adminTeamMembers, adminTeams } from "./admin-teams";
export {
  applicationAuditLogs,
  applicationMessages,
  applicationNotes,
  applicationScores,
  applications,
  applicationWorkflowDeliveries,
  publicApplicationSubmissionReceipts,
} from "./applications";
export { authSchema, authUsers } from "./auth";
export { bikeInventory, bikeRentalConsents, bikeRentals, bikeTypes } from "./bikes";
export {
  bmArt,
  bmCamps,
  bmEmbeddingRuns,
  bmEmbeddings,
  bmEvents,
  bmOccurrences,
  bmSyncRuns,
  migrationIdMap,
  migrationRuns,
} from "./bm-sync";
export { campSettings, campYears, importantDates, memberCampYears } from "./camp-years";
export {
  checklistCategories,
  checklistItems,
  eventRequirementCompletions,
  eventRequirements,
  memberChecklistProgress,
  memberCustomChecklistItems,
} from "./checklists";
export { addOns, commitments, memberAddOns, memberCommitments } from "./commitments";
export { communities } from "./communities";
export { demoEnvironmentMarkers, demoFixtureManifests } from "./demo-fixtures";
export { documentReminders, documentSignatures, documents, waiverTemplates } from "./documents";
export {
  circuitBreakerState,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  emailRetries,
  emailTemplates,
  suppressedAddresses,
} from "./email";
export * from "./enums";
export { eventMigrationMappings, legacyCampYearDetails } from "./event-migration";
export {
  campParticipationDetails,
  eventParticipationRoles,
  eventParticipations,
  workWeekendEventDetails,
  workWeekendParticipationDetails,
} from "./event-participation";
export { eventPhases, events } from "./events";
export {
  availabilityOverrides,
  bookingLinks,
  interviewBookings,
  interviewBookingTokens,
  interviewerAvailability,
  interviewers,
  profileCalendarFeedTokens,
} from "./interviews";
export { inventoryAuditLogs, inventoryItems, inventoryLocations, inventoryTransactions } from "./inventory";
export {
  kitchenBriefingSends,
  kitchenBriefingSettings,
  kitchenDailyNotes,
  menuIngredients,
  menuItems,
} from "./kitchen";
export { globalAccounts, listingFlags, listingImages, listingReplies, listings, platformStaff } from "./listings";
export { meetingDateOptions, meetingRsvps, meetings } from "./meetings";
export { memberPhotoExportJobs } from "./member-photo-export-jobs";
export { memberGroupMembers, memberGroups, memberTagAssignments, memberTags } from "./member-tags-groups";
export { notificationReads } from "./notification-reads";
export {
  apiKeyRateLimits,
  apiKeys,
  exchangeCodes,
  oauthClients,
  publicApiKeys,
  rateLimits,
  refreshTokens,
  securityEvents,
} from "./oauth-security";
export {
  accountMergeLogs,
  adminGoogleTokens,
  appConfig,
  campKeys,
  campServices,
  checkinLog,
  dismissedDuplicates,
  orgAbilities,
  orgConfigs,
  orgContent,
  orgGoogleConnections,
  pageBlocks,
  phoneVerifications,
  playaResources,
  profileEditLogs,
  referrals,
} from "./org-content";
export { organizations } from "./organizations";
export {
  containers,
  memberCustomPackingItems,
  memberPackingItems,
  packingCatalogItems,
  packingCatalogVotes,
  packingListCategories,
  packingListItems,
  personalItems,
} from "./packing";
export * from "./packing-template";
export {
  discountCodeEvents,
  discountCodes,
  discountsApplied,
  duesCollections,
  duesPayments,
  eventDuesPreferences,
  feeAssignments,
  feeTiers,
  payments,
  pricingWindows,
  refundEvents,
  scholarships,
} from "./payments";
export { profiles } from "./profiles";
export { deviceTokens, notificationLog, pushLogs, pushQueue, pushSettings } from "./push";
export { reminderSends, reminderSettings } from "./reminders";
export { sapAllocations, sapAssignments, sapDayAllocations } from "./sap";
export { scheduledJobRuns } from "./scheduled-jobs";
export { shelterAssignments, shelterPayerRequests, shelters } from "./shelters";
export { shiftSignups, shifts, shiftTypes } from "./shifts";
export { shoppingItems } from "./shopping";
export { summerCampEvents, summerCampRsvps } from "./summer-camp";
export { taskComments, tasks } from "./tasks";
export { budgetItems, vendorPayments, vendorQuotes, vendors } from "./vendors";
export * from "./views";
export {
  givebutterIntegrations,
  givebutterTierMappings,
  givebutterWebhookActivities,
  givebutterWebhookActivityCursors,
  givebutterWidgets,
  orgIntegrations,
  outboundWebhookDeliveries,
  outboundWebhookEndpoints,
  transactionReconciliationSkipped,
  webhookLogs,
} from "./webhooks-integrations";
