// Re-export from shared package for backwards compatibility
// The source of truth is now packages/db/src/queries/

export {
  countApplicationsByStatus,
  // applications
  getApplicationById,
  getApplicationByUserId,
  getCampYear,
  getFeeAssignment,
  // payments
  getPaymentById,
  getProfileByEmail,
  // profiles
  getProfileById,
  getRvAmperageTotals,
  getShelterAssignment,
  // shelters
  getShelterById,
  getShelterByOwnerId,
  getShelterOccupancy,
  getShelterTypeDistribution,
  getUserPaymentStatus,
  getYearsAttended,
  isAttending,
  listApplications,
  listFeeAssignments,
  listPayments,
  listProfiles,
  listShelterAssignments,
  listShelters,
  sumPaymentsForUser,
  // camp-years
  upsertCampYear,
} from "@playa-os/db";
