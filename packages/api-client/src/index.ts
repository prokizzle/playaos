// Deliberately NOT re-exported here: applications-schema.js has a runtime `zod`
// import, and zod is an optional peer dependency. Anything it exports would make
// the main entrypoint unimportable for consumers without zod installed — notably
// @playaos/sdk, whose only dependency is this package. The schemas live behind the
// dedicated "@playaos/api-client/schemas" entrypoint; import them from there.
export { createClient, PlayaOSClient } from "./client.js";
export { ApiClientError } from "./error.js";
export type { ExchangeParams, ExchangeResult } from "./exchange.js";
export { exchangeCode } from "./exchange.js";
export {
  createPublicMarketplaceClient,
  type ImageUploadTarget,
  type ListingImage,
  MAX_IMAGE_POSITION,
  type MarketplaceFlagReason,
  type NewListingInput,
  type PublicMarketplaceClient,
  type PublicMarketplaceClientOptions,
} from "./public-marketplace.js";
export type {
  Application,
  ApplicationAnnotations,
  ApplicationCreatePayload,
  ApplicationCreateResponse,
  ApplicationNote,
  ApplicationScore,
  ApplicationStatus,
  ApplicationTransitionPayload,
  ApplicationTransitionResponse,
  BikeRentalCatalogItem,
  BikeRentalCatalogResponse,
  BikeRentalDeliveryMode,
  BikeRentalFramePreference,
  BikeRentalInterestedMember,
  BikeRentalInterestedNotReservedResponse,
  BikeRentalRequestInput,
  BikeRentalRequestResult,
  BikeRentalReservation,
  BikeRentalReservationListResponse,
  BikeRentalWaiver,
  Commitment,
  CommitmentDataType,
  CommitmentsListResponse,
  CommitmentValue,
  DuesStatus,
  Member,
  MemberCreatePayload,
  MemberCreateResponse,
  MemberDeactivateResponse,
  MemberRole,
  MemberUpdatePayload,
  MemberUpdateResponse,
  OrgConfig,
  PackingItem,
  PackingItemStatus,
  PackingLayer,
  PackingListResponse,
  PackingPersonalItem,
  PaymentPageResponse,
  Shift,
  ShiftSignup,
  ShiftType,
  Waiver,
  WaiverContent,
  WaiverSection,
  WaiverSignPayload,
  WaiverSignResponse,
  WaiverStatus,
} from "./types.js";
